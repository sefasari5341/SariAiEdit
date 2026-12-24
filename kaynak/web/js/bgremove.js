// Arka plan silme: MediaPipe kişi ayırma modeli (Apache 2.0) cihaz üzerinde, internetsiz çalışır.
// Her karede kişinin maskesini çıkarır, arka planı şeffaf yapar; alttaki katman görünür.
const BASE = new URL('../vendor/mediapipe/', import.meta.url).href;
let seg = null, loading = null, failed = false, tick = 0;
const cache = new Map(); // clipId -> { key, cv }
let maskCv = null;

export const bgReady = () => !!seg;
export const bgFailed = () => failed;

export function loadSegmenter() {
  if (seg || loading) return loading || Promise.resolve(seg);
  loading = (async () => {
    const V = await import(BASE + 'vision_bundle.mjs');
    const files = await V.FilesetResolver.forVisionTasks(BASE + 'wasm');
    const opts = (delegate) => ({
      baseOptions: { modelAssetPath: BASE + 'selfie_segmenter.tflite', delegate },
      runningMode: 'VIDEO', outputConfidenceMasks: true, outputCategoryMask: false,
    });
    try { seg = await V.ImageSegmenter.createFromOptions(files, opts('GPU')); }
    catch { seg = await V.ImageSegmenter.createFromOptions(files, opts('CPU')); }
    return seg;
  })().catch((err) => { failed = true; loading = null; console.warn('Arka plan silme yüklenemedi:', err); return null; });
  return loading;
}

// src: video ya da resim; sw/sh kaynak boyutu. Hazır değilse null döner (çağıran orijinali çizer).
export function bgRemoved(src, sw, sh, c, key, onReady, cap = 1920) {
  if (!seg) {
    if (!failed) loadSegmenter().then((s) => { if (s) onReady(); });
    return null;
  }
  let e = cache.get(c.id);
  if (e && e.key === key) return e.cv;
  if (!e) { e = { key: null, cv: document.createElement('canvas') }; cache.set(c.id, e); }
  let res;
  try { res = seg.segmentForVideo(src, (tick += 33)); } catch (err) { console.warn(err); return null; }
  const m = res.confidenceMasks && res.confidenceMasks[0];
  if (!m) { res.close?.(); return null; }
  const mw = m.width, mh = m.height, conf = m.getAsFloat32Array();
  if (!maskCv) maskCv = document.createElement('canvas');
  if (maskCv.width !== mw || maskCv.height !== mh) { maskCv.width = mw; maskCv.height = mh; }
  const mg = maskCv.getContext('2d');
  const id = mg.createImageData(mw, mh), d = id.data;
  for (let i = 0; i < conf.length; i++) {
    const v = Math.min(1, Math.max(0, (conf[i] - 0.25) / 0.5)); // yumuşak eşik
    d[i * 4 + 3] = v * v * (3 - 2 * v) * 255;
  }
  mg.putImageData(id, 0, 0);
  res.close?.();
  const k = Math.min(1, cap / Math.max(sw, sh));
  const w = Math.round(sw * k), h = Math.round(sh * k);
  const cv = e.cv;
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  const g = cv.getContext('2d');
  g.globalCompositeOperation = 'source-over';
  g.clearRect(0, 0, w, h);
  g.drawImage(src, 0, 0, w, h);
  g.globalCompositeOperation = 'destination-in';
  g.imageSmoothingQuality = 'high';
  g.filter = `blur(${Math.max(1, Math.round(w / 640))}px)`;
  g.drawImage(maskCv, 0, 0, w, h);
  g.filter = 'none';
  g.globalCompositeOperation = 'source-over';
  e.key = key;
  return cv;
}
export function dropBg(clipId) { cache.delete(clipId); }
