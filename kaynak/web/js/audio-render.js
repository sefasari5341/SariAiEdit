// SarıAiEdit — dışa aktarmanın sesi. Kayıt yapılmaz: her klibin sesi dosyadan okunur ve timeline'daki
// tam yerine, örneği örneğine karıştırılır. Hızı değişen kliplerde perde korunur (önizlemedeki gibi).
import { state, media, track, clipEnd, tailOf, transDur, rateAt, spd } from './store.js';
import { stickerSounds } from './stickers.js';
import { renderSound } from './sounds.js';
import { transById, playTransitionSound } from './fx.js';
import { duckGain } from './audiomix.js';
import { ensurePeaks } from './media.js';
import { fadeGain } from './engine.js';
import { sourceTime } from './frame-source.js';
import { srcOf } from './jobs.js';

const SR = 48000, STEP = 480; // ses düzeyi 10 ms'de bir hesaplanır, arası doğrusal

// Ham ses dosyasını parça parça okur (uzun videolarda bellek dolmasın)
class Reader {
  constructor(id, frames) { this.id = id; this.n = frames; this.blocks = new Map(); }
  static B = 1 << 17;
  async ensure(a, b) {
    const B = Reader.B;
    a = Math.max(0, Math.floor(a / B)); b = Math.min(Math.ceil(this.n / B) - 1, Math.floor(b / B));
    for (const k of this.blocks.keys()) if (k < a - 1) this.blocks.delete(k);
    const need = [];
    for (let k = a; k <= b; k++) if (!this.blocks.has(k)) need.push(k);
    while (need.length) {
      await Promise.all(need.splice(0, 8).map(async (k) => {
        const u = await window.sae.xRead(this.id, k * B * 8, B * 8);
        this.blocks.set(k, new Float32Array(u.buffer, u.byteOffset, u.byteLength >> 2));
      }));
    }
  }
  // i. örnekten n örneği L ve R'ye kopyalar (dosya dışı sessizlik)
  copy(i, L, R, o, n) {
    const B = Reader.B;
    for (let k = 0; k < n; k++, i++) {
      if (i < 0 || i >= this.n) { L[o + k] = 0; R[o + k] = 0; continue; }
      const d = this.blocks.get(Math.floor(i / B)), j = (i % B) * 2;
      if (!d || j + 1 >= d.length) { L[o + k] = 0; R[o + k] = 0; continue; }
      L[o + k] = d[j]; R[o + k] = d[j + 1];
    }
  }
}

// Perdeyi koruyarak hızlandırma/yavaşlatma (WSOLA): kısa pencereler, dalgaya en iyi oturan yerden alınıp üst üste eklenir
const WIN = 1920, HOP = 960, SEEK = 480;
const HANN = Float32Array.from({ length: WIN }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / WIN));
class Stretch {
  constructor(reader, srcSample) { // srcSample(outSample) -> dosyadaki örnek konumu
    this.r = reader; this.at = srcSample; this.k = 0; this.prev = null;
    this.L = new Float32Array(HOP); this.R = new Float32Array(HOP); // önceki pencerenin kuyruğu
  }
  range(a, b) { // [a, b) çıktı örnekleri için gereken kaynak aralığı
    const x = this.at(Math.max(0, a - WIN)), y = this.at(b + WIN);
    return [Math.min(x, y, this.prev ?? x) - WIN - SEEK, Math.max(x, y) + 2 * WIN + SEEK];
  }
  best(ideal) {
    if (this.prev == null) return ideal;
    const want = this.prev + HOP, n = HOP;
    const T = new Float32Array(n), Tr = new Float32Array(n);
    this.r.copy(want, T, Tr, 0, n);
    const S = new Float32Array(n + 2 * SEEK), Sr = new Float32Array(n + 2 * SEEK);
    this.r.copy(ideal - SEEK, S, Sr, 0, S.length);
    for (let i = 0; i < n; i++) T[i] += Tr[i];
    for (let i = 0; i < S.length; i++) S[i] += Sr[i];
    const score = (d, st) => { let x = 0, e = 1e-9; for (let i = 0; i < n; i += st) { x += T[i] * S[d + i]; e += S[d + i] * S[d + i]; } return x / Math.sqrt(e); };
    let bd = SEEK, bs = -Infinity;
    for (let d = 0; d <= 2 * SEEK; d += 6) { const s = score(d, 4); if (s > bs) { bs = s; bd = d; } }
    const lo = Math.max(0, bd - 6), hi = Math.min(2 * SEEK, bd + 6);
    bs = -Infinity;
    for (let d = lo; d <= hi; d++) { const s = score(d, 1); if (s > bs) { bs = s; bd = d; } }
    return ideal - SEEK + bd;
  }
  // Sıradaki n örneği üretir (n, HOP'un katı)
  pull(n, L, R) {
    const wL = new Float32Array(WIN), wR = new Float32Array(WIN);
    const step = (o) => { // k. pencerenin ortası k*HOP anına oturur
      const p = this.best(Math.round(this.at(this.k++ * HOP)) - HOP);
      this.r.copy(p, wL, wR, 0, WIN);
      if (o >= 0) for (let i = 0; i < HOP; i++) { L[o + i] = this.L[i] + wL[i] * HANN[i]; R[o + i] = this.R[i] + wR[i] * HANN[i]; }
      for (let i = 0; i < HOP; i++) { const w = HANN[HOP + i]; this.L[i] = wL[HOP + i] * w; this.R[i] = wR[HOP + i] * w; }
      this.prev = p;
    };
    if (this.k === 0) step(-1);
    for (let o = 0; o < n; o += HOP) step(o);
  }
}

// Perdeyi korumadan hız değişimi (bant gibi): hızlanınca ses incelir, yavaşlayınca kalınlaşır
class Resample {
  constructor(reader, srcSample) { this.r = reader; this.at = srcSample; this.k = 0; }
  range(a, b) { const x = this.at(Math.max(0, a)), y = this.at(b); return [Math.min(x, y) - 4, Math.max(x, y) + 4]; }
  pull(n, L, R) {
    const p0 = this.at(this.k), p1 = this.at(this.k + n);
    const lo = Math.floor(Math.min(p0, p1)) - 2, len = Math.ceil(Math.abs(p1 - p0)) + 6;
    const tl = new Float32Array(len), tr = new Float32Array(len);
    this.r.copy(lo, tl, tr, 0, len);
    for (let i = 0; i < n; i++) {
      const x = this.at(this.k + i) - lo, j = Math.floor(x), f = x - j;
      if (j < 0 || j + 1 >= len) { L[i] = 0; R[i] = 0; continue; }
      L[i] = tl[j] + (tl[j + 1] - tl[j]) * f; R[i] = tr[j] + (tr[j + 1] - tr[j]) * f;
    }
    this.k += n;
  }
}

// Geçiş ve çıkartma seslerinin çalınacağı anlar
function soundEvents() {
  const ev = [];
  for (const c of state.clips) {
    const tk = track(c.trackId);
    if (!tk || tk.hidden || c.disabled) continue;
    for (const which of ['tin', 'tout']) {
      const tr = c[which];
      if (!tr || !tr.type || !tr.sound) continue;
      const d = transDur(c, which), at = which === 'tin' ? c.start : clipEnd(c) - d;
      ev.push({ at, make: async () => {
        const oc = new OfflineAudioContext(2, Math.ceil(2.2 * SR), SR);
        playTransitionSound(oc, oc.destination, transById(tr.type)?.sound || 'whoosh', d, 0, tr.vol ?? 0.8);
        return oc.startRendering();
      } });
    }
    if (c.sticker && c.sticker.sound && !tk.muted) {
      for (const s of stickerSounds(c)) ev.push({ at: s.at, vol: (c.volume ?? 1) * 0.8, make: async () => {
        const ab = await (await renderSound(s.id)).arrayBuffer();
        return new OfflineAudioContext(2, 1, SR).decodeAudioData(ab);
      } });
    }
  }
  return ev.sort((a, b) => a.at - b.at);
}

// Sesi karıştırıp ana sürece yazar. Ses hiç yoksa false döner.
export async function renderAudio(total, onProgress, signal) {
  const stop = () => { if (signal?.aborted) throw new DOMException('iptal', 'AbortError'); };
  const list = state.clips.filter((c) => {
    const m = media(c.mediaId), tr = track(c.trackId);
    return m && m.ready && (m.type === 'video' || m.type === 'audio') && !(tr && tr.muted) && !c.muted && !c.audioOff && !c.disabled && (c.volume ?? 1) > 0 && c.start < total;
  });
  // Otomatik kısma için dalga tepeleri hazır olsun
  if (state.clips.some((c) => c.duck)) await Promise.all(list.filter((c) => !c.duck).map((c) => ensurePeaks(media(c.mediaId))));
  const src = [];
  for (let i = 0; i < list.length; i++) {
    stop();
    const c = list[i], m = media(c.mediaId);
    const end = Math.min(total, clipEnd(c) + (m.type === 'video' ? tailOf(c) : 0));
    const a = Math.max(0, sourceTime(c, c.start) - 0.1), b = sourceTime(c, end) + 0.2;
    const r = await window.sae.xAudio({ src: await srcOf(m), start: a, dur: b - a, audioOnly: m.type === 'audio' });
    if (!r.ok) throw new Error('Ses okunamadı: ' + (r.error || m.name));
    onProgress?.(0.7 * (i + 1) / list.length);
    if (!r.frames) continue; // dosyada ses yok
    const s0 = Math.round(c.start * SR), s1 = Math.round(end * SR);
    const rd = new Reader(r.id, r.frames);
    const e = { c, s0, s1, rd, base: a };
    if (c.curve || Math.abs(spd(c) - 1) > 0.0005) e.st = new (c.keepPitch === false ? Resample : Stretch)(rd, (o) => (sourceTime(c, c.start + o / SR) - a) * SR);
    else e.off = Math.round((c.in - a) * SR);
    src.push(e);
  }
  const events = soundEvents().filter((e) => e.at < total);
  if (!src.length && !events.length) return false;
  const N = Math.round(total * SR), CH = SR * 10;
  let live = [], evI = 0;
  for (let p = 0; p < N; p += CH) {
    stop();
    const n = Math.min(CH, N - p), mL = new Float32Array(n), mR = new Float32Array(n);
    for (const e of src) {
      const a = Math.max(p, e.s0), b = Math.min(p + n, e.s1);
      if (b <= a) continue;
      const len = b - a, L = new Float32Array(len), R = new Float32Array(len);
      if (e.st) await pullStretch(e, a - e.s0, len, L, R);
      else { const i = a - e.s0 + e.off; await e.rd.ensure(i, i + len); e.rd.copy(i, L, R, 0, len); }
      // düzey: ses, geçiş ve kısma yumuşaklıkları
      const gain = (x) => (e.c.volume ?? 1) * fadeGain(e.c, x / SR) * duckGain(e.c, x / SR);
      const eps = 1e-6 * SR;
      let g0 = gain(a);
      for (let i = 0; i < len; i += STEP) {
        const m = Math.min(STEP, len - i), x1 = a + i + m;
        const g1 = gain(x1 >= e.s1 ? e.s1 - eps : x1);
        for (let k = 0; k < m; k++) { const g = g0 + (g1 - g0) * k / m; mL[a - p + i + k] += L[i + k] * g; mR[a - p + i + k] += R[i + k] * g; }
        g0 = g1;
      }
    }
    for (; evI < events.length && events[evI].at * SR < p + n; evI++) {
      const ev = events[evI], buf = await ev.make();
      live.push({ s: Math.round(ev.at * SR), l: buf.getChannelData(0), r: buf.getChannelData(Math.min(1, buf.numberOfChannels - 1)), v: ev.vol ?? 1 });
    }
    for (const q of live) {
      const a = Math.max(p, q.s), b = Math.min(p + n, q.s + q.l.length);
      for (let x = a; x < b; x++) { mL[x - p] += q.l[x - q.s] * q.v; mR[x - p] += q.r[x - q.s] * q.v; }
    }
    live = live.filter((q) => q.s + q.l.length > p + n);
    const out = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { out[i * 2] = mL[i]; out[i * 2 + 1] = mR[i]; }
    await window.sae.xAudioWrite(new Uint8Array(out.buffer));
    onProgress?.(0.7 + 0.3 * (p + n) / N);
  }
  return true;
}

// Stretch HOP'luk adımlarla üretir; artanı sonraki parçaya saklar
async function pullStretch(e, from, len, L, R) {
  let o = 0;
  if (e.rest) { const k = Math.min(len, e.rest.l.length); L.set(e.rest.l.subarray(0, k)); R.set(e.rest.r.subarray(0, k)); o = k; e.rest = k < e.rest.l.length ? { l: e.rest.l.subarray(k), r: e.rest.r.subarray(k) } : null; }
  if (o >= len) return;
  const n = Math.ceil((len - o) / HOP) * HOP, l = new Float32Array(n), r = new Float32Array(n);
  const [a, b] = e.st.range(from + o, from + o + n + HOP);
  await e.rd.ensure(a, b);
  e.st.pull(n, l, r);
  L.set(l.subarray(0, len - o), o); R.set(r.subarray(0, len - o), o);
  if (n > len - o) e.rest = { l: l.subarray(len - o), r: r.subarray(len - o) };
}
