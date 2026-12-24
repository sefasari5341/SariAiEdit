// SarıAiEdit — dışa aktarma için kaynak kareler.
// Her klip için "şu anda ekranda hangi kaynak kare olmalı" listesi baştan bellidir. Kareler dosyadan sırayla,
// asıl çözünürlükte açılır ve hazır olana kadar beklenir. Dosya bu yolla açılamazsa <video> öğesi
// istenen ana sarılarak aynı iş yapılır (daha yavaş, ama yine kare atlamaz).
import { clipEnd, srcAt, rateAt } from './store.js';

let MB = null;
const lib = async () => (MB ||= await import(new URL('../vendor/mediabunny/mediabunny.min.mjs', import.meta.url).href));

const COMMON = [[24000, 1001], [24, 1], [25, 1], [30000, 1001], [30, 1], [48, 1], [50, 1], [60000, 1001], [60, 1], [100, 1], [120000, 1001], [120, 1]];
export const RATES = COMMON;
// Ölçülen hıza en yakın bilinen kare hızı (yoksa null)
export function nearRate(v, tol = 0.02) {
  let best = null, bd = tol;
  for (const r of COMMON) { const d = Math.abs(v / (r[0] / r[1]) - 1); if (d < bd) { bd = d; best = r; } }
  return best;
}

// Klibin timeline'ın t anındaki kaynak zamanı. Klip bittikten sonra (geçiş kuyruğunda) son hızıyla sürer.
export function sourceTime(c, t) {
  const end = clipEnd(c);
  return t <= end ? srcAt(c, t) : srcAt(c, end) + (t - end) * rateAt(c, end);
}

const infos = new Map(); // mediaId -> bilgi (bir dışa aktarma boyunca)
export function resetSources() {
  for (const p of infos.values()) p.then((i) => i?.input?.dispose?.()).catch(() => {});
  infos.clear();
}
// Dosyanın görüntü bilgisi: açılabiliyor mu, kare hızı, ilk karenin zamanı
export function sourceInfo(m) {
  if (!infos.has(m.id)) infos.set(m.id, readInfo(m).catch((err) => { console.warn('Kaynak doğrudan açılamadı:', m.name, err); return null; }));
  return infos.get(m.id);
}
async function readInfo(m) {
  const { Input, BlobSource, UrlSource, ALL_FORMATS } = await lib();
  const input = new Input({ source: m.file instanceof Blob ? new BlobSource(m.file) : new UrlSource(m.url), formats: ALL_FORMATS });
  try {
    const vt = await input.getPrimaryVideoTrack();
    if (!vt) throw new Error('görüntü yok');
    // <video> öğesinde ve FFmpeg'de 0 anı, dosyadaki ilk paketin zamanıdır
    const origin = Math.max(0, await input.getFirstTimestamp());
    const { averagePacketRate: avg } = await vt.computePacketStats(200);
    const rate = nearRate(avg);
    // Sabit kare hızlı mı? Baştaki kareler ve son kare tam ızgaraya oturuyorsa evet.
    let grid = null;
    if (rate) {
      const f = rate[0] / rate[1], t0 = await vt.getFirstTimestamp();
      const { EncodedPacketSink } = await lib();
      const sink = new EncodedPacketSink(vt);
      const ts = [];
      for await (const p of sink.packets(undefined, undefined, { metadataOnly: true })) { ts.push(p.timestamp); if (ts.length >= 120) break; }
      const last = await sink.getPacket(Infinity, { metadataOnly: true });
      if (last) ts.push(last.timestamp);
      const off = ts.reduce((a, x) => Math.max(a, Math.abs((x - t0) * f - Math.round((x - t0) * f))), 0);
      if (off < 0.12) grid = { f, t0 };
    }
    const direct = await vt.canDecode() && !(await vt.canBeTransparent());
    return { input, track: vt, origin, avg, grid, direct };
  } catch (err) { input.dispose?.(); throw err; }
}

// Çekilecek an: sabit kare hızlı dosyada istenen karenin tam ortası alınır, böylece dosyadaki yuvarlama
// farkları kare atlatmaz ya da çiftletmez. Diğerlerinde 1 ms pay yeter.
function pick(info, s) {
  let x = Math.max(0, s) + (info?.origin || 0);
  if (info?.grid) { const { f, t0 } = info.grid; return Math.max(0, Math.floor((x - t0) * f + 0.02)) / f + t0 + 0.5 / f; }
  return x + 0.001;
}

const sized = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

// Bir klibin kareleri. times: ihtiyaç duyulan timeline anları (artan sırada)
export async function openClip(c, m, times) {
  const info = await sourceInfo(m);
  const el = { videoWidth: m.width, videoHeight: m.height };
  let i = 0, cur = null, it = null, vid = null, cv = null;

  const startDirect = async () => {
    const { VideoSampleSink } = await lib();
    const t0 = await info.track.getFirstTimestamp();
    const gen = function* () { for (let k = i; k < times.length; k++) yield Math.max(t0, pick(info, sourceTime(c, times[k]))); };
    it = new VideoSampleSink(info.track).samplesAtTimestamps(gen());
  };
  const fromSample = (s) => {
    const key = s.timestamp;
    if (cur && cur.key === key) { s.close(); return cur; }
    if (!s.rotation && !s.flip && s.displayWidth === m.width && s.displayHeight === m.height) {
      const f = s.toVideoFrame(); s.close();
      return { el, src: f, key, close: () => f.close() };
    }
    cv ||= sized(m.width, m.height); // yan çekilmiş ya da kare olmayan pikselli video
    const g = cv.getContext('2d');
    g.clearRect(0, 0, cv.width, cv.height);
    s.draw(g, 0, 0, cv.width, cv.height); s.close();
    return { el, src: cv, key, close() {} };
  };

  const startVideo = async () => {
    vid = document.createElement('video');
    vid.muted = true; vid.preload = 'auto'; vid.playsInline = true; vid.src = m.url;
    await wait(vid, 'loadeddata', () => vid.readyState >= 2);
  };
  const seekTo = async (x) => {
    const max = Math.max(0, (isFinite(vid.duration) ? vid.duration : m.duration) - 0.001);
    x = Math.min(Math.max(0, x), max);
    if (Math.abs(vid.currentTime - x) < 1e-6 && vid.readyState >= 2 && !vid.seeking) return;
    const p = wait(vid, 'seeked');
    vid.currentTime = x;
    await p;
    if (vid.readyState < 2) await wait(vid, 'canplay', () => vid.readyState >= 2);
  };

  if (info?.direct) await startDirect(); else await startVideo();

  return {
    mode: () => (it ? 'direct' : 'video'),
    async next() {
      const t = times[i];
      if (it) {
        try {
          const r = await it.next();
          i++;
          if (r.done) throw new Error('kare akışı erken bitti');
          if (r.value) { const n = fromSample(r.value); if (n !== cur) { cur?.close(); cur = n; } }
          if (!cur) throw new Error('kare bulunamadı');
          return cur;
        } catch (err) {
          console.warn('Kare doğrudan açılamadı, video öğesine geçiliyor:', m.name, err);
          it.return?.().catch(() => {}); it = null;
          i = times.indexOf(t);
          cur?.close(); cur = null;
          await startVideo();
        }
      }
      i++;
      const x = pick(info, sourceTime(c, t)) - (info?.origin || 0);
      await seekTo(x);
      return { el, src: vid, key: vid.currentTime, close() {} };
    },
    close() {
      it?.return?.().catch(() => {});
      cur?.close(); cur = null;
      if (vid) { vid.removeAttribute('src'); vid.load(); }
    },
  };
}

function wait(el, ev, ready, ms = 20000) {
  if (ready && ready()) return Promise.resolve();
  return new Promise((res, rej) => {
    const end = (fn, v) => { clearTimeout(tm); el.removeEventListener(ev, ok); el.removeEventListener('error', bad); fn(v); };
    const ok = () => end(res), bad = () => end(rej, new Error('Video okunamadı'));
    const tm = setTimeout(() => end(rej, new Error('Video karesi zamanında gelmedi')), ms);
    el.addEventListener(ev, ok); el.addEventListener('error', bad);
  });
}
