// SarıAiEdit — projeyi kaydetme, açma, otomatik kayıt ve yedek.
// Proje dosyası (.sae) bir JSON'dur. Masaüstünde medyalar diskteki yerleriyle anılır,
// programın ürettiği sesler ve kayıtlar dosyanın içine gömülür. Tarayıcıda her şey gömülür.
import { state, emit, on, resetHistory } from './store.js';
import { addMediaRecord, kindOf } from './media.js';
import { isDesktop, saveFile } from './platform.js';

const FORMAT = 'SariAiEdit-proje';
let savedRev = 0, rev = 0, projectPath = null, autoKey = null;
on('change', () => { rev++; });
export const isDirty = () => rev !== savedRev;
export const currentPath = () => projectPath;
export const currentAutoKey = () => autoKey;

const pathOf = (m) => (isDesktop() && m.file && window.sae.pathOf ? (m.path || window.sae.pathOf(m.file) || null) : m.path || null);

function b64(buf) {
  const u = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
}
function unb64(s) {
  const bin = atob(s), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}

// embedAll: tarayıcıda ya da taşınabilir kayıtta tüm medyaları göm
export async function serialize({ embedAll = !isDesktop() } = {}) {
  const media = [];
  for (const m of state.media) {
    const e = { id: m.id, name: m.name, type: m.type, size: m.size, mime: m.file?.type || '', duration: m.duration, width: m.width, height: m.height };
    if (m.beats) e.beats = m.beats;
    if (m.proxyPath && !embedAll) e.proxyPath = m.proxyPath;
    const p = embedAll ? null : pathOf(m);
    if (p) e.path = p;
    else if (m.file) e.data = b64(await m.file.arrayBuffer());
    media.push(e);
  }
  return JSON.stringify({
    format: FORMAT, version: 1, savedAt: new Date().toISOString(),
    project: state.project, tracks: state.tracks, clips: state.clips, trackNo: state.trackNo, zoom: state.zoom, media,
    markers: state.markers,
    luts: Object.fromEntries(Object.entries(state.luts).filter(([id]) => state.clips.some((c) => c.grade && c.grade.lut === id))
      .map(([id, l]) => [id, { name: l.name, size: l.size, data: Array.from(l.data, (v) => Math.round(v * 1e4) / 1e4) }])),
  });
}

// Projeyi yükle. Dönen değer: { missing: [ad...] }
export async function load(text, path = null) {
  const o = JSON.parse(text);
  if (o.format !== FORMAT) throw new Error('Bu bir SarıAiEdit proje dosyası değil.');
  emit('project-unload');
  for (const m of state.media) if (m.url && m.url.startsWith('blob:')) URL.revokeObjectURL(m.url);
  state.media = [];
  state.selected = null;
  state.picked = [];
  state.markers = o.markers || [];
  state.luts = Object.fromEntries(Object.entries(o.luts || {}).map(([id, l]) => [id, { name: l.name, size: l.size, data: Float32Array.from(l.data) }]));
  state.project = { ...state.project, ...o.project };
  state.tracks = o.tracks || [];
  state.clips = o.clips || [];
  state.trackNo = o.trackNo || { video: 0, audio: 0 };
  if (o.zoom) state.zoom = o.zoom;
  const missing = [];
  const jobs = [];
  for (const e of o.media || []) {
    let file = null, url = null, mpath = null;
    if (e.data) {
      const f = new File([unb64(e.data)], e.name, { type: e.mime || '' });
      file = f; url = URL.createObjectURL(f);
    } else if (e.path && isDesktop()) {
      const ok = await window.sae.exists(e.path);
      if (ok) {
        mpath = e.path;
        url = window.sae.fileUrl(e.path);
        file = { name: e.name, size: e.size, type: e.mime || '', path: e.path, arrayBuffer: () => fetch(url).then((r) => r.arrayBuffer()) };
      }
    }
    const m = { id: e.id, name: e.name, type: e.type || kindOf({ name: e.name, type: e.mime }), url, file, size: e.size, path: mpath,
      duration: e.duration || 0, width: e.width || 0, height: e.height || 0, thumb: '', strip: [], peaks: null, ready: false, error: null };
    if (e.beats) m.beats = e.beats;
    if (url && e.proxyPath && isDesktop() && await window.sae.exists(e.proxyPath)) {
      m.proxyPath = e.proxyPath; m.proxyUrl = window.sae.fileUrl(e.proxyPath); m.proxyState = 'ready';
    }
    if (!url) { m.error = 'Dosya bulunamadı'; missing.push(e.name); }
    state.media.push(m);
    if (url) jobs.push(addMediaRecord(m));
  }
  resetHistory();
  projectPath = path;
  autoKey = null;
  emit('project'); emit('media'); emit('change'); emit('select');
  await Promise.all(jobs);
  savedRev = rev;
  emit('change');
  savedRev = rev;
  return { missing };
}

// Kaydet: masaüstünde .sae dosyasına, tarayıcıda indirme olarak
export async function saveProject({ saveAs = false } = {}) {
  const name = (state.project.name || 'Adsız proje').replace(/[\\/:*?"<>|]+/g, '').trim() || 'Proje';
  if (isDesktop()) {
    const text = await serialize();
    const r = await window.sae.projSave({ text, path: saveAs ? null : projectPath, name });
    if (!r.ok) return r;
    projectPath = r.path;
    savedRev = rev;
    window.sae.autosaveClear(autoKey || '');
    emit('saved', r.path);
    return r;
  }
  const text = await serialize({ embedAll: true });
  const r = await saveFile(new Blob([text], { type: 'application/json' }), name + '.sae');
  if (r === 'saved' || r === 'fallback') { savedRev = rev; return { ok: true }; }
  return { ok: false };
}

export async function openProject(file, path) {
  if (isDesktop() && !file) {
    const r = await window.sae.projOpen(path);
    if (!r.ok) return r;
    return { ok: true, ...(await load(r.text, r.path)) };
  }
  if (!file) return { ok: false };
  return { ok: true, ...(await load(await file.text(), null)) };
}

// ---- Otomatik kayıt (masaüstü): değişiklik varsa dakikada bir, ayrıca yedekler ----
let autoTimer = null, lastAutoRev = -1;
export function startAutosave(every = 60000) {
  if (!isDesktop() || autoTimer) return;
  autoTimer = setInterval(autosaveNow, every);
  addEventListener('beforeunload', () => { if (!isDirty()) window.sae.autosaveClear(autoKey || ''); });
}
export async function autosaveNow() {
  if (!isDesktop() || !isDirty() || rev === lastAutoRev || !state.clips.length) return false;
  autoKey ||= 'p' + Date.now().toString(36);
  const text = await serialize();
  await window.sae.autosave({ key: autoKey, text, name: state.project.name, projectPath });
  lastAutoRev = rev;
  return true;
}
export async function recoverable() {
  if (!isDesktop()) return [];
  return window.sae.autosaveList();
}
export async function recover(item) {
  const r = await window.sae.autosaveRead(item.path);
  const res = await load(r.text, item.projectPath || null);
  autoKey = item.key; // aynı kurtarma dosyası üzerinden devam
  savedRev = -1;      // kurtarılan iş kaydedilmemiş sayılır
  return res;
}
