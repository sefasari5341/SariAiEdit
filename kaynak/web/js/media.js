// SarıAiEdit — medya içe aktarma, süre/çözünürlük okuma, küçük resimler ve ses dalgası.
import { state, uid, emit } from './store.js';

const VIDEO_EXT = /\.(mp4|webm|mov|m4v|mkv|ogv)$/i;
const AUDIO_EXT = /\.(mp3|wav|ogg|oga|m4a|aac|flac|opus|weba)$/i;
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp|svg|avif)$/i;

export function kindOf(f) {
  const t = f.type || '';
  if (t.startsWith('video/') || VIDEO_EXT.test(f.name)) return 'video';
  if (t.startsWith('audio/') || AUDIO_EXT.test(f.name)) return 'audio';
  if (t.startsWith('image/') || IMAGE_EXT.test(f.name)) return 'image';
  return null;
}

function once(el, ev, ms = 8000) {
  return new Promise((res, rej) => {
    const done = (fn, v) => { clearTimeout(tm); el.removeEventListener(ev, ok); el.removeEventListener('error', bad); fn(v); };
    const ok = () => done(res);
    const bad = () => done(rej, el.error || new Error('Dosya okunamadı'));
    const tm = setTimeout(() => done(res), ms);
    el.addEventListener(ev, ok);
    el.addEventListener('error', bad);
  });
}

export async function importFiles(list) {
  const added = [], skipped = [];
  for (const f of list) {
    const type = kindOf(f);
    if (!type) { skipped.push(f.name); continue; }
    let path = null;
    try { path = (window.sae && window.sae.pathOf && window.sae.pathOf(f)) || null; } catch { path = null; }
    const m = { id: uid('m'), name: f.name, type, url: URL.createObjectURL(f), file: f, size: f.size, path,
      duration: 0, width: 0, height: 0, thumb: '', strip: [], peaks: null, ready: false, error: null };
    state.media.push(m);
    added.push(m);
  }
  if (added.length) emit('media');
  if (skipped.length) emit('toast', 'Desteklenmeyen dosya: ' + skipped.join(', '));
  await Promise.all(added.map(async (m) => {
    try { await probe(m); m.ready = true; }
    catch { m.error = 'Bu dosya açılamadı'; emit('toast', `${m.name} açılamadı. Tarayıcı bu biçimi desteklemiyor olabilir.`); }
    emit('media');
  }));
  return added.filter((m) => m.ready);
}

// Kayıtlı projeden gelen medya: yerinden yüklenip hazırlanır
export async function addMediaRecord(m) {
  try { await probe(m); m.ready = true; }
  catch { m.error = 'Bu dosya açılamadı'; }
  emit('media');
  return m;
}

export function removeMedia(id) {
  const m = state.media.find((x) => x.id === id);
  if (!m) return;
  URL.revokeObjectURL(m.url);
  state.media = state.media.filter((x) => x.id !== id);
  emit('media');
}

async function probe(m) {
  if (m.type === 'image') return probeImage(m);
  if (m.type === 'audio') return probeAudio(m);
  return probeVideo(m);
}

async function probeImage(m) {
  const img = new Image();
  img.src = m.url;
  await img.decode();
  m.img = img;
  m.width = img.naturalWidth || 1280;
  m.height = img.naturalHeight || 720;
  m.thumb = m.url;
}

async function probeAudio(m) {
  const a = document.createElement('audio');
  a.preload = 'metadata';
  a.src = m.url;
  await once(a, 'loadedmetadata');
  m.duration = await realDuration(a);
  a.removeAttribute('src'); a.load();
  ensurePeaks(m); // arka planda
}

async function probeVideo(m) {
  const v = document.createElement('video');
  v.muted = true; v.preload = 'auto'; v.playsInline = true;
  v.src = m.url;
  await once(v, 'loadedmetadata');
  m.duration = await realDuration(v);
  m.width = v.videoWidth; m.height = v.videoHeight;
  if (!m.width) { // görüntüsü olmayan dosya: ses olarak davran
    m.type = 'audio';
    v.removeAttribute('src'); v.load();
    ensurePeaks(m);
    return;
  }
  // İlk kare küçük resim
  const cw = 192, ch = Math.max(1, Math.round(cw * m.height / m.width));
  const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
  const g = cv.getContext('2d');
  const grab = async (t) => {
    v.currentTime = Math.min(Math.max(0, t), Math.max(0, m.duration - 0.05));
    await once(v, 'seeked', 3000);
    g.drawImage(v, 0, 0, cw, ch);
    return cv.toDataURL('image/jpeg', 0.72);
  };
  m.thumb = await grab(Math.min(0.5, m.duration / 2));
  // Film şeridi arka planda üretilir
  (async () => {
    const n = Math.max(1, Math.min(30, Math.ceil(m.duration / 2)));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) * m.duration / n;
      try { m.strip.push({ t, url: await grab(t) }); } catch { break; }
      if (i % 5 === 4 || i === n - 1) emit('strip', m.id);
    }
    v.removeAttribute('src'); v.load();
  })();
}

// MediaRecorder ile kaydedilmiş bazı WebM dosyalarında süre "Infinity" gelir.
async function realDuration(el) {
  if (isFinite(el.duration) && el.duration > 0) return el.duration;
  el.currentTime = 1e7;
  await once(el, 'durationchange', 4000);
  const d = isFinite(el.duration) ? el.duration : 0;
  el.currentTime = 0;
  return d || 1;
}

// Ses dalgası tepeleri (saniyede 100). Video dosyaları için gerektiğinde hesaplanır.
export function ensurePeaks(m) {
  if (m.peaks) return Promise.resolve(m.peaks);
  if (!m.peaksPromise) m.peaksPromise = computePeaks(m).then(() => m.peaks);
  return m.peaksPromise;
}

async function computePeaks(m) {
  // Masaüstünde dosyanın yolu varsa FFmpeg ile hesapla: dosyayı belleğe almadan, her boyutta
  if (m.path && window.sae && window.sae.peaks) {
    try {
      const b = await window.sae.peaks(m.path);
      if (b && b.byteLength) {
        const u8 = b instanceof Uint8Array ? b : new Uint8Array(b);
        m.peaks = new Float32Array(u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength));
        emit('strip', m.id);
        return;
      }
    } catch { /* aşağıdaki yola düş */ }
  }
  if (m.size > 600 * 1024 * 1024 || (!m.size && m.path)) return;
  try {
    const buf = await m.file.arrayBuffer();
    const ctx = new OfflineAudioContext(1, 1, 44100);
    const audio = await ctx.decodeAudioData(buf);
    const per = Math.max(1, Math.floor(audio.sampleRate / 100)); // saniyede 100 tepe
    const n = Math.ceil(audio.length / per);
    const peaks = new Float32Array(n);
    const chans = [];
    for (let c = 0; c < Math.min(2, audio.numberOfChannels); c++) chans.push(audio.getChannelData(c));
    for (let i = 0; i < n; i++) {
      let mx = 0;
      const a = i * per, b = Math.min(audio.length, a + per);
      for (const d of chans) for (let j = a; j < b; j += 4) { const v = Math.abs(d[j]); if (v > mx) mx = v; }
      peaks[i] = mx;
    }
    m.peaks = peaks;
    emit('strip', m.id);
  } catch { /* dalga formu çizilemezse ses yine çalar */ }
}
