// SarıAiEdit — otomatik bölme: sahne değişimlerini bulma ve sessiz yerleri kesme.
import { state, media, clipEnd, splitClip, uid, FPS } from './store.js';
import { ensurePeaks } from './media.js';

const wait = (el, ev, ms = 4000) => new Promise((res, rej) => {
  const done = (fn, v) => { clearTimeout(tm); el.removeEventListener(ev, ok); el.removeEventListener('error', bad); fn(v); };
  const ok = () => done(res), bad = () => done(rej, new Error('Video okunamadı.'));
  const tm = setTimeout(() => done(res), ms);
  el.addEventListener(ev, ok); el.addEventListener('error', bad);
});

// ---------- Sahne değişimi ----------
const SW = 48, SH = 27;
const SENS = { low: { thr: 0.34, ratio: 3.2 }, mid: { thr: 0.24, ratio: 2.6 }, high: { thr: 0.16, ratio: 2.0 } };

function frameSig(g) {
  const d = g.getImageData(0, 0, SW, SH).data;
  const px = new Float32Array(SW * SH * 3), hist = new Float32Array(48);
  for (let i = 0, j = 0; i < d.length; i += 4, j += 3) {
    px[j] = d[i]; px[j + 1] = d[i + 1]; px[j + 2] = d[i + 2];
    hist[d[i] >> 4]++; hist[16 + (d[i + 1] >> 4)]++; hist[32 + (d[i + 2] >> 4)]++;
  }
  return { px, hist };
}
function diff(a, b) {
  let p = 0;
  for (let i = 0; i < a.px.length; i++) p += Math.abs(a.px[i] - b.px[i]);
  p /= a.px.length * 255;
  let h = 0;
  for (let i = 0; i < 48; i++) h += Math.abs(a.hist[i] - b.hist[i]);
  h /= SW * SH * 3 * 2;
  return 0.5 * p + 0.5 * h;
}
const median = (arr) => { if (!arr.length) return 0; const s = [...arr].sort((x, y) => x - y); return s[s.length >> 1]; };

// Klibin kaynak süresi içindeki kesim noktalarını (kaynak saniyesi) ve her sahnenin küçük resmini döndürür.
export async function detectScenes(c, { sensitivity = 'mid', onProgress, signal } = {}) {
  const m = media(c.mediaId);
  if (!m || m.type !== 'video') throw new Error('Sahne bulma yalnızca video kliplerde çalışır.');
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = m.url;
  await wait(v, 'loadeddata', 8000);
  const cv = document.createElement('canvas'); cv.width = SW; cv.height = SH;
  const g = cv.getContext('2d', { willReadFrequently: true });
  const tc = document.createElement('canvas'); tc.width = 128; tc.height = Math.max(1, Math.round(128 * m.height / m.width));
  const tg = tc.getContext('2d');
  const at = async (t) => {
    v.currentTime = t;
    await wait(v, 'seeked');
    g.drawImage(v, 0, 0, SW, SH);
    return frameSig(g);
  };
  const thumb = () => { tg.drawImage(v, 0, 0, tc.width, tc.height); return tc.toDataURL('image/jpeg', 0.7); };

  const a = c.in, b = c.in + c.dur;
  const step = Math.min(0.5, Math.max(0.2, c.dur / 1500));
  const { thr, ratio } = SENS[sensitivity] || SENS.mid;
  const sigs = [], scores = [];
  for (let t = a; t < b - 0.02; t += step) {
    if (signal?.aborted) return null;
    sigs.push({ t, s: await at(t) });
    scores.push(sigs.length > 1 ? diff(sigs[sigs.length - 2].s, sigs[sigs.length - 1].s) : 0);
    onProgress?.(0.9 * (t - a) / (b - a));
  }

  const cand = [];
  for (let i = 1; i < scores.length; i++) {
    const around = scores.slice(Math.max(1, i - 6), i).concat(scores.slice(i + 1, i + 7));
    if (scores[i] > thr && scores[i] > ratio * Math.max(0.01, median(around))) cand.push(i);
  }

  // Her adayı ikili aramayla tam kareye indir
  const cuts = [];
  const scenes = [];
  await at(a); scenes.push({ t: a, img: thumb() });
  for (const i of cand) {
    if (signal?.aborted) return null;
    let lo = sigs[i - 1].t, hi = sigs[i].t;
    const A = sigs[i - 1].s, B = sigs[i].s;
    while (hi - lo > 1 / FPS) {
      const mid = (lo + hi) / 2;
      const s = await at(mid);
      if (diff(s, A) < diff(s, B)) lo = mid; else hi = mid;
    }
    const cut = Math.round(hi * FPS) / FPS;
    if (cut - (cuts.length ? cuts[cuts.length - 1] : a) < 0.5 || b - cut < 0.3) continue;
    cuts.push(cut);
    await at(cut + 0.5 / FPS);
    scenes.push({ t: cut, img: thumb() });
    onProgress?.(0.9 + 0.1 * cuts.length / cand.length);
  }
  v.removeAttribute('src'); v.load();
  onProgress?.(1);
  return { cuts, scenes };
}

export function applyScenes(c, cuts) {
  const start = c.start, inn = c.in;
  let cur = c;
  for (const t of [...cuts].sort((x, y) => x - y)) {
    const right = splitClip(cur, start + (t - inn));
    if (right) cur = right;
  }
}

// ---------- Sessizlik ----------
export async function detectSilence(c, { db = -42, minSilence = 0.5, pad = 0.12 } = {}) {
  const m = media(c.mediaId);
  if (!m || m.type === 'image') throw new Error('Görsel kliplerde ses yok.');
  const P = await ensurePeaks(m);
  if (!P || !P.length) throw new Error('Bu klipte ses bulunamadı.');
  const thr = 10 ** (db / 20);
  const a = c.in, b = c.in + c.dur;
  const i0 = Math.floor(a * 100), i1 = Math.min(P.length, Math.ceil(b * 100));
  const silences = [];
  let run = null;
  for (let i = i0; i <= i1; i++) {
    const quiet = i < i1 && P[i] < thr;
    if (quiet && run === null) run = i;
    if (!quiet && run !== null) {
      const s = Math.max(a, run / 100), e = Math.min(b, i / 100);
      if (e - s >= minSilence) silences.push([s, e]);
      run = null;
    }
  }
  const keeps = [];
  let cur = a;
  for (const [s, e] of silences) {
    const s2 = s <= a + 1e-3 ? s : s + pad;
    const e2 = e >= b - 1e-3 ? e : e - pad;
    if (e2 - s2 < 0.05) continue;
    if (s2 > cur) keeps.push([cur, s2]);
    cur = Math.max(cur, e2);
  }
  if (cur < b - 1e-3) keeps.push([cur, b]);
  const kept = keeps.filter((k) => k[1] - k[0] >= 0.05);
  const keptDur = kept.reduce((x, k) => x + k[1] - k[0], 0);
  return { keeps: kept, removed: c.dur - keptDur, peaks: P, range: [a, b], thr };
}

// Sessiz yerleri çıkar; aynı katmanda sonra gelen klipleri boşluk kalmasın diye sola kaydır.
export function applyKeeps(c, keeps, ripple = true) {
  if (!keeps.length) return;
  const oldEnd = clipEnd(c);
  let t = c.start;
  const made = keeps.map(([s, e]) => {
    const x = { ...c, id: uid('c'), start: t, in: s, dur: e - s };
    t += e - s;
    return x;
  });
  const shift = oldEnd - t;
  state.clips = state.clips.filter((x) => x.id !== c.id);
  if (ripple && shift > 0) {
    for (const x of state.clips) if (x.trackId === c.trackId && x.start >= oldEnd - 1e-6) x.start -= shift;
  }
  state.clips.push(...made);
  state.selected = made[0].id;
}
