// SarıAiEdit — uygulama durumu, olaylar ve geri al / yinele.
// Bu dosya tarayıcıya ya da Electron'a bağlı değildir.

export const FPS = 30;
export const MIN_DUR = 0.1;

export const state = {
  media: [],      // {id, name, type: 'video'|'audio'|'image', url, file, duration, width, height, thumb, strip, peaks, ready}
  tracks: [],     // {id, kind: 'video'|'audio', name, muted, hidden}
  clips: [],      // {id, mediaId, trackId, start, in, dur, volume, opacity, scale, x, y}
  time: 0,
  playing: false,
  selected: null,
  picked: [],     // çoklu seçim: klip kimlikleri (selected de içindedir)
  markers: [],    // {id, t, color}
  luts: {},       // LUT kimliği -> {name, size, data}
  ripple: false,  // silince boşluğu kapat
  zoom: 60,       // saniye başına piksel
  snap: true,
  project: { name: 'Adsız proje', w: 1920, h: 1080, bg: '#000000' },
  trackNo: { video: 0, audio: 0 },
};

let seq = 0;
export const uid = (p) => p + Date.now().toString(36) + (++seq).toString(36);

const L = {};
export const on = (ev, fn) => { (L[ev] ||= []).push(fn); };
export const off = (ev, fn) => { L[ev] = (L[ev] || []).filter((f) => f !== fn); };
export const emit = (ev, data) => { (L[ev] || []).forEach((fn) => fn(data)); };

// Yazı klipleri bir dosyaya bağlı değildir; hepsi bu sanal medyayı kullanır.
export const TEXT_MEDIA = { id: 'text', type: 'text', name: 'Yazı', ready: true };
export const STICKER_MEDIA = { id: 'sticker', type: 'sticker', name: 'Çıkartma', ready: true };
export const BLUR_MEDIA = { id: 'blur', type: 'blur', name: 'Bulanıklaştırma', ready: true };
export const EFFECT_MEDIA = { id: 'effect', type: 'effect', name: 'Efekt', ready: true };
const VIRTUAL = { text: TEXT_MEDIA, sticker: STICKER_MEDIA, blur: BLUR_MEDIA, effect: EFFECT_MEDIA };
export const media = (id) => VIRTUAL[id] || state.media.find((m) => m.id === id);
// Süresi kaynak dosyayla sınırlı olmayan klipler (görsel, yazı, çıkartma, efekt)
export const isStill = (m) => m && (m.type === 'image' || m.type === 'text' || m.type === 'sticker' || m.type === 'blur' || m.type === 'effect');
export const track = (id) => state.tracks.find((t) => t.id === id);
export const clip = (id) => state.clips.find((c) => c.id === id);
export const clipEnd = (c) => c.start + c.dur;
export const duration = () => state.clips.reduce((m, c) => Math.max(m, clipEnd(c)), 0);
export const kindFor = (type) => (type === 'audio' ? 'audio' : 'video');
// Klibin oynatma hızı (1 = normal) ve hangi tür katmanda durduğu (sesi ayrılmış video klibi ses katmanındadır)
export const spd = (c) => c.speed || 1;
export const clipKind = (c) => c.kind || kindFor(media(c.mediaId)?.type);
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export function fmtTime(t, frames = true) {
  t = Math.max(0, t || 0);
  const m = Math.floor(t / 60), s = Math.floor(t % 60), f = Math.floor((t % 1) * FPS + 1e-6);
  const p = (n) => String(n).padStart(2, '0');
  return frames ? `${p(m)}:${p(s)}:${p(f)}` : `${p(m)}:${p(s)}`;
}

// ---- Geri al / yinele ----
const undoStack = [], redoStack = [];
let pending = null;
const snap = () => JSON.stringify({ tracks: state.tracks, clips: state.clips, trackNo: state.trackNo, markers: state.markers });

export function checkpoint() { if (pending === null) pending = snap(); }
export function commit() {
  if (pending !== null) {
    if (pending !== snap()) {
      undoStack.push(pending);
      if (undoStack.length > 200) undoStack.shift();
      redoStack.length = 0;
    }
    pending = null;
  }
  emit('change');
  emit('history');
}
export function edit(fn) { checkpoint(); const r = fn(); commit(); return r; }

function restore(s) {
  const o = JSON.parse(s);
  state.tracks = o.tracks; state.clips = o.clips; state.trackNo = o.trackNo; state.markers = o.markers || [];
  if (state.selected && !clip(state.selected)) state.selected = null;
  state.picked = state.picked.filter((id) => clip(id));
  emit('change'); emit('select'); emit('history');
}
export function undo() { if (!undoStack.length) return; redoStack.push(snap()); restore(undoStack.pop()); }
export function redo() { if (!redoStack.length) return; undoStack.push(snap()); restore(redoStack.pop()); }
export const canUndo = () => undoStack.length > 0;
export function resetHistory() { undoStack.length = 0; redoStack.length = 0; pending = null; emit('history'); }
export const canRedo = () => redoStack.length > 0;

// ---- Katmanlar ----
export function addTrack(kind) {
  const n = ++state.trackNo[kind];
  const t = { id: uid('t'), kind, name: (kind === 'video' ? 'Video ' : 'Ses ') + n, muted: false, hidden: false };
  // Video katmanları üstte (en üstteki en önde görünür), ses katmanları altta.
  if (kind === 'video') state.tracks.unshift(t); else state.tracks.push(t);
  return t;
}
export function firstTrack(kind) {
  const list = state.tracks.filter((t) => t.kind === kind);
  return kind === 'video' ? list[list.length - 1] : list[0];
}
export function removeTrack(id) {
  state.clips = state.clips.filter((c) => c.trackId !== id);
  state.tracks = state.tracks.filter((t) => t.id !== id);
  if (state.selected && !clip(state.selected)) state.selected = null;
  state.picked = state.picked.filter((x) => clip(x));
}
// Kilitli katmandaki klip düzenlenemez
export const locked = (c) => !!(c && track(c.trackId)?.locked);

// ---- Klipler ----
export function overlaps(trackId, start, dur, ignoreId) {
  return state.clips.some((c) => c.trackId === trackId && c.id !== ignoreId &&
    start < clipEnd(c) - 1e-6 && start + dur > c.start + 1e-6);
}
export function freeStart(trackId, start, dur, ignoreId) {
  let s = Math.max(0, start);
  const cs = state.clips.filter((c) => c.trackId === trackId && c.id !== ignoreId).sort((a, b) => a.start - b.start);
  for (let moved = true; moved;) {
    moved = false;
    for (const c of cs) if (s < clipEnd(c) - 1e-6 && s + dur > c.start + 1e-6) { s = clipEnd(c); moved = true; }
  }
  return s;
}
export function addClip(m, trackId, start) {
  const dur = m.type === 'image' ? 5 : Math.max(MIN_DUR, m.duration || 1);
  const c = { id: uid('c'), mediaId: m.id, trackId, start: freeStart(trackId, start, dur), in: 0, dur,
    volume: 1, opacity: 1, scale: 1, x: 0, y: 0 };
  state.clips.push(c);
  return c;
}
export function addTextClip(trackId, start, text, y = 0, dur = 4) {
  const c = { id: uid('c'), mediaId: 'text', trackId, start: freeStart(trackId, start, dur), in: 0, dur,
    volume: 1, opacity: 1, scale: 1, x: 0, y, text };
  state.clips.push(c);
  return c;
}
export function addStickerClip(trackId, start, sticker, x = 0, y = 0, dur = 3, scale = 1) {
  const c = { id: uid('c'), mediaId: 'sticker', trackId, start: freeStart(trackId, start, dur), in: 0, dur,
    volume: 1, opacity: 1, scale, x, y, sticker };
  state.clips.push(c);
  return c;
}
export function addEffectClip(trackId, start, effect, dur = 3) {
  const c = { id: uid('c'), mediaId: 'effect', trackId, start: freeStart(trackId, start, dur), in: 0, dur,
    volume: 1, opacity: 1, scale: 1, x: 0, y: 0, effect };
  state.clips.push(c);
  return c;
}
export function removeClip(id) {
  state.clips = state.clips.filter((c) => c.id !== id);
  if (state.selected === id) state.selected = null;
  state.picked = state.picked.filter((x) => x !== id);
}
// Silip aynı katmandaki boşluğu kapat (ripple). ids: silinecek klipler
export function rippleDelete(ids) {
  const gone = state.clips.filter((c) => ids.includes(c.id));
  for (const id of ids) removeClip(id);
  const byTrack = new Map();
  for (const c of gone) (byTrack.get(c.trackId) || byTrack.set(c.trackId, []).get(c.trackId)).push([c.start, clipEnd(c)]);
  for (const [tid, spans] of byTrack) {
    for (const o of state.clips) {
      if (o.trackId !== tid) continue;
      let shift = 0;
      for (const [a, b] of spans) if (b <= o.start + 1e-6) shift += b - a;
      if (shift) o.start = Math.max(0, o.start - shift);
    }
  }
}
// İşaretler
export function toggleMarker(t) {
  const ex = state.markers.find((m) => Math.abs(m.t - t) < 1 / 60);
  if (ex) { state.markers = state.markers.filter((m) => m !== ex); return null; }
  const m = { id: uid('k'), t, color: '#3ad0ff' };
  state.markers.push(m);
  state.markers.sort((a, b) => a.t - b.t);
  return m;
}
export function splitClip(c, t) {
  if (t <= c.start + MIN_DUR / 2 || t >= clipEnd(c) - MIN_DUR / 2) return null;
  const left = t - c.start;
  const b = { ...JSON.parse(JSON.stringify(c)), id: uid('c'), start: t, in: srcAt(c, t), dur: c.dur - left };
  if (c.anim) { if (b.anim) b.anim.in = null; c.anim = { ...c.anim, out: null }; }
  if (c.curve) { const s = left / c.dur; b.curve = sliceCurve(c.curve, s, 1); c.curve = sliceCurve(c.curve, 0, s); }
  if (c.fadeIn) { b.fadeIn = 0; }
  if (c.fadeOut) { c.fadeOut = 0; }
  if (c.text) b.text = { ...c.text };
  if (c.sticker) b.sticker = { ...c.sticker };
  if (c.kf) { b.kf = JSON.parse(JSON.stringify(c.kf)); shiftKf(b, left); }
  if (c.chroma) b.chroma = { ...c.chroma };
  if (c.fx) b.fx = { ...c.fx };
  b.tin = null;            // giriş geçişi soldaki parçada kalır
  b.tout = c.tout ? { ...c.tout } : null;
  c.tout = null;           // çıkış geçişi sağdaki parçaya geçer
  c.dur = left;
  state.clips.push(b);
  return b;
}

// ---- Geçişler ----
const ADJ = 0.02; // bu kadar yakın klipler bitişik sayılır
export const prevAdj = (c) => state.clips.find((o) => o.trackId === c.trackId && o.id !== c.id && Math.abs(clipEnd(o) - c.start) < ADJ);
export const nextAdj = (c) => state.clips.find((o) => o.trackId === c.trackId && o.id !== c.id && Math.abs(o.start - clipEnd(c)) < ADJ);
// Geçişin gerçek süresi (klipten uzun olamaz)
export function transDur(c, which) {
  const tr = c[which];
  if (!tr || !tr.type) return 0;
  const other = which === 'tin' ? c.tout : c.tin;
  return Math.max(0.05, Math.min(tr.dur || 0.6, c.dur * (other && other.type ? 0.48 : 0.95)));
}
// Klibin sonundan sonra, bir sonraki klibin girişi sürerken oynamaya devam ettiği süre
export function tailOf(c) {
  const n = nextAdj(c);
  return n ? transDur(n, 'tin') : 0;
}
export const copyClip = (c) => JSON.parse(JSON.stringify(c));

// ---- Hız ----
// Hızı değiştirirken kaynakta aynı bölüm oynar, klibin timeline'daki süresi değişir.
// Aynı katmanda arkasından gelen klipler aradaki farka göre kaydırılır.
export const SPEED_MIN = 0.1, SPEED_MAX = 20;
export function setSpeed(c, v) {
  const m = media(c.mediaId);
  if (!m || (m.type !== 'video' && m.type !== 'audio')) return;
  v = clamp(Math.round(v * 100) / 100, SPEED_MIN, SPEED_MAX);
  const oldEnd = clipEnd(c);
  const src = srcLen(c);
  c.speed = v;
  c.dur = Math.max(MIN_DUR, src / (v * (c.curve ? curveInt(c.curve, 1) : 1)));
  pushAfter(c, oldEnd);
}
function pushAfter(c, oldEnd) {
  const delta = clipEnd(c) - oldEnd;
  if (Math.abs(delta) < 1e-6) return;
  // aynı katmanda arkadan gelenleri kaydır
  for (const o of state.clips) if (o.id !== c.id && o.trackId === c.trackId && o.start >= oldEnd - 1e-3) o.start = Math.max(0, o.start + delta);
}

// ---- Anahtar kareler ----
// c.kf = { scale: [{ t, v, e }], x: [...], ... }  t: klibin başından saniye, e: geçiş eğrisi (yumuşak / doğrusal)
export const KF_PROPS = ['scale', 'x', 'y', 'opacity', 'rot'];
const KF_NEAR = 1 / 30 + 1e-4;
const easeIO = (p) => (p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2);
export const hasKf = (c, k) => !!(c.kf && c.kf[k] && c.kf[k].length);
export function propAt(c, k, t) {
  const base = c[k] ?? (k === 'scale' || k === 'opacity' ? 1 : 0);
  if (!hasKf(c, k)) return base;
  const L = c.kf[k], lt = t - c.start;
  if (lt <= L[0].t) return L[0].v;
  const last = L[L.length - 1];
  if (lt >= last.t) return last.v;
  for (let i = 1; i < L.length; i++) {
    if (lt <= L[i].t) {
      const a = L[i - 1], b = L[i];
      const p = (lt - a.t) / Math.max(1e-6, b.t - a.t);
      return a.v + (b.v - a.v) * (b.e === 'lin' ? p : easeIO(p));
    }
  }
  return last.v;
}
// Çizim için o andaki değerleriyle klibin kopyası
export function animated(c, t) {
  if (!c.kf) return c;
  const o = { ...c };
  for (const k of KF_PROPS) if (hasKf(c, k)) o[k] = propAt(c, k, t);
  return o;
}
// Değeri ayarla: o özellikte anahtar kare varsa bu ana anahtar kare koyar/günceller
export function setProp(c, k, v, t) {
  if (!hasKf(c, k)) { c[k] = v; return; }
  upsertKf(c, k, t - c.start, v);
}
export function upsertKf(c, k, lt, v) {
  c.kf ||= {};
  const L = (c.kf[k] ||= []);
  lt = Math.max(0, Math.min(c.dur, lt));
  const ex = L.find((f) => Math.abs(f.t - lt) < KF_NEAR);
  if (ex) ex.v = v; else { L.push({ t: lt, v }); L.sort((a, b) => a.t - b.t); }
}
export const kfAt = (c, k, t) => hasKf(c, k) && c.kf[k].find((f) => Math.abs(f.t - (t - c.start)) < KF_NEAR);
export function removeKf(c, k, t) {
  if (!hasKf(c, k)) return;
  const v = propAt(c, k, t);
  c.kf[k] = c.kf[k].filter((f) => Math.abs(f.t - (t - c.start)) >= KF_NEAR);
  if (!c.kf[k].length) { delete c.kf[k]; c[k] = v; }
}
export const kfTimes = (c) => (c.kf ? [...new Set(Object.values(c.kf).flat().map((f) => Math.round(f.t * 1000) / 1000))].sort((a, b) => a - b) : []);
// Klibi böldüğünde ya da başını kırptığında anahtar kareleri kaydır
export function shiftKf(c, dt) {
  if (!c.kf) return;
  for (const k of Object.keys(c.kf)) {
    const vStart = propAt({ ...c, start: 0 }, k, dt);
    const L = c.kf[k].map((f) => ({ ...f, t: f.t - dt })).filter((f) => f.t > 1e-4 && f.t <= c.dur + 1e-4);
    c.kf[k] = [{ t: 0, v: vStart }, ...L];
  }
}

// ---- Hız eğrisi ----
// c.curve: klibin başından sonuna eşit aralıklı hız çarpanları. Anlık hız = spd(c) * f(x), x: 0..1
export function curveF(k, x) {
  if (!k) return 1;
  const n = k.length - 1, u = clamp(x, 0, 1) * n, i = Math.min(n - 1, Math.floor(u)), f = u - i;
  return k[i] + (k[i + 1] - k[i]) * f;
}
// ∫0..x f  (x: 0..1), parçalı doğrusal eğri için kesin hesap
export function curveInt(k, x) {
  if (!k) return x;
  const n = k.length - 1, w = 1 / n;
  x = clamp(x, 0, 1);
  let s = 0, i = 0;
  for (; i < n && (i + 1) * w <= x; i++) s += w * (k[i] + k[i + 1]) / 2;
  if (i < n) { const f = (x - i * w) / w; s += w * (k[i] * f + (k[i + 1] - k[i]) * f * f / 2); }
  return s;
}
export const rateAt = (c, t) => spd(c) * (c.curve ? curveF(c.curve, (t - c.start) / c.dur) : 1);
export const srcAt = (c, t) => c.in + (c.curve ? spd(c) * c.dur * curveInt(c.curve, (t - c.start) / c.dur) : (t - c.start) * spd(c));
export const srcLen = (c) => (c.curve ? spd(c) * c.dur * curveInt(c.curve, 1) : c.dur * spd(c));
// Eğriyi uygula ya da kaldır (null). Kaynakta aynı bölüm oynar, klibin süresi değişir.
export function setCurve(c, k) {
  const m = media(c.mediaId);
  if (!m || (m.type !== 'video' && m.type !== 'audio')) return;
  const oldEnd = clipEnd(c), src = srcLen(c);
  c.curve = k && k.length > 1 ? k.map((v) => clamp(v, SPEED_MIN, SPEED_MAX)) : null;
  c.dur = Math.max(MIN_DUR, src / (spd(c) * (c.curve ? curveInt(c.curve, 1) : 1)));
  pushAfter(c, oldEnd);
}
// [a, b] aralığını (0..1) yeni bir eğri olarak al
export function sliceCurve(k, a, b, n = 24) {
  return Array.from({ length: n + 1 }, (_, j) => Math.round(curveF(k, a + (b - a) * j / n) * 1000) / 1000);
}
// Eğriyi sabit ortalama hıza çevir (süre aynı kalır)
export function flattenCurve(c) {
  if (!c.curve) return;
  c.speed = Math.round(spd(c) * curveInt(c.curve, 1) * 1000) / 1000;
  c.curve = null;
}
export const CURVES = [
  { id: 'montage', name: 'Montaj', k: [1, 1, 3, 3, 0.6, 0.6, 3, 3, 1] },
  { id: 'hero', name: 'Kahraman anı', k: [2.5, 2.5, 0.3, 0.3, 0.3, 2.5, 2.5] },
  { id: 'bullet', name: 'Mermi', k: [1.5, 1.5, 0.15, 0.15, 1.5, 1.5] },
  { id: 'jump', name: 'Sıçrama', k: [0.6, 0.6, 4, 4, 0.6, 0.6] },
  { id: 'flash', name: 'Hızlı giriş', k: [6, 3, 1, 1, 1, 1] },
  { id: 'flashOut', name: 'Hızlı çıkış', k: [1, 1, 1, 1, 3, 6] },
  { id: 'easeIn', name: 'Yavaştan hızlıya', k: [0.3, 0.6, 1, 2, 3.5] },
  { id: 'easeOut', name: 'Hızlıdan yavaşa', k: [3.5, 2, 1, 0.6, 0.3] },
];
// Kaynaktaki bir anın timeline zamanı (srcAt'in tersi)
export function timeAtSrc(c, src) {
  if (!c.curve) return c.start + (src - c.in) / spd(c);
  let lo = c.start, hi = c.start + c.dur;
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (srcAt(c, mid) < src) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}
