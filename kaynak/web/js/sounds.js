// SarıAiEdit — müzik ve ses efekti kütüphanesi.
// Buradaki seslerin hepsi program tarafından anında sentezlenir; hiçbir hazır ses dosyası kullanılmaz,
// bu yüzden başkasına ait bir kayıt içermez.
import { playTransitionSound } from './fx.js';

const SR = 44100;
const mtof = (n) => 440 * Math.pow(2, (n - 69) / 12);

// ---------- Ortak yapı taşları ----------
function noiseBuffer(a, sec = 1, seed = 7) {
  const len = Math.floor(a.sampleRate * sec);
  const b = a.createBuffer(1, len, a.sampleRate);
  const d = b.getChannelData(0);
  let s = seed;
  for (let i = 0; i < len; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; d[i] = s / 0x3fffffff - 1; }
  return b;
}
function env(param, t, peak, a, d, sustain = 0, rel = 0, hold = 0) {
  param.setValueAtTime(0.0001, t);
  param.linearRampToValueAtTime(peak, t + a);
  if (sustain > 0) {
    param.exponentialRampToValueAtTime(Math.max(0.0001, peak * sustain), t + a + d);
    param.setValueAtTime(Math.max(0.0001, peak * sustain), t + a + d + hold);
    param.exponentialRampToValueAtTime(0.0001, t + a + d + hold + rel);
  } else {
    param.exponentialRampToValueAtTime(0.0001, t + a + d);
  }
}
function reverb(a, sec = 2.2, decay = 3) {
  const len = Math.floor(a.sampleRate * sec);
  const b = a.createBuffer(2, len, a.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    let s = 99 + ch * 17;
    for (let i = 0; i < len; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; d[i] = (s / 0x3fffffff - 1) * Math.pow(1 - i / len, decay); }
  }
  const c = a.createConvolver();
  c.buffer = b;
  return c;
}

class Kit {
  constructor(a, out) {
    this.a = a; this.out = out;
    this.noise = noiseBuffer(a, 2);
  }
  osc(type, f, t, dur, gain, dest = this.out, a = 0.005, sustain = 0, rel = 0.05) {
    const o = this.a.createOscillator(), g = this.a.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    g.gain.value = 0;
    env(g.gain, t, gain, a, sustain ? 0.08 : dur, sustain, rel, sustain ? Math.max(0, dur - a - 0.08) : 0);
    o.connect(g).connect(dest);
    o.start(t); o.stop(t + dur + rel + 0.1);
    return o;
  }
  noiseHit(t, dur, gain, type, freq, q = 1, dest = this.out, offset = 0) {
    const s = this.a.createBufferSource(), f = this.a.createBiquadFilter(), g = this.a.createGain();
    s.buffer = this.noise; f.type = type; f.frequency.value = freq; f.Q.value = q;
    g.gain.value = 0;
    env(g.gain, t, gain, 0.001, dur);
    s.connect(f).connect(g).connect(dest);
    s.start(t, offset % 1.5, dur + 0.05);
  }
  kick(t, gain = 0.9) {
    const o = this.a.createOscillator(), g = this.a.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    g.gain.value = 0; env(g.gain, t, gain, 0.002, 0.38);
    o.connect(g).connect(this.out); o.start(t); o.stop(t + 0.45);
  }
  snare(t, gain = 0.45) {
    this.noiseHit(t, 0.18, gain, 'highpass', 1500, 0.7, this.out, t * 3.1);
    this.osc('triangle', 190, t, 0.1, gain * 0.6);
  }
  clap(t, gain = 0.4) {
    for (let i = 0; i < 3; i++) this.noiseHit(t + i * 0.011, i === 2 ? 0.16 : 0.03, gain, 'bandpass', 1300, 1.2, this.out, t + i);
  }
  hat(t, open = false, gain = 0.16) { this.noiseHit(t, open ? 0.22 : 0.035, gain, 'highpass', 7500, 0.8, this.out, t * 7.7); }
  bass(t, n, dur, gain = 0.32, cutoff = 700) {
    const o = this.a.createOscillator(), f = this.a.createBiquadFilter(), g = this.a.createGain();
    o.type = 'sawtooth'; o.frequency.value = mtof(n);
    f.type = 'lowpass'; f.Q.value = 4; f.frequency.setValueAtTime(cutoff * 2, t); f.frequency.exponentialRampToValueAtTime(cutoff * 0.6, t + dur);
    g.gain.value = 0; env(g.gain, t, gain, 0.008, 0.1, 0.7, 0.06, Math.max(0, dur - 0.12));
    o.connect(f).connect(g).connect(this.out); o.start(t); o.stop(t + dur + 0.2);
  }
  pad(t, notes, dur, gain = 0.06, cutoff = 1400, dest = this.out) {
    const f = this.a.createBiquadFilter(), g = this.a.createGain();
    f.type = 'lowpass'; f.frequency.value = cutoff; f.Q.value = 0.5;
    g.gain.value = 0;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + Math.min(0.8, dur * 0.4));
    g.gain.setValueAtTime(gain, t + dur * 0.8);
    g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.6);
    f.connect(g).connect(dest);
    for (const n of notes) for (const det of [-7, 7]) {
      const o = this.a.createOscillator();
      o.type = 'sawtooth'; o.frequency.value = mtof(n); o.detune.value = det;
      o.connect(f); o.start(t); o.stop(t + dur + 0.7);
    }
  }
  pluck(t, n, dur, gain = 0.12, dest = this.out) {
    const o = this.a.createOscillator(), f = this.a.createBiquadFilter(), g = this.a.createGain();
    o.type = 'square'; o.frequency.value = mtof(n);
    f.type = 'lowpass'; f.Q.value = 2; f.frequency.setValueAtTime(4000, t); f.frequency.exponentialRampToValueAtTime(500, t + Math.min(0.4, dur));
    g.gain.value = 0; env(g.gain, t, gain, 0.003, Math.min(0.5, dur + 0.15));
    o.connect(f).connect(g).connect(dest); o.start(t); o.stop(t + dur + 0.3);
  }
  keys(t, notes, dur, gain = 0.09, dest = this.out) { // yumuşak elektrik piyano
    for (const n of notes) {
      const g = this.a.createGain(); g.gain.value = 0;
      env(g.gain, t, gain, 0.01, 0.3, 0.45, 0.4, Math.max(0, dur - 0.3));
      const trem = this.a.createOscillator(), tg = this.a.createGain();
      trem.frequency.value = 4.5; tg.gain.value = gain * 0.25;
      trem.connect(tg).connect(g.gain);
      for (const [mul, lv] of [[1, 1], [2, 0.18], [3, 0.06]]) {
        const o = this.a.createOscillator(), og = this.a.createGain();
        o.type = 'sine'; o.frequency.value = mtof(n) * mul; og.gain.value = lv;
        o.connect(og).connect(g);
        o.start(t); o.stop(t + dur + 0.6);
      }
      g.connect(dest);
      trem.start(t); trem.stop(t + dur + 0.6);
    }
  }
  piano(t, n, dur, gain = 0.12, dest = this.out) {
    const g = this.a.createGain(); g.gain.value = 0;
    env(g.gain, t, gain, 0.004, Math.max(0.6, dur * 1.6));
    for (const [mul, lv] of [[1, 1], [2, 0.35], [3, 0.14], [4, 0.06]]) {
      const o = this.a.createOscillator(), og = this.a.createGain();
      o.type = mul === 1 ? 'triangle' : 'sine'; o.frequency.value = mtof(n) * mul * (1 + mul * 0.0004); og.gain.value = lv;
      o.connect(og).connect(g);
      o.start(t); o.stop(t + Math.max(0.6, dur * 1.6) + 0.1);
    }
    g.connect(dest);
  }
  boom(t, gain = 0.8) {
    const o = this.a.createOscillator(), g = this.a.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(30, t + 1.4);
    g.gain.value = 0; env(g.gain, t, gain, 0.005, 1.6);
    o.connect(g).connect(this.out); o.start(t); o.stop(t + 1.8);
    this.noiseHit(t, 1.2, gain * 0.5, 'lowpass', 400, 0.7, this.out, 0.3);
  }
}

// ---------- Ses efektleri ----------
export const SFX = [
  { id: 'whoosh', name: 'Vuuş', dur: 1.0, make: (a, k) => playTransitionSound(a, k.out, 'whoosh', 0.9, 0, 1.2) },
  { id: 'swish', name: 'Hızlı süpürme', dur: 0.8, make: (a, k) => playTransitionSound(a, k.out, 'swish', 0.6, 0, 1.2) },
  { id: 'riser', name: 'Yükselen', dur: 1.8, make: (a, k) => playTransitionSound(a, k.out, 'rise', 1.5, 0, 1.2) },
  { id: 'drop', name: 'Düşen', dur: 1.5, make: (a, k) => playTransitionSound(a, k.out, 'fall', 1.2, 0, 1.2) },
  { id: 'pop', name: 'Pıt', dur: 0.4, make: (a, k) => {
    const o = a.createOscillator(), g = a.createGain();
    o.frequency.setValueAtTime(900, 0); o.frequency.exponentialRampToValueAtTime(180, 0.09);
    g.gain.value = 0; env(g.gain, 0, 0.7, 0.002, 0.14);
    o.connect(g).connect(k.out); o.start(0); o.stop(0.3);
  } },
  { id: 'click', name: 'Tık', dur: 0.2, make: (a, k) => { k.noiseHit(0, 0.012, 0.9, 'highpass', 2500, 0.8); k.osc('square', 1800, 0, 0.012, 0.15); } },
  { id: 'ding', name: 'Zil', dur: 2.0, make: (a, k) => { k.osc('sine', 1318.5, 0, 1.6, 0.4); k.osc('sine', 2637, 0, 0.8, 0.12); k.osc('sine', 3951, 0, 0.4, 0.05); } },
  { id: 'bell', name: 'Bildirim zili', dur: 2.6, make: (a, k) => {
    for (const [mul, lv, d] of [[1, 0.35, 2.2], [2.76, 0.18, 1.4], [5.4, 0.08, 0.7], [8.93, 0.04, 0.4]]) k.osc('sine', 784 * mul, 0, d, lv);
    for (const [mul, lv, d] of [[1, 0.25, 1.8], [2.76, 0.12, 1.1]]) k.osc('sine', 988 * mul, 0.18, d, lv);
  } },
  { id: 'success', name: 'Başarı', dur: 1.4, make: (a, k) => { [72, 76, 79, 84].forEach((n, i) => { k.osc('triangle', mtof(n), i * 0.09, 0.5 + i * 0.15, 0.25); k.osc('sine', mtof(n + 12), i * 0.09, 0.3, 0.06); }); } },
  { id: 'error', name: 'Hata', dur: 0.7, make: (a, k) => { k.osc('square', 155, 0, 0.16, 0.18); k.osc('square', 117, 0.2, 0.3, 0.18); } },
  { id: 'coin', name: 'Jeton', dur: 0.8, make: (a, k) => { k.osc('square', 1046.5, 0, 0.07, 0.14); k.osc('square', 1568, 0.07, 0.5, 0.14); } },
  { id: 'notify', name: 'Mesaj', dur: 0.9, make: (a, k) => { k.osc('sine', 880, 0, 0.18, 0.35); k.osc('sine', 1174.7, 0.14, 0.5, 0.35); } },
  { id: 'impact', name: 'Darbe', dur: 2.0, make: (a, k) => k.boom(0, 0.9) },
  { id: 'shutter', name: 'Fotoğraf çekimi', dur: 0.5, make: (a, k) => { k.noiseHit(0, 0.03, 0.8, 'bandpass', 3000, 1.5); k.noiseHit(0.09, 0.06, 0.6, 'bandpass', 1800, 1.2, k.out, 0.5); } },
  { id: 'typing', name: 'Daktilo', dur: 2.2, make: (a, k) => {
    let t = 0, s = 3;
    while (t < 1.9) { k.noiseHit(t, 0.02, 0.6, 'bandpass', 2600, 2, k.out, t); k.osc('square', 300, t, 0.01, 0.08); s = (s * 9301 + 49297) % 233280; t += 0.07 + (s / 233280) * 0.12; }
  } },
  { id: 'heart', name: 'Kalp atışı', dur: 2.6, make: (a, k) => { for (let i = 0; i < 3; i++) { const t = i * 0.85; k.osc('sine', 60, t, 0.14, 0.9); k.osc('sine', 55, t + 0.22, 0.16, 0.7); } } },
  { id: 'applause', name: 'Alkış', dur: 3.6, make: (a, k) => {
    let s = 11;
    for (let i = 0; i < 420; i++) {
      s = (s * 9301 + 49297) % 233280; const r = s / 233280;
      const t = r * 3.2;
      const lv = 0.35 * Math.min(1, t / 0.4) * Math.min(1, (3.4 - t) / 1.0);
      s = (s * 9301 + 49297) % 233280;
      k.noiseHit(t, 0.012 + (s / 233280) * 0.015, Math.max(0.02, lv), 'bandpass', 900 + (s / 233280) * 1800, 1.4, k.out, i * 0.013);
    }
  } },
  { id: 'drumroll', name: 'Trampet', dur: 3.2, make: (a, k) => {
    for (let t = 0; t < 2.2; t += 0.045) k.noiseHit(t, 0.05, 0.08 + 0.3 * (t / 2.2), 'highpass', 1800, 0.7, k.out, t * 5);
    k.boom(2.25, 0.6); k.noiseHit(2.25, 0.9, 0.35, 'highpass', 5000, 0.5, k.out, 0.7);
  } },
  { id: 'sparkle', name: 'Parıltı', dur: 1.5, make: (a, k) => { [88, 91, 95, 100, 96, 103].forEach((n, i) => k.osc('sine', mtof(n), i * 0.06, 0.6, 0.09)); } },
  { id: 'glitch', name: 'Parazit', dur: 0.8, make: (a, k) => playTransitionSound(a, k.out, 'static', 0.6, 0, 1.2) },
];

// ---------- Müzik ----------
// Her parça: tempo, akor dizisi (MIDI notaları), her ölçüde çalınacak düzen.
const PROG = {
  pop: [[60, 64, 67], [55, 59, 62], [57, 60, 64], [53, 57, 60]],      // C G Am F
  lofi: [[55, 58, 62, 65], [60, 64, 67, 70], [53, 57, 60, 64], [50, 53, 57, 60]], // Gm7 C7 Fmaj7 Dm7
  cine: [[57, 60, 64], [53, 57, 60], [60, 64, 67], [55, 59, 62]],     // Am F C G
  edm: [[57, 60, 64], [53, 57, 60], [55, 59, 62], [52, 55, 59]],      // Am F G Em
  calm: [[60, 64, 67], [59, 62, 67], [57, 60, 64], [53, 57, 60]],     // C G/B Am F
};
export const MUSIC = [
  { id: 'happy', name: 'Neşeli', mood: 'Canlı, vlog ve tanıtım', bpm: 118, prog: 'pop', bars: 24 },
  { id: 'lofi', name: 'Lo-fi', mood: 'Rahat, ders ve sohbet', bpm: 80, prog: 'lofi', bars: 16 },
  { id: 'cinematic', name: 'Sinematik', mood: 'Gerilimli, belgesel ve fragman', bpm: 72, prog: 'cine', bars: 16 },
  { id: 'electro', name: 'Elektronik', mood: 'Enerjik, oyun ve spor', bpm: 124, prog: 'edm', bars: 24 },
  { id: 'calm', name: 'Sakin piyano', mood: 'Duygusal, anlatım', bpm: 72, prog: 'calm', bars: 16 },
];
MUSIC.forEach((m) => { m.dur = (m.bars * 4 * 60) / m.bpm + 2; });

function composeMusic(a, k, m, wet) {
  const beat = 60 / m.bpm, bar = beat * 4;
  const prog = PROG[m.prog];
  const total = m.bars;
  for (let b = 0; b < total; b++) {
    const t0 = b * bar;
    const ch = prog[b % prog.length];
    const root = ch[0] - 12;
    const sec = Math.floor(b / 4); // 4 ölçülük bölümler
    const intro = b < 4, outro = b >= total - 2;
    switch (m.id) {
      case 'happy': {
        k.pad(t0, ch, bar, 0.035, 2200, wet);
        for (let i = 0; i < 4; i++) { if (!intro || i % 2 === 0) k.kick(t0 + i * beat, 0.8); }
        if (!intro) { k.clap(t0 + beat, 0.3); k.clap(t0 + 3 * beat, 0.3); }
        for (let i = 0; i < 8; i++) k.hat(t0 + i * beat / 2 + beat / 4 * 0, i % 2 === 1, 0.1);
        for (let i = 0; i < 8; i++) k.bass(t0 + i * beat / 2, root + (i === 7 ? 7 : 0), beat / 2 * 0.9, 0.22, 600);
        if (!intro && !outro) {
          const arp = [ch[0] + 12, ch[1] + 12, ch[2] + 12, ch[1] + 12];
          for (let i = 0; i < 16; i++) k.pluck(t0 + i * beat / 4, arp[i % 4], beat / 4, 0.05, wet);
        }
        break;
      }
      case 'lofi': {
        const sw = beat / 2 * 0.62; // sallantılı ritim
        k.keys(t0, ch.map((n) => n), bar * 0.95, 0.05, wet);
        k.kick(t0, 0.6); k.kick(t0 + beat * 2.5, 0.5);
        k.snare(t0 + beat, 0.22); k.snare(t0 + beat * 3, 0.22);
        for (let i = 0; i < 4; i++) { k.hat(t0 + i * beat, false, 0.06); k.hat(t0 + i * beat + sw, false, 0.04); }
        k.bass(t0, root, beat * 1.8, 0.2, 380); k.bass(t0 + beat * 2.5, root + (b % 2 ? 7 : 5), beat * 1.2, 0.18, 380);
        if (!intro && b % 2 === 0) [ch[3] + 12, ch[2] + 12, ch[1] + 12].forEach((n, i) => k.piano(t0 + beat * (1.5 + i * 0.5), n, beat * 0.8, 0.04, wet));
        break;
      }
      case 'cinematic': {
        k.pad(t0, [ch[0] - 12, ...ch], bar, 0.04 + 0.01 * Math.min(3, sec), 900 + sec * 500, wet);
        k.bass(t0, root - 12, bar * 0.95, 0.16, 220);
        if (b % 4 === 0) k.boom(t0, 0.55 + 0.1 * Math.min(2, sec));
        if (sec >= 1) for (let i = 0; i < 8; i++) k.pluck(t0 + i * beat / 2, ch[i % 3] + 12, beat / 2, 0.035 + 0.01 * sec, wet);
        if (sec >= 2) for (let i = 0; i < 4; i++) { k.kick(t0 + i * beat, 0.5); if (i % 2) k.snare(t0 + i * beat, 0.18); }
        break;
      }
      case 'electro': {
        k.pad(t0, ch, bar, 0.03, 1800, wet);
        for (let i = 0; i < 4; i++) k.kick(t0 + i * beat, intro ? 0.6 : 0.95);
        if (!intro) { k.clap(t0 + beat, 0.32); k.clap(t0 + 3 * beat, 0.32); }
        for (let i = 0; i < 4; i++) k.hat(t0 + i * beat + beat / 2, true, 0.09);
        for (let i = 0; i < 4; i++) k.bass(t0 + i * beat + beat / 2, root, beat / 2 * 0.85, 0.28, 900);
        if (!intro && !outro) for (let i = 0; i < 16; i++) if ([0, 3, 6, 8, 11, 14].includes(i)) k.pluck(t0 + i * beat / 4, ch[i % 3] + 24, beat / 4, 0.045, wet);
        break;
      }
      default: { // calm
        k.pad(t0, ch, bar, 0.018, 900, wet);
        const pat = [ch[0], ch[1] + 12, ch[2], ch[1] + 12, ch[0] + 12, ch[2], ch[1] + 12, ch[2]];
        pat.forEach((n, i) => k.piano(t0 + i * beat / 2, n, beat, 0.07, wet));
        k.piano(t0, root, bar, 0.08, wet);
        if (!intro && b % 2 === 1) k.piano(t0 + beat * 2, ch[2] + 24, beat * 2, 0.05, wet);
      }
    }
  }
}

// ---------- Oluşturma ----------
const cache = new Map();
export function soundInfo(id) { return SFX.find((s) => s.id === id) || MUSIC.find((m) => m.id === id); }

export async function renderSound(id) {
  if (cache.has(id)) return cache.get(id);
  const job = (async () => {
    const info = soundInfo(id);
    if (!info) throw new Error('Ses bulunamadı.');
    const isMusic = MUSIC.includes(info);
    const len = Math.ceil(info.dur * SR);
    const a = new OfflineAudioContext(2, len, SR);
    const master = a.createGain();
    master.gain.value = isMusic ? 0.8 : 1;
    const comp = a.createDynamicsCompressor();
    comp.threshold.value = -10; comp.ratio.value = 4; comp.attack.value = 0.005; comp.release.value = 0.2;
    master.connect(comp).connect(a.destination);
    const k = new Kit(a, master);
    if (isMusic) {
      const rv = reverb(a, 2.4, 3), wetG = a.createGain(), wet = a.createGain();
      wetG.gain.value = 0.28;
      wet.connect(master); wet.connect(rv); rv.connect(wetG).connect(master);
      composeMusic(a, k, info, wet);
      // Sonda yumuşakça kıs
      master.gain.setValueAtTime(0.8, Math.max(0, info.dur - 3.5));
      master.gain.linearRampToValueAtTime(0.0001, info.dur - 0.2);
    } else {
      info.make(a, k);
    }
    const buf = await a.startRendering();
    // Seviyeyi eşitle: hepsi benzer yükseklikte duyulsun
    let pk = 0;
    for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) { const v = Math.abs(d[i]); if (v > pk) pk = v; } }
    const target = isMusic ? 0.85 : 0.7;
    if (pk > 0.001) {
      const gain = target / pk;
      for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] *= gain; }
    }
    return new File([wav(buf)], `${info.name}.wav`, { type: 'audio/wav' });
  })();
  cache.set(id, job);
  job.catch(() => cache.delete(id));
  return job;
}

// 16 bit PCM WAV
function wav(buf) {
  const ch = buf.numberOfChannels, n = buf.length;
  const out = new DataView(new ArrayBuffer(44 + n * ch * 2));
  const str = (o, s) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); out.setUint32(4, 36 + n * ch * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, ch, true);
  out.setUint32(24, buf.sampleRate, true); out.setUint32(28, buf.sampleRate * ch * 2, true);
  out.setUint16(32, ch * 2, true); out.setUint16(34, 16, true); str(36, 'data'); out.setUint32(40, n * ch * 2, true);
  const data = [];
  for (let c = 0; c < ch; c++) data.push(buf.getChannelData(c));
  let o = 44;
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) {
    const v = Math.max(-1, Math.min(1, data[c][i]));
    out.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true); o += 2;
  }
  return out.buffer;
}
