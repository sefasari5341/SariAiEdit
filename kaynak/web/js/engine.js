// SarıAiEdit — oynatma motoru: timeline'ı tuvale çizer, video/ses öğelerini zamana göre eşitler.
import { state, on, emit, media, track, clipEnd, duration, clamp, prevAdj, transDur, tailOf, clipKind, animated, rateAt, srcAt, BLUR_MEDIA } from './store.js';
import { drawText, textBox, loadFont, drawPen } from './text.js';
import { drawSticker, stickerBox, stickerSounds } from './stickers.js';
import { renderSound } from './sounds.js';
import { keyed } from './chroma.js';
import { bgRemoved } from './bgremove.js';
import { duckGain } from './audiomix.js';
import { fxActive, fxParams, filterString, drawOverlays, drawTransition, transById, playTransitionSound } from './fx.js';
import { graded, gradeActive } from './grade.js';
import { animState, animActive } from './anim.js';
import { applyEffect } from './effects.js';

let cvs, g, actx, master, speaker, exportDest;
const pool = new Map(); // clipId -> {el, mediaId, src, gain, sought}
let dirty = true, playFrom = 0, playWall = 0;

export const canvas = () => cvs;

// Kare kare dışa aktarma: çizim ayrı bir tuvale yapılır, canlı oynatma döngüsü durur.
// off.frames: klip kimliği -> { el: {videoWidth, videoHeight}, src, key } (o ana ait kaynak kare)
let off = null;
export const offline = () => !!off;
export function beginOffline(w, h) {
  if (off) throw new Error('Dışa aktarma zaten sürüyor.');
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  off = { cvs, g, frames: new Map() };
  cvs = c;
  g = c.getContext('2d', { alpha: false });
  return c;
}
export function endOffline() {
  if (!off) return;
  cvs = off.cvs; g = off.g; off = null;
  for (const L of layers) if (L) { L.width = 1; L.height = 1; } // 4K ara katmanların belleğini bırak
  dirty = true;
}
export function drawOffline(t, frames) {
  off.frames = frames;
  draw(t);
}
// Büyütmede yumuşak ve keskin ölçekleme (yalnızca dışa aktarmada, önizleme hızlı kalsın)
const smooth = (gg) => { gg.imageSmoothingEnabled = true; gg.imageSmoothingQuality = off ? 'high' : 'low'; };

export function init(canvasEl) {
  cvs = canvasEl;
  g = cvs.getContext('2d');
  resize();
  on('change', () => { gc(); dirty = true; });
  on('media', () => { dirty = true; });
  on('project', () => { resize(); dirty = true; });
  addEventListener('pointerdown', unlockAudio, true);
  addEventListener('keydown', unlockAudio, true);
  requestAnimationFrame(loop);
}

function resize() {
  if (off) return;
  cvs.width = state.project.w;
  cvs.height = state.project.h;
}

function audio() {
  if (!actx) {
    actx = new (window.AudioContext || window.webkitAudioContext)();
    master = actx.createGain();
    speaker = actx.createGain();
    master.connect(speaker);
    speaker.connect(actx.destination);
  }
  return actx;
}
export function unlockAudio() {
  const a = audio();
  if (a.state === 'suspended') a.resume().catch(() => {});
}

// 4K gibi ağır videolar için önizlemede hafif kopya (proxy) kullanılır; dışa aktarmada her zaman asıl dosya
let useProxy = true;
const urlOf = (m) => (useProxy && state.project.proxy !== false && m.proxyUrl ? m.proxyUrl : m.url);
export const proxyOn = () => useProxy;
export function setProxy(on) {
  if (useProxy === on) return;
  useProxy = on;
  for (const id of [...pool.keys()]) dispose(id);
  dirty = true;
}

function entry(c, m) {
  let p = pool.get(c.id);
  const url = urlOf(m);
  if (p && p.mediaId === m.id && p.url === url) return p;
  if (p) dispose(c.id);
  const el = document.createElement(m.type === 'audio' || clipKind(c) === 'audio' ? 'audio' : 'video');
  el.preload = 'auto';
  el.playsInline = true;
  el.src = url;
  el.addEventListener('seeked', () => { dirty = true; });
  el.addEventListener('loadeddata', () => { dirty = true; });
  const a = audio();
  const src = a.createMediaElementSource(el);
  const gain = a.createGain();
  src.connect(gain).connect(master);
  p = { el, mediaId: m.id, url, src, gain, sought: -1 };
  pool.set(c.id, p);
  return p;
}

function dispose(id) {
  const p = pool.get(id);
  if (!p) return;
  p.el.pause();
  try { p.src.disconnect(); p.gain.disconnect(); } catch { /* yok say */ }
  p.el.removeAttribute('src');
  p.el.load();
  pool.delete(id);
}

function gc() {
  for (const id of [...pool.keys()]) if (!state.clips.some((c) => c.id === id)) dispose(id);
}

// Oynatma sırasında ve dururken video/ses öğelerini timeline zamanına eşitle.
function sync(t, playing) {
  for (const c of state.clips) {
    const m = media(c.mediaId);
    if (!m || (m.type !== 'video' && m.type !== 'audio') || !m.ready) continue;
    const tr = track(c.trackId);
    const end = clipEnd(c) + (m.type === 'video' ? tailOf(c) : 0);
    const active = t >= c.start && t < end;
    const soon = c.start > t && c.start - t < 2;
    let p = pool.get(c.id);
    if (!active && !soon) {
      if (p) {
        if (!p.el.paused) p.el.pause();
        if (t < c.start - 10 || t > end + 4) dispose(c.id);
      }
      continue;
    }
    p = entry(c, m);
    const el = p.el;
    p.gain.gain.value = (tr && tr.muted) || c.muted || c.audioOff || c.disabled ? 0 : c.volume * fadeGain(c, t) * duckGain(c, t);
    const rate = rateAt(c, Math.min(t, clipEnd(c)));
    const pr = clamp(Math.round(rate * 100) / 100, 0.0625, 16); // tarayıcının oynatabildiği aralık
    const keep = c.keepPitch !== false; // ses tonunu koru
    if (Math.abs(el.playbackRate - pr) > 0.005 || el.preservesPitch !== keep) { el.playbackRate = pr; el.preservesPitch = keep; }
    if (active) {
      const target = srcAt(c, t);
      if (playing) {
        if (el.paused) {
          if (Math.abs(el.currentTime - target) > 0.04) el.currentTime = target;
          el.play().catch(() => {});
        } else if (!el.seeking && Math.abs(el.currentTime - target) > 0.25 * Math.max(1, rate)) {
          el.currentTime = target;
        }
      } else {
        if (!el.paused) el.pause();
        if (Math.abs(p.sought - target) > 0.0005) { p.sought = target; el.currentTime = target; }
      }
    } else { // birazdan başlayacak: başlangıç karesini hazırla
      if (!el.paused) el.pause();
      if (Math.abs(p.sought - c.in) > 0.0005) { p.sought = c.in; el.currentTime = c.in; }
    }
  }
}

// Geçişlerde sesin yumuşakça girip çıkması
export function fadeGain(c, t) {
  let k = 1;
  const end = clipEnd(c);
  const dIn = transDur(c, 'tin'), dOut = transDur(c, 'tout');
  if (dIn && t < c.start + dIn) k *= clamp((t - c.start) / dIn, 0, 1);
  if (c.fadeIn > 0 && t < c.start + c.fadeIn) k *= clamp((t - c.start) / c.fadeIn, 0, 1);
  if (c.fadeOut > 0 && t > end - c.fadeOut) k *= clamp((end - t) / c.fadeOut, 0, 1);
  if (dOut && t > end - dOut) k *= clamp((end - t) / dOut, 0, 1);
  if (t >= end) { const tail = tailOf(c); k *= tail ? clamp(1 - (t - end) / tail, 0, 1) : 0; }
  return k;
}

// Görsel klibin tuvaldeki yerini hesapla (tuval pikseli cinsinden).
export function layout(c, m, p) {
  const W = cvs.width, H = cvs.height;
  if (m.type === 'text') return textBox(g, c, W, H);
  if (m.type === 'sticker') return stickerBox(c, W, H);
  if (m.type === 'blur') {
    const w = (c.bw ?? 0.3) * W * c.scale, h = (c.bh ?? 0.3) * H * c.scale;
    return { x: W / 2 + c.x * W - w / 2, y: H / 2 + c.y * H - h / 2, w, h };
  }
  if (m.type === 'effect') return { x: 0, y: 0, w: W, h: H };
  if (c.box) {
    // Bölünmüş ekran / resim içinde resim: klip kendi hücresini doldurur (taşan kısım kırpılır)
    const b = c.box;
    const w = b.w * W * c.scale, h = b.h * H * c.scale;
    return { x: (b.x + b.w / 2 + c.x) * W - w / 2, y: (b.y + b.h / 2 + c.y) * H - h / 2, w, h, cover: true };
  }
  let sw = m.type === 'video' ? (p?.el.videoWidth || m.width) : m.width;
  let sh = m.type === 'video' ? (p?.el.videoHeight || m.height) : m.height;
  if (!sw || !sh) return null;
  const cr = c.crop;
  if (cr) { sw *= Math.max(0.05, 1 - (cr.l || 0) - (cr.r || 0)); sh *= Math.max(0.05, 1 - (cr.t || 0) - (cr.b || 0)); }
  const fit = Math.min(W / sw, H / sh) * c.scale;
  const w = sw * fit, h = sh * fit;
  return { x: (W - w) / 2 + c.x * W, y: (H - h) / 2 + c.y * H, w, h };
}

// Bir klibi verilen tuvale filtresiyle birlikte çiz (maske ve karıştırma modu dahil)
function paintClip(gg, c0, m, t) {
  const W = cvs.width, H = cvs.height;
  if (c0.disabled) return false;
  if (m.type === 'effect') { if (c0.effect) applyEffect(gg, c0.effect, t - c0.start, W, H); return true; }
  if (m.type === 'blur') { paintBlur(gg, animated(c0, t), W, H); return true; }
  const c = { ...animated(c0, t) };
  const an = animActive(c0) ? animState(c0, t) : null;
  if (an) c.opacity = (c.opacity ?? 1) * an.a;
  const blend = c0.blend && c0.blend !== 'normal' ? c0.blend : null;
  if (c0.mask && c0.mask.type) {
    let r = null;
    const L = layer(2, (lg) => (r = paintInner(lg, c, m, t, an)));
    if (!L || !r) return false;
    applyMask(L.getContext('2d'), c, r, W, H, an);
    gg.save();
    if (blend) gg.globalCompositeOperation = blend;
    gg.globalAlpha = 1;
    gg.drawImage(L, 0, 0);
    gg.restore();
    return true;
  }
  gg.save();
  if (blend) gg.globalCompositeOperation = blend;
  const ok = !!paintInner(gg, c, m, t, an);
  gg.restore();
  return ok;
}

// Döndürme, ayna ve animasyon dönüşümü: klibin kutusunun ortası etrafında
function xform(gg, r, c, an, W, H, flip) {
  if (!r) return;
  const rot = (c.rot || 0) + (an ? an.r : 0);
  const dx = an ? an.x * W : 0, dy = an ? an.y * H : 0;
  const s = an ? an.s : 1;
  const sx = (an ? an.sx : 1) * (flip && c.flipH ? -1 : 1), sy = flip && c.flipV ? -1 : 1;
  if (!rot && !dx && !dy && s === 1 && sx === 1 && sy === 1) return;
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  gg.translate(cx + dx, cy + dy);
  if (rot) gg.rotate(rot * Math.PI / 180);
  gg.scale(s * sx, s * sy);
  gg.translate(-cx, -cy);
}
const animBlur = (an, W) => (an && an.blur > 0.05 ? an.blur * (W / 1920) : 0);
function animClip(gg, r, an) {
  if (!an || an.clip >= 1 || !r) return;
  gg.beginPath(); gg.rect(r.x, r.y, r.w * Math.max(0, an.clip), r.h); gg.clip();
}

// Klibin kendisini çizer; çizdiği kutuyu döndürür (çizemezse null)
function paintInner(gg, c, m, t, an) {
  const W = cvs.width, H = cvs.height;
  const q = fxActive(c.fx) ? fxParams(c.fx) : null;
  const ab = animBlur(an, W);
  const setFilter = () => { if (q) gg.filter = filterString(q, W, ab); else if (ab) gg.filter = `blur(${ab.toFixed(2)}px)`; };
  if (m.type === 'text') {
    loadFont(c.text, () => { dirty = true; });
    const r = textBox(g, c, W, H);
    gg.save();
    xform(gg, r, c, an, W, H, false);
    animClip(gg, r, an);
    setFilter();
    drawText(gg, c, t, W, H);
    gg.restore();
    return r || { x: 0, y: 0, w: W, h: H };
  }
  if (m.type === 'sticker') {
    const r = stickerBox(c, W, H);
    gg.save();
    xform(gg, r, c, an, W, H, true);
    animClip(gg, r, an);
    setFilter();
    drawSticker(gg, c, t, W, H);
    gg.restore();
    return r || { x: 0, y: 0, w: W, h: H };
  }
  let src = null, p = null;
  if (m.type === 'image') src = m.img;
  else if (m.type === 'video' && off) { p = off.frames.get(c.id); if (p) src = p.src; }
  else if (m.type === 'video') { p = pool.get(c.id); if (p && p.el.readyState >= 2) src = p.el; }
  if (!src) return null;
  const r = layout(c, m, p);
  if (!r) return null;
  // sw, sh: çizilecek kaynağın piksel boyutu (yeşil perde, arka plan silme ve renk ayarı küçültebilir)
  let sw = m.type === 'video' ? p.el.videoWidth || m.width : m.width, sh = m.type === 'video' ? p.el.videoHeight || m.height : m.height;
  const cap = off ? 4096 : 1920;
  if (c.chroma && c.chroma.on) {
    const out = keyed(src, sw, sh, c.chroma, cap);
    if (out !== src) { src = out; sw = out.width; sh = out.height; }
  }
  if (c.bgRemove) {
    const key = (off ? 'x' : '') + (m.type === 'video' ? (off ? p.key : p.el.currentTime) : 'img');
    const out = bgRemoved(src, sw, sh, c, key, () => invalidate(), cap);
    if (out) { src = out; sw = out.width; sh = out.height; }
  }
  if (gradeActive(c.grade)) {
    const out = graded(src, sw, sh, c.grade, off ? 8192 : 1920);
    if (out !== src) { src = out; sw = out.width; sh = out.height; }
  }
  gg.save();
  xform(gg, r, c, an, W, H, true);
  animClip(gg, r, an);
  setFilter();
  gg.globalAlpha *= c.opacity;
  if (c.sketch && m.type === 'image' && t - c.start < sketchDur(c)) {
    drawSketch(gg, c, m, src, r, t - c.start);
    gg.restore();
    return r;
  }
  // kırpma: kaynağın görünen bölümü
  const cr = c.crop;
  let ox = 0, oy = 0, cw = sw, ch = sh;
  if (cr) {
    ox = (cr.l || 0) * sw; oy = (cr.t || 0) * sh;
    cw = sw * Math.max(0.05, 1 - (cr.l || 0) - (cr.r || 0)); ch = sh * Math.max(0.05, 1 - (cr.t || 0) - (cr.b || 0));
  }
  if (r.cover) {
    const k = Math.max(r.w / cw, r.h / ch);
    const vw = r.w / k, vh = r.h / k;
    const b = c.box;
    if (b.round || b.border) {
      const rad = (b.round || 0) * Math.min(r.w, r.h);
      gg.beginPath(); gg.roundRect(r.x, r.y, r.w, r.h, rad);
      if (b.border) { gg.save(); gg.filter = 'none'; gg.lineWidth = Math.max(2, W * 0.004) * 2; gg.strokeStyle = b.borderColor || '#ffffff'; gg.stroke(); gg.restore(); }
      gg.clip();
    }
    gg.drawImage(src, ox + (cw - vw) / 2, oy + (ch - vh) / 2, vw, vh, r.x, r.y, r.w, r.h);
  } else gg.drawImage(src, ox, oy, cw, ch, r.x, r.y, r.w, r.h);
  if (q) { gg.filter = 'none'; drawOverlays(gg, r, q, c.opacity); }
  gg.restore();
  return r;
}

// Maske: klibin çizildiği katmandan şeklin dışı (ya da ters maskede içi) silinir
const maskCv = document.createElement('canvas');
export const MASKS = [
  { id: 'line', name: 'Çizgi' }, { id: 'mirror', name: 'Ayna (şerit)' }, { id: 'circle', name: 'Daire' },
  { id: 'rect', name: 'Dikdörtgen' }, { id: 'heart', name: 'Kalp' }, { id: 'star', name: 'Yıldız' },
];
function applyMask(lg, c, r, W, H, an) {
  const M = c.mask;
  if (maskCv.width !== W || maskCv.height !== H) { maskCv.width = W; maskCv.height = H; }
  const sg = maskCv.getContext('2d');
  sg.setTransform(1, 0, 0, 1, 0, 0);
  sg.globalCompositeOperation = 'source-over';
  sg.globalAlpha = 1;
  sg.filter = 'none';
  sg.clearRect(0, 0, W, H);
  const feather = (M.feather || 0) * Math.min(r.w, r.h) * 0.25;
  if (feather > 0.5) sg.filter = `blur(${feather.toFixed(1)}px)`;
  sg.fillStyle = '#fff';
  const s = an ? an.s : 1;
  const cx = r.x + r.w / 2 + (an ? an.x * W : 0) + (M.x || 0) * r.w * s, cy = r.y + r.h / 2 + (an ? an.y * H : 0) + (M.y || 0) * r.h * s;
  sg.translate(cx, cy);
  sg.rotate(((c.rot || 0) + (an ? an.r : 0) + (M.rot || 0)) * Math.PI / 180);
  const mw = Math.max(2, (M.w ?? 0.6) * r.w * s), mh = Math.max(2, (M.h ?? 0.6) * r.h * s);
  const big = (W + H) * 4;
  sg.beginPath();
  switch (M.type) {
    case 'line': sg.rect(-big, 0, big * 2, big); break;
    case 'mirror': sg.rect(-big, -mh / 2, big * 2, mh); break;
    case 'circle': sg.ellipse(0, 0, mw / 2, mh / 2, 0, 0, Math.PI * 2); break;
    case 'rect': sg.roundRect(-mw / 2, -mh / 2, mw, mh, (M.round || 0) * Math.min(mw, mh) / 2); break;
    case 'heart': {
      const k = Math.min(mw, mh);
      sg.moveTo(0, k * 0.42);
      sg.bezierCurveTo(-k * 0.95, -k * 0.1, -k * 0.5, -k * 0.75, 0, -k * 0.3);
      sg.bezierCurveTo(k * 0.5, -k * 0.75, k * 0.95, -k * 0.1, 0, k * 0.42);
      sg.closePath();
      break;
    }
    case 'star': {
      const R = Math.min(mw, mh) / 2, ri = R * 0.45;
      for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? ri : R; if (i) sg.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); else sg.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); }
      sg.closePath();
      break;
    }
    default: sg.rect(-big, -big, big * 2, big * 2);
  }
  sg.fill();
  sg.setTransform(1, 0, 0, 1, 0, 0);
  sg.filter = 'none';
  if (M.invert) { sg.globalCompositeOperation = 'xor'; sg.fillRect(0, 0, W, H); sg.globalCompositeOperation = 'source-over'; }
  lg.save();
  lg.setTransform(1, 0, 0, 1, 0, 0);
  lg.globalAlpha = 1;
  lg.filter = 'none';
  lg.globalCompositeOperation = 'destination-in';
  lg.drawImage(maskCv, 0, 0);
  lg.restore();
}

// Tahtaya çizim: resmin kenar çizgileri kalemle zikzak çizilir, sonra renkler belirir
export const sketchDur = (c) => Math.max(1, Math.min(c.dur * 0.8, c.sketchDur || 3.5));
function sketchOf(m) {
  if (m.sketchCv) return m.sketchCv;
  const sw = Math.min(1280, m.width), sh = Math.round(sw * m.height / m.width);
  const a = document.createElement('canvas'); a.width = sw; a.height = sh;
  const ag = a.getContext('2d', { willReadFrequently: true });
  ag.drawImage(m.img, 0, 0, sw, sh);
  const d = ag.getImageData(0, 0, sw, sh), s = d.data;
  const L = new Float32Array(sw * sh);
  for (let i = 0; i < L.length; i++) L[i] = s[i * 4] * 0.3 + s[i * 4 + 1] * 0.59 + s[i * 4 + 2] * 0.11;
  const out = ag.createImageData(sw, sh), o = out.data;
  for (let y = 1; y < sh - 1; y++) {
    for (let x = 1; x < sw - 1; x++) {
      const i = y * sw + x;
      const gx = L[i + 1 - sw] + 2 * L[i + 1] + L[i + 1 + sw] - L[i - 1 - sw] - 2 * L[i - 1] - L[i - 1 + sw];
      const gy = L[i + sw - 1] + 2 * L[i + sw] + L[i + sw + 1] - L[i - sw - 1] - 2 * L[i - sw] - L[i - sw + 1];
      const e = Math.min(255, Math.hypot(gx, gy) * 0.9);
      const v = 255 - (e > 40 ? e : e * 0.3);
      o[i * 4] = o[i * 4 + 1] = o[i * 4 + 2] = v * 0.12 + 20; // koyu kalem rengi
      o[i * 4 + 3] = 255 - v;
    }
  }
  ag.clearRect(0, 0, sw, sh);
  ag.putImageData(out, 0, 0);
  m.sketchCv = a;
  return a;
}
function drawSketch(gg, c, m, src, r, local) {
  const D = sketchDur(c);
  const p = Math.min(1, local / D);
  const sk = sketchOf(m);
  const draw = Math.min(1, p / 0.75), color = Math.max(0, (p - 0.6) / 0.4);
  // satır satır zikzak: kalem bantlar halinde soldan sağa, sonra sağdan sola gider
  const bands = 6;
  const pos = draw * bands, full = Math.floor(pos), part = pos - full;
  const bh = r.h / bands;
  // beyaz tahta zemini
  gg.save();
  gg.fillStyle = '#f7f7f2';
  gg.fillRect(r.x, r.y, r.w, r.h);
  gg.restore();
  gg.save();
  gg.beginPath();
  gg.rect(r.x, r.y, r.w, bh * full);
  if (full < bands) {
    const rtl = full % 2 === 1;
    gg.rect(rtl ? r.x + r.w * (1 - part) : r.x, r.y + bh * full, r.w * part, bh);
  }
  gg.clip();
  gg.drawImage(sk, r.x, r.y, r.w, r.h);
  gg.restore();
  if (color > 0) { const a = gg.globalAlpha; gg.globalAlpha = a * color; gg.drawImage(src, r.x, r.y, r.w, r.h); gg.globalAlpha = a; }
  if (draw < 1) {
    const rtl = full % 2 === 1;
    const px = rtl ? r.x + r.w * (1 - part) : r.x + r.w * part;
    const py = r.y + bh * full + bh * (0.5 + 0.4 * Math.sin(local * 23));
    drawPen(gg, px, py, Math.max(24, Math.min(r.w, r.h) * 0.09), Math.sin(local * 7) * 0.08);
  }
}

// Bölge bulanıklaştırma: altındaki katmanların o anki görüntüsünü bulanıklaştırır ya da pikselleştirir
const blurCv = [document.createElement('canvas'), document.createElement('canvas')];
function paintBlur(gg, c, W, H) {
  const r = layout(c, BLUR_MEDIA);
  if (!r || r.w < 2 || r.h < 2) return;
  const amt = c.blurAmt ?? 0.6;
  const x0 = Math.max(0, Math.floor(r.x)), y0 = Math.max(0, Math.floor(r.y));
  const x1 = Math.min(W, Math.ceil(r.x + r.w)), y1 = Math.min(H, Math.ceil(r.y + r.h));
  if (x1 - x0 < 2 || y1 - y0 < 2) return;
  const [A, B] = blurCv;
  gg.save();
  gg.setTransform(1, 0, 0, 1, 0, 0);
  gg.beginPath();
  if (c.blurShape === 'oval') gg.ellipse(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, r.h / 2, 0, 0, Math.PI * 2);
  else gg.roundRect(r.x, r.y, r.w, r.h, Math.min(r.w, r.h) * 0.08);
  gg.clip();
  gg.globalAlpha = c.opacity ?? 1;
  if (c.blurMode === 'pixel') {
    const block = Math.max(4, Math.round(W * (0.008 + 0.04 * amt)));
    A.width = Math.max(1, Math.round((x1 - x0) / block)); A.height = Math.max(1, Math.round((y1 - y0) / block));
    const ag = A.getContext('2d');
    ag.imageSmoothingEnabled = true;
    ag.drawImage(gg.canvas, x0, y0, x1 - x0, y1 - y0, 0, 0, A.width, A.height);
    gg.imageSmoothingEnabled = false;
    gg.drawImage(A, 0, 0, A.width, A.height, x0, y0, x1 - x0, y1 - y0);
    gg.imageSmoothingEnabled = true;
  } else {
    const px = Math.max(2, W * (0.006 + 0.035 * amt));
    const pad = Math.ceil(px * 2);
    const sx = Math.max(0, x0 - pad), sy = Math.max(0, y0 - pad);
    const sw = Math.min(W, x1 + pad) - sx, sh = Math.min(H, y1 + pad) - sy;
    A.width = sw; A.height = sh;
    A.getContext('2d').drawImage(gg.canvas, sx, sy, sw, sh, 0, 0, sw, sh);
    B.width = sw; B.height = sh;
    const bg = B.getContext('2d');
    bg.filter = `blur(${px}px)`;
    bg.drawImage(A, 0, 0);
    bg.filter = 'none';
    gg.drawImage(B, sx, sy);
  }
  gg.restore();
}

// Geçişler için iki ara katman
const layers = [];
function layer(i, paint) {
  const W = cvs.width, H = cvs.height;
  let L = layers[i];
  if (!L) { L = document.createElement('canvas'); layers[i] = L; }
  if (L.width !== W || L.height !== H) { L.width = W; L.height = H; }
  const lg = L.getContext('2d');
  lg.setTransform(1, 0, 0, 1, 0, 0);
  lg.globalAlpha = 1;
  lg.globalCompositeOperation = 'source-over';
  lg.filter = 'none';
  smooth(lg);
  lg.clearRect(0, 0, W, H);
  return paint(lg) ? L : null;
}

function draw(t) {
  const W = cvs.width, H = cvs.height;
  g.globalAlpha = 1;
  smooth(g);
  g.fillStyle = state.project.bg;
  g.fillRect(0, 0, W, H);
  const vt = state.tracks.filter((x) => x.kind === 'video' && !x.hidden);
  for (let i = vt.length - 1; i >= 0; i--) { // alttaki katman önce çizilir
    for (const c of state.clips) {
      if (c.trackId !== vt[i].id || t < c.start || t >= clipEnd(c) || c.disabled) continue;
      const m = media(c.mediaId);
      if (!m || !m.ready) continue;
      const dIn = transDur(c, 'tin'), dOut = transDur(c, 'tout');
      if (dIn && t < c.start + dIn) {
        const a = prevAdj(c), am = a && media(a.mediaId);
        const LA = a && am && am.ready ? layer(0, (lg) => paintClip(lg, a, am, t)) : null;
        const LB = layer(1, (lg) => paintClip(lg, c, m, t));
        if (LA || LB) drawTransition(g, LA, LB, c.tin.type, (t - c.start) / dIn, W, H);
      } else if (dOut && t >= clipEnd(c) - dOut) {
        const LA = layer(0, (lg) => paintClip(lg, c, m, t));
        if (LA) drawTransition(g, LA, null, c.tout.type, (t - (clipEnd(c) - dOut)) / dOut, W, H);
      } else {
        paintClip(g, c, m, t);
      }
    }
  }
  g.globalAlpha = 1;
}

// draw(t) hangi video kliplerinin karesine ihtiyaç duyar? (dışa aktarma kareleri önceden açar)
export function videoClipsAt(t) {
  const out = [];
  const add = (c) => { const m = media(c.mediaId); if (m && m.ready && m.type === 'video' && !out.includes(c)) out.push(c); };
  for (const c of state.clips) {
    if (t < c.start || t >= clipEnd(c) || c.disabled) continue;
    const tk = track(c.trackId);
    if (!tk || tk.kind !== 'video' || tk.hidden) continue;
    add(c);
    const dIn = transDur(c, 'tin');
    if (dIn && t < c.start + dIn) { const a = prevAdj(c); if (a) add(a); }
  }
  return out;
}

// Oynatırken geçiş anına gelince geçiş sesini çal
let lastT = -1;
function transitionSounds(from, to) {
  if (from < 0 || to <= from || to - from > 0.5) return;
  for (const c of state.clips) {
    for (const which of ['tin', 'tout']) {
      const tr = c[which];
      if (!tr || !tr.type || !tr.sound) continue;
      const tk = track(c.trackId);
      if (!tk || tk.hidden) continue;
      const d = transDur(c, which);
      const at = which === 'tin' ? c.start : clipEnd(c) - d;
      if (at >= from && at < to) {
        const def = transById(tr.type);
        playTransitionSound(audio(), master, def ? def.sound : 'whoosh', d, 0, tr.vol ?? 0.8);
      }
    }
    if (c.sticker && c.sticker.sound) {
      const tk = track(c.trackId);
      if (!tk || tk.hidden || tk.muted) continue;
      for (const s of stickerSounds(c)) if (s.at >= from && s.at < to) playBuffer(s.id, (c.volume ?? 1) * 0.8);
    }
  }
}

// Çıkartma sesleri: ses kütüphanesinden bir kez üretilip çözülür
const sndBuf = new Map();
function loadBuf(id) {
  if (!sndBuf.has(id)) {
    sndBuf.set(id, renderSound(id).then((f) => f.arrayBuffer()).then((ab) => audio().decodeAudioData(ab)).catch(() => null));
  }
  return sndBuf.get(id);
}
export function preloadSounds(ids) { ids.forEach(loadBuf); }
function playBuffer(id, vol) {
  loadBuf(id).then((buf) => {
    if (!buf) return;
    const a = audio();
    const src = a.createBufferSource(), gn = a.createGain();
    src.buffer = buf; gn.gain.value = vol;
    src.connect(gn); gn.connect(master);
    src.start();
  });
}

function loop() {
  requestAnimationFrame(loop);
  tick();
}

// Görünmeyen sekmede requestAnimationFrame durur; dışa aktarma sırasında yedek zamanlayıcı.
let backup = null;
export function keepAlive(onOff) {
  clearInterval(backup);
  backup = onOff ? setInterval(() => { if (document.hidden) tick(); }, 1000 / 30) : null;
}

function tick() {
  if (off) return; // kareleri dışa aktarma çiziyor
  if (state.playing) {
    state.time = playFrom + (performance.now() - playWall) / 1000;
    const end = duration();
    if (state.time >= end) {
      state.time = end;
      pause();
      emit('ended');
    }
    emit('time');
    transitionSounds(lastT, state.time);
    lastT = state.time;
  }
  sync(state.time, state.playing);
  if (state.playing || dirty) {
    draw(state.time);
    dirty = false;
    emit('frame');
  }
}

export function play() {
  unlockAudio();
  const d = duration();
  if (d <= 0) return;
  if (state.time >= d - 0.02) state.time = 0;
  playFrom = state.time;
  playWall = performance.now();
  lastT = state.time;
  state.playing = true;
  emit('play');
}
export function pause() {
  if (!state.playing) return;
  state.playing = false;
  dirty = true;
  emit('play');
}
export const toggle = () => (state.playing ? pause() : play());

export function seek(t) {
  state.time = clamp(t, 0, Math.max(duration() + 60, 60));
  if (state.playing) { playFrom = state.time; playWall = performance.now(); lastT = state.time; }
  dirty = true;
  emit('time');
}
export function invalidate() { dirty = true; }

export function exportTap() {
  audio();
  if (!exportDest) {
    exportDest = actx.createMediaStreamDestination();
    master.connect(exportDest);
  }
  return exportDest;
}
export function setSpeakerMuted(b) { audio(); speaker.gain.value = b ? 0 : 1; }

// Dışa aktarmadan önce başlangıçtaki kareler hazır olsun.
export async function prime() {
  sync(state.time, false);
  const t0 = performance.now();
  while (performance.now() - t0 < 4000) {
    let ok = true;
    for (const p of pool.values()) if (p.el.readyState < 2 || p.el.seeking) ok = false;
    if (ok) break;
    await new Promise((r) => setTimeout(r, 50));
  }
  dirty = true;
  tick();
}

export const poolEntry = (id) => pool.get(id);

// Proje değişince tüm oynatıcıları bırak
on('project-unload', () => { for (const id of [...pool.keys()]) dispose(id); dirty = true; });
