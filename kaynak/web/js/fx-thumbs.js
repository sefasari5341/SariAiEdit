// Efekt kutucukları için her efekte uygun küçük sahneler ve ne yaptığını anlatan durağan önizleme.
import { applyEffect } from './effects.js';

const W = 192, H = 108;
const lin = (g, y0, y1, stops) => { const gr = g.createLinearGradient(0, y0, 0, y1); stops.forEach(([o, c]) => gr.addColorStop(o, c)); return gr; };
const rnd = (s) => () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
const person = (g, x, y, s, col) => { // baş + omuz silüeti, (x,y) baş merkezi
  g.fillStyle = col; g.beginPath(); g.arc(x, y, 9 * s, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.moveTo(x - 20 * s, y + 40 * s); g.quadraticCurveTo(x - 20 * s, y + 12 * s, x, y + 12 * s); g.quadraticCurveTo(x + 20 * s, y + 12 * s, x + 20 * s, y + 40 * s); g.closePath(); g.fill();
};

const SCENES = {
  road(g) {
    g.fillStyle = lin(g, 0, 60, [[0, '#6cb8ff'], [1, '#cfe9ff']]); g.fillRect(0, 0, W, 60);
    g.fillStyle = '#7fae5a'; g.fillRect(0, 52, W, 12);
    g.fillStyle = '#3b3f47'; g.beginPath(); g.moveTo(70, 56); g.lineTo(122, 56); g.lineTo(W, H); g.lineTo(0, H); g.closePath(); g.fill();
    g.fillStyle = '#f5d14b'; for (let i = 0; i < 4; i++) { const y = 60 + i * 12, w = 2 + i * 1.6; g.fillRect(96 - w / 2, y, w, 6 + i * 2); }
    // araba
    g.fillStyle = '#e8364f'; g.beginPath(); g.roundRect(70, 70, 52, 20, 5); g.fill();
    g.beginPath(); g.roundRect(80, 60, 32, 14, 5); g.fill();
    g.fillStyle = '#bfe3ff'; g.fillRect(84, 63, 11, 8); g.fillRect(98, 63, 11, 8);
    g.fillStyle = '#16181d'; g.beginPath(); g.arc(81, 91, 6, 0, 7); g.arc(111, 91, 6, 0, 7); g.fill();
    g.fillStyle = '#ffe9a6'; g.fillRect(70, 76, 5, 4); g.fillRect(117, 76, 5, 4);
  },
  lake(g) {
    g.fillStyle = lin(g, 0, 62, [[0, '#2a2f6e'], [0.55, '#e0607e'], [1, '#ffb36b']]); g.fillRect(0, 0, W, 62);
    g.fillStyle = '#ffe08a'; g.beginPath(); g.arc(96, 58, 15, Math.PI, 0); g.fill();
    g.fillStyle = '#22264d'; g.beginPath(); g.moveTo(0, 62); g.lineTo(38, 36); g.lineTo(70, 62); g.moveTo(120, 62); g.lineTo(158, 32); g.lineTo(W, 62); g.closePath(); g.fill();
    g.fillStyle = lin(g, 62, H, [[0, '#d0607a'], [1, '#232755']]); g.fillRect(0, 62, W, H - 62);
    g.fillStyle = 'rgba(255,224,138,.75)'; for (let i = 0; i < 6; i++) g.fillRect(96 - 14 + i * 2, 64 + i * 7, 28 - i * 4, 2);
  },
  city(g) {
    g.fillStyle = lin(g, 0, H, [[0, '#0b0d26'], [1, '#3a1450']]); g.fillRect(0, 0, W, H);
    const r = rnd(5);
    let x = 0;
    while (x < W) {
      const w = 14 + r() * 20, h = 30 + r() * 55;
      g.fillStyle = '#151833'; g.fillRect(x, H - h, w, h);
      for (let yy = H - h + 5; yy < H - 4; yy += 7) for (let xx = x + 3; xx < x + w - 4; xx += 6) if (r() < 0.55) { g.fillStyle = r() < 0.5 ? '#ffd166' : '#5ee7ff'; g.fillRect(xx, yy, 3, 3); }
      x += w + 2;
    }
    g.fillStyle = '#ff3fa4'; g.font = 'bold 16px sans-serif'; g.fillText('NEON', 120, 34);
    g.fillStyle = '#e8e8ff'; g.beginPath(); g.arc(30, 20, 7, 0, 7); g.fill();
  },
  portrait(g) {
    g.fillStyle = lin(g, 0, H, [[0, '#ffd6a5'], [1, '#ff8fab']]); g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(255,255,255,.35)'; g.beginPath(); g.arc(150, 26, 30, 0, 7); g.fill();
    person(g, 96, 46, 1.35, '#3d2c5e');
    g.fillStyle = '#2b1d45'; g.beginPath(); g.arc(96, 42, 13, Math.PI, 0); g.fill(); // saç
  },
  forest(g) {
    g.fillStyle = '#0d1a12'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#1c3324';
    for (let i = 0; i < 9; i++) { const x = i * 24 + 6, h = 50 + (i % 3) * 14; g.beginPath(); g.moveTo(x, H - 10 - h); g.lineTo(x - 13, H - 10); g.lineTo(x + 13, H - 10); g.closePath(); g.fill(); }
    g.fillStyle = '#132518'; g.fillRect(0, H - 12, W, 12);
    // geyik
    g.fillStyle = '#2c4a33'; g.beginPath(); g.ellipse(100, 80, 16, 8, 0, 0, 7); g.fill(); g.fillRect(88, 82, 3, 14); g.fillRect(110, 82, 3, 14); g.fillRect(112, 64, 5, 14);
    g.beginPath(); g.arc(117, 62, 5, 0, 7); g.fill();
    g.fillStyle = '#e8ff7a'; g.beginPath(); g.arc(119, 61, 1.4, 0, 7); g.fill();
  },
  winter(g) {
    g.fillStyle = lin(g, 0, H, [[0, '#2c3e66'], [1, '#6d89b8']]); g.fillRect(0, 0, W, H);
    g.fillStyle = '#eef4ff'; g.beginPath(); g.moveTo(0, 80); g.quadraticCurveTo(96, 62, W, 84); g.lineTo(W, H); g.lineTo(0, H); g.fill();
    g.fillStyle = '#8b4b3b'; g.fillRect(118, 60, 34, 24);
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(112, 62); g.lineTo(135, 44); g.lineTo(158, 62); g.closePath(); g.fill();
    g.fillStyle = '#ffd166'; g.fillRect(126, 66, 8, 8); g.fillRect(140, 66, 8, 8);
    g.fillStyle = '#1f5c3d'; for (const x of [30, 58]) { g.beginPath(); g.moveTo(x, 40); g.lineTo(x - 12, 76); g.lineTo(x + 12, 76); g.fill(); }
  },
  street(g) {
    g.fillStyle = lin(g, 0, H, [[0, '#4a5566'], [1, '#2b313b']]); g.fillRect(0, 0, W, H);
    g.fillStyle = '#39414e'; g.fillRect(0, 30, 50, 60); g.fillRect(140, 20, 52, 70);
    g.fillStyle = '#8a96a8'; for (let y = 38; y < 84; y += 12) { g.fillRect(8, y, 8, 6); g.fillRect(26, y, 8, 6); g.fillRect(150, y - 6, 8, 6); g.fillRect(170, y - 6, 8, 6); }
    g.fillStyle = '#20252d'; g.fillRect(0, 90, W, 18);
    person(g, 96, 62, 0.9, '#151a22');
    g.fillStyle = '#ffcc33'; g.beginPath(); g.arc(96, 56, 20, Math.PI, 0); g.fill(); g.fillRect(95, 56, 2, 12);
  },
  party(g) {
    g.fillStyle = lin(g, 0, H, [[0, '#14062b'], [1, '#2d0b3d']]); g.fillRect(0, 0, W, H);
    for (const [x, c] of [[30, 'rgba(255,61,164,.28)'], [96, 'rgba(94,231,255,.25)'], [162, 'rgba(255,209,102,.28)']]) { g.fillStyle = c; g.beginPath(); g.moveTo(x, 0); g.lineTo(x - 32, H); g.lineTo(x + 32, H); g.fill(); }
    for (let i = 0; i < 9; i++) person(g, 12 + i * 21, 86 + (i % 2) * 4, 0.6, '#07020f');
  },
  couple(g) {
    g.fillStyle = lin(g, 0, H, [[0, '#ffb3c6'], [1, '#ff6b8f']]); g.fillRect(0, 0, W, H);
    person(g, 78, 50, 1.1, '#5a1f3a'); person(g, 114, 52, 1.05, '#7a2950');
  },
};
const sceneCache = {};
function scene(name) {
  if (sceneCache[name]) return sceneCache[name];
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  SCENES[name](cv.getContext('2d'));
  return (sceneCache[name] = cv);
}

// her efekt: hangi sahne, durağan resimde hangi an ve şiddet, üstüne ne ipucu çizilecek
const CFG = {
  shake: { s: 'road', t: 0.41, amt: 1, hint: 'shake' },
  zoomPulse: { s: 'road', t: 0.02, amt: 1, hint: 'zoom' },
  zoomBlur: { s: 'road', t: 0.5, amt: 1, rep: 3, hint: 'speed' },
  wave: { s: 'lake', t: 0.3, amt: 1, hint: 'wave' },
  glitch: { s: 'city', t: 0.37, amt: 1, rep: 3 },
  rgbSplit: { s: 'portrait', t: 0.4, amt: 1, rep: 3 },
  vhs: { s: 'lake', t: 0.6, amt: 1, rep: 2, hint: 'vhs' },
  pixelate: { s: 'portrait', t: 0.6, amt: 0.75 },
  grain: { s: 'lake', t: 0.6, amt: 1 },
  oldFilm: { s: 'portrait', t: 0.45, amt: 1 },
  lightLeak: { s: 'lake', t: 0.8, amt: 1 },
  flash: { s: 'portrait', t: 0.08, amt: 0.75, hint: 'flash' },
  strobe: { s: 'city', t: 0, amt: 1, hint: 'strobe' },
  bloom: { s: 'city', t: 0.6, amt: 1, rep: 3 },
  dream: { s: 'lake', t: 0.6, amt: 1 },
  letterbox: { s: 'lake', t: 0.6, amt: 1 },
  vignette: { s: 'portrait', t: 0.6, amt: 1 },
  negative: { s: 'portrait', t: 0.6, amt: 1 },
  nightVision: { s: 'forest', t: 0.6, amt: 1 },
  mirror: { s: 'couple', t: 0.6, amt: 1, hint: 'mirror' },
  split4: { s: 'portrait', t: 0.6, amt: 1 },
  split3: { s: 'portrait', t: 0.6, amt: 1 },
  snow: { s: 'winter', t: 1.3, amt: 1 },
  rain: { s: 'street', t: 1.3, amt: 1 },
  confetti: { s: 'party', t: 1.2, amt: 1 },
  hearts: { s: 'couple', t: 1.4, amt: 1 },
  sparkle: { s: 'party', t: 1.1, amt: 1 },
  bokeh: { s: 'party', t: 1.0, amt: 1 },
};
export const thumbScene = (id) => (CFG[id] || { s: 'portrait' }).s;

function hint(g, kind) {
  g.save();
  g.strokeStyle = 'rgba(255,255,255,.95)'; g.lineWidth = 2.2; g.lineCap = 'round';
  if (kind === 'shake') { // titreşim çizgileri
    for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) { const x = 96 + sx * (40 + i * 6), y = 62 + (i - 1) * 9; g.beginPath(); g.moveTo(x, y - 5); g.lineTo(x + sx * 3, y); g.lineTo(x, y + 5); g.stroke(); }
  } else if (kind === 'zoom') { // köşelerde dışa oklar
    for (const [x, y, dx, dy] of [[10, 10, -1, -1], [W - 10, 10, 1, -1], [10, H - 10, -1, 1], [W - 10, H - 10, 1, 1]]) {
      g.beginPath(); g.moveTo(x - dx * 10, y - dy * 10); g.lineTo(x, y); g.moveTo(x - dx * 7, y); g.lineTo(x, y); g.lineTo(x, y - dy * 7); g.stroke();
    }
  } else if (kind === 'flash') { // parıltı yıldızı
    g.translate(150, 28); g.fillStyle = '#fff';
    g.beginPath(); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, r = i % 2 ? 6 : 18; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.closePath(); g.fill();
  } else if (kind === 'speed') { // hız çizgileri
    g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = 1.6;
    for (let i = 0; i < 14; i++) { const a = i / 14 * Math.PI * 2, r1 = 48, r2 = 80; g.beginPath(); g.moveTo(96 + Math.cos(a) * r1, 54 + Math.sin(a) * r1 * 0.6); g.lineTo(96 + Math.cos(a) * r2, 54 + Math.sin(a) * r2 * 0.6); g.stroke(); }
  } else if (kind === 'vhs') { // tarama çizgileri ve kayıt yazısı
    g.fillStyle = 'rgba(0,0,0,.22)'; for (let y = 0; y < H; y += 3) g.fillRect(0, y, W, 1);
    g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(0, 70, W, 4);
    g.font = 'bold 11px monospace'; g.fillStyle = '#fff'; g.fillText('PLAY ▶', 8, 16); g.fillText('00:12', 150, 100);
    g.fillStyle = '#ff3b3b'; g.beginPath(); g.arc(160, 12, 3.5, 0, 7); g.fill();
  } else if (kind === 'mirror') { // ortada kesikli ayna çizgisi ve oklar
    g.setLineDash([5, 4]); g.beginPath(); g.moveTo(96, 6); g.lineTo(96, H - 6); g.stroke(); g.setLineDash([]);
    for (const d of [-1, 1]) { g.beginPath(); g.moveTo(96 + d * 8, 14); g.lineTo(96 + d * 24, 14); g.moveTo(96 + d * 19, 10); g.lineTo(96 + d * 24, 14); g.lineTo(96 + d * 19, 18); g.stroke(); }
  } else if (kind === 'strobe') { // yarısı karanlık: yanıp sönme
    g.fillStyle = 'rgba(0,0,0,.85)'; g.fillRect(W / 2, 0, W / 2, H);
    g.fillStyle = '#ffe14d'; g.beginPath(); g.moveTo(102, 30); g.lineTo(88, 58); g.lineTo(98, 58); g.lineTo(90, 82); g.lineTo(108, 50); g.lineTo(98, 50); g.lineTo(106, 30); g.closePath(); g.fill();
  }
  g.restore();
}

// cv: kutucuk tuvali, t: null => durağan tanıtım resmi; sayı => canlı önizleme zamanı
export function paintThumb(cv, id, t = null) {
  const g = cv.getContext('2d'), c = CFG[id] || { s: 'portrait', t: 0.6, amt: 0.85 };
  g.setTransform(cv.width / W, 0, 0, cv.height / H, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.filter = 'none';
  g.drawImage(scene(c.s), 0, 0);
  const still = t === null;
  if (still && c.hint === 'shake') { // hareket izi: hafif kaymış iki hayalet kopya
    g.globalAlpha = 0.35; g.drawImage(scene(c.s), -5, -2); g.drawImage(scene(c.s), 5, 2); g.globalAlpha = 1;
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
  if (still && c.hint === 'wave') { // dalga: belirgin kıvrımlarla yeniden çiz
    const S = scene(c.s);
    for (let i = 0; i < 36; i++) { const h = H / 36, off = Math.sin(i * 0.55) * 7; g.drawImage(S, 0, i * h, W, h + 1, off, i * h, W, h + 1); }
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
  for (let i = 0; i < (still ? c.rep || 1 : 1); i++) applyEffect(g, { id, amt: c.amt, speed: 1 }, still ? c.t + i * 0.07 : t, cv.width, cv.height);
  if (still && c.hint) { g.setTransform(cv.width / W, 0, 0, cv.height / H, 0, 0); hint(g, c.hint); g.setTransform(1, 0, 0, 1, 0, 0); }
}
