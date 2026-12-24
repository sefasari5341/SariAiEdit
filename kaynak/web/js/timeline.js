// SarıAiEdit — çok katmanlı timeline: sürükle bırak, taşıma, kırpma, yakalama, yakınlaştırma.
import {
  state, on, emit, media, track, clip, clipEnd, duration, kindFor, clamp, fmtTime, MIN_DUR,
  checkpoint, commit, edit, overlaps, addClip, addTextClip, addStickerClip, addEffectClip, addTrack, firstTrack, removeTrack, isStill, transDur, spd, clipKind, kfTimes, flattenCurve, srcAt, srcLen, timeAtSrc, locked,
} from './store.js';
import { effectById, effectData } from './effects.js';
import { transById } from './fx.js';
import { styleText, styleY } from './text.js';
import { stickerById, stickerData } from './stickers.js';
import * as engine from './engine.js';
import { importFiles } from './media.js';

const HEAD = 156, RULER = 30, ROW_H = { video: 64, audio: 50 };
const ICON = (n) => `<svg class="ic"><use href="#i-${n}"/></svg>`;
const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

let root, scroller, inner, lanesEl, rulerEl, rulerCv, playheadEl, guideEl, dropMark, newRow;
let drag = null, scrub = null, dragMediaId = null, marquee = null, boxEl = null;

export const setDragMedia = (id) => { dragMediaId = id; };

export function initTimeline(el) {
  root = el;
  root.innerHTML = `
    <div class="tl-scroll" id="tlScroll">
      <div class="tl-inner" id="tlInner">
        <div class="tl-row tl-ruler-row" style="height:${RULER}px">
          <div class="tl-head tl-corner"></div>
          <div class="tl-ruler" id="tlRuler"><canvas id="tlRulerCv"></canvas></div>
        </div>
        <div id="tlLanes"></div>
        <div class="tl-row tl-new" id="tlNewRow">
          <div class="tl-head tl-head-new">
            <button class="tl-add" data-add="video">${ICON('plus')} Video katmanı</button>
            <button class="tl-add" data-add="audio">${ICON('plus')} Ses katmanı</button>
          </div>
          <div class="tl-lane tl-dropnew" data-new="1"><span>Yeni katman için klibi buraya bırak</span></div>
        </div>
        <div class="tl-playhead" id="tlPlayhead"></div>
        <div class="tl-guide" id="tlGuide"></div>
        <div class="tl-dropmark" id="tlDropMark"></div>
        <div class="tl-box" id="tlBox"></div>
      </div>
    </div>`;
  scroller = root.querySelector('#tlScroll');
  inner = root.querySelector('#tlInner');
  lanesEl = root.querySelector('#tlLanes');
  rulerEl = root.querySelector('#tlRuler');
  rulerCv = root.querySelector('#tlRulerCv');
  playheadEl = root.querySelector('#tlPlayhead');
  guideEl = root.querySelector('#tlGuide');
  dropMark = root.querySelector('#tlDropMark');
  newRow = root.querySelector('#tlNewRow');
  boxEl = root.querySelector('#tlBox');

  on('change', render);
  on('media', render);
  on('strip', render);
  on('select', markSelection);
  on('time', () => { placePlayhead(); drawRuler(); follow(); });
  on('zoom', render);

  scroller.addEventListener('scroll', drawRuler, { passive: true });
  new ResizeObserver(render).observe(scroller);

  rulerEl.addEventListener('pointerdown', startScrub);
  lanesEl.addEventListener('pointerdown', onLaneDown);
  lanesEl.addEventListener('click', onHeadClick);
  lanesEl.addEventListener('dblclick', onLaneDbl);
  // Sağ tık menüsü: app.js açar
  root.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const cel = e.target.closest('.clip');
    const row = e.target.closest('.tl-row');
    const head = e.target.closest('.tl-head');
    const t = rulerEl ? xToTime(e.clientX) : 0;
    if (cel) {
      const id = cel.dataset.clip;
      if (!state.picked.includes(id)) select(id);
      emit('ctx', { kind: 'clip', clipId: id, t, x: e.clientX, y: e.clientY });
    } else if (e.target.closest('.tl-ruler-row')) emit('ctx', { kind: 'ruler', t, x: e.clientX, y: e.clientY });
    else if (head && row && row.dataset.track) emit('ctx', { kind: 'track', trackId: row.dataset.track, x: e.clientX, y: e.clientY });
    else emit('ctx', { kind: 'lane', trackId: row?.dataset.track || null, t, x: e.clientX, y: e.clientY });
  });
  newRow.addEventListener('click', (e) => {
    const b = e.target.closest('[data-add]');
    if (b) edit(() => addTrack(b.dataset.add));
  });
  addEventListener('pointermove', onMove);
  addEventListener('pointerup', onUp);
  addEventListener('pointercancel', onUp);

  scroller.addEventListener('wheel', (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    setZoom(state.zoom * Math.exp(-e.deltaY * 0.0022), e.clientX);
  }, { passive: false });

  // Medya kutusundan ya da bilgisayardan sürükle bırak
  root.addEventListener('dragover', onDragOver);
  root.addEventListener('dragleave', (e) => { if (!root.contains(e.relatedTarget)) { hideDrop(); fxHoverOff(); } });
  root.addEventListener('drop', onDrop);

  render();
}

const viewW = () => Math.max(100, scroller.clientWidth - HEAD);
const contentW = () => Math.max(viewW(), (duration() + 30) * state.zoom);
const xToTime = (clientX) => Math.max(0, (clientX - rulerEl.getBoundingClientRect().left) / state.zoom);

export function setZoom(z, anchorClientX) {
  z = clamp(z, 2, 800);
  const rect = scroller.getBoundingClientRect();
  const ax = anchorClientX == null ? null : anchorClientX - rect.left - HEAD;
  const tAnchor = ax == null ? state.time : (scroller.scrollLeft + ax) / state.zoom;
  const px = ax == null ? state.time * state.zoom - scroller.scrollLeft : ax;
  state.zoom = z;
  render();
  scroller.scrollLeft = Math.max(0, tAnchor * z - px);
  emit('zoomed');
}
export function fit() {
  const d = Math.max(duration(), 5);
  setZoom((viewW() - 40) / d);
  scroller.scrollLeft = 0;
}

// ---------- Çizim ----------
function render() {
  if (!root) return;
  const W = contentW();
  inner.style.width = HEAD + W + 'px';
  rulerEl.style.width = W + 'px';
  lanesEl.innerHTML = state.tracks.map((t) => {
    const clips = state.clips.filter((c) => c.trackId === t.id).map(clipHTML).join('');
    return `<div class="tl-row ${t.kind}" data-track="${t.id}" style="height:${ROW_H[t.kind]}px">
      <div class="tl-head">
        <span class="tl-kind">${ICON(t.kind === 'video' ? 'film' : 'music')}</span>
        <span class="tl-name">${esc(t.name)}</span>
        <span class="tl-btns">
          ${t.kind === 'video' ? `<button data-act="hide" title="${t.hidden ? 'Göster' : 'Gizle'}" class="${t.hidden ? 'off' : ''}">${ICON(t.hidden ? 'eyeoff' : 'eye')}</button>` : ''}
          <button data-act="lock" title="${t.locked ? 'Kilidi aç' : 'Katmanı kilitle'}" class="${t.locked ? 'off' : ''}">${ICON(t.locked ? 'lock' : 'unlock')}</button>
          <button data-act="mute" title="${t.muted ? 'Sesi aç' : 'Sesi kapat'}" class="${t.muted ? 'off' : ''}">${ICON(t.muted ? 'mute' : 'vol')}</button>
          <button data-act="del" title="Katmanı sil">${ICON('trash')}</button>
        </span>
      </div>
      <div class="tl-lane ${t.kind}${t.hidden ? ' hidden' : ''}${t.muted ? ' muted' : ''}${t.locked ? ' locked' : ''}" data-lane="${t.id}" style="width:${W}px">${clips}</div>
    </div>`;
  }).join('');
  newRow.querySelector('.tl-lane').style.width = W + 'px';
  lanesEl.querySelectorAll('canvas[data-wave]').forEach(drawWave);
  placePlayhead();
  drawRuler();
  drawMarkers();
}

// İşaretler: cetvelde ve tüm katmanlarda ince çizgi
function drawMarkers() {
  inner.querySelectorAll('.tl-marker').forEach((x) => x.remove());
  for (const mk of state.markers) {
    const el = document.createElement('div');
    el.className = 'tl-marker';
    el.style.transform = `translateX(${HEAD + mk.t * state.zoom}px)`;
    el.style.setProperty('--mk', mk.color || '#3ad0ff');
    el.title = `İşaret ${fmtTime(mk.t)}${mk.note ? ' — ' + mk.note : ''}`;
    el.dataset.marker = mk.id;
    inner.append(el);
  }
}

function clipHTML(c) {
  const m = media(c.mediaId);
  if (!m) return '';
  const z = state.zoom, x = c.start * z, w = Math.max(4, c.dur * z);
  let body = '';
  const asAudio = clipKind(c) === 'audio';
  if (m.type === 'video' && !asAudio) body = filmstrip(c, m, w);
  else if (m.type === 'image') body = `<div class="clip-img" style="background-image:url('${m.thumb}')"></div>`;
  else if (m.type === 'text') body = '<div class="clip-text"><b>T</b></div>';
  else if (m.type === 'sticker') body = `<div class="clip-text clip-stk"><b>${ICON('star')}</b></div>`;
  else if (m.type === 'blur') body = `<div class="clip-text clip-blur"><b>${ICON('eyeoff')}</b></div>`;
  else if (m.type === 'effect') body = `<div class="clip-text clip-eff"><b>${ICON('sparkle')}</b></div>`;
  else body = `<canvas class="clip-wave" data-wave="${c.id}"></canvas>`;
  const sel = (c.id === state.selected ? ' sel' : '') + (state.picked.includes(c.id) ? ' picked' : '');
  const flags = (c.disabled ? ' off' : '') + (c.group ? ' grouped' : '');
  return `<div class="clip ${asAudio ? 'audio' : m.type}${sel}${flags}${c.muted ? ' cmuted' : ''}" data-clip="${c.id}" style="left:${x}px;width:${w}px">
    ${body}
    ${fadeMarks(c, z)}
    <div class="clip-label">${c.muted || c.audioOff ? ICON('mute') : ''}${c.curve ? '<b class="spd">eğri</b>' : spd(c) !== 1 ? `<b class="spd">${String(spd(c)).replace('.', ',')}x</b>` : ''}${c.group ? `<b class="spd" title="Gruplu">${ICON('link')}</b>` : ''}<span>${esc(c.name || (m.type === 'text' ? (c.text.content.replace(/\s+/g, ' ') || 'Yazı') : m.type === 'sticker' ? stickerById(c.sticker.id).name : m.type === 'effect' ? effectById(c.effect?.id).name : m.name))}</span><em>${fmtTime(c.dur, false)}</em></div>
    ${transMarks(c, z)}
    ${kfTimes(c).map((t) => `<i class="kf-dot" style="left:${t * z}px"></i>`).join('')}
    ${m.beats ? beatMarks(c, m, z) : ''}
    <div class="clip-h l" title="Başını kırp"></div><div class="clip-h r" title="Sonunu kırp"></div>
  </div>`;
}

function fadeMarks(c, z) {
  let out = '';
  if (c.fadeIn > 0) out += `<div class="afade in" style="width:${Math.min(c.dur, c.fadeIn) * z}px"></div>`;
  if (c.fadeOut > 0) out += `<div class="afade out" style="width:${Math.min(c.dur, c.fadeOut) * z}px"></div>`;
  return out;
}

function transMarks(c, z) {
  let out = '';
  for (const [which, side, lbl] of [['tin', 'in', 'Giriş'], ['tout', 'out', 'Çıkış']]) {
    const d = transDur(c, which);
    if (!d) continue;
    const def = transById(c[which].type);
    out += `<div class="tmark ${side}" style="width:${Math.max(12, d * z)}px" title="${lbl} geçişi: ${esc(def ? def.name : '')}">${ICON('swap')}</div>`;
  }
  return out;
}

function filmstrip(c, m, w) {
  const frames = m.strip.length ? m.strip : (m.thumb ? [{ t: 0, url: m.thumb }] : []);
  if (!frames.length) return '<div class="clip-strip"></div>';
  const h = ROW_H.video - 4;
  const tw = Math.max(40, Math.round(h * (m.width / m.height || 16 / 9)));
  const n = Math.min(80, Math.ceil(w / tw));
  let out = '';
  for (let i = 0; i < n; i++) {
    const t = srcAt(c, c.start + ((i + 0.5) * tw) / state.zoom);
    let best = frames[0];
    for (const f of frames) if (Math.abs(f.t - t) < Math.abs(best.t - t)) best = f;
    out += `<i style="width:${tw}px;background-image:url('${best.url}')"></i>`;
  }
  return `<div class="clip-strip">${out}</div>`;
}

function drawWave(cv) {
  const c = clip(cv.dataset.wave);
  const m = c && media(c.mediaId);
  if (!m) return;
  const wpx = Math.min(4096, Math.max(4, Math.round(c.dur * state.zoom)));
  const hpx = ROW_H.audio - 4;
  const dpr = Math.min(2, devicePixelRatio || 1);
  cv.width = Math.round(wpx * dpr); cv.height = Math.round(hpx * dpr);
  const g = cv.getContext('2d');
  g.scale(dpr, dpr);
  g.fillStyle = 'rgba(255,255,255,.55)';
  const mid = hpx / 2;
  if (!m.peaks) { g.fillRect(0, mid - 0.5, wpx, 1); return; }
  const P = m.peaks;
  for (let x = 0; x < wpx; x++) {
    const t0 = srcAt(c, c.start + (x / wpx) * c.dur), t1 = srcAt(c, c.start + ((x + 1) / wpx) * c.dur);
    let mx = 0;
    for (let i = Math.floor(t0 * 100); i <= Math.ceil(t1 * 100) && i < P.length; i++) if (P[i] > mx) mx = P[i];
    const hh = Math.max(1, mx * (hpx - 6));
    g.fillRect(x, mid - hh / 2, 1, hh);
  }
}

function pickStep(z) {
  const steps = [1 / 30, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1200];
  for (const s of steps) if (s * z >= 80) return s;
  return 1800;
}

function drawRuler() {
  const vw = viewW(), dpr = Math.min(2, devicePixelRatio || 1);
  if (rulerCv.width !== Math.round(vw * dpr)) {
    rulerCv.width = Math.round(vw * dpr); rulerCv.height = RULER * dpr;
    rulerCv.style.width = vw + 'px'; rulerCv.style.height = RULER + 'px';
  }
  const g = rulerCv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, vw, RULER);
  const z = state.zoom, sl = scroller.scrollLeft;
  const step = pickStep(z), minor = step / (step < 0.1 ? 1 : 5);
  const styles = getComputedStyle(root);
  g.strokeStyle = styles.getPropertyValue('--tick').trim() || '#555';
  g.fillStyle = styles.getPropertyValue('--muted').trim() || '#999';
  g.font = '11px Manrope, system-ui, sans-serif';
  g.beginPath();
  const first = Math.floor(sl / z / minor);
  for (let i = first; ; i++) {
    const t = i * minor, x = Math.round(t * z - sl) + 0.5;
    if (x > vw) break;
    const major = Math.abs(t / step - Math.round(t / step)) < 1e-6;
    g.moveTo(x, RULER); g.lineTo(x, RULER - (major ? 12 : 5));
    if (major) g.fillText(step < 1 ? fmtTime(t) : fmtTime(t, false), x + 4, 13);
  }
  g.stroke();
  // işaretler
  for (const mk of state.markers) {
    const x = mk.t * z - sl;
    if (x < -8 || x > vw + 8) continue;
    g.fillStyle = mk.color || '#3ad0ff';
    g.beginPath(); g.moveTo(x - 5, RULER - 12); g.lineTo(x + 5, RULER - 12); g.lineTo(x + 5, RULER - 5); g.lineTo(x, RULER); g.lineTo(x - 5, RULER - 5); g.closePath(); g.fill();
  }
  // oynatma kafası tutamacı
  const px = state.time * z - sl;
  if (px >= -8 && px <= vw + 8) {
    g.fillStyle = styles.getPropertyValue('--accent').trim() || '#ff4d6d';
    g.beginPath();
    g.roundRect ? g.roundRect(px - 6, 4, 12, 14, 3) : g.rect(px - 6, 4, 12, 14);
    g.moveTo(px - 6, 16); g.lineTo(px, RULER); g.lineTo(px + 6, 16);
    g.fill();
  }
}

function placePlayhead() {
  playheadEl.style.transform = `translateX(${HEAD + state.time * state.zoom}px)`;
}

function follow() {
  if (!state.playing) return;
  const x = state.time * state.zoom - scroller.scrollLeft;
  if (x > viewW() - 40 || x < 0) scroller.scrollLeft = state.time * state.zoom - 60;
}

function markSelection() {
  lanesEl.querySelectorAll('.clip').forEach((el) => {
    el.classList.toggle('sel', el.dataset.clip === state.selected);
    el.classList.toggle('picked', state.picked.includes(el.dataset.clip));
  });
}
// Bir klibin grubundaki tüm klipler
const groupOf = (c) => (c && c.group ? state.clips.filter((x) => x.group === c.group).map((x) => x.id) : c ? [c.id] : []);
// mode: 'set' (yalnız bu), 'toggle' (Ctrl), 'add' (ekle)
export function select(id, mode = 'set') {
  const c = id && clip(id);
  const ids = groupOf(c);
  let picked;
  if (mode === 'toggle' && c) {
    const has = state.picked.includes(id);
    picked = has ? state.picked.filter((x) => !ids.includes(x)) : [...new Set([...state.picked, ...ids])];
    id = has ? (picked[picked.length - 1] || null) : id;
  } else if (mode === 'add' && c) picked = [...new Set([...state.picked, ...ids])];
  else picked = ids;
  const same = state.selected === id && picked.length === state.picked.length && picked.every((x) => state.picked.includes(x));
  if (same) return;
  state.selected = id;
  state.picked = picked;
  markSelection();
  emit('select');
}
// Birden fazla klibi seç (kutu seçimi, Ctrl+A)
export function selectMany(ids, add = false) {
  const all = new Set(add ? state.picked : []);
  for (const id of ids) for (const g of groupOf(clip(id))) all.add(g);
  state.picked = [...all];
  state.selected = state.picked.includes(state.selected) ? state.selected : (state.picked[0] || null);
  markSelection();
  emit('select');
}

// ---------- Oynatma kafasını sürükleme ----------
function startScrub(e) {
  if (e.button !== 0) return;
  scrub = { id: e.pointerId };
  e.currentTarget.setPointerCapture(e.pointerId);
  engine.seek(xToTime(e.clientX));
}

// ---------- Katman başlığı düğmeleri ----------
function onHeadClick(e) {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const t = track(b.closest('[data-track]').dataset.track);
  if (!t) return;
  if (b.dataset.act === 'del') {
    const n = state.clips.filter((c) => c.trackId === t.id).length;
    edit(() => removeTrack(t.id));
    emit('select');
    emit('toast', n ? `${t.name} ve içindeki ${n} klip silindi. Geri almak için Ctrl+Z.` : `${t.name} silindi.`);
  } else {
    edit(() => { if (b.dataset.act === 'hide') t.hidden = !t.hidden; else if (b.dataset.act === 'lock') t.locked = !t.locked; else t.muted = !t.muted; });
    if (b.dataset.act === 'lock') emit('toast', t.locked ? `${t.name} kilitlendi. İçindeki klipler değiştirilemez.` : `${t.name} kilidi açıldı.`);
  }
}

function onLaneDbl(e) {
  if (e.target.closest('.clip')) emit('focus-inspector');
}

// ---------- Klip taşıma ve kırpma ----------
function onLaneDown(e) {
  if (e.button !== 0 || e.target.closest('.tl-head')) return;
  const cel = e.target.closest('.clip');
  const lane = e.target.closest('.tl-lane');
  if (!cel) {
    // boş yer: tıklayınca oynatma kafası gelir, sürükleyince kutuyla seçim
    if (lane) {
      const add = e.ctrlKey || e.metaKey || e.shiftKey;
      if (!add) select(null);
      const ir = inner.getBoundingClientRect();
      marquee = { x0: e.clientX, y0: e.clientY, ir, add, base: [...state.picked], moved: false, id: e.pointerId };
      lane.setPointerCapture(e.pointerId);
      engine.seek(xToTime(e.clientX));
    }
    return;
  }
  const c = clip(cel.dataset.clip);
  if (!c) return;
  if (e.ctrlKey || e.metaKey) { select(c.id, 'toggle'); return; }
  if (e.shiftKey) { select(c.id, 'add'); return; }
  if (!state.picked.includes(c.id)) select(c.id);
  else if (state.selected !== c.id) { state.selected = c.id; markSelection(); emit('select'); }
  if (locked(c)) { emit('toast', 'Bu katman kilitli. Kilidi açmak için katman başlığındaki kilide tıkla.'); return; }
  const h = e.target.closest('.clip-h');
  const mode = h ? (h.classList.contains('l') ? 'l' : 'r') : 'move';
  // birlikte taşınacak diğer seçili klipler (kilitli katmandakiler hariç)
  const others = mode === 'move' ? state.picked.filter((id) => id !== c.id).map(clip).filter((x) => x && !locked(x)).map((x) => ({ c: x, orig: { ...x }, el: lanesEl.querySelector(`[data-clip="${x.id}"]`) })) : [];
  drag = {
    c, el: cel, mode, others,
    x0: e.clientX, y0: e.clientY, orig: { ...c }, moved: false, overNew: false,
  };
  cel.setPointerCapture(e.pointerId);
  e.preventDefault();
}

function beatTimes(c, m) {
  const a = c.in, b = c.in + srcLen(c);
  return m.beats.beats.filter((t) => t >= a && t <= b).map((t) => timeAtSrc(c, t));
}
function beatMarks(c, m, z) {
  const s = new Set(m.beats.strong);
  return m.beats.beats.filter((t) => t >= c.in && t <= c.in + srcLen(c)).map((t) => `<i class="beat-dot${s.has(t) ? ' strong' : ''}" style="left:${(timeAtSrc(c, t) - c.start) * z}px"></i>`).join('');
}
function snapPoints(ignoreId, ignore = []) {
  const pts = [0, state.time, ...state.markers.map((m) => m.t)];
  for (const c of state.clips) {
    if (c.id === ignoreId || ignore.includes(c.id)) continue;
    pts.push(c.start, clipEnd(c));
    const m = media(c.mediaId);
    if (m && m.beats) pts.push(...beatTimes(c, m));
  }
  return pts;
}
function nearest(pts, v, thr) {
  let best = null, d = thr;
  for (const p of pts) { const dd = Math.abs(p - v); if (dd <= d) { d = dd; best = p; } }
  return best;
}
function showGuide(t) {
  if (t == null) { guideEl.style.display = 'none'; return; }
  guideEl.style.display = 'block';
  guideEl.style.transform = `translateX(${HEAD + t * state.zoom}px)`;
}

function rowAt(clientY) {
  for (const row of lanesEl.children) {
    const r = row.getBoundingClientRect();
    if (clientY >= r.top && clientY < r.bottom) return row;
  }
  return null;
}

function onMove(e) {
  if (scrub) { engine.seek(xToTime(e.clientX)); return; }
  if (marquee) { moveMarquee(e); return; }
  if (!drag) return;
  if (!drag.moved && Math.abs(e.clientX - drag.x0) < 3 && Math.abs(e.clientY - drag.y0) < 3) return;
  if (!drag.moved) {
    drag.moved = true; checkpoint(); drag.el.classList.add('dragging');
    // hız eğrili klip kırpılırken eğri ortalama sabit hıza çevrilir
    if (drag.mode !== 'move' && drag.c.curve) { flattenCurve(drag.c); drag.orig = { ...drag.c }; }
  }
  const z = state.zoom, c = drag.c, o = drag.orig, m = media(c.mediaId);
  const dx = (e.clientX - drag.x0) / z;
  const thr = 9 / z;
  const pts = state.snap ? snapPoints(c.id, (drag.others || []).map((x) => x.c.id)) : [];
  const others = state.clips.filter((x) => x.trackId === c.trackId && x.id !== c.id);
  let guide = null;

  if (drag.mode === 'move') {
    let s = Math.max(0, o.start + dx);
    if (pts.length) {
      const a = nearest(pts, s, thr), b = nearest(pts, s + o.dur, thr);
      if (a != null && (b == null || Math.abs(a - s) <= Math.abs(b - s - o.dur))) { s = a; guide = a; }
      else if (b != null) { s = b - o.dur; guide = b; }
    }
    s = Math.max(0, s);
    // grup taşınırken hiçbiri 0'ın soluna geçemez
    if (drag.others.length) {
      const minStart = Math.min(...drag.others.map((x) => x.orig.start));
      if (minStart + (s - o.start) < 0) s = o.start - minStart;
      for (const x of drag.others) {
        x.c.start = x.orig.start + (s - o.start);
        if (x.el) { x.el.style.left = x.c.start * z + 'px'; x.el.classList.toggle('bad', overlapsExcept(x.c)); }
      }
    }
    const kind = clipKind(c);
    const row = rowAt(e.clientY);
    const nr = newRow.getBoundingClientRect();
    drag.overNew = e.clientY >= nr.top && e.clientY < nr.bottom;
    if (row && track(row.dataset.track)?.kind === kind) c.trackId = row.dataset.track;
    c.start = s;
    const laneEl = drag.overNew ? newRow.querySelector('.tl-lane') : lanesEl.querySelector(`[data-lane="${c.trackId}"]`);
    if (laneEl && drag.el.parentNode !== laneEl) laneEl.append(drag.el);
    drag.el.style.left = s * z + 'px';
    drag.el.classList.toggle('bad', !drag.overNew && overlapsExcept(c));
  } else if (drag.mode === 'l') {
    const prevEnd = others.filter((x) => clipEnd(x) <= o.start + 1e-6).reduce((mx, x) => Math.max(mx, clipEnd(x)), 0);
    let s = o.start + dx;
    const sn = pts.length ? nearest(pts, s, thr) : null;
    if (sn != null) { s = sn; guide = sn; }
    const minS = Math.max(prevEnd, isStill(m) ? 0 : o.start - o.in / spd(o));
    s = clamp(s, minS, clipEnd(o) - MIN_DUR);
    c.start = s;
    c.dur = clipEnd(o) - s;
    c.in = isStill(m) ? 0 : o.in + (s - o.start) * spd(o);
    // anahtar kareler görüntüdeki yerinde kalsın
    if (o.kf) { const sh = s - o.start; c.kf = Object.fromEntries(Object.entries(o.kf).map(([k, L]) => [k, L.map((f) => ({ ...f, t: f.t - sh }))])); }
    drag.el.style.left = s * z + 'px';
    drag.el.style.width = c.dur * z + 'px';
  } else {
    const nextStart = others.filter((x) => x.start >= clipEnd(o) - 1e-6).reduce((mn, x) => Math.min(mn, x.start), Infinity);
    let en = clipEnd(o) + dx;
    const sn = pts.length ? nearest(pts, en, thr) : null;
    if (sn != null) { en = sn; guide = sn; }
    const maxE = Math.min(nextStart, isStill(m) ? Infinity : o.start + (m.duration - o.in) / spd(o));
    en = clamp(en, o.start + MIN_DUR, maxE);
    c.dur = en - o.start;
    drag.el.style.width = c.dur * z + 'px';
  }
  showGuide(guide);
  engine.invalidate();
  emit('drag');
}

// Taşınan klip, birlikte taşınanlar dışında bir klibe çakışıyor mu?
function overlapsExcept(c) {
  const skip = new Set([c.id, ...(drag?.others || []).map((x) => x.c.id)]);
  return state.clips.some((o) => o.trackId === c.trackId && !skip.has(o.id) && o.start < clipEnd(c) - 1e-6 && clipEnd(o) > c.start + 1e-6)
    || (drag?.others || []).some((x) => x.c !== c && x.c.trackId === c.trackId && x.c.start < clipEnd(c) - 1e-6 && clipEnd(x.c) > c.start + 1e-6);
}

// Kutuyla seçim
function moveMarquee(e) {
  const M = marquee;
  if (!M.moved && Math.abs(e.clientX - M.x0) < 4 && Math.abs(e.clientY - M.y0) < 4) return;
  M.moved = true;
  const x1 = Math.min(M.x0, e.clientX), x2 = Math.max(M.x0, e.clientX), y1 = Math.min(M.y0, e.clientY), y2 = Math.max(M.y0, e.clientY);
  const ir = inner.getBoundingClientRect();
  Object.assign(boxEl.style, { display: 'block', left: x1 - ir.left + 'px', top: y1 - ir.top + 'px', width: x2 - x1 + 'px', height: y2 - y1 + 'px' });
  const ids = [];
  lanesEl.querySelectorAll('.clip').forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.right > x1 && r.left < x2 && r.bottom > y1 && r.top < y2) ids.push(el.dataset.clip);
  });
  state.picked = M.add ? [...M.base] : [];
  selectMany(ids, true);
}

function onUp() {
  if (scrub) { scrub = null; return; }
  if (marquee) { marquee = null; boxEl.style.display = 'none'; return; }
  if (!drag) return;
  const d = drag;
  drag = null;
  showGuide(null);
  if (!d.moved) return;
  const c = d.c;
  if (d.mode === 'move') {
    if (d.overNew) {
      const t = addTrack(clipKind(c));
      c.trackId = t.id;
    } else if (overlapsDrag(d, c) || d.others.some((x) => overlapsDrag(d, x.c))) {
      Object.assign(c, d.orig);
      for (const x of d.others) Object.assign(x.c, x.orig);
      emit('toast', 'O konumda başka bir klip var. Klip eski yerine döndü.');
    }
  }
  commit();
}

function overlapsDrag(d, c) {
  const prev = drag; drag = d;
  const r = overlapsExcept(c);
  drag = prev;
  return r;
}

// ---------- Sürükle bırak ----------
function dropTarget(e) {
  const row = e.target.closest('.tl-row');
  if (!row || row.classList.contains('tl-ruler-row')) return null;
  const isNew = row === newRow;
  return { trackId: isNew ? null : row.dataset.track, isNew, t: xToTime(e.clientX), row };
}

const FX_TYPES = ['application/x-sae-trans', 'application/x-sae-filter'];
let fxHover = null;
function fxHoverOff() { if (fxHover) { fxHover.classList.remove('drop-on'); fxHover = null; } }
// Geçiş ya da filtre bir klibin üstüne bırakılabilir
function fxDragOver(e, types) {
  const isTrans = types.includes(FX_TYPES[0]);
  const el = e.target.closest('[data-clip]');
  const c = el && clip(el.dataset.clip);
  const m = c && media(c.mediaId);
  const ok = m && (isTrans ? m.type !== 'audio' : m.type === 'video' || m.type === 'image');
  if (el !== fxHover) { fxHoverOff(); if (ok) { fxHover = el; el.classList.add('drop-on'); } }
  if (ok) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; }
}

function onDragOver(e) {
  const types = [...(e.dataTransfer?.types || [])];
  if (types.some((x) => FX_TYPES.includes(x))) { fxDragOver(e, types); return; }
  if (!['application/x-kurgu-media', 'application/x-kurgu-text', 'application/x-sae-sound', 'application/x-sae-sticker', 'application/x-sae-effect', 'Files'].some((x) => types.includes(x))) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
  const dt = dropTarget(e);
  if (!dt) { hideDrop(); return; }
  const r = dt.row.getBoundingClientRect(), ir = inner.getBoundingClientRect();
  dropMark.style.display = 'block';
  dropMark.style.transform = `translate(${HEAD + dt.t * state.zoom}px, ${r.top - ir.top}px)`;
  dropMark.style.height = r.height + 'px';
  const m = dragMediaId && media(dragMediaId);
  const tr = dt.trackId && track(dt.trackId);
  dropMark.classList.toggle('bad', !!(m && tr && tr.kind !== kindFor(m.type)));
}
function hideDrop() { dropMark.style.display = 'none'; }

function onDrop(e) {
  const fxEl = fxHover;
  fxHoverOff();
  const tr = e.dataTransfer.getData('application/x-sae-trans');
  const fl = e.dataTransfer.getData('application/x-sae-filter');
  if (tr || fl) {
    e.preventDefault();
    e.stopPropagation();
    const el = fxEl || e.target.closest('[data-clip]');
    if (!el) return;
    // Klibin sağ yarısına bırakılan geçiş çıkış geçişi olur (sonrasında bitişik klip yoksa)
    const r = el.getBoundingClientRect();
    emit(tr ? 'applyTrans' : 'applyFilter', { clipId: el.dataset.clip, id: tr || fl, side: e.clientX > r.left + r.width / 2 ? 'r' : 'l' });
    return;
  }
  const dt = dropTarget(e);
  hideDrop();
  if (!dt) return;
  e.preventDefault();
  e.stopPropagation();
  const id = e.dataTransfer.getData('application/x-kurgu-media');
  if (id) { placeMedia(media(id), dt.trackId, dt.t, dt.isNew); return; }
  const snd = e.dataTransfer.getData('application/x-sae-sound');
  if (snd) { emit('dropSound', { id: snd, trackId: dt.trackId, t: dt.t, isNew: dt.isNew }); return; }
  const stk = e.dataTransfer.getData('application/x-sae-sticker');
  if (stk) { placeSticker(stk, dt.trackId, dt.t, dt.isNew); return; }
  const eff = e.dataTransfer.getData('application/x-sae-effect');
  if (eff) { placeEffect(eff, dt.trackId, dt.t, dt.isNew); return; }
  const sty = e.dataTransfer.getData('application/x-kurgu-text');
  if (sty) { placeText(sty, dt.trackId, dt.t, dt.isNew); return; }
  const files = [...(e.dataTransfer.files || [])];
  if (files.length) {
    importFiles(files).then((ms) => {
      let t = dt.t;
      for (const m of ms) { const c = placeMedia(m, dt.trackId, t, dt.isNew); if (c) t = clipEnd(c); }
    });
  }
}

// Yazı ekle: verilen katman uygun değilse oynatma kafasında boş olan en üst video katmanını,
// o da yoksa en üste yeni bir katman açar.
export function placeText(styleId, trackId, t, forceNew = false) {
  const text = styleText(styleId);
  let c = null;
  edit(() => {
    let tr = trackId && track(trackId);
    if (forceNew) tr = addTrack('video');
    if (!tr || tr.kind !== 'video') {
      tr = state.tracks.find((x) => x.kind === 'video' && !overlaps(x.id, t, 4)) || addTrack('video');
    }
    c = addTextClip(tr.id, t, text, styleY(styleId));
  });
  select(c.id);
  return c;
}

// Çıkartma ekle: yazı gibi bir video katmanına yerleşir
export function placeSticker(id, trackId, t, forceNew = false, opts = {}) {
  const d = stickerById(id);
  const dur = opts.dur || d.dur;
  let c = null;
  edit(() => {
    let tr = trackId && track(trackId);
    if (forceNew) tr = addTrack('video');
    if (!tr || tr.kind !== 'video' || overlaps(tr.id, t, dur)) {
      tr = state.tracks.find((x) => x.kind === 'video' && !overlaps(x.id, t, dur)) || addTrack('video');
    }
    const st = Object.assign(stickerData(id), opts.data || {});
    c = addStickerClip(tr.id, t, st, opts.x ?? 0, opts.y ?? (d.full ? -0.47 : 0.25), dur, opts.scale ?? 1);
  });
  engine.preloadSounds((d.sounds || []).map((s) => s.id));
  if (!opts.noSelect) select(c.id);
  return c;
}

// Efekt ekle: en üstteki boş video katmanına (altındaki her şeyi etkilesin diye), yoksa en üste yeni katman
export function placeEffect(id, trackId, t, forceNew = false, dur = 3) {
  let c = null;
  edit(() => {
    let tr = trackId && track(trackId);
    if (forceNew) tr = addTrack('video');
    if (!tr || tr.kind !== 'video' || tr.locked || overlaps(tr.id, t, dur)) {
      const top = state.tracks.find((x) => x.kind === 'video');
      tr = top && !top.locked && !overlaps(top.id, t, dur) && state.clips.filter((x) => x.trackId === top.id).every((x) => x.mediaId === 'effect') ? top : addTrack('video');
    }
    c = addEffectClip(tr.id, t, effectData(id), dur);
  });
  select(c.id);
  return c;
}

// Medyayı uygun bir katmana yerleştir. Katman türü uymazsa ilk uygun katmana koyar.
export function placeMedia(m, trackId, t, forceNew = false) {
  if (!m) return null;
  if (!m.ready) { emit('toast', 'Dosya hâlâ hazırlanıyor, birazdan tekrar dene.'); return null; }
  const kind = kindFor(m.type);
  let c = null;
  edit(() => {
    let tr = trackId && track(trackId);
    if (forceNew) tr = addTrack(kind);
    if (!tr || tr.kind !== kind) tr = firstTrack(kind) || addTrack(kind);
    c = addClip(m, tr.id, t);
  });
  select(c.id);
  return c;
}
