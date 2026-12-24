// SarıAiEdit — kare yakalama: kare dondurma ve kapak resmi.
import { state, media, edit, clipEnd, srcAt, splitClip, uid, emit, on, off } from './store.js';
import { addMediaRecord } from './media.js';
import * as engine from './engine.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const toBlob = (cv, type = 'image/png', q) => new Promise((r) => cv.toBlob(r, type, q));

// Klibin kaynağındaki kareyi tam çözünürlükte alır (efektler ve yazılar olmadan)
export async function sourceFrame(m, t) {
  const v = document.createElement('video');
  v.muted = true; v.preload = 'auto'; v.src = m.url;
  await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('Video okunamadı')); });
  v.currentTime = Math.min(Math.max(0, t), Math.max(0, (v.duration || m.duration) - 0.04));
  await new Promise((res) => { v.onseeked = res; setTimeout(res, 3000); });
  const cv = document.createElement('canvas');
  cv.width = v.videoWidth || m.width; cv.height = v.videoHeight || m.height;
  cv.getContext('2d').drawImage(v, 0, 0, cv.width, cv.height);
  v.removeAttribute('src'); v.load();
  return cv;
}

// Ekranda görünen bileşik kareyi (yazılar, çıkartmalar, efektler dahil) alır
export async function compositeFrame(t) {
  const was = state.time;
  if (state.playing) engine.pause();
  engine.seek(t);
  await sleep(450);
  engine.invalidate();
  await new Promise((res) => { const f = () => { off('frame', f); res(); }; on('frame', f); setTimeout(res, 1500); });
  const src = engine.canvas();
  const cv = document.createElement('canvas');
  cv.width = src.width; cv.height = src.height;
  cv.getContext('2d').drawImage(src, 0, 0);
  engine.seek(was);
  return cv;
}

// Oynatma kafasındaki kareyi dondurur: klibi böler, araya hareketsiz kare koyar, arkasındakileri kaydırır
export async function freezeFrame(c, t, len = 3) {
  const m = media(c.mediaId);
  if (!m || m.type !== 'video') throw new Error('Kare dondurma yalnızca videoda çalışır.');
  if (t < c.start || t > clipEnd(c)) throw new Error('Oynatma kafasını klibin üstüne getir.');
  const cv = await sourceFrame(m, srcAt(c, Math.min(t, clipEnd(c) - 0.01)));
  const blob = await toBlob(cv);
  const name = `${m.name.replace(/\.[a-z0-9]+$/i, '')} kare ${t.toFixed(1).replace('.', ',')} sn.png`;
  const file = new File([blob], name, { type: 'image/png' });
  const im = { id: uid('m'), name, type: 'image', url: URL.createObjectURL(file), file, size: file.size, path: null,
    duration: 0, width: cv.width, height: cv.height, thumb: '', strip: [], peaks: null, ready: false, error: null };
  state.media.push(im);
  emit('media');
  await addMediaRecord(im);
  let still = null;
  edit(() => {
    const eps = 1e-3;
    const atEdge = t >= clipEnd(c) - 0.05;
    const linked = state.clips.filter((x) => x.linkId === c.id);
    if (!atEdge && t > c.start + 0.05) { splitClip(c, t); linked.forEach((a) => splitClip(a, t)); }
    const insertAt = atEdge ? clipEnd(c) : t;
    const moveTracks = new Set([c.trackId, ...linked.map((a) => a.trackId)]);
    for (const x of state.clips) if (moveTracks.has(x.trackId) && x.start >= insertAt - eps) x.start += len;
    still = { id: uid('c'), mediaId: im.id, trackId: c.trackId, start: insertAt, in: 0, dur: len, volume: 1,
      opacity: c.opacity ?? 1, scale: c.scale ?? 1, x: c.x || 0, y: c.y || 0, rot: c.rot || 0,
      fx: c.fx ? { ...c.fx } : null, chroma: c.chroma ? { ...c.chroma } : null, frozen: true };
    state.clips.push(still);
    state.selected = still.id;
  });
  emit('select');
  return still;
}

export async function coverBlob(t) {
  const cv = await compositeFrame(t);
  return toBlob(cv, 'image/png');
}
