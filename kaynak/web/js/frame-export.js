// SarıAiEdit — masaüstünde kare kare dışa aktarma.
// Timeline'ın her karesi kendi anında, kaynak dosyadan asıl çözünürlükte açılıp işlenir. Ağır bir kare varsa
// beklenir, hiçbir kare atlanmaz. Görüntü yalnızca bir kez, doğrudan son MP4 dosyasına sıkıştırılır.
import { state, media, duration, track } from './store.js';
import * as engine from './engine.js';
import { loadSegmenter } from './bgremove.js';
import { sourceInfo, resetSources, nearRate, openClip } from './frame-source.js';
import { Nv12Reader } from './nv12.js';
import { renderAudio } from './audio-render.js';

export const canFrameExport = () => !!(window.sae && window.sae.xBegin);

// Otomatik kare hızı: timeline'da en uzun yer kaplayan kaynağın kendi hızı
export async function autoRate() {
  const sum = new Map();
  for (const c of state.clips) {
    const m = media(c.mediaId), tk = track(c.trackId);
    if (!m || !m.ready || m.type !== 'video' || !tk || tk.hidden) continue;
    const i = await sourceInfo(m);
    const r = i && i.avg > 20 ? nearRate(i.avg, 0.04) : null;
    const k = r ? (r[0] / r[1] > 61 ? '60/1' : r.join('/')) : '30/1';
    sum.set(k, (sum.get(k) || 0) + c.dur);
  }
  const best = [...sum].sort((a, b) => b[1] - a[1])[0];
  return (best ? best[0] : '30/1').split('/').map(Number);
}

// target: kısa kenarın piksel sayısı (480, 720, 1080, 1440, 2160, 4320) ya da 1 = proje boyutu
export function outputSize(target) {
  let { w, h } = state.project;
  if (target > 1) { const k = target / Math.min(w, h); w *= k; h *= k; }
  return { w: Math.max(2, Math.round(w / 2) * 2), h: Math.max(2, Math.round(h / 2) * 2) };
}

class EncoderError extends Error {}
const aborted = () => new DOMException('iptal', 'AbortError');

// onStage(metin), onProgress(0..1, bilgi), onCanvas(tuval): canlı küçük görüntü için
// codec: denenecek kodlayıcılar (dizi) ya da tek kodlayıcı adı
// video: video dosyası istensin mi · withAudio: videonun içinde ses olsun mu
// audio: { format } yalnızca ses dosyası · gif: { height, fps } · format: mp4 | mov · br: özel bit hızı
// Dönen: { path, size, used, w, h, frames, fps, audio, gif } ya da iptalde null
export async function exportFrames({ codec, quality, br = null, target = 1, fps = null, format = 'mp4', video = true, withAudio = true, audio = null, gif = null, upscale = null, upscaleFrom = 1080, loudnorm, signal, onStage, onProgress, onCanvas }) {
  const d = duration();
  if (d <= 0) throw new Error('Timeline boş. Önce bir klip ekle.');
  const chk = () => { if (signal?.aborted) throw aborted(); };
  engine.pause();
  const killOnAbort = () => { window.sae.cancelJob(); window.sae.xEnd(); };
  let done = false;
  try {
    onStage?.('Hazırlanıyor');
    const b = await window.sae.xBegin();
    if (!b.ok) throw new Error(b.error);
    signal?.addEventListener('abort', killOnAbort);
    const rate = fps || await autoRate();
    const f = rate[0] / rate[1], N = Math.max(1, Math.round(d * f)), total = N / f;
    // Netleştirme açıkken (4K) kareler kaynağın boyutunda (720p/1080p) işlenir, sonra yapay zekâ ile 4K'ya büyütülür
    const up = upscale && video && target === 2160 ? upscale : null;
    const { w: W, h: H } = outputSize(up ? upscaleFrom || 1080 : target);
    const big = up ? outputSize(target) : null;

    await document.fonts?.ready;
    await Promise.all([...(document.fonts || [])].map((x) => x.load().catch(() => {})));
    if (state.clips.some((c) => c.bgRemove)) await loadSegmenter();
    chk();

    const needVideo = video || !!gif;
    let hasAudio = false, audioOut = null;
    if (withAudio || audio) {
      onStage?.('Ses hazırlanıyor');
      hasAudio = await renderAudio(total, (p) => onProgress?.(p * (needVideo ? 0.04 : 0.8)), signal);
      chk();
    }
    if (audio) {
      if (!hasAudio) throw new Error('Projede ses yok. Yalnızca ses dışa aktarılamaz.');
      onStage?.('Ses dosyası yazılıyor');
      const r = await window.sae.xAudioOut({ format: audio.format, loudnorm, quality });
      chk();
      if (!r.ok) throw new Error('Ses dosyası oluşturulamadı: ' + (r.error || ''));
      audioOut = { path: r.path, size: r.size, format: audio.format };
      onProgress?.(needVideo ? 0.05 : 1);
    }
    if (!needVideo) { done = true; return { audio: audioOut, w: W, h: H, fps: f }; }

    // Ekran kartı kodlayıcısı bu boyutta çalışmazsa işlemci
    let tries = Array.isArray(codec) ? [...codec] : codec === 'libx264' ? ['libx264'] : [codec, 'libx264'], last = null;
    for (const enc of tries) {
      const base = { codec: enc, quality, br, format, noAudio: !withAudio, rate: rate.join('/'), cw: W, w: Math.ceil(W / 4) * 4, h: H, loudnorm, hasAudio };
      // Netleştirmede ara video en yüksek kalitede yazılır; asıl ayarlar 4K dosyaya uygulanır
      const o = up ? { ...base, quality: 'high', br: null } : base;
      const pr = await window.sae.xProbe(o);
      const prBig = up && pr.ok ? await window.sae.xProbe({ ...base, cw: big.w, w: Math.ceil(big.w / 4) * 4, h: big.h }) : null;
      chk();
      if (!pr.ok || (prBig && !prBig.ok)) { last = new Error((prBig || pr).error || 'kodlayıcı açılamadı'); continue; }
      try {
        await renderFrames({ o: { ...o, v: pr.v }, W, H, N, f, rate, chk, signal, onStage, onProgress, onCanvas });
        let r = await window.sae.xFinish();
        chk();
        if (!r.ok) throw new EncoderError(r.error);
        if (up) {
          onStage?.('Yapay zekâ ile netleştiriliyor (uzun sürer)');
          onProgress?.(0);
          r = await window.sae.xUpscale({ mode: up, w: big.w, h: big.h, rate: rate.join('/'), duration: total, v: prBig.v, codec: enc, cover: !!o.cover }, (p) => onProgress?.(p));
          chk();
          if (!r.ok) throw new Error('Netleştirme yapılamadı: ' + (r.error || ''));
        }
        let gifOut = null;
        if (gif) {
          onStage?.('GIF hazırlanıyor');
          onProgress?.(0);
          const g = await window.sae.xGif({ height: gif.height, fps: gif.fps || 15, duration: total }, (p) => onProgress?.(p));
          chk();
          if (!g.ok) throw new Error('GIF oluşturulamadı: ' + (g.error || ''));
          gifOut = { path: g.path, size: g.size };
        }
        done = true;
        return { path: r.path, size: r.size, used: enc, w: big ? big.w : W, h: big ? big.h : H, frames: N, fps: f, audio: audioOut, gif: gifOut, video };
      } catch (err) {
        chk();
        if (!(err instanceof EncoderError)) throw err;
        console.warn('Kodlayıcı durdu:', enc, err);
        last = err;
        // kanal açılamadıysa aynı kodlayıcıyla bir kez daha dene
        if (/kanalı/.test(err.message) && !tries.retried) { tries.retried = true; tries.splice(tries.indexOf(enc) + 1, 0, enc); }
      }
    }
    throw last || new Error('Kodlayıcı açılamadı.');
  } catch (err) {
    if (signal?.aborted) return null;
    throw err;
  } finally {
    signal?.removeEventListener('abort', killOnAbort);
    resetSources();
    if (!done) await window.sae.xEnd().catch(() => {});
  }
}

const openPort = () => {
  let on;
  const p = new Promise((res, rej) => {
    const tm = setTimeout(() => { removeEventListener('message', on); rej(new EncoderError('Kodlayıcı kanalı açılamadı.')); }, 60000);
    on = (e) => { if (e.source === window && e.data === 'sae:xPort' && e.ports[0]) { clearTimeout(tm); removeEventListener('message', on); res(e.ports[0]); } };
    addEventListener('message', on);
  });
  p.catch(() => {});
  return p;
};

async function renderFrames({ o, W, H, N, f, rate, chk, signal, onStage, onProgress, onCanvas }) {
  const at = (n) => n * rate[1] / rate[0];
  const canvas = engine.beginOffline(W, H);
  const open = new Map(); // clipId -> Promise<kareler>
  let nv = null, port = null;
  const closeAll = () => { for (const p of open.values()) p.then((k) => k.close()).catch(() => {}); open.clear(); };
  try {
    // Kapak resmi: seçilen anın tam çözünürlüklü karesi
    if (state.project.cover) {
      const t = Math.min(state.project.cover.t, Math.max(0, duration() - 1e-3));
      await drawSingle(t);
      const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
      if (blob) o.cover = new Uint8Array(await blob.arrayBuffer());
      chk();
    }
    // Hangi klibin hangi anlarda karesi gerekecek
    const needs = new Map(), firstAt = new Map(), lastAt = new Map();
    for (let n = 0; n < N; n++) for (const c of engine.videoClipsAt(at(n))) {
      if (!needs.has(c.id)) { needs.set(c.id, { c, times: [] }); firstAt.set(c.id, n); }
      needs.get(c.id).times.push(at(n));
      lastAt.set(c.id, n);
    }
    const order = [...needs.keys()].sort((a, b) => firstAt.get(a) - firstAt.get(b));
    let nextOpen = 0;

    nv = new Nv12Reader(W, H);
    const pp = openPort();
    const st = await window.sae.xStart(o);
    if (!st.ok) throw new EncoderError(st.error);
    port = await pp;
    let unacked = 0, encErr = null, wake = null;
    port.onmessage = (e) => { if (e.data && e.data.err) encErr = e.data.err; unacked--; wake?.(); };
    signal?.addEventListener('abort', () => wake?.());
    const room = async (max) => {
      while (unacked > max && !encErr) { chk(); await new Promise((r) => { wake = r; setTimeout(r, 1000); }); wake = null; }
      chk();
      if (encErr) throw new EncoderError(encErr);
    };
    const buf = new Uint8Array(nv.size), jobs = [];
    const flush = async () => { await room(2); await nv.read(jobs.shift(), buf); port.postMessage(buf); unacked++; };

    onStage?.(o.codec === 'libx264' ? 'Kareler işleniyor (işlemci)' : 'Kareler işleniyor (ekran kartı)');
    let shown = 0;
    for (let n = 0; n < N; n++) {
      chk();
      while (nextOpen < order.length && firstAt.get(order[nextOpen]) <= n + 20) { // sıradaki klibi önceden aç
        const x = needs.get(order[nextOpen++]);
        const p = openClip(x.c, media(x.c.mediaId), x.times);
        p.catch(() => {});
        open.set(x.c.id, p);
      }
      const frames = new Map();
      await Promise.all(engine.videoClipsAt(at(n)).map(async (c) => { frames.set(c.id, await (await open.get(c.id)).next()); }));
      chk();
      engine.drawOffline(at(n), frames);
      if (nv.busy) await flush();
      jobs.push(nv.submit(canvas));
      if (jobs.length > 1) await flush();
      for (const [id, p] of open) if (lastAt.get(id) <= n) { open.delete(id); (await p).close(); }
      const now = performance.now();
      if (now - shown > 150 || n === N - 1) { shown = now; onProgress?.(0.04 + 0.95 * (n + 1) / N, { n: n + 1, N }); onCanvas?.(canvas); }
    }
    while (jobs.length) await flush();
    await room(0);
    onStage?.('Dosya tamamlanıyor');
  } finally {
    closeAll();
    try { port?.close(); } catch { /* yok say */ }
    nv?.close();
    engine.endOffline();
  }
}

// Tek bir anın karesi (dışa aktarma tuvali açıkken)
async function drawSingle(t) {
  const frames = new Map(), used = [];
  for (const c of engine.videoClipsAt(t)) {
    const k = await openClip(c, media(c.mediaId), [t]);
    used.push(k);
    frames.set(c.id, await k.next());
  }
  engine.drawOffline(t, frames);
  used.forEach((k) => k.close());
}

// Bir anın tam çözünürlüklü bileşik karesi (kapak resmi için)
export async function frameBlob(t, target = 1) {
  const { w, h } = outputSize(target);
  if (state.clips.some((c) => c.bgRemove)) await loadSegmenter();
  const canvas = engine.beginOffline(w, h);
  try { await drawSingle(t); return await new Promise((r) => canvas.toBlob(r, 'image/png')); }
  finally { engine.endOffline(); }
}
