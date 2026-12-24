// SarıAiEdit — dışa aktarma. Tarayıcının MediaRecorder'ı ile timeline'ı gerçek zamanlı oynatıp kaydeder.
// Chrome ve Edge MP4 (H.264 + AAC) yazabilir; yazamayan tarayıcıda WebM'e düşer.
// Masaüstünde asıl yol frame-export.js'dir (kare kare işleme); burası yalnızca o çalışmazsa yedek olarak kullanılır.
import { state, duration } from './store.js';
import * as engine from './engine.js';

const TYPES = [
  ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'mp4'],
  ['video/mp4;codecs=avc1.4D401F,mp4a.40.2', 'mp4'],
  ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'mp4'],
  ['video/mp4;codecs=avc1.640028,opus', 'mp4'],
  ['video/mp4', 'mp4'],
  ['video/webm;codecs=vp9,opus', 'webm'],
  ['video/webm;codecs=vp8,opus', 'webm'],
  ['video/webm', 'webm'],
];

export function formats() {
  if (!window.MediaRecorder) return [];
  const out = [];
  for (const [type, ext] of TYPES) {
    if (out.some((f) => f.ext === ext)) continue;
    if (MediaRecorder.isTypeSupported(type)) out.push({ type, ext });
  }
  return out;
}

export async function exportVideo({ ext, quality = 'high', fps = 30, onProgress, signal }) {
  const d = duration();
  if (d <= 0) throw new Error('Timeline boş. Önce bir klip ekle.');
  const fmt = formats().find((f) => f.ext === ext) || formats()[0];
  if (!fmt) throw new Error('Bu tarayıcı video kaydetmeyi desteklemiyor. Chrome ya da Edge ile dene.');

  engine.pause();
  const hadProxy = engine.proxyOn();
  engine.setProxy(false); // dışa aktarmada asıl çözünürlük
  engine.seek(0);
  engine.unlockAudio();
  await engine.prime();

  const canvas = engine.canvas();
  const stream = canvas.captureStream(fps);
  const dest = engine.exportTap();
  dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));

  const px = state.project.w * state.project.h;
  const base = { high: 0.17, mid: 0.09, low: 0.045 }[quality] || 0.09; // piksel başına bit
  const rec = new MediaRecorder(stream, {
    mimeType: fmt.type,
    videoBitsPerSecond: Math.round(px * fps * base),
    audioBitsPerSecond: 192000,
  });
  const chunks = [];
  rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
  const stopped = new Promise((r) => { rec.onstop = r; });

  engine.setSpeakerMuted(true);
  engine.keepAlive(true);
  rec.start(500);
  engine.play();
  await new Promise((res) => {
    const iv = setInterval(() => {
      onProgress?.(Math.min(1, state.time / d));
      if (signal?.aborted) engine.pause();
      if (!state.playing) { clearInterval(iv); res(); }
    }, 100);
  });
  await new Promise((r) => setTimeout(r, 150)); // son kare kaydedilsin
  rec.stop();
  await stopped;
  engine.keepAlive(false);
  engine.setSpeakerMuted(false);
  engine.setProxy(hadProxy);
  stream.getVideoTracks().forEach((t) => t.stop());
  if (signal?.aborted) return null;
  return { blob: new Blob(chunks, { type: fmt.type.split(';')[0] }), ext: fmt.ext };
}
