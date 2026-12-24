// SarıAiEdit — müziğin ritmini bulma (internetsiz, tarayıcının ses çözücüsüyle).
// Sonuç kaynak dosyadaki saniyelerle döner: { bpm, beats: [...], strong: [...] }
import { pcm16k } from './ai.js';

const cache = new Map();

export async function detectBeats(m) {
  if (cache.has(m.id)) return cache.get(m.id);
  const x = await pcm16k(m);
  const sr = 16000, hop = 256, win = 1024;
  const n = Math.max(0, Math.floor((x.length - win) / hop));
  // Basit bas ağırlıklı enerji: alçak geçiren süzgeç + kare toplam
  const env = new Float32Array(n);
  let lp = 0;
  const lpx = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) { lp += 0.12 * (x[i] - lp); lpx[i] = lp; }
  for (let f = 0; f < n; f++) {
    let e = 0, eb = 0;
    const o = f * hop;
    for (let i = 0; i < win; i += 2) { const v = x[o + i], b = lpx[o + i]; e += v * v; eb += b * b; }
    env[f] = Math.log1p(1000 * (e + 3 * eb) / win);
  }
  // Başlangıç gücü (artışlar)
  const flux = new Float32Array(n);
  for (let f = 1; f < n; f++) flux[f] = Math.max(0, env[f] - env[f - 1]);
  // Uyarlanır eşik
  const fps = sr / hop, W = Math.round(fps * 0.5);
  const onsets = [];
  let last = -1e9;
  for (let f = 1; f < n - 1; f++) {
    let s = 0, c = 0;
    for (let k = Math.max(0, f - W); k < Math.min(n, f + W); k++) { s += flux[k]; c++; }
    const thr = (s / c) * 1.6 + 0.02;
    if (flux[f] > thr && flux[f] >= flux[f - 1] && flux[f] >= flux[f + 1] && f - last > fps * 0.12) { onsets.push(f); last = f; }
  }
  // Tempo: başlangıç gücünün özilişkisi (60–180 BPM)
  let bestLag = 0, bestV = -1;
  const lagMin = Math.round(fps * 60 / 180), lagMax = Math.round(fps * 60 / 60);
  for (let L = lagMin; L <= lagMax; L++) {
    let v = 0;
    for (let f = 0; f + L < n; f++) v += flux[f] * flux[f + L];
    v /= (n - L) || 1;
    const bpm = 60 * fps / L;
    v *= Math.exp(-0.5 * Math.pow(Math.log2(bpm / 115), 2) / 0.6); // 100–130 civarını biraz yeğle
    if (v > bestV) { bestV = v; bestLag = L; }
  }
  const dur = x.length / sr;
  let beats = [], bpm = 0;
  if (bestLag && onsets.length > 3) {
    bpm = Math.round(60 * fps / bestLag * 10) / 10;
    const period = bestLag;
    // Faz: ızgaranın başlangıç güçleriyle en çok çakıştığı kayma
    let bestPh = 0, bestS = -1;
    for (let ph = 0; ph < period; ph++) {
      let s = 0;
      for (let f = ph; f < n; f += period) s += flux[f] + (flux[f - 1] || 0) * 0.5 + (flux[f + 1] || 0) * 0.5;
      if (s > bestS) { bestS = s; bestPh = ph; }
    }
    // Vuruşları takip et: bir sonrakini bir periyot ileride ara, yakındaki gerçek vuruşa yapış
    const mean = flux.reduce((s, v) => s + v, 0) / (n || 1);
    const frames = [];
    for (let f = bestPh; f < n;) {
      let bf = f, bv = flux[f];
      for (let k = Math.max(0, f - 3); k <= Math.min(n - 1, f + 3); k++) if (flux[k] > bv) { bv = flux[k]; bf = k; }
      if (bv < mean) bf = f; // sessiz yerde ızgarayı koru
      frames.push(bf);
      f = bf + period;
    }
    // Ortalama aralıkla tempoyu inceltir
    if (frames.length > 4) {
      const d = frames.slice(1).map((f, i) => f - frames[i]).sort((x, y) => x - y);
      const med = d[Math.floor(d.length / 2)];
      const near = d.filter((x) => Math.abs(x - med) <= 2);
      const avg = near.reduce((s, v) => s + v, 0) / near.length;
      bpm = Math.round(60 * fps / avg * 10) / 10;
    }
    const off = win / 2 / sr; // pencerenin ortası
    beats = frames.map((f) => Math.round((f * hop / sr + off) * 1000) / 1000);
  } else {
    beats = onsets.map((f) => Math.round((f * hop + win / 2) / sr * 1000) / 1000);
  }
  beats = beats.filter((t) => t > 0.05 && t < dur - 0.05);
  // Güçlü vuruşlar: her dördüncü (ölçü başı), en güçlü fazla
  let bestK = 0, bestKs = -1;
  for (let k = 0; k < 4; k++) {
    let s = 0;
    for (let i = k; i < beats.length; i += 4) s += flux[Math.round((beats[i] - win / 2 / sr) * fps)] || 0;
    if (s > bestKs) { bestKs = s; bestK = k; }
  }
  const strong = beats.filter((_, i) => i % 4 === bestK);
  const r = { bpm, beats, strong };
  cache.set(m.id, r);
  return r;
}
