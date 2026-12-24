// SarıAiEdit — masaüstünde klip işleme: gürültü azaltma, vokal/müzik ayırma, ters oynatma, görüntü sabitleme.
// Ağır işleri ana süreçteki FFmpeg ve internetsiz yapay zekâ işçileri yapar; burada yalnızca sonucu timeline'a yerleştiriyoruz.
import { state, media, edit, addTrack, overlaps, copyClip, uid, emit, clipKind, srcLen } from './store.js';
import { addMediaRecord, kindOf } from './media.js';
import { isDesktop } from './platform.js';

export const canJobs = () => isDesktop() && !!(window.sae && window.sae.ffjob && window.sae.aijob);

let running = false;
export const jobRunning = () => running;

const baseName = (n) => String(n || 'ses').replace(/\.[a-z0-9]+$/i, '');

// Diskteki bir dosyayı medya kutusuna ekler (program içinde oluşturulan dosyalar için)
export async function importPath(path, name) {
  const url = window.sae.fileUrl(path);
  const file = { name, size: 0, type: '', path, arrayBuffer: () => fetch(url).then((r) => r.arrayBuffer()) };
  const m = { id: uid('m'), name, type: kindOf({ name, type: '' }), url, file, size: 0, path,
    duration: 0, width: 0, height: 0, thumb: '', strip: [], peaks: null, ready: false, error: null };
  state.media.push(m);
  emit('media');
  await addMediaRecord(m);
  if (m.error) throw new Error(`${name} açılamadı`);
  return m;
}

export async function srcOf(m) {
  if (m.path) return { path: m.path };
  if (!m.file) throw new Error('Kaynak dosya bulunamadı');
  return { data: await m.file.arrayBuffer(), ext: (/\.[a-z0-9]+$/i.exec(m.name) || ['.bin'])[0] };
}

// İlerleme çubuğu (sağ altta)
function bar(label) {
  const el = document.getElementById('jobBar');
  if (!el) return { set() {}, done() {} };
  el.hidden = false;
  el.querySelector('b').textContent = label;
  const fill = el.querySelector('i'), pct = el.querySelector('span');
  const set = (p) => { fill.style.width = Math.round(p * 100) + '%'; pct.textContent = '%' + Math.round(p * 100); };
  set(0);
  return { set, done() { el.hidden = true; } };
}

export async function run(label, fn) {
  if (running) throw new Error('Başka bir işlem sürüyor, bitince tekrar dene.');
  running = true;
  const b = bar(label);
  try { return await fn(b.set); } finally { running = false; b.done(); }
}

const freeAudioTrack = (start, dur) => state.tracks.find((t) => t.kind === 'audio' && !overlaps(t.id, start, dur)) || addTrack('audio');

// Videonun sesinden yeni bir ses klibi kurar (aynı yer, aynı hız)
function linkedAudio(c, m, extra = {}) {
  const tr = freeAudioTrack(c.start, c.dur);
  const a = { ...copyClip(c), id: uid('c'), trackId: tr.id, kind: 'audio', linkId: c.id, mediaId: m.id, in: 0,
    tin: null, tout: null, fx: null, kf: null, chroma: null, muted: false, audioOff: false, ...extra };
  state.clips.push(a);
  return a;
}

// mode: 'light' (FFmpeg) | 'ai' (yapay zekâ, konuşma için)
export function cleanAudio(c, mode) {
  const m = media(c.mediaId);
  return run(mode === 'ai' ? 'Gürültü azaltılıyor (yapay zekâ)' : 'Gürültü azaltılıyor', async (set) => {
    const req = { src: await srcOf(m), start: c.in, dur: srcLen(c), duration: srcLen(c) };
    const r = mode === 'ai' ? await window.sae.aijob({ ...req, kind: 'denoise-ai' }, set) : await window.sae.ffjob({ ...req, kind: 'denoise' }, set);
    if (!r.ok) throw new Error(r.error || 'Gürültü azaltılamadı');
    const nm = await importPath(r.path, `${baseName(m.name)} (temiz).wav`);
    edit(() => {
      if (clipKind(c) === 'audio') { c.mediaId = nm.id; c.in = 0; }
      else { linkedAudio(c, nm); c.audioOff = true; }
    });
    return nm;
  });
}

// Ses değiştirici: kaynak sesi FFmpeg ile işlenir, klip yeni sesle değişir (video klipte ayrı ses klibine alınır)
export const VOICE_PRESETS = [
  { id: 'chipmunk', name: 'Sincap' }, { id: 'high', name: 'İnce ses' }, { id: 'deep', name: 'Kalın ses' },
  { id: 'monster', name: 'Canavar' }, { id: 'robot', name: 'Robot' }, { id: 'alien', name: 'Uzaylı' },
  { id: 'echo', name: 'Yankı' }, { id: 'hall', name: 'Büyük salon' }, { id: 'radio', name: 'Radyo' },
  { id: 'phone', name: 'Telefon' }, { id: 'megaphone', name: 'Megafon' }, { id: 'vibrato', name: 'Titreşimli' }, { id: 'chorus', name: 'Koro' },
];
export function changeVoice(c, preset) {
  const m = media(c.mediaId);
  const name = (VOICE_PRESETS.find((v) => v.id === preset) || {}).name || preset;
  return run(`Ses değiştiriliyor: ${name}`, async (set) => {
    const r = await window.sae.ffjob({ kind: 'voice', preset, src: await srcOf(m), start: c.in, dur: srcLen(c), duration: srcLen(c) }, set);
    if (!r.ok) throw new Error(r.error || 'Ses değiştirilemedi');
    const nm = await importPath(r.path, `${baseName(m.name)} (${name}).wav`);
    edit(() => {
      if (clipKind(c) === 'audio') { c.mediaId = nm.id; c.in = 0; c.voice = preset; }
      else { linkedAudio(c, nm, { voice: preset }); c.audioOff = true; }
    });
    return nm;
  });
}

export function separateVocals(c) {
  const m = media(c.mediaId);
  return run('Vokal ve müzik ayrılıyor', async (set) => {
    const r = await window.sae.aijob({ kind: 'separate', src: await srcOf(m), start: c.in, dur: srcLen(c) }, set);
    if (!r.ok) throw new Error(r.error || 'Ses ayrılamadı');
    const voc = await importPath(r.vocals, `${baseName(m.name)} vokal.wav`);
    const mus = await importPath(r.music, `${baseName(m.name)} müzik.wav`);
    edit(() => {
      if (clipKind(c) === 'audio') {
        const music = { ...copyClip(c), id: uid('c'), mediaId: mus.id, in: 0, trackId: null };
        c.mediaId = voc.id; c.in = 0;
        state.clips.splice(state.clips.indexOf(c) + 1, 0, music);
        music.trackId = freeAudioTrack(c.start, c.dur).id;
      } else {
        linkedAudio(c, voc);
        linkedAudio(c, mus);
        c.audioOff = true;
      }
    });
    return { voc, mus };
  });
}

// Görüntü işleri: ters oynatma ve sabitleme. Klip aynı yerde kalır, kaynağı işlenmiş dosyayla değişir.
export function videoJob(c, kind) {
  const m = media(c.mediaId);
  const label = kind === 'reverse' ? 'Ters çevriliyor' : 'Görüntü sabitleniyor';
  return run(label, async (set) => {
    const r = await window.sae.ffjob({ kind, src: await srcOf(m), start: c.in, dur: srcLen(c), duration: srcLen(c), audio: m.type === 'audio' }, set);
    if (!r.ok) throw new Error(r.error || 'İşlem yapılamadı');
    const ext = (/\.[a-z0-9]+$/i.exec(r.path) || ['.mp4'])[0];
    const nm = await importPath(r.path, `${baseName(m.name)} (${kind === 'reverse' ? 'ters' : 'sabit'})${ext}`);
    // Videodan ayrılmış ses klipleri (temizlenmiş ya da vokal/müzik) de ters çevrilir ki görüntüyle uyumlu kalsın
    const swaps = [];
    if (kind === 'reverse' && m.type === 'video') {
      for (const a of state.clips.filter((x) => x.linkId === c.id && x.mediaId !== m.id)) {
        const am = media(a.mediaId);
        const ar = await window.sae.ffjob({ kind: 'reverse', audio: true, src: await srcOf(am), start: a.in, dur: srcLen(a) }, () => {});
        if (ar.ok) swaps.push([a, await importPath(ar.path, `${baseName(am.name)} (ters).wav`)]);
      }
    }
    edit(() => {
      for (const [a, an] of swaps) { a.mediaId = an.id; a.in = 0; if (a.curve) a.curve = a.curve.slice().reverse(); }
      c.mediaId = nm.id; c.in = 0;
      if (kind === 'reverse') {
        c.reversed = !c.reversed;
        if (c.curve) c.curve = c.curve.slice().reverse();
        // Ayrılmış sesi de birlikte ters çevirmek için bağlı ses klibi aynı kaynağa geçer
        for (const a of state.clips) if (a.linkId === c.id && a.mediaId === m.id) { a.mediaId = nm.id; a.in = 0; if (a.curve) a.curve = a.curve.slice().reverse(); }
      }
    });
    return nm;
  });
}

// Yapay zekâ ile netleştirme: klibin seçili bölümü büyütülüp netleştirilir, klip yeni dosyaya geçer.
export function enhance(c, mode) {
  const m = media(c.mediaId);
  return run('Netleştiriliyor', async (set) => {
    const el = document.getElementById('jobBar');
    const label = el?.querySelector('b'), stop = el?.querySelector('button');
    const t0 = Date.now();
    if (stop) { stop.hidden = false; stop.onclick = () => { stop.hidden = true; window.sae.cancelJob(); }; }
    try {
      const r = await window.sae.ffjob({ kind: 'enhance', preset: mode, src: await srcOf(m), start: c.in, dur: srcLen(c), duration: srcLen(c) }, (p) => {
        set(p);
        if (label && p > 0.02) {
          const min = Math.ceil((Date.now() - t0) / p * (1 - p) / 60000);
          label.textContent = `Netleştiriliyor · kalan yaklaşık ${min >= 90 ? Math.round(min / 60) + ' saat' : min + ' dk'}`;
        }
      });
      if (!r.ok) throw new Error(r.error || 'Netleştirilemedi');
      const nm = await importPath(r.path, `${baseName(m.name)} (net).mp4`);
      const oldIn = c.in;
      edit(() => {
        // Aynı kaynağı kullanan bağlı ses klibi de yeni dosyaya geçer
        for (const a of state.clips) if (a.linkId === c.id && a.mediaId === m.id) { a.mediaId = nm.id; a.in = Math.max(0, a.in - oldIn); }
        c.mediaId = nm.id; c.in = 0;
      });
      return nm;
    } finally { if (stop) stop.hidden = true; }
  });
}

// ---- Proxy: 1440p ve üstü videolar için arka planda 720p hafif kopya ----
const proxyQueue = [];
let proxyBusy = false;
export const needsProxy = (m) => m.type === 'video' && m.ready && !m.error && (Math.max(m.width, m.height) >= 2560 || Math.min(m.width, m.height) >= 1440);
export function queueProxy(m) {
  if (!isDesktop() || !window.sae?.proxy || m.proxyUrl || m.proxyState) return;
  m.proxyState = 'wait';
  proxyQueue.push(m);
  emit('media');
  pumpProxy();
}
async function pumpProxy() {
  if (proxyBusy) return;
  const m = proxyQueue.shift();
  if (!m) return;
  proxyBusy = true;
  m.proxyState = 'work'; m.proxyProg = 0;
  emit('media');
  let last = 0;
  try {
    const r = await window.sae.proxy({ src: await srcOf(m), duration: m.duration }, (p) => {
      m.proxyProg = p;
      if (p - last > 0.05) { last = p; emit('media'); }
    });
    if (!r.ok) throw new Error(r.error || 'proxy');
    m.proxyPath = r.path;
    m.proxyUrl = window.sae.fileUrl(r.path);
    m.proxyState = 'ready';
    emit('change');
  } catch (err) {
    console.warn('Hafif kopya yapılamadı:', err);
    m.proxyState = 'failed';
  }
  proxyBusy = false;
  emit('media');
  pumpProxy();
}
