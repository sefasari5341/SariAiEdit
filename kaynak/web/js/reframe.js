// SarıAiEdit — yatay videoyu dikey formata otomatik çevirme.
// Her klipte görüntünün "ilgi çeken" yerini (hareket ve ayrıntı) bulur, dikey kadrajı oraya kaydıran anahtar kareler yazar.
import { state, media, edit, emit, srcAt, clipEnd } from './store.js';

const SW = 160; // inceleme için küçültülmüş kare genişliği
const STEP = 0.4; // saniyede kaç örnek: 1 / STEP

async function openVideo(m) {
  const v = document.createElement('video');
  v.muted = true; v.preload = 'auto'; v.src = m.url;
  await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('Video okunamadı')); });
  return v;
}
const seekTo = (v, t) => new Promise((res) => { v.onseeked = res; v.currentTime = t; setTimeout(res, 2500); });

// Bir karede ilgi merkezinin yatay konumu (0..1) ve güveni
function interest(cur, prev, w, h) {
  const col = new Float32Array(w);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = (y * w + x) * 4;
      const l = cur[i] * 0.3 + cur[i + 1] * 0.59 + cur[i + 2] * 0.11;
      const lr = cur[i + 4] * 0.3 + cur[i + 5] * 0.59 + cur[i + 6] * 0.11;
      const ld = cur[i + w * 4] * 0.3 + cur[i + w * 4 + 1] * 0.59 + cur[i + w * 4 + 2] * 0.11;
      let e = Math.abs(l - lr) + Math.abs(l - ld);
      if (prev) { const lp = prev[i] * 0.3 + prev[i + 1] * 0.59 + prev[i + 2] * 0.11; e += 2.5 * Math.abs(l - lp); }
      // ten rengine yakın pikseller (yüzler) biraz daha ağır basar
      const r = cur[i], g = cur[i + 1], b = cur[i + 2];
      if (r > 95 && g > 40 && b > 20 && r > g && r > b && r - Math.min(g, b) > 15 && Math.abs(r - g) > 15) e += 25;
      // ortadaki şeyler biraz öncelikli
      col[x] += e * (1 - 0.35 * Math.abs(x / w - 0.5));
    }
  }
  let s = 0, sx = 0;
  for (let x = 0; x < w; x++) { s += col[x]; sx += col[x] * x; }
  return s > 0 ? { u: sx / s / w, wgt: s } : { u: 0.5, wgt: 0 };
}

function smooth(arr, k) {
  return arr.map((_, i) => {
    let s = 0, n = 0;
    for (let j = Math.max(0, i - k); j <= Math.min(arr.length - 1, i + k); j++) { const w = k + 1 - Math.abs(i - j); s += arr[j] * w; n += w; }
    return s / n;
  });
}

// Projeyi dikeye çevirir. onProgress(0..1)
export async function reframeVertical(onProgress = () => {}, target = { w: 1080, h: 1920 }) {
  const wasW = state.project.w, wasH = state.project.h;
  const clips = state.clips.filter((c) => {
    const m = media(c.mediaId);
    return m && (m.type === 'video' || m.type === 'image') && c.kind !== 'audio' && !c.box;
  });
  const plans = [];
  let done = 0;
  const total = clips.reduce((s, c) => s + (media(c.mediaId).type === 'video' ? c.dur : 0.5), 0) || 1;
  for (const c of clips) {
    const m = media(c.mediaId);
    const sw = m.width, sh = m.height;
    if (!sw || !sh) continue;
    const W = target.w, H = target.h;
    const fit = Math.min(W / sw, H / sh);
    const cover = Math.max(W / sw, H / sh);
    const scale = cover / fit;
    const dispW = sw * cover;
    const maxX = Math.max(0, (dispW - W) / 2 / W);
    if (maxX < 0.01) { plans.push({ c, scale, keys: [{ t: 0, v: 0 }] }); continue; }
    const pts = [];
    if (m.type === 'image') {
      const cv = document.createElement('canvas'); const h = Math.round(SW * sh / sw); cv.width = SW; cv.height = h;
      const g = cv.getContext('2d', { willReadFrequently: true });
      g.drawImage(m.img, 0, 0, SW, h);
      pts.push({ t: 0, ...interest(g.getImageData(0, 0, SW, h).data, null, SW, h) });
      done += 0.5;
    } else {
      const v = await openVideo(m);
      const h = Math.max(8, Math.round(SW * sh / sw));
      const cv = document.createElement('canvas'); cv.width = SW; cv.height = h;
      const g = cv.getContext('2d', { willReadFrequently: true });
      let prev = null;
      for (let lt = 0; lt <= c.dur + 1e-3; lt += STEP) {
        const st = Math.max(0, srcAt(c, c.start + Math.min(lt, c.dur - 0.02)));
        await seekTo(v, Math.max(0, st - 0.08));
        g.drawImage(v, 0, 0, SW, h);
        const p0 = g.getImageData(0, 0, SW, h).data;
        await seekTo(v, st);
        g.drawImage(v, 0, 0, SW, h);
        const cur = g.getImageData(0, 0, SW, h).data;
        pts.push({ t: Math.min(lt, c.dur), ...interest(cur, p0 || prev, SW, h) });
        prev = cur;
        done += STEP;
        onProgress(Math.min(0.99, done / total));
      }
      v.removeAttribute('src'); v.load();
    }
    // zayıf karelerde bir öncekine yaslan, sonra yumuşat
    const maxW = Math.max(...pts.map((p) => p.wgt)) || 1;
    let last = 0.5;
    const us = pts.map((p) => { const a = Math.min(1, p.wgt / maxW * 2); last = last * (1 - a) + p.u * a; return last; });
    const sm = smooth(us, 3);
    // kadraj merkezi u'yu gösterecek x kayması
    const xs = sm.map((u) => Math.max(-maxX, Math.min(maxX, (0.5 - u) * dispW / W)));
    // gereksiz anahtar kareleri at: kamera ancak belirgin değişimde kayar
    const keys = [];
    xs.forEach((x, i) => {
      const t = pts[i].t;
      if (!keys.length || i === xs.length - 1 || Math.abs(x - keys[keys.length - 1].v) > maxX * 0.12) keys.push({ t, v: Math.round(x * 1000) / 1000 });
    });
    plans.push({ c, scale, keys });
  }
  edit(() => {
    state.project.w = target.w; state.project.h = target.h;
    for (const { c, scale, keys } of plans) {
      c.scale = scale; c.y = 0;
      c.kf = c.kf || {};
      delete c.kf.scale; delete c.kf.y;
      if (keys.length > 1) { c.kf.x = keys; c.x = keys[0].v; } else { delete c.kf.x; c.x = keys[0].v; }
      if (!Object.keys(c.kf).length) delete c.kf;
      c.reframed = true;
    }
  });
  emit('project');
  onProgress(1);
  return { clips: plans.length, keys: plans.reduce((s, p) => s + p.keys.length, 0), from: `${wasW}×${wasH}` };
}

export const clipCount = () => state.clips.filter((c) => { const m = media(c.mediaId); return m && (m.type === 'video' || m.type === 'image') && clipEnd(c) > c.start; }).length;
