// SarıAiEdit — otomatik müzik kısma (ducking) ve ses seviyesi eşitleme (LUFS).
import { state, media, track, clipEnd, srcAt, on, duration } from './store.js';
import { ensurePeaks } from './media.js';

// ---- Otomatik müzik kısma ----
// "Kısılacak" işaretli kliplerin sesi, diğer kliplerde konuşma ya da ses olduğu yerlerde yumuşakça azalır.
const RATE = 25;               // zarf çözünürlüğü (saniyede)
// "Ses var" eşiği: klibin kendi en yüksek tepesinin %18'i, ama en az -36 dBFS (fısıltı ve uğultu sayılmasın)
const REL = 0.18, FLOOR = 0.016;
const ATTACK = 0.15, RELEASE = 0.6, HOLD = 0.35;
export const DUCK_LEVELS = [{ id: 'az', name: 'Az', v: 0.5 }, { id: 'orta', name: 'Orta', v: 0.3 }, { id: 'cok', name: 'Çok', v: 0.15 }];

let env = null, envKey = '';
on('change', () => { envKey = ''; });
on('strip', () => { envKey = ''; });

const audible = (c) => {
  const m = media(c.mediaId);
  if (!m || (m.type !== 'video' && m.type !== 'audio') || c.muted || c.audioOff || c.duck) return false;
  const tr = track(c.trackId);
  return !(tr && tr.muted);
};

export function requestPeaks() {
  for (const c of state.clips) if (audible(c)) { const m = media(c.mediaId); if (!m.peaks) ensurePeaks(m); }
}

function buildEnv() {
  requestPeaks();
  const total = duration() + 1;
  const n = Math.ceil(total * RATE);
  const act = new Uint8Array(n);
  for (const c of state.clips) {
    if (!audible(c)) continue;
    const m = media(c.mediaId);
    if (!m.peaks) continue;
    if (m.peakMax == null) { let x = 0; for (const v of m.peaks) if (v > x) x = v; m.peakMax = x; }
    const thr = Math.max(FLOOR, m.peakMax * REL);
    const a = Math.floor(c.start * RATE), b = Math.min(n, Math.ceil(clipEnd(c) * RATE));
    for (let i = a; i < b; i++) {
      const t = i / RATE;
      const s = srcAt(c, t);
      const k = Math.floor(s * 100);
      let mx = 0;
      for (let j = k; j < k + 4; j++) if (m.peaks[j] > mx) mx = m.peaks[j];
      if (mx > thr && (c.volume ?? 1) > 0.05) act[i] = 1;
    }
  }
  // tutma: kısa boşluklarda müzik hemen geri açılmasın
  const hold = Math.round(HOLD * RATE);
  const held = new Uint8Array(n);
  for (let i = 0, last = -1e9; i < n; i++) { if (act[i]) last = i; held[i] = i - last <= hold ? 1 : 0; }
  // önden bakarak yumuşak iniş, sonra yavaş çıkış
  const e = new Float32Array(n);
  const att = Math.max(1, Math.round(ATTACK * RATE)), rel = Math.max(1, Math.round(RELEASE * RATE));
  let lvl = 0;
  for (let i = 0; i < n; i++) {
    let target = held[i];
    if (!target) for (let j = 1; j <= att && i + j < n; j++) if (held[i + j]) { target = 1 - j / (att + 1); break; }
    lvl = target > lvl ? target : Math.max(target, lvl - 1 / rel);
    e[i] = lvl;
  }
  return e;
}

export function duckGain(c, t) {
  if (!c.duck) return 1;
  const key = state.clips.length + ':' + duration().toFixed(2);
  if (!env || envKey !== key) { env = buildEnv(); envKey = key; }
  const i = Math.floor(t * RATE);
  const x = env[Math.min(env.length - 1, Math.max(0, i))] || 0;
  const level = c.duck.level ?? 0.3;
  return 1 - (1 - level) * x;
}

// ---- Ses seviyesi (EBU R128 / ITU-R BS.1770 tümleşik ses yüksekliği) ----
async function kWeighted(buf) {
  const ctx = new OfflineAudioContext(buf.numberOfChannels, buf.length, buf.sampleRate);
  const src = ctx.createBufferSource(); src.buffer = buf;
  const shelf = ctx.createBiquadFilter(); shelf.type = 'highshelf'; shelf.frequency.value = 1681; shelf.gain.value = 4;
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 38; hp.Q.value = -6.02; // Web Audio'da Q desibel cinsinden: 0,5 doğrusal = -6 dB
  src.connect(shelf); shelf.connect(hp); hp.connect(ctx.destination);
  src.start();
  return ctx.startRendering();
}

export function lufsOf(buf) {
  const sr = buf.sampleRate, blk = Math.round(0.4 * sr), hop = Math.round(0.1 * sr);
  const ch = []; for (let c = 0; c < Math.min(2, buf.numberOfChannels); c++) ch.push(buf.getChannelData(c));
  // İki kanal birebir aynıysa (tek kanallı kayıt) bir kez say; ölçüm standardı da böyle yapar
  if (ch.length === 2) {
    let same = true;
    for (let i = 0; i < buf.length && same; i += 997) if (Math.abs(ch[0][i] - ch[1][i]) > 1e-4) same = false;
    if (same) ch.pop();
  }
  const loud = [];
  for (let a = 0; a + blk <= buf.length; a += hop) {
    let z = 0;
    for (const d of ch) { let s = 0; for (let i = a; i < a + blk; i++) s += d[i] * d[i]; z += s / blk; }
    loud.push(z);
  }
  if (!loud.length) return -70;
  const L = (z) => -0.691 + 10 * Math.log10(z + 1e-12);
  const abs = loud.filter((z) => L(z) > -70);
  if (!abs.length) return -70;
  const rel = L(abs.reduce((s, z) => s + z, 0) / abs.length) - 10;
  const gated = abs.filter((z) => L(z) > rel);
  return L(gated.reduce((s, z) => s + z, 0) / gated.length);
}

// Klibin timeline'da çalan bölümünün ses yüksekliğini ölçer ve sesi hedefe getirecek düzeyi döndürür
export async function measureClip(c, target = -14) {
  const m = media(c.mediaId);
  const ab = await m.file.arrayBuffer();
  const dec = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(ab);
  const a = Math.max(0, Math.floor(c.in * dec.sampleRate));
  const b = Math.min(dec.length, Math.ceil(srcAt(c, clipEnd(c)) * dec.sampleRate));
  if (b - a < dec.sampleRate * 0.5) throw new Error('Klip ölçmek için çok kısa.');
  const part = new AudioBuffer({ numberOfChannels: dec.numberOfChannels, length: b - a, sampleRate: dec.sampleRate });
  for (let k = 0; k < dec.numberOfChannels; k++) part.copyToChannel(dec.getChannelData(k).subarray(a, b), k);
  const lufs = lufsOf(await kWeighted(part));
  if (lufs <= -69) throw new Error('Bu klipte ölçülecek ses yok.');
  const vol = Math.min(2, Math.max(0.05, Math.pow(10, (target - lufs) / 20)));
  return { lufs, vol };
}
