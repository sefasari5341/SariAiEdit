// SarıAiEdit — arayüzü bağlayan ana dosya.
import {
  state, on, off, emit, media, clip, track, clipEnd, duration, fmtTime, clamp,
  edit, checkpoint, commit, undo, redo, canUndo, canRedo, addTrack, removeClip, splitClip,
  overlaps, isStill, uid, MIN_DUR, prevAdj, nextAdj, copyClip, spd, clipKind, setSpeed, setCurve, CURVES, curveF, curveInt, srcLen, timeAtSrc, addTextClip,
  KF_PROPS, hasKf, propAt, setProp, upsertKf, kfAt, removeKf, animated, locked, rippleDelete, toggleMarker,
} from './store.js';
import * as PRO from './pro.js';
import { STICKERS, TEMPLATES, stickerById, drawSticker } from './stickers.js';
import * as AI from './ai.js';
import { CHROMA_DEFAULT, guessKeyColor } from './chroma.js';
import { detectBeats } from './beats.js';
import * as P from './project.js';
import { initHome, hideHome, makeThumb } from './home.js';
import * as J from './jobs.js';
import * as FR from './frames.js';
import { reframeVertical } from './reframe.js';
import { loadSegmenter, bgFailed } from './bgremove.js';
import { DUCK_LEVELS, measureClip } from './audiomix.js';
import { SFX, MUSIC, renderSound } from './sounds.js';
import { FILTERS, FX_DEFAULT, TRANSITIONS, TRANS_DEFAULT_DUR, transById, fxParams, cssPreview, drawTransition } from './fx.js';
import { STYLES, FONTS, ANIMS, styleText, drawText, loadFont } from './text.js';
import { importFiles, removeMedia } from './media.js';
import * as engine from './engine.js';
import { initTimeline, setZoom, fit, select, selectMany, placeMedia, placeText, placeSticker, placeEffect, setDragMedia } from './timeline.js';
import { formats, exportVideo } from './exporter.js';
import { canFrameExport, exportFrames, autoRate, outputSize, frameBlob } from './frame-export.js';
import { resetSources } from './frame-source.js';
import { initPlatform, saveFile, saveExport, isDesktop, lastSavedPath } from './platform.js';
import { detectScenes, applyScenes, detectSilence, applyKeeps } from './autocut.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const ICON = (n) => `<svg class="ic"><use href="#i-${n}"/></svg>`;
const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const fmtSize = (b) => (b > 1e9 ? (b / 1e9).toFixed(2) + ' GB' : b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB');

const FORMATS = [
  { id: '16:9', w: 1920, h: 1080, label: 'Yatay 16:9 (YouTube)' },
  { id: '9:16', w: 1080, h: 1920, label: 'Dikey 9:16 (Shorts, Reels, TikTok)' },
  { id: '1:1', w: 1080, h: 1080, label: 'Kare 1:1' },
  { id: '4:5', w: 1080, h: 1350, label: 'Dikey 4:5 (Instagram gönderi)' },
  { id: '4:3', w: 1440, h: 1080, label: 'Klasik 4:3' },
];

// ---------- Başlangıç ----------
initPlatform();
if (isDesktop()) $('#binNote').textContent = 'Dosyaların bilgisayarında kalır, hiçbir yere yüklenmez.';
addTrack('video');
addTrack('audio');
engine.init($('#cv'));
initTimeline($('#timeline'));
on('change', () => { renderInspector(); updateButtons(); });
on('select', () => { renderInspector(); updateButtons(); updateBox(); });
on('history', updateButtons);
on('media', renderBin);
on('media', () => {
  if (state.project.proxy === false) return;
  for (const m of state.media) if (J.needsProxy(m)) J.queueProxy(m);
});
on('change', renderBin);
on('strip', renderBin);
on('time', () => { updateTime(); if (state.selected) { syncInspectorValues(); updateBox(); } });
on('frame', updateBox);
on('play', () => { $('#playBtn').innerHTML = ICON(state.playing ? 'pause' : 'play'); $('#playBtn').title = state.playing ? 'Duraklat (Boşluk)' : 'Oynat (Boşluk)'; });
on('toast', toast);
on('drag', () => { updateTime(); updateBox(); });
on('focus-inspector', () => $('#insp').scrollTo({ top: 0, behavior: 'smooth' }));

// ---------- Medya kutusu ----------
const fileInput = $('#fileInput');
$('#importBtn').addEventListener('click', () => fileInput.click());
$('#binEmpty').addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => { importFiles([...fileInput.files]); fileInput.value = ''; });

function renderBin() {
  const list = $('#binList');
  $('#binEmpty').hidden = state.media.length > 0;
  list.innerHTML = state.media.map((m) => {
    const used = state.clips.some((c) => c.mediaId === m.id);
    const thumb = m.type === 'audio'
      ? `<div class="thumb audio">${ICON('music')}</div>`
      : m.thumb ? `<div class="thumb" style="background-image:url('${m.thumb}')"></div>` : '<div class="thumb loading"></div>';
    const badge = m.error ? 'Hata' : !m.ready ? 'Hazırlanıyor' : m.type === 'image' ? 'Görsel' : fmtTime(m.duration, false);
    return `<div class="bin-item${m.ready ? '' : ' wait'}${m.error ? ' err' : ''}" draggable="${m.ready}" data-media="${m.id}" title="${esc(m.name)}">
      ${thumb}
      <span class="badge">${badge}</span>
      ${m.proxyState === 'work' || m.proxyState === 'wait' ? `<span class="proxy" title="Önizlemenin akıcı oynaması için hafif kopya hazırlanıyor">Hafif kopya %${Math.round((m.proxyProg || 0) * 100)}</span>` : m.proxyState === 'ready' ? '<span class="proxy ok" title="Önizleme hafif kopyayla akıcı oynar. Dışa aktarma her zaman asıl dosyadan yapılır.">Hafif kopya</span>' : ''}
      ${used ? '<span class="used" title="Timeline\'da kullanılıyor"></span>' : ''}
      <button class="add" data-add="${m.id}" title="Oynatma kafasının olduğu yere ekle">${ICON('plus')}</button>
      <button class="rm" data-rm="${m.id}" title="Kutudan kaldır">${ICON('x')}</button>
      <div class="name">${ICON(m.type === 'video' ? 'film' : m.type === 'audio' ? 'music' : 'image')}<span>${esc(m.name)}</span></div>
    </div>`;
  }).join('');
}
const binList = $('#binList');
binList.addEventListener('dragstart', (e) => {
  const it = e.target.closest('[data-media]');
  if (!it) return;
  e.dataTransfer.setData('application/x-kurgu-media', it.dataset.media);
  e.dataTransfer.effectAllowed = 'copy';
  setDragMedia(it.dataset.media);
  document.body.classList.add('dragging-media');
});
binList.addEventListener('dragend', () => { setDragMedia(null); document.body.classList.remove('dragging-media'); });
binList.addEventListener('click', (e) => {
  const add = e.target.closest('[data-add]'), rm = e.target.closest('[data-rm]');
  if (add) placeMedia(media(add.dataset.add), null, state.time);
  if (rm) {
    const id = rm.dataset.rm;
    const n = state.clips.filter((c) => c.mediaId === id).length;
    if (n) { toast(`Bu dosya timeline'da ${n} klipte kullanılıyor. Önce o klipleri sil.`); return; }
    removeMedia(id);
  }
});
binList.addEventListener('dblclick', (e) => {
  const it = e.target.closest('[data-media]');
  if (it && !e.target.closest('button')) placeMedia(media(it.dataset.media), null, state.time);
});

// Sol şeritteki sonraki aşama bölümleri
$$('.rail button').forEach((b) => b.addEventListener('click', () => {
  $$('.rail button').forEach((x) => x.classList.toggle('on', x === b));
  const soon = b.dataset.soon, pane = b.dataset.pane;
  $('#binPane').hidden = pane !== 'bin';
  $('#textPane').hidden = pane !== 'text';
  $('#transPane').hidden = pane !== 'trans';
  $('#soundPane').hidden = pane !== 'sound';
  $('#filterPane').hidden = pane !== 'filter';
  $('#stickerPane').hidden = pane !== 'sticker';
  $('#subsPane').hidden = pane !== 'subs';
  $('#effectPane').hidden = pane !== 'effect';
  if (pane === 'effect') renderEffects();
  if (pane === 'sticker') renderStickerPane();
  if (pane === 'filter') renderFilterGrid();
  $('#soonPane').hidden = !soon;
  if (soon) { $('#soonTitle').textContent = b.dataset.title; $('#soonText').textContent = soon; }
}));

// Pencerenin herhangi bir yerine dosya bırakınca medya kutusuna ekle
let dragDepth = 0;
addEventListener('dragenter', (e) => {
  if (![...(e.dataTransfer?.types || [])].includes('Files')) return;
  dragDepth++;
  document.body.classList.add('file-over');
});
addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; document.body.classList.remove('file-over'); } });
addEventListener('dragover', (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) e.preventDefault(); });
addEventListener('drop', () => { dragDepth = 0; document.body.classList.remove('file-over'); }, true);
addEventListener('drop', (e) => {
  if (!e.dataTransfer?.files?.length) return;
  e.preventDefault();
  importFiles([...e.dataTransfer.files]);
});

// ---------- Oynatıcı ----------
const stage = $('#stage'), cv = $('#cv'), box = $('#selBox');
function fitStage() {
  const r = stage.getBoundingClientRect();
  const ar = state.project.w / state.project.h;
  let w = r.width - 24, h = r.height - 24;
  if (w / h > ar) w = h * ar; else h = w / ar;
  cv.style.width = Math.max(10, w) + 'px';
  cv.style.height = Math.max(10, h) + 'px';
  updateBox();
}
new ResizeObserver(fitStage).observe(stage);
on('project', fitStage);

function updateTime() {
  $('#tc').textContent = fmtTime(state.time);
  $('#td').textContent = fmtTime(duration());
}

$('#playBtn').addEventListener('click', engine.toggle);
$('#startBtn').addEventListener('click', () => engine.seek(0));
$('#endBtn').addEventListener('click', () => engine.seek(duration()));
$('#prevBtn').addEventListener('click', () => step(-1));
$('#nextBtn').addEventListener('click', () => step(1));
$('#fsBtn').addEventListener('click', () => {
  const el = $('#viewer');
  (document.fullscreenElement ? document.exitFullscreen() : el.requestFullscreen?.())?.catch?.(() => toast('Tam ekran bu görünümde açılamıyor.'));
});
const step = (n) => { engine.pause(); engine.seek(Math.round(state.time * 30 + n) / 30); };

// Oynatıcıda seçili görseli taşıma ve boyutlandırma
function activeVisual() {
  const c = clip(state.selected);
  if (!c) return null;
  const m = media(c.mediaId);
  if (!m || m.type === 'audio' || m.type === 'effect' || state.time < c.start || state.time >= clipEnd(c)) return null;
  if (track(c.trackId)?.hidden) return null;
  return { c, m };
}
function updateBox() {
  const a = activeVisual();
  if (!a) { box.hidden = true; return; }
  const r = engine.layout(animated(a.c, state.time), a.m, engine.poolEntry(a.c.id));
  if (!r) { box.hidden = true; return; }
  const k = cv.clientWidth / state.project.w;
  const cr = cv.getBoundingClientRect(), sr = stage.getBoundingClientRect();
  box.hidden = false;
  box.style.left = cr.left - sr.left + r.x * k + 'px';
  box.style.top = cr.top - sr.top + r.y * k + 'px';
  box.style.width = r.w * k + 'px';
  box.style.height = r.h * k + 'px';
}
let boxDrag = null;
box.addEventListener('pointerdown', (e) => {
  const a = activeVisual();
  if (!a || e.button !== 0) return;
  e.preventDefault();
  box.setPointerCapture(e.pointerId);
  const br = box.getBoundingClientRect();
  boxDrag = {
    c: a.c, x0: e.clientX, y0: e.clientY, ox: getK(a.c, 'x'), oy: getK(a.c, 'y'), os: getK(a.c, 'scale'),
    resize: !!e.target.closest('.h'), cx: br.left + br.width / 2, cy: br.top + br.height / 2,
    d0: Math.hypot(e.clientX - (br.left + br.width / 2), e.clientY - (br.top + br.height / 2)),
  };
  checkpoint();
});
box.addEventListener('pointermove', (e) => {
  if (!boxDrag) return;
  const d = boxDrag, c = d.c;
  if (d.resize) {
    const dd = Math.hypot(e.clientX - d.cx, e.clientY - d.cy);
    setK(c, 'scale', clamp(d.os * dd / Math.max(1, d.d0), 0.05, 8));
  } else {
    let x = d.ox + (e.clientX - d.x0) / cv.clientWidth;
    let y = d.oy + (e.clientY - d.y0) / cv.clientHeight;
    // merkeze yakalama
    if (state.snap && Math.abs(x) < 0.012) x = 0;
    if (state.snap && Math.abs(y) < 0.012) y = 0;
    setK(c, 'x', x); setK(c, 'y', y);
  }
  updateBox();
  emit('kf');
  engine.invalidate();
  syncInspectorValues();
});
const endBox = () => { if (boxDrag) { boxDrag = null; commit(); } };
box.addEventListener('pointerup', endBox);
box.addEventListener('pointercancel', endBox);

// ---------- Özellikler paneli ----------
const insp = $('#insp');
let inspFor = undefined, inspEditing = false;

function slider(key, label, min, max, stepv, unit, scale = 1) {
  const kf = KF_PROPS.includes(key) ? `<button class="kfb" data-kf="${key}" title="Bu anda anahtar kare ekle ya da kaldır" aria-label="${label} anahtar karesi">◆</button>` : '';
  return `<label class="field${kf ? ' has-kf' : ''}"><span>${kf}${label}</span>
    <input type="range" data-k="${key}" data-scale="${scale}" min="${min}" max="${max}" step="${stepv}">
    <output data-o="${key}" data-unit="${unit}"></output></label>`;
}

function renderInspector() {
  const c = clip(state.selected);
  const key = c ? c.id : 'project';
  if (inspFor === key) { syncInspectorValues(); return; }
  inspFor = key;
  if (!c) {
    const fmtId = (FORMATS.find((f) => f.w === state.project.w && f.h === state.project.h) || FORMATS[0]).id;
    insp.innerHTML = `
      <h3>Proje</h3>
      <label class="field col"><span>Proje adı</span><input type="text" id="pName" value="${esc(state.project.name)}" maxlength="80"></label>
      <label class="field col"><span>Video biçimi</span>
        <select id="pFormat">${FORMATS.map((f) => `<option value="${f.id}"${f.id === fmtId ? ' selected' : ''}>${f.label}</option>`).join('')}</select></label>
      <label class="field"><span>Arka plan</span><input type="color" id="pBg" value="${state.project.bg}"></label>
      ${J.canJobs() ? `<label class="field check" title="2K ve 4K videoların hafif bir kopyası hazırlanır, önizleme takılmadan oynar. Dışa aktarma her zaman asıl dosyadan yapılır."><span>4K videolarda akıcı önizleme</span><input type="checkbox" id="pProxy"${state.project.proxy !== false ? ' checked' : ''}></label>` : ''}
      <dl class="stats">
        <div><dt>Süre</dt><dd data-v="pdur"></dd></div>
        <div><dt>Klip</dt><dd data-v="pclips"></dd></div>
        <div><dt>Çözünürlük</dt><dd>${state.project.w}×${state.project.h}</dd></div>
      </dl>
      ${state.project.w > state.project.h && state.clips.some((c) => ['video', 'image'].includes(media(c.mediaId)?.type)) ? `<button class="btn ghost sm" id="reframeBtn" title="Her klipte görüntünün önemli yerini bulup dikey kadrajı oraya kaydırır">${ICON('wand')} Dikey formata otomatik çevir (Shorts, Reels)</button>` : ''}
      <p class="hint">Bir klibe tıklayınca ayarları burada görünür. Oynatıcıda seçili görseli sürükleyerek taşıyabilir, köşesinden büyütebilirsin.</p>`;
    $('#pName').addEventListener('input', (e) => { state.project.name = e.target.value || 'Adsız proje'; $('#projName').value = state.project.name; });
    $('#pFormat').addEventListener('change', (e) => {
      const f = FORMATS.find((x) => x.id === e.target.value);
      state.project.w = f.w; state.project.h = f.h;
      emit('project'); inspFor = undefined; renderInspector();
    });
    $('#reframeBtn')?.addEventListener('click', async (e) => {
      e.currentTarget.disabled = true;
      try {
        const r = await J.run('Dikey formata çevriliyor', (set) => reframeVertical(set));
        inspFor = undefined; renderInspector();
        toast(`Proje 1080×1920 oldu. ${r.clips} klipte kadraj önemli yeri takip ediyor; beğenmezsen Ctrl+Z ile geri alabilirsin.`);
      } catch (err) { toast(err.message || 'Dikey formata çevrilemedi.'); inspFor = undefined; renderInspector(); }
    });
    $('#pBg').addEventListener('input', (e) => { state.project.bg = e.target.value; engine.invalidate(); });
    $('#pProxy')?.addEventListener('change', (e) => {
      state.project.proxy = e.target.checked;
      engine.setProxy(e.target.checked);
      if (e.target.checked) for (const m of state.media) if (J.needsProxy(m)) J.queueProxy(m);
    });
    syncInspectorValues();
    return;
  }
  const m = media(c.mediaId);
  const rerender = () => { inspFor = undefined; renderInspector(); };
  if (m.type === 'effect') {
    insp.innerHTML = PRO.effectInspector(c, slider);
    bindSliders();
    PRO.bindEffect(rerender);
    $('#iSplit').addEventListener('click', splitAtPlayhead);
    $('#iDel').addEventListener('click', () => deleteSelected());
    syncInspectorValues();
    return;
  }
  if (m.type === 'sticker') {
    insp.innerHTML = stickerInspector(c).replace('<div class="insp-actions">', PRO.animInspector(c) + '<div class="insp-actions">');
    bindSliders();
    PRO.bindAnim(rerender);
    bindStickerInspector();
    bindMotion();
    $('#resetVis').addEventListener('click', () => edit(() => Object.assign(clip(state.selected), { scale: 1, opacity: 1 })));
    $('#iSplit').addEventListener('click', splitAtPlayhead);
    $('#iDel').addEventListener('click', () => deleteSelected());
    syncInspectorValues();
    return;
  }
  if (m.type === 'blur') {
    insp.innerHTML = blurInspector(c);
    bindSliders();
    bindBlurInspector();
    $('#iSplit').addEventListener('click', splitAtPlayhead);
    $('#iDel').addEventListener('click', () => deleteSelected());
    syncInspectorValues();
    return;
  }
  if (m.type === 'text') {
    insp.innerHTML = textInspector(c);
    bindSliders();
    bindTextInspector();
    bindMotion();
    $('#resetVis').addEventListener('click', () => edit(() => Object.assign(clip(state.selected), { scale: 1, opacity: 1, x: 0 })));
    $('#iSplit').addEventListener('click', splitAtPlayhead);
    $('#iDel').addEventListener('click', () => deleteSelected());
    syncInspectorValues();
    return;
  }
  const visual = m.type !== 'audio' && clipKind(c) === 'video', audible = (m.type === 'video' || m.type === 'audio') && !c.audioOff;
  const timed = m.type === 'video' || m.type === 'audio';
  insp.innerHTML = `
    <h3>${ICON(m.type === 'video' ? 'film' : m.type === 'audio' ? 'music' : 'image')}<span>${esc(m.name)}</span></h3>
    <dl class="stats">
      <div><dt>Başlangıç</dt><dd data-v="start"></dd></div>
      <div><dt>Süre</dt><dd data-v="dur"></dd></div>
      <div><dt>Katman</dt><dd data-v="track"></dd></div>
    </dl>
    ${visual ? `<h4>Görüntü</h4>
      ${slider('scale', 'Ölçek', 5, 400, 1, '%', 100)}
      ${slider('opacity', 'Opaklık', 0, 100, 1, '%', 100)}
      ${slider('x', 'Yatay konum', -100, 100, 1, '%', 100)}
      ${slider('y', 'Dikey konum', -100, 100, 1, '%', 100)}
      ${slider('rot', 'Döndürme', -180, 180, 1, '°', 1)}
      <button class="btn ghost sm" id="resetVis">Görüntüyü sıfırla</button>
      ${PRO.editInspector(c, slider)}
      ${layoutInspector(c)}
      <button class="btn ghost sm" id="addBlur" title="Yüz, plaka ya da yazı gibi bir bölgeyi gizler">${ICON('eyeoff')} Bir bölgeyi bulanıklaştır</button>
      ${m.type === 'video' ? `<button class="btn ghost sm" id="freezeBtn" title="Oynatma kafasındaki kareyi 3 saniye dondurur">${ICON('image')} Kareyi dondur</button>` : ''}
      ${m.type === 'video' ? videoTools() : ''}
      <label class="field check" title="Kişiyi ayırır, arkasını şeffaf yapar. Alt katmana başka bir görüntü koyarak arka planı değiştirebilirsin."><span>Arka planı sil (kişiyi ayır)${J.canJobs() ? '' : ' <small>masaüstü uygulamasında</small>'}</span><input type="checkbox" id="bgOn"${c.bgRemove ? ' checked' : ''}${J.canJobs() ? '' : ' disabled'}></label>
      ${m.type === 'image' ? `<label class="field check" title="Resim önce kalemle çizilir, sonra renkleri belirir"><span>Tahtaya çizim gibi belirsin</span><input type="checkbox" id="sketchOn"${c.sketch ? ' checked' : ''}></label>
      ${c.sketch ? `<label class="field"><span>Çizim süresi</span><input type="range" id="sketchDur" min="1" max="10" step="0.5" value="${c.sketchDur || 3.5}"><output>${(c.sketchDur || 3.5).toLocaleString('tr-TR')} sn</output></label>` : ''}` : ''}
      ${PRO.animInspector(c)}
      ${motionInspector(c)}
      ${PRO.maskInspector(c, slider)}
      ${chromaInspector(c, m)}
      ${transInspector(c)}
      ${fxInspector(c)}
      ${PRO.gradeInspector(c)}` : ''}
    ${timed ? `<h4>Hız</h4>
      <label class="field"><span>Hız</span><input type="range" id="spRange" min="-1" max="1.30103" step="0.005"><output id="spOut"></output></label>
      <div class="row-btns sp-btns">${[0.1, 0.25, 0.5, 1, 2, 5, 10, 20].map((v) => `<button class="btn ghost sm" data-sp="${v}">${String(v).replace('.', ',')}x</button>`).join('')}</div>
      <h4>Hız eğrisi</h4>
      <div class="curve-grid">${CURVES.map((k) => `<button class="curve-tile${c.curveId === k.id ? ' on' : ''}" data-curve="${k.id}" title="${esc(k.name)}"><canvas width="96" height="34" data-cv="${k.id}"></canvas><span>${esc(k.name)}</span></button>`).join('')}
        <button class="curve-tile${c.curveId === 'beat' ? ' on' : ''}" data-curve="beat" title="Müziğin vuruşlarında yavaşlar, aralarda hızlanır"><canvas width="96" height="34" data-cv="beat"></canvas><span>Ritme göre</span></button></div>
      ${c.curve ? '<button class="btn ghost sm" id="curveOff">Hız eğrisini kaldır</button>' : ''}
      <label class="field check" title="Kapalıyken hızlanan ses incelir, yavaşlayan ses kalınlaşır (bant gibi)"><span>Ses tonunu koru</span><input type="checkbox" id="kpOn"${c.keepPitch !== false ? ' checked' : ''}></label>
      <p class="hint">Hız 0,1x ile 20x arasında. Eğri, klibin içinde hızı yavaşlatıp hızlandırır.</p>` : ''}
    ${audible ? `<h4>Ses</h4>${slider('volume', 'Ses düzeyi', 0, 200, 1, '%', 100)}
      ${slider('fadeIn', 'Sesin girişi', 0, 5, 0.1, ' sn')}
      ${slider('fadeOut', 'Sesin çıkışı', 0, 5, 0.1, ' sn')}
      ${m.type === 'video' && clipKind(c) === 'video' ? `<button class="btn ghost sm" id="detachBtn">${ICON('music')} Sesi ayır</button>` : ''}
      ${mixTools(c)}
      ${voiceTools()}
      ${audioTools(m)}
      ${m.type === 'audio' ? beatInspector(m) : ''}` : ''}
    ${c.audioOff ? `<h4>Ses</h4><p class="hint">Bu klibin sesi ayrı bir ses klibine ayrıldı.</p><button class="btn ghost sm" id="reattachBtn">Sesi geri birleştir</button>` : ''}
    ${audible ? `<h4>Otomatik</h4><div class="insp-auto">
      ${m.type === 'video' ? `<button class="btn ghost sm" data-auto="scene">${ICON('wand')} Sahne değişiminden böl</button>` : ''}
      <button class="btn ghost sm" data-auto="silence">${ICON('wand')} Sessiz yerleri kes</button></div>` : ''}
    <div class="insp-actions">
      <button class="btn ghost" id="iSplit">${ICON('split')} Böl</button>
      <button class="btn ghost danger" id="iDel">${ICON('trash')} Sil</button>
    </div>`;
  bindSliders();
  bindMotion();
  bindChroma();
  if (visual) { PRO.bindEdit(rerender); PRO.bindAnim(rerender); PRO.bindMask(rerender); PRO.bindGrade(rerender, toast); }
  $('#kpOn')?.addEventListener('change', (e) => { edit(() => { const cc = clip(state.selected); if (e.target.checked) delete cc.keepPitch; else cc.keepPitch = false; }); });
  bindVoice();
  $('#resetVis')?.addEventListener('click', () => { edit(() => { const cc = clip(state.selected); Object.assign(cc, { scale: 1, opacity: 1, x: 0, y: 0, rot: 0 }); delete cc.kf; }); syncInspectorValues(); });
  $$('[data-auto]', insp).forEach((b) => b.addEventListener('click', () => openAuto(b.dataset.auto)));
  if (visual) { bindTransInspector(); bindFxInspector(); }
  if (timed) bindSpeed();
  $('#detachBtn')?.addEventListener('click', detachAudio);
  bindJobs();
  bindMix();
  bindLayout();
  $('#addBlur')?.addEventListener('click', () => addBlurFor(clip(state.selected)));
  $('#bgOn')?.addEventListener('change', async (e) => {
    const c = clip(state.selected), on = e.target.checked;
    edit(() => { c.bgRemove = on; });
    if (on) {
      const t = setTimeout(() => toast('Arka plan silme hazırlanıyor…'), 400);
      const s = await loadSegmenter();
      clearTimeout(t);
      if (!s || bgFailed()) { toast('Arka plan silme bu bilgisayarda başlatılamadı.'); edit(() => { c.bgRemove = false; }); e.target.checked = false; }
      else engine.invalidate();
    }
  });
  $('#sketchOn')?.addEventListener('change', (e) => { const c = clip(state.selected); edit(() => { c.sketch = e.target.checked; if (c.sketch && !c.sketchDur) c.sketchDur = Math.min(3.5, c.dur * 0.8); }); inspFor = undefined; renderInspector(); });
  $('#sketchDur')?.addEventListener('input', (e) => { const c = clip(state.selected); checkpoint(); c.sketchDur = +e.target.value; e.target.nextElementSibling.textContent = c.sketchDur.toLocaleString('tr-TR') + ' sn'; emit('change'); });
  $('#sketchDur')?.addEventListener('change', () => commit());
  $('#freezeBtn')?.addEventListener('click', async () => {
    const c = clip(state.selected);
    try { await FR.freezeFrame(c, state.time); toast('Kare 3 saniye donduruldu. Süresini kenarından çekerek değiştirebilirsin.'); }
    catch (err) { toast(err.message || 'Kare dondurulamadı.'); }
  });
  bindBeat();
  $('#reattachBtn')?.addEventListener('click', reattachAudio);
  $('#iSplit').addEventListener('click', splitAtPlayhead);
  $('#iDel').addEventListener('click', () => deleteSelected());
  syncInspectorValues();
}

// "t." ile başlayan anahtarlar yazı ayarlarına (c.text) gider.
// "fx." renk ayarlarına (c.fx), "tin." / "tout." geçiş ayarlarına gider.
const subOf = (k) => { const i = k.indexOf('.'); return i < 0 ? null : [k.slice(0, i) === 't' ? 'text' : k.slice(0, i), k.slice(i + 1)]; };
const getK = (c, k) => {
  if (KF_PROPS.includes(k)) return propAt(c, k, state.time);
  const s2 = subOf(k);
  if (!s2) return c[k] ?? 0;
  const o = c[s2[0]] || (s2[0] === 'fx' ? FX_DEFAULT : {});
  return o[s2[1]] ?? (s2[0] === 'fx' ? FX_DEFAULT[s2[1]] : 0);
};
const setK = (c, k, v) => {
  if (KF_PROPS.includes(k)) { setProp(c, k, v, state.time); return; }
  const s2 = subOf(k);
  if (!s2) { c[k] = v; return; }
  if (s2[0] === 'fx' && !c.fx) c.fx = { ...FX_DEFAULT };
  if (c[s2[0]]) c[s2[0]][s2[1]] = v;
};
function bindSliders() {
  $$('.kfb', insp).forEach((b) => b.addEventListener('click', (e) => {
    e.preventDefault();
    const c = clip(state.selected), k = b.dataset.kf;
    if (!c) return;
    if (state.time < c.start || state.time > clipEnd(c)) { toast('Anahtar kare için oynatma kafasını klibin üstüne getir.'); return; }
    edit(() => { if (kfAt(c, k, state.time)) removeKf(c, k, state.time); else upsertKf(c, k, state.time - c.start, propAt(c, k, state.time)); });
    engine.invalidate(); syncInspectorValues();
  }));
  $$('input[type=range][data-k]', insp).forEach((inp) => {
    inp.addEventListener('input', () => {
      const cc = clip(state.selected);
      if (!cc) return;
      if (!inspEditing) { checkpoint(); inspEditing = true; }
      setK(cc, inp.dataset.k, Number(inp.value) / Number(inp.dataset.scale));
      engine.invalidate();
      syncInspectorValues();
      updateBox();
    });
    inp.addEventListener('change', () => { inspEditing = false; commit(); });
  });
}

function syncInspectorValues() {
  const set = (k, v) => { const el = $(`[data-v="${k}"]`, insp); if (el) el.textContent = v; };
  const c = clip(state.selected);
  if (!c) { set('pdur', fmtTime(duration(), false)); set('pclips', state.clips.length); return; }
  $$('input[type=range][data-k]', insp).forEach((inp) => {
    const v = getK(c, inp.dataset.k) * Number(inp.dataset.scale);
    if (document.activeElement !== inp) inp.value = v;
    const o = $(`output[data-o="${inp.dataset.k}"]`, insp);
    if (o) o.textContent = (Number(inp.step) < 1 ? v.toFixed(Number(inp.step) < 0.1 ? 2 : 1) : Math.round(v)) + o.dataset.unit;
  });
  $$('.kfb', insp).forEach((b) => {
    b.classList.toggle('has', hasKf(c, b.dataset.kf));
    b.classList.toggle('on', !!kfAt(c, b.dataset.kf, state.time));
  });
  if (c.text) {
    $$('[data-tk]', insp).forEach((el) => {
      if (document.activeElement === el) return;
      const v = c.text[el.dataset.tk];
      if (el.type === 'checkbox') el.checked = !!v; else if (v) el.value = v;
    });
  }
  const so = $('#spOut', insp);
  if (so) {
    so.textContent = spd(c).toFixed(2).replace('.', ',') + 'x';
    const sr = $('#spRange', insp);
    if (sr && document.activeElement !== sr) sr.value = Math.log10(spd(c));
    if (c.curve) so.textContent = 'eğri · ort. ' + (spd(c) * curveInt(c.curve, 1)).toFixed(2).replace('.', ',') + 'x';
  }
  set('start', fmtTime(c.start));
  set('dur', fmtTime(c.dur));
  set('track', track(c.trackId)?.name || '');
}

// ---------- Düzenleme komutları ----------
function splitAtPlayhead() {
  const t = state.time;
  const sel = clip(state.selected);
  const targets = sel && t > sel.start && t < clipEnd(sel) ? [sel] : state.clips.filter((c) => t > c.start && t < clipEnd(c));
  if (!targets.length) { toast('Bölmek için oynatma kafasını bir klibin üstüne getir.'); return; }
  edit(() => targets.forEach((c) => splitClip(c, t)));
}
// Seçili klip; yoksa oynatma kafasının altındaki klipler
function targetsAtPlayhead() {
  const t = state.time, sel = clip(state.selected);
  if (sel) return t > sel.start + MIN_DUR / 2 && t < clipEnd(sel) - MIN_DUR / 2 ? [sel] : [];
  return state.clips.filter((c) => t > c.start + MIN_DUR / 2 && t < clipEnd(c) - MIN_DUR / 2);
}
function trimToPlayhead(side) {
  const list = targetsAtPlayhead();
  if (!list.length) { toast('Kırpmak için oynatma kafasını seçili klibin üstüne getir.'); return; }
  const t = state.time;
  edit(() => list.forEach((c) => {
    if (side === 'l') {
      const cut = t - c.start;
      if (!isStill(media(c.mediaId))) c.in += cut * spd(c);
      c.start = t; c.dur -= cut;
    } else c.dur = t - c.start;
  }));
}
function duplicateSelected() {
  const c = clip(state.selected);
  if (!c) { toast('Çoğaltmak için önce bir klip seç.'); return; }
  let nc = null;
  edit(() => {
    const at = clipEnd(c);
    const kind = clipKind(c);
    const tr = [track(c.trackId), ...state.tracks.filter((x) => x.kind === kind)]
      .find((x) => x && !overlaps(x.id, at, c.dur)) || addTrack(kind);
    nc = { ...copyClip(c), id: uid('c'), trackId: tr.id, start: at };
    state.clips.push(nc);
  });
  select(nc.id);
}
function toggleClipMute() {
  const c = clip(state.selected), m = c && media(c.mediaId);
  if (!c || (m.type !== 'video' && m.type !== 'audio')) { toast('Sesini kapatmak için bir video ya da ses klibi seç.'); return; }
  edit(() => { c.muted = !c.muted; });
  toast(c.muted ? 'Klibin sesi kapatıldı' : 'Klibin sesi açıldı');
}

// Seçili klipleri siler. ripple: aynı katmandaki boşluğu kapatır
function deleteSelected(ripple = false) {
  const ids = (state.picked.length ? state.picked : [state.selected]).filter((id) => id && clip(id));
  const ok = ids.filter((id) => !locked(clip(id)));
  if (!ok.length) { if (ids.length) toast('Kilitli katmandaki klipler silinemez.'); return; }
  edit(() => { if (ripple === true) rippleDelete(ok); else ok.forEach(removeClip); });
  state.picked = [];
  emit('select');
  if (ok.length < ids.length) toast('Kilitli katmandaki klipler silinmedi.');
}

$('#undoBtn').addEventListener('click', undo);
$('#redoBtn').addEventListener('click', redo);
$('#splitBtn').addEventListener('click', splitAtPlayhead);
$('#delBtn').addEventListener('click', () => deleteSelected());
$('#tUndo').addEventListener('click', undo);
$('#tRedo').addEventListener('click', redo);
$('#trimLBtn').addEventListener('click', () => trimToPlayhead('l'));
$('#trimRBtn').addEventListener('click', () => trimToPlayhead('r'));
$('#dupBtn').addEventListener('click', duplicateSelected);
$('#muteClipBtn').addEventListener('click', toggleClipMute);
$('#textBtn').addEventListener('click', () => addText('plain'));
$('#snapBtn').addEventListener('click', () => {
  state.snap = !state.snap;
  $('#snapBtn').classList.toggle('on', state.snap);
  toast(state.snap ? 'Yakalama açık' : 'Yakalama kapalı');
});
$('#zoomIn').addEventListener('click', () => setZoom(state.zoom * 1.4));
$('#zoomOut').addEventListener('click', () => setZoom(state.zoom / 1.4));
$('#fitBtn').addEventListener('click', fit);
const zoomRange = $('#zoomRange');
zoomRange.addEventListener('input', () => setZoom(Math.exp(Number(zoomRange.value))));
on('zoomed', () => { zoomRange.value = Math.log(state.zoom); });
zoomRange.value = Math.log(state.zoom);
$('#projName').addEventListener('input', (e) => { state.project.name = e.target.value || 'Adsız proje'; const p = $('#pName'); if (p) p.value = state.project.name; });

function updateButtons() {
  $('#undoBtn').disabled = !canUndo();
  $('#redoBtn').disabled = !canRedo();
  $('#delBtn').disabled = !state.selected;
  $('#tUndo').disabled = !canUndo();
  $('#tRedo').disabled = !canRedo();
  $('#dupBtn').disabled = !state.selected;
  const sc = clip(state.selected), sm = sc && media(sc.mediaId);
  const audible = sm && (sm.type === 'video' || sm.type === 'audio');
  $('#muteClipBtn').disabled = !audible;
  $('#muteClipBtn').innerHTML = ICON(sc && sc.muted ? 'mute' : 'vol');
  $('#muteClipBtn').classList.toggle('on', !!(sc && sc.muted));
  $('#exportBtn').disabled = duration() <= 0;
  updateTime();
}

// ---------- Klavye kısayolları ----------
addEventListener('keydown', (e) => {
  const tag = (e.target.tagName || '').toLowerCase();
  if ((tag === 'input' && e.target.type !== 'range') || tag === 'textarea' || tag === 'select') return;
  if (!$('#exportDlg').hidden || !$('#keysDlg').hidden || !$('#autoDlg').hidden || !$('#nameDlg').hidden) { if (e.key === 'Escape') closeDialogs(); return; }
  const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  PRO.hideMenu();
  if (mod && e.altKey && k === 'c') { e.preventDefault(); copyProps(); return; }
  if (mod && e.altKey && k === 'v') { e.preventDefault(); pasteProps(); return; }
  if (mod && k === 'c') { e.preventDefault(); copyClips(false); return; }
  if (mod && k === 'x') { e.preventDefault(); copyClips(true); return; }
  if (mod && k === 'v') { e.preventDefault(); pasteClips(); return; }
  if (mod && k === 'a') { e.preventDefault(); selectMany(state.clips.filter((c) => !locked(c)).map((c) => c.id)); return; }
  if (mod && k === 'g') { e.preventDefault(); e.shiftKey ? ungroupSel() : groupSel(); return; }
  if (!mod && e.shiftKey && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); deleteSelected(true); return; }
  if (!mod && e.shiftKey && k === 'm') { toggleClipMute(); return; }
  if (mod && k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
  else if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); redo(); }
  else if (mod && k === 'b') { e.preventDefault(); splitAtPlayhead(); }
  else if (mod && k === 's') { e.preventDefault(); doSave(e.shiftKey); }
  else if (mod && k === 'o') { e.preventDefault(); doOpen(); }
  else if (mod && k === 'd') { e.preventDefault(); duplicateSelected(); }
  else if (mod) return;
  else if (e.key === ' ') { e.preventDefault(); engine.toggle(); }
  else if (k === 's') splitAtPlayhead();
  else if (k === 't') { e.preventDefault(); addText('plain'); }
  else if (k === 'q') trimToPlayhead('l');
  else if (k === 'w') trimToPlayhead('r');
  else if (k === 'm') addMarker();
  else if (k === 'v') toggleDisable();
  else if (k === 'h') mirrorSel();
  else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteSelected(); }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); e.shiftKey ? (engine.pause(), engine.seek(state.time - 1)) : step(-1); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); e.shiftKey ? (engine.pause(), engine.seek(state.time + 1)) : step(1); }
  else if (e.key === 'Home') engine.seek(0);
  else if (e.key === 'End') engine.seek(duration());
  else if (e.key === '+' || e.key === '=') setZoom(state.zoom * 1.4);
  else if (e.key === '-') setZoom(state.zoom / 1.4);
  else if (k === 'n') $('#snapBtn').click();
  else if (e.key === 'Escape') select(null);
});

// ---------- Zaman çizelgesi yüksekliği ----------
const splitter = $('#splitter');
splitter.addEventListener('pointerdown', (e) => {
  splitter.setPointerCapture(e.pointerId);
  const y0 = e.clientY, h0 = $('#tlWrap').getBoundingClientRect().height;
  const move = (ev) => document.documentElement.style.setProperty('--tlh', clamp(h0 - (ev.clientY - y0), 160, innerHeight - 260) + 'px');
  const up = () => { splitter.removeEventListener('pointermove', move); splitter.removeEventListener('pointerup', up); };
  splitter.addEventListener('pointermove', move);
  splitter.addEventListener('pointerup', up);
});

// ---------- Diyaloglar ----------
function closeDialogs() {
  if (exporting) return;
  if (autoRun) autoRun.abort();
  $('#autoDlg').hidden = true;
  $('#exportDlg').hidden = true;
  dropExport();
  $('#keysDlg').hidden = true;
  $('#nameDlg').hidden = true;
}
$$('[data-close]').forEach((b) => b.addEventListener('click', closeDialogs));
$('#keysBtn').addEventListener('click', () => { $('#keysDlg').hidden = false; });

let exporting = null, lastExport = null;
const SW_ENC = { h264: 'libx264', hevc: 'libx265', av1: 'libaom-av1' };
const HW_NAME = (e) => (e.includes('nvenc') ? 'NVIDIA' : e.includes('amf') ? 'AMD' : e.includes('qsv') ? 'Intel' : 'işlemci');
let desktopEncoders = null, exDir = '';
const desk = () => isDesktop() && canFrameExport();
const EX_KEY = 'sae-export-ayar';
const exFields = ['exRes', 'exQuality', 'exKbps', 'exRc', 'exCodec', 'exFmt', 'exFps', 'exAFmt', 'exGifRes'];
const exChecks = ['exVid', 'exVidAudio', 'exHw', 'exAud', 'exGif', 'exLoud'];
function loadExSettings() {
  try {
    const o = JSON.parse(localStorage.getItem(EX_KEY) || '{}');
    for (const k of exFields) if (o[k] != null && $('#' + k)) $('#' + k).value = o[k];
    for (const k of exChecks) if (o[k] != null && $('#' + k)) $('#' + k).checked = o[k];
    if (o.dir) exDir = o.dir;
  } catch { /* yok say */ }
}
function saveExSettings() {
  const o = { dir: exDir };
  for (const k of exFields) o[k] = $('#' + k).value;
  for (const k of exChecks) o[k] = $('#' + k).checked;
  try { localStorage.setItem(EX_KEY, JSON.stringify(o)); } catch { /* yok say */ }
}
loadExSettings();
const safeExName = () => ($('#exName').value || state.project.name || 'video').replace(/[\\/:*?"<>|]+/g, '').trim() || 'video';

$('#exportBtn').addEventListener('click', () => openExport(false));
// 4K'da netleştirme: karelerin işleneceği boyutu verir (720 → 3 kat, 1080 → 2 kat). Kaynak daha büyükse 0 döner,
// çünkü büyük videoyu küçültüp yeniden büyütmek kaliteyi düşürür.
function upscaleBase() {
  const videos = state.clips.map((c) => media(c.mediaId)).filter((m) => m && m.type === 'video' && m.ready);
  if (!videos.length) return 0;
  const short = Math.max(...videos.map((m) => Math.min(m.width, m.height)));
  return short <= 720 ? 720 : short <= 1080 ? 1080 : 0;
}
async function openExport(selOnly = false) {
  engine.pause();
  resetSources();
  $('#exName').value = state.project.name || 'video';
  $('#exSelOnly').checked = !!selOnly && state.picked.length > 0;
  $('#exSelOnly').disabled = !state.picked.length;
  const d = desk();
  // Masaüstü: bölümlü düzen. Tarayıcı: yalnızca dosya türü
  $('#exDirRow').hidden = !d;
  $('#exAudSec').hidden = !d;
  $('#exGifSec').hidden = !d;
  $$('#exVidSec .ex-grid > *').forEach((el) => { el.style.display = d ? '' : 'none'; });
  $('#exFormatRow').hidden = d;
  if (!d) {
    const fs = formats();
    $('#exFormat').innerHTML = fs.map((f) => `<option value="${f.ext}">${f.ext === 'mp4' ? 'MP4 (H.264)' : 'WebM (VP9)'}</option>`).join('');
    $('#exNoSupport').hidden = fs.length > 0;
    $('#exStart').disabled = !fs.length;
  } else {
    $('#exNoSupport').hidden = true;
    $('#exStart').disabled = false;
    if (!exDir) exDir = await window.sae.defaultDir().catch(() => '');
    $('#exDir').textContent = exDir; $('#exDir').title = exDir;
    desktopEncoders ||= await window.sae.encoders().catch(() => []);
  }
  drawCoverPreview();
  exSync();
  setExportView('setup');
  $('#exportDlg').hidden = false;
}
const fpsText = (f) => String(Math.round(f * 1000) / 1000).replace('.', ',');
const parseRate = (v) => (v ? v.split('/').map(Number) : null);
// Seçimlere göre bölümleri ve tahmini boyutu güncelle
async function exSync() {
  const vid = $('#exVid').checked, aud = $('#exAud').checked, gif = $('#exGif').checked;
  $('#exVidSec').classList.toggle('off', !vid);
  $('#exAudSec').classList.toggle('off', !aud);
  $('#exGifSec').classList.toggle('off', !gif);
  const custom = $('#exQuality').value === 'custom';
  $$('.ex-custom').forEach((el) => { el.hidden = !custom; });
  const fam = $('#exCodec').value;
  const hw = (desktopEncoders || []).filter((e) => e.startsWith(fam + '_'));
  $('#exHw').disabled = !hw.length;
  $('#exHwInfo').textContent = hw.length ? `(${HW_NAME(hw[0])})` : '(bu codec için ekran kartı yok, işlemci kullanılır)';
  $('#exStart').disabled = desk() ? !(vid || aud || gif) : $('#exStart').disabled;
  const dur = $('#exSelOnly').checked ? selSpan().dur : duration();
  const size = outputSize(desk() ? Number($('#exRes').value) : 1);
  const res4k = $('#exRes').value === '2160';
  $('#exUpInfo').hidden = !res4k;
  if (res4k) $('#exUpInfo').textContent = upscaleBase() ? 'Video yapay zekâ ile netleştirilerek 4K yapılacak; uzun sürer.' : 'Videon 1080p’den büyük, netleştirme yapılmadan 4K alınacak.';
  let rate = parseRate($('#exFps').value);
  const line = (r) => {
    const f = r ? r[0] / r[1] : 30;
    $('#exInfo').textContent = `${size.w}×${size.h} · ${fmtTime(dur, false)} · ${fpsText(f)} kare/sn`;
    // tahmini boyut
    let bytes = 0;
    if (vid) {
      const kbps = custom ? Number($('#exKbps').value) || 0
        : size.w * size.h * f * ({ low: 0.05, mid: 0.09, high: 0.15 }[$('#exQuality').value] || 0.09) * ({ h264: 1, hevc: 0.62, av1: 0.5 }[fam] || 1) / 1000;
      bytes += (kbps + ($('#exVidAudio').checked ? 320 : 0)) * 125 * dur;
    }
    if (aud) bytes += { mp3: 320, aac: 320, wav: 1536, flac: 900 }[$('#exAFmt').value] * 125 * dur;
    if (gif) bytes += Number($('#exGifRes').value) ** 2 * 1.78 * 15 * 0.12 * dur;
    $('#exEst').textContent = bytes ? `Süre: ${fmtTime(dur, false)} · Tahmini boyut: ~${fmtSize(bytes)}` : 'En az bir şey seç: video, ses ya da GIF.';
  };
  line(rate || [30, 1]);
  if (!rate && desk()) { rate = await autoRate(); if (!$('#exFps').value) line(rate); }
}
['#exRes', '#exFps', '#exQuality', '#exKbps', '#exRc', '#exCodec', '#exFmt', '#exAFmt', '#exGifRes', '#exVid', '#exAud', '#exGif', '#exVidAudio', '#exHw', '#exSelOnly', '#exFormat'].forEach((q) => $(q).addEventListener('change', exSync));
$('#exKbps').addEventListener('input', exSync);
$('#exDirBtn').addEventListener('click', async () => {
  const d = await window.sae.pickDir(exDir);
  if (d) { exDir = d; $('#exDir').textContent = d; $('#exDir').title = d; saveExSettings(); }
});
// Seçili kliplerin kapladığı aralık
function selSpan() {
  const list = state.picked.map(clip).filter(Boolean);
  if (!list.length) return { a: 0, dur: duration(), list };
  const a = Math.min(...list.map((c) => c.start)), b = Math.max(...list.map(clipEnd));
  return { a, dur: b - a, list };
}
// Kapak resmi: istenen andaki bileşik kare (yazılar ve çıkartmalar dahil)
let coverBlob = null;
async function drawCoverPreview() {
  const cv = $('#exCover'), g = cv.getContext('2d');
  cv.height = Math.round(cv.width * state.project.h / state.project.w);
  g.fillStyle = '#000'; g.fillRect(0, 0, cv.width, cv.height);
  const cov = state.project.cover;
  $('#exCoverSave').disabled = !coverBlob;
  if (!cov) {
    $('#exCoverInfo').textContent = 'Kapak seçilmedi. Videonun ilk karesi kullanılır.';
    try { g.drawImage($('#cv'), 0, 0, cv.width, cv.height); } catch { /* yok say */ }
    return;
  }
  $('#exCoverInfo').textContent = `Kapak: ${fmtTime(cov.t, false)} anındaki kare${isDesktop() ? ', video dosyasına kapak olarak eklenir.' : '.'}`;
  if (coverBlob) { const im = await createImageBitmap(coverBlob); g.drawImage(im, 0, 0, cv.width, cv.height); }
}
$('#exCoverSet').addEventListener('click', async () => {
  const t = state.time;
  $('#exCoverSet').disabled = true;
  try {
    coverBlob = await (canFrameExport() ? frameBlob(t).catch(() => FR.coverBlob(t)) : FR.coverBlob(t));
    edit(() => { state.project.cover = { t }; });
  } finally { $('#exCoverSet').disabled = false; }
  drawCoverPreview();
});
on('project-unload', () => { coverBlob = null; });
$('#exCoverSave').addEventListener('click', async () => {
  if (!coverBlob) return;
  const r = await saveFile(coverBlob, `${safeExName()} kapak.png`);
  if (r === 'saved' || r === 'saved-desktop') toast('Kapak resmi kaydedildi.');
});
function setExportView(v) {
  $$('#exportDlg [data-view]').forEach((el) => { el.hidden = el.dataset.view !== v; });
}
// Yalnızca seçili klipler: dışa aktarma süresince timeline geçici olarak onlardan oluşur
function withSelection(on2) {
  if (!on2) return () => {};
  const keep = { clips: state.clips, markers: state.markers, cover: state.project.cover };
  const { a, list } = selSpan();
  const ids = new Set(list.map((c) => c.id));
  state.clips = keep.clips.filter((c) => ids.has(c.id)).map((c) => ({ ...copyClip(c), start: c.start - a }));
  state.project.cover = null;
  engine.invalidate();
  return () => { state.clips = keep.clips; state.markers = keep.markers; state.project.cover = keep.cover; engine.invalidate(); emit('change'); };
}
$('#exStart').addEventListener('click', async () => {
  const d = desk();
  const vid = !d || $('#exVid').checked, aud = d && $('#exAud').checked, gif = d && $('#exGif').checked;
  if (!vid && !aud && !gif) { toast('En az bir şey seç: video, yalnızca ses ya da GIF.'); return; }
  if (d && $('#exQuality').value === 'custom' && !(Number($('#exKbps').value) >= 500)) { toast('Özel bit hızı en az 500 kbps olmalı.'); return; }
  saveExSettings();
  const ac = new AbortController();
  exporting = ac;
  setExportView('progress');
  $('#exBar').style.width = '0%';
  $('#exPct').textContent = '%0';
  const live = $('#exLive');
  const g = live.getContext('2d');
  live.width = 320; live.height = Math.round(320 * state.project.h / state.project.w);
  const mirror = () => { g.drawImage(cv, 0, 0, live.width, live.height); };
  on('frame', mirror);
  const progress = (p) => { $('#exBar').style.width = p * 100 + '%'; $('#exPct').textContent = '%' + Math.round(p * 100); };
  const quality = $('#exQuality').value;
  const name = safeExName();
  dropExport();
  const restore = withSelection($('#exSelOnly').checked);
  try {
    if (duration() <= 0) throw new Error('Dışa aktarılacak bir şey yok. Önce timeline\'a klip ekle.');
    if (d) {
      const fam = $('#exCodec').value;
      const hw = $('#exHw').checked ? (desktopEncoders || []).filter((e) => e.startsWith(fam + '_')) : [];
      const tries = [...hw, SW_ENC[fam]];
      try {
        const out = await exportFrames({
          codec: tries, quality, br: quality === 'custom' ? { kbps: Number($('#exKbps').value), mode: $('#exRc').value } : null,
          target: Number($('#exRes').value), fps: parseRate($('#exFps').value), format: $('#exFmt').value,
          video: vid, withAudio: vid && $('#exVidAudio').checked, audio: aud ? { format: $('#exAFmt').value } : null,
          gif: gif ? { height: Number($('#exGifRes').value), fps: 15 } : null,
          upscale: $('#exRes').value === '2160' && upscaleBase() ? 'fast' : null, upscaleFrom: upscaleBase(),
          loudnorm: $('#exLoud').checked, signal: ac.signal,
          onStage: (x) => { $('#exStage').textContent = x; },
          onProgress: (p, i) => { progress(p); if (i) $('#exPct').textContent = `%${Math.floor(p * 100)} · ${i.n} / ${i.N} kare`; },
          onCanvas: (c) => g.drawImage(c, 0, 0, live.width, live.height),
        });
        if (!out) { setExportView('setup'); toast('Dışa aktarma iptal edildi.'); return; }
        $('#exStage').textContent = 'Klasöre kaydediliyor';
        const kinds = [vid && 'video', aud && 'audio', gif && 'gif'].filter(Boolean);
        const sv = await window.sae.xSaveAll({ dir: exDir, name, kinds });
        if (!sv.ok) throw new Error('Dosyalar kaydedilemedi: ' + (sv.error || ''));
        lastExport = { path: out.path || null, name: `${name}.${$('#exFmt').value}`, saved: sv.saved };
        const v = $('#exVideo');
        if (v.src.startsWith('blob:')) URL.revokeObjectURL(v.src);
        const show = sv.saved.find((x) => x.kind === 'video') || sv.saved.find((x) => x.kind === 'audio');
        v.hidden = !show && !sv.saved.find((x) => x.kind === 'gif');
        if (show) v.src = window.sae.fileUrl(show.path); else v.removeAttribute('src');
        const KN = { video: 'Video', audio: 'Ses', gif: 'GIF' };
        $('#exFiles').innerHTML = sv.saved.map((x) => `<li><b>${KN[x.kind]}</b><span title="${esc(x.path)}">${esc(x.path)}</span><em>${fmtSize(x.size)}</em><button class="btn ghost sm" data-reveal="${esc(x.path)}">Göster</button></li>`).join('');
        $('#exDoneInfo').textContent = vid || gif ? `${out.w}×${out.h} · ${fpsText(out.fps)} kare/sn${out.used ? ' · ' + HW_NAME(out.used) + (out.used.startsWith('lib') ? '' : ' ekran kartı') : ''}` : 'Ses dosyası hazır.';
        $('#exSaveMsg').textContent = `Kaydedildi: ${exDir}`;
        $('#exSave').hidden = !vid;
        if (vid && out.used && !tries[0].startsWith(out.used.split('_')[0]) && hw.length && out.used !== hw[0]) toast('Ekran kartı kodlayıcısı çalışmadı, video işlemciyle kodlandı.');
        setExportView('done');
        return;
      } catch (err) {
        if (!vid || aud || gif || /Projede ses yok|Timeline boş/.test(err.message || '')) throw err;
        console.warn('Kare kare dışa aktarma başarısız:', err);
        toast('Kare kare işleme bu projede çalışmadı, video yedek yöntemle kaydediliyor.');
        progress(0);
      }
    }
    // Yedek yol: timeline oynatılarak kaydedilir (tarayıcıda ya da kare kare yöntem çalışmazsa)
    const enc = d ? (SW_ENC[$('#exCodec').value] === 'libx264' ? (desktopEncoders || []).find((e) => e.startsWith('h264_')) || 'libx264' : 'libx264') : null;
    const orig = { w: state.project.w, h: state.project.h };
    const target = d ? Number($('#exRes').value) : 1;
    if (target > 1) { const k = target / Math.min(orig.w, orig.h); state.project.w = Math.round(orig.w * k / 2) * 2; state.project.h = Math.round(orig.h * k / 2) * 2; emit('project'); }
    $('#exStage').textContent = 'Kaydediliyor';
    try {
      let res = await exportVideo({ ext: d ? 'webm' : $('#exFormat').value, quality: d ? 'high' : (quality === 'custom' ? 'high' : quality), signal: ac.signal, onProgress: progress });
      if (res && enc) {
        $('#exStage').textContent = 'MP4\'e dönüştürülüyor';
        progress(0);
        if (state.project.cover && !coverBlob) coverBlob = await FR.coverBlob(state.project.cover.t);
        const cover = state.project.cover && coverBlob ? await coverBlob.arrayBuffer() : null;
        const out = await window.sae.transcode({ data: await res.blob.arrayBuffer(), codec: enc, quality: quality === 'custom' ? 'high' : quality, duration: duration(), cover, loudnorm: $('#exLoud').checked }, progress);
        if (!out.ok) throw new Error('MP4 dönüştürme başarısız oldu: ' + (out.error || 'bilinmeyen hata'));
        res = { blob: new Blob([out.data], { type: 'video/mp4' }), ext: 'mp4', used: out.used };
      }
      if (!res) { setExportView('setup'); toast('Dışa aktarma iptal edildi.'); return; }
      lastExport = { blob: res.blob, name: `${name}.${res.ext}` };
      const v = $('#exVideo');
      v.hidden = false;
      if (v.src.startsWith('blob:')) URL.revokeObjectURL(v.src);
      v.src = URL.createObjectURL(res.blob);
      $('#exFiles').innerHTML = '';
      $('#exSave').hidden = false;
      $('#exDoneInfo').textContent = `${lastExport.name} · ${state.project.w}×${state.project.h} · ${fmtSize(res.blob.size)}`;
      $('#exSaveMsg').textContent = '';
      setExportView('done');
    } finally {
      if (state.project.w !== orig.w || state.project.h !== orig.h) { state.project.w = orig.w; state.project.h = orig.h; emit('project'); }
    }
  } catch (err) {
    setExportView('setup');
    toast(err.message || 'Dışa aktarma başarısız oldu.');
  } finally {
    exporting = null;
    off('frame', mirror);
    restore();
  }
});
// Biten videonun geçici dosyasını bırak (pencere kapanınca ya da yeni dışa aktarma başlayınca)
function dropExport() {
  if (!lastExport) return;
  const hadPath = !!(lastExport.path || lastExport.saved);
  lastExport = null;
  const v = $('#exVideo');
  v.removeAttribute('src'); v.load();
  if (hadPath) window.sae.xEnd().catch(() => {});
}
$('#exCancel').addEventListener('click', () => exporting?.abort());
$('#exFiles').addEventListener('click', (e) => { const b = e.target.closest('[data-reveal]'); if (b) window.sae.reveal(b.dataset.reveal); });
$('#exOpenDir').addEventListener('click', () => {
  const f = lastExport?.saved?.[0]?.path;
  if (f) window.sae.reveal(f); else if (lastSavedPath) window.sae?.reveal(lastSavedPath);
});
$('#exSave').addEventListener('click', async () => {
  if (!lastExport) return;
  $('#exSaveMsg').textContent = 'Kaydediliyor…';
  const r = lastExport.path ? await saveExport(lastExport.name) : await saveFile(lastExport.blob, lastExport.name);
  $('#exSaveMsg').textContent = {
    saved: 'Kaydedildi. İndirilenler klasörüne bakabilirsin.',
    'saved-desktop': `Kaydedildi: ${lastSavedPath || ''}`,
    declined: 'Kaydetme iptal edildi.',
    fallback: 'İndirme başlatıldı. Tarayıcı izin vermezse videonun üstüne sağ tıklayıp "Videoyu farklı kaydet" diyebilirsin.',
    failed: 'Kaydedilemedi, biraz sonra tekrar dene.',
  }[r];
});

// ---------- Otomatik böl ----------
let autoMode = 'scene', autoClip = null, autoRun = null, autoResult = null;
$('#autoBtn').addEventListener('click', () => openAuto());
function openAuto(mode) {
  const c = clip(state.selected), m = c && media(c.mediaId);
  if (!c || (m.type !== 'video' && m.type !== 'audio')) { toast("Önce timeline'da bir video ya da ses klibi seç."); return; }
  if (spd(c) !== 1) { toast('Otomatik bölme normal hızdaki kliplerde çalışır. Önce hızı 1x yap.'); return; }
  engine.pause();
  autoClip = c;
  $('#aClip').textContent = `${m.name} · ${fmtTime(c.dur, false)}`;
  $('#autoDlg [data-mode="scene"]').disabled = m.type !== 'video';
  setAutoMode(mode || (m.type === 'video' ? autoMode : 'silence'));
  $('#autoDlg').hidden = false;
}
function setAutoMode(mode) {
  autoMode = mode;
  $$('#autoDlg [data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
  $$('#autoDlg [data-pane]').forEach((p) => { p.hidden = p.dataset.pane !== mode; });
  resetAuto();
}
function resetAuto() {
  autoResult = null;
  $('#aResult').hidden = true;
  $('#aBarWrap').hidden = true;
  $('#aApply').disabled = true;
  $('#aRun').disabled = false;
  $('#aRun').textContent = 'Analiz et';
}
$$('#autoDlg [data-mode]').forEach((b) => b.addEventListener('click', () => { if (!b.disabled && !autoRun) setAutoMode(b.dataset.mode); }));
const aOut = () => {
  $('#aDbO').textContent = $('#aDb').value + ' dB';
  $('#aMinO').textContent = Number($('#aMin').value).toFixed(1) + ' sn';
  $('#aPadO').textContent = Number($('#aPad').value).toFixed(2) + ' sn';
};
['#aDb', '#aMin', '#aPad'].forEach((id) => $(id).addEventListener('input', () => { aOut(); if (autoMode === 'silence' && autoResult) runAuto(); }));
$('#aSens').addEventListener('change', resetAuto);
aOut();

$('#aRun').addEventListener('click', runAuto);
async function runAuto() {
  if (autoRun || !autoClip) return;
  const c = clip(autoClip.id);
  if (!c) { closeDialogs(); return; }
  const ac = new AbortController();
  autoRun = ac;
  $('#aRun').disabled = true;
  $('#aApply').disabled = true;
  $('#aBarWrap').hidden = false;
  $('#aBar').style.width = '0%';
  try {
    if (autoMode === 'scene') {
      $('#aRun').textContent = 'Taranıyor…';
      const r = await detectScenes(c, { sensitivity: $('#aSens').value, signal: ac.signal,
        onProgress: (p) => { $('#aBar').style.width = p * 100 + '%'; } });
      if (!r) return;
      autoResult = r;
      $('#aSummary').textContent = r.cuts.length
        ? `${r.scenes.length} sahne bulundu. Uygularsan klip ${r.cuts.length} yerden bölünecek.`
        : 'Belirgin bir sahne değişimi bulunamadı. Hassasiyeti yükseltip tekrar deneyebilirsin.';
      $('#aWave').hidden = true;
      $('#aScenes').innerHTML = r.scenes.map((sc) => `<figure><img src="${sc.img}" alt=""><figcaption>${fmtTime(c.start + sc.t - c.in, false)}</figcaption></figure>`).join('');
      $('#aApply').disabled = !r.cuts.length;
    } else {
      $('#aRun').textContent = 'Ses inceleniyor…';
      $('#aBar').style.width = '50%';
      const r = await detectSilence(c, { db: Number($('#aDb').value), minSilence: Number($('#aMin').value), pad: Number($('#aPad').value) });
      autoResult = r;
      const parts = r.keeps.length;
      $('#aSummary').textContent = r.removed > 0.05
        ? `${fmtTime(r.removed, false)} sessizlik çıkarılacak, ${parts} parça kalacak. Klip ${fmtTime(c.dur, false)} yerine ${fmtTime(c.dur - r.removed, false)} olacak.`
        : 'Bu ayarlarla çıkarılacak sessiz yer bulunamadı. Eşiği yükseltip tekrar deneyebilirsin.';
      $('#aScenes').innerHTML = '';
      $('#aResult').hidden = false;
      drawSilence(r);
      $('#aApply').disabled = r.removed <= 0.05 || !parts;
    }
    $('#aBar').style.width = '100%';
    $('#aResult').hidden = false;
  } catch (err) {
    toast(err.message || 'Analiz yapılamadı.');
  } finally {
    autoRun = null;
    $('#aRun').disabled = false;
    $('#aRun').textContent = 'Yeniden analiz et';
    setTimeout(() => { $('#aBarWrap').hidden = true; }, 400);
  }
}
function drawSilence(r) {
  const cvw = $('#aWave');
  cvw.hidden = false;
  const W = cvw.clientWidth || 500, H = 64, dpr = Math.min(2, devicePixelRatio || 1);
  cvw.width = W * dpr; cvw.height = H * dpr;
  const g = cvw.getContext('2d');
  g.scale(dpr, dpr);
  const [a, b] = r.range, span = b - a;
  g.fillStyle = 'rgba(255,77,109,.3)';
  let cur = a;
  for (const [s, e] of [...r.keeps, [b, b]]) {
    if (s > cur) g.fillRect((cur - a) / span * W, 0, (s - cur) / span * W, H);
    cur = e;
  }
  g.fillStyle = '#7fe0b8';
  for (let x = 0; x < W; x++) {
    const t0 = a + x / W * span, t1 = a + (x + 1) / W * span;
    let mx = 0;
    for (let i = Math.floor(t0 * 100); i <= Math.ceil(t1 * 100) && i < r.peaks.length; i++) mx = Math.max(mx, r.peaks[i]);
    const h = Math.max(1, mx * (H - 8));
    g.fillRect(x, (H - h) / 2, 1, h);
  }
  const half = r.thr * (H - 8) / 2;
  g.fillStyle = 'rgba(255,255,255,.55)';
  g.fillRect(0, H / 2 - half, W, 1);
  g.fillRect(0, H / 2 + half, W, 1);
}
$('#aApply').addEventListener('click', () => {
  const c = autoClip && clip(autoClip.id);
  if (!c || !autoResult) return;
  if (autoMode === 'scene') {
    const n = autoResult.cuts.length;
    edit(() => applyScenes(c, autoResult.cuts));
    toast(`Klip ${n} yerden bölündü. Geri almak için Ctrl+Z.`);
  } else {
    const removed = autoResult.removed;
    edit(() => applyKeeps(c, autoResult.keeps, true));
    emit('select');
    toast(`${fmtTime(removed, false)} sessizlik çıkarıldı. Geri almak için Ctrl+Z.`);
  }
  closeDialogs();
});

// ---------- Bildirimler ----------
let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
}

renderBin();
renderInspector();
updateButtons();
updateTime();

// ---------- Yazı paneli ----------
const styleGrid = $('#styleGrid');
styleGrid.innerHTML = STYLES.map((s) => {
  const T = styleText(s.id);
  const css = [
    `font-family:'${T.font}',Manrope,sans-serif`, `font-weight:${T.weight}`, `color:${T.color}`,
    `font-size:${Math.min(22, Math.round(10 + T.size * 110))}px`, T.upper ? 'text-transform:uppercase' : '',
    T.box ? `background:${hexA(T.boxColor, T.boxAlpha)};padding:2px 6px;border-radius:4px` : '',
    T.stroke ? `-webkit-text-stroke:${Math.max(1, T.stroke * 14).toFixed(1)}px ${T.strokeColor};paint-order:stroke fill` : '',
    T.glow ? `text-shadow:0 0 8px ${T.glow},0 0 2px ${T.glow}` : T.shadow ? 'text-shadow:0 2px 6px rgba(0,0,0,.6)' : '',
  ].filter(Boolean).join(';');
  const sample = s.id === 'plain' ? 'Merhaba' : s.id === 'caption' ? 'Altyazı' : s.id === 'lower' ? 'Ad Soyad' : T.content.length > 12 ? s.name : T.content;
  return `<div class="style-tile" draggable="true" data-style="${s.id}" title="${esc(s.name)}" role="button" tabindex="0">
    <span class="sample" style="${css}">${esc(sample)}</span><em>${esc(s.name)}</em></div>`;
}).join('');
function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`;
}
styleGrid.addEventListener('click', (e) => {
  const t = e.target.closest('[data-style]');
  if (t) addText(t.dataset.style);
});
styleGrid.addEventListener('keydown', (e) => {
  const t = e.target.closest('[data-style]');
  if (t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); addText(t.dataset.style); }
});
styleGrid.addEventListener('dragstart', (e) => {
  const t = e.target.closest('[data-style]');
  if (!t) return;
  e.dataTransfer.setData('application/x-kurgu-text', t.dataset.style);
  e.dataTransfer.effectAllowed = 'copy';
});
$('#addTextBtn').addEventListener('click', () => addText('plain'));
function addText(styleId) {
  engine.pause();
  placeText(styleId, null, state.time);
  setTimeout(() => { const ta = $('#tContent'); if (ta) { ta.focus(); ta.select(); } }, 30);
}

function textInspector(c) {
  const T = c.text;
  const opt = (list, v) => list.map((o) => `<option value="${o.id ?? o}"${(o.id ?? o) === v ? ' selected' : ''}>${esc(o.label ?? o)}</option>`).join('');
  const chk = (k, label) => `<label class="field check"><span>${label}</span><input type="checkbox" data-tk="${k}"${T[k] ? ' checked' : ''}></label>`;
  return `
    <h3>${ICON('text')}<span>Yazı</span></h3>
    <dl class="stats">
      <div><dt>Başlangıç</dt><dd data-v="start"></dd></div>
      <div><dt>Süre</dt><dd data-v="dur"></dd></div>
      <div><dt>Katman</dt><dd data-v="track"></dd></div>
    </dl>
    <textarea id="tContent" data-tk="content" placeholder="Yazını yaz" spellcheck="false">${esc(T.content)}</textarea>
    <h4>Stil</h4>
    <label class="field col"><span>Hazır stil</span><select id="tStyle">${STYLES.map((s) => `<option value="${s.id}"${s.id === T.styleId ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
    <label class="field col"><span>Yazı tipi</span><select data-tk="font">${opt(FONTS, T.font)}</select></label>
    ${slider('t.size', 'Boyut', 2, 30, 0.5, '', 100)}
    <label class="field"><span>Renk</span><input type="color" data-tk="color" value="${T.color}"></label>
    <div class="row-btns" data-group="align">
      <button data-val="left" class="${T.align === 'left' ? 'on' : ''}">Sola</button>
      <button data-val="center" class="${T.align === 'center' ? 'on' : ''}">Ortala</button>
      <button data-val="right" class="${T.align === 'right' ? 'on' : ''}">Sağa</button>
    </div>
    <div class="row-btns">
      <button data-flag="weight" class="${T.weight >= 700 ? 'on' : ''}">Kalın</button>
      <button data-flag="italic" class="${T.italic ? 'on' : ''}"><i>Eğik</i></button>
      <button data-flag="upper" class="${T.upper ? 'on' : ''}">BÜYÜK</button>
    </div>
    <h4>Kenar, gölge ve kutu</h4>
    ${slider('t.stroke', 'Kenar', 0, 30, 1, '', 100)}
    <label class="field"><span>Kenar rengi</span><input type="color" data-tk="strokeColor" value="${T.strokeColor}"></label>
    ${chk('shadow', 'Gölge')}
    <label class="field"><span>Parlama</span><input type="color" data-tk="glow" value="${T.glow || '#ff3df2'}"><input type="checkbox" data-glow${T.glow ? ' checked' : ''} title="Parlamayı aç"></label>
    ${chk('box', 'Arka kutu')}
    <label class="field"><span>Kutu rengi</span><input type="color" data-tk="boxColor" value="${T.boxColor}"></label>
    ${slider('t.boxAlpha', 'Kutu opaklığı', 0, 100, 1, '%', 100)}
    <h4>Animasyon</h4>
    <label class="field col"><span>Giriş</span><select data-tk="animIn">${opt(ANIMS, T.animIn)}</select></label>
    <label class="field col"><span>Çıkış</span><select data-tk="animOut">${opt(ANIMS, T.animOut)}</select></label>
    ${slider('t.animDur', 'Hız (sn)', 0.1, 2, 0.05, ' sn', 1)}
    <h4>Görüntü</h4>
    ${slider('scale', 'Ölçek', 5, 400, 1, '%', 100)}
    ${slider('opacity', 'Opaklık', 0, 100, 1, '%', 100)}
    ${slider('x', 'Yatay konum', -100, 100, 1, '%', 100)}
    ${slider('y', 'Dikey konum', -100, 100, 1, '%', 100)}
    ${slider('rot', 'Döndürme', -180, 180, 1, '°', 1)}
    <button class="btn ghost sm" id="resetVis">Konumu sıfırla</button>
    ${motionInspector(c)}
    <div class="insp-actions">
      <button class="btn ghost" id="iDup">${ICON('plus')} Çoğalt</button>
      <button class="btn ghost" id="iSplit">${ICON('split')} Böl</button>
      <button class="btn ghost danger" id="iDel">${ICON('trash')}</button>
    </div>`;
}

// Yazı alanlarındaki değişiklikleri klibe uygula. Yazarken tek bir geri al adımı olur.
function bindTextInspector() {
  const T = () => clip(state.selected)?.text;
  const live = () => { engine.invalidate(); updateBox(); emit('drag'); };
  const begin = () => { if (!inspEditing) { checkpoint(); inspEditing = true; } };
  const end = () => { if (inspEditing) { inspEditing = false; commit(); } };
  $$('[data-tk]', insp).forEach((el) => {
    const k = el.dataset.tk;
    const ev = el.type === 'checkbox' || el.tagName === 'SELECT' ? 'change' : 'input';
    el.addEventListener(ev, () => {
      const t = T(); if (!t) return;
      begin();
      t[k] = el.type === 'checkbox' ? el.checked : el.value;
      if (k === 'glow') $('[data-glow]', insp).checked = true;
      if (k === 'boxColor' && !t.box) { t.box = true; $('[data-tk="box"]', insp).checked = true; }
      if (k === 'strokeColor' && !t.stroke) t.stroke = 0.06;
      live();
      if (ev === 'change') end();
    });
    if (ev === 'input') { el.addEventListener('change', end); el.addEventListener('blur', end); }
  });
  $('[data-glow]', insp).addEventListener('change', (e) => {
    const t = T(); if (!t) return;
    edit(() => { t.glow = e.target.checked ? $('[data-tk="glow"]', insp).value : ''; });
  });
  $('#tStyle').addEventListener('change', (e) => {
    const c = clip(state.selected); if (!c) return;
    edit(() => { c.text = styleText(e.target.value, { content: c.text.content }); });
    inspFor = undefined; renderInspector();
  });
  $$('[data-group="align"] button', insp).forEach((b) => b.addEventListener('click', () => {
    edit(() => { T().align = b.dataset.val; });
    $$('[data-group="align"] button', insp).forEach((x) => x.classList.toggle('on', x === b));
  }));
  $$('[data-flag]', insp).forEach((b) => b.addEventListener('click', () => {
    const t = T(), f = b.dataset.flag;
    edit(() => { if (f === 'weight') t.weight = t.weight >= 700 ? 400 : 800; else t[f] = !t[f]; });
    b.classList.toggle('on', f === 'weight' ? t.weight >= 700 : t[f]);
  }));
  $('#iDup').addEventListener('click', duplicateSelected);
}


// ---------- Geçişler ----------
const transGrid = $('#transGrid');
let lastTrans = 'fade';
transGrid.innerHTML = TRANSITIONS.map((t) => `<div class="fx-tile trans" draggable="true" data-trans="${t.id}" title="${esc(t.name)}" role="button" tabindex="0">
  <canvas class="tprev" width="160" height="90" data-tv="${t.id}"></canvas><em>${esc(t.name)}</em></div>`).join('');
// Geçiş önizlemeleri: gerçek geçiş çizimiyle, üstüne gelince oynar
const tvLayer = (label, c1, c2) => {
  const cv = document.createElement('canvas'); cv.width = 160; cv.height = 90;
  const g = cv.getContext('2d'); const gr = g.createLinearGradient(0, 0, 160, 90);
  gr.addColorStop(0, c1); gr.addColorStop(1, c2); g.fillStyle = gr; g.fillRect(0, 0, 160, 90);
  g.fillStyle = 'rgba(255,255,255,.88)'; g.font = '800 34px Manrope, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(label, 80, 47);
  return cv;
};
const TV_A = tvLayer('A', '#3b82f6', '#1e3a8a'), TV_B = tvLayer('B', '#ec4899', '#9d174d');
const paintTv = (cv, p) => { const g = cv.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.fillStyle = '#0c0d11'; g.fillRect(0, 0, 160, 90); drawTransition(g, TV_A, TV_B, cv.dataset.tv, p, 160, 90); };
$$('canvas[data-tv]', transGrid).forEach((cv) => paintTv(cv, 0.45));
let tvAnim = null;
transGrid.addEventListener('pointerover', (e) => {
  const cv = e.target.closest('.fx-tile')?.querySelector('canvas[data-tv]');
  if (!cv || tvAnim?.cv === cv) return;
  if (tvAnim) { cancelAnimationFrame(tvAnim.raf); paintTv(tvAnim.cv, 0.45); }
  const t0 = performance.now();
  const step = () => { const k = ((performance.now() - t0) / 1400) % 1.3; paintTv(cv, Math.min(1, k)); tvAnim.raf = requestAnimationFrame(step); };
  tvAnim = { cv, raf: 0 }; step();
});
transGrid.addEventListener('pointerleave', () => { if (tvAnim) { cancelAnimationFrame(tvAnim.raf); paintTv(tvAnim.cv, 0.45); tvAnim = null; } });
const newTrans = (type, old) => {
  const def = transById(type);
  return { type, dur: old?.dur || TRANS_DEFAULT_DUR, sound: $('#transSound').checked && !!def && def.sound !== 'soft', vol: old?.vol ?? 0.8 };
};
// Geçişi bir klibe uygula. side 'r' ise ve klibin ardından bitişik klip yoksa çıkış geçişi olur.
function applyTrans(c, type, side = 'l') {
  if (!c) return false;
  const m = media(c.mediaId);
  if (!m || m.type === 'audio') { toast('Geçişler görüntü klipleri içindir.'); return false; }
  lastTrans = type;
  const n = nextAdj(c);
  edit(() => {
    if (side === 'r') { if (n) n.tin = newTrans(type, n.tin); else c.tout = newTrans(type, c.tout); }
    else c.tin = newTrans(type, c.tin);
  });
  inspFor = undefined; renderInspector();
  const where = side === 'r' ? (n ? 'bu klip ile sonraki klip arasına' : 'klibin sonuna')
    : (prevAdj(c) ? 'önceki klip ile bu klip arasına' : 'klibin başına');
  toast(`${transById(type).name}, ${where} eklendi.`);
  return true;
}
function pickTrans(type) {
  const c = clip(state.selected);
  if (!c) { lastTrans = type; toast('Önce bir klip seç ya da geçişi klibin üstüne sürükle.'); return; }
  applyTrans(c, type, 'l');
  if (!state.playing) { engine.seek(Math.max(0, c.start - 0.5)); engine.play(); setTimeout(() => engine.pause(), (transDurPreview(c) + 1) * 1000); }
}
const transDurPreview = (c) => Math.min(2, c.tin?.dur || TRANS_DEFAULT_DUR);
transGrid.addEventListener('click', (e) => { const t = e.target.closest('[data-trans]'); if (t) pickTrans(t.dataset.trans); });
transGrid.addEventListener('keydown', (e) => {
  const t = e.target.closest('[data-trans]');
  if (t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); pickTrans(t.dataset.trans); }
});
transGrid.addEventListener('dragstart', (e) => {
  const t = e.target.closest('[data-trans]');
  if (!t) return;
  e.dataTransfer.setData('application/x-sae-trans', t.dataset.trans);
  e.dataTransfer.effectAllowed = 'copy';
});
on('applyTrans', ({ clipId, id, side }) => { const c = clip(clipId); if (c && applyTrans(c, id, side)) select(c.id); });
$('#transAll').addEventListener('click', () => {
  let n = 0;
  edit(() => {
    for (const c of state.clips) {
      const m = media(c.mediaId);
      if (!m || m.type === 'audio' || m.type === 'text' || !prevAdj(c)) continue;
      const pm = media(prevAdj(c).mediaId);
      if (!pm || pm.type === 'text') continue;
      c.tin = newTrans(lastTrans, c.tin); n++;
    }
  });
  inspFor = undefined; renderInspector();
  toast(n ? `${n} kesime "${transById(lastTrans).name}" eklendi.` : 'Bitişik iki klip arasında kesim bulunamadı.');
});
$('#transClear').addEventListener('click', () => {
  const sel = clip(state.selected);
  const list = sel ? [sel] : state.clips;
  let n = 0;
  edit(() => { for (const c of list) { if (c.tin || c.tout) n++; c.tin = null; c.tout = null; } });
  inspFor = undefined; renderInspector();
  toast(n ? (sel ? 'Seçili klibin geçişleri kaldırıldı.' : `${n} klipten geçişler kaldırıldı.`) : 'Kaldırılacak geçiş yok.');
});

function transInspector(c) {
  const opts = (cur) => `<option value="">Yok</option>` + TRANSITIONS.map((t) => `<option value="${t.id}"${cur && cur.type === t.id ? ' selected' : ''}>${esc(t.name)}</option>`).join('');
  const any = c.tin?.type || c.tout?.type;
  return `<h4>Geçiş</h4>
    <label class="field col"><span>${prevAdj(c) ? 'Önceki klipten geçiş' : 'Giriş'}</span><select data-tr="tin">${opts(c.tin)}</select></label>
    ${c.tin?.type ? slider('tin.dur', 'Giriş süresi', 0.2, 2, 0.1, ' sn') : ''}
    <label class="field col"><span>Çıkış</span><select data-tr="tout">${opts(c.tout)}</select></label>
    ${c.tout?.type ? slider('tout.dur', 'Çıkış süresi', 0.2, 2, 0.1, ' sn') : ''}
    ${any ? `<label class="field check"><span>Geçiş sesi</span><input type="checkbox" id="trSound"${(c.tin?.sound || c.tout?.sound) ? ' checked' : ''}></label>
      ${(c.tin?.sound || c.tout?.sound) ? slider('tin.vol', 'Ses düzeyi', 0, 150, 1, '%', 100) : ''}` : ''}`;
}
function bindTransInspector() {
  $$('[data-tr]', insp).forEach((sel) => sel.addEventListener('change', () => {
    const c = clip(state.selected);
    if (!c) return;
    edit(() => { c[sel.dataset.tr] = sel.value ? newTrans(sel.value, c[sel.dataset.tr]) : null; });
    if (sel.value) lastTrans = sel.value;
    inspFor = undefined; renderInspector();
  }));
  $('#trSound')?.addEventListener('change', (e) => {
    const c = clip(state.selected);
    if (!c) return;
    edit(() => {
      for (const w of ['tin', 'tout']) if (c[w]) c[w].sound = e.target.checked;
      if (c.tout && c.tin) c.tout.vol = c.tin.vol;
    });
    inspFor = undefined; renderInspector();
  });
  // Ses düzeyi kaydırıcısı giriş ve çıkış için ortak
  const v = $('input[data-k="tin.vol"]', insp);
  if (v) {
    const c0 = clip(state.selected);
    if (c0 && !c0.tin && c0.tout) v.dataset.k = 'tout.vol';
    v.addEventListener('input', () => { const c = clip(state.selected); if (c?.tin && c?.tout) c.tout.vol = c.tin.vol; });
  }
}

// ---------- Renk ve filtreler ----------
const filterGrid = $('#filterGrid');
let lastFilter = 'none';
// Örnek görsel: seçili klip yoksa programın kendi çizdiği küçük bir manzara
const sampleThumb = (() => {
  const cv2 = document.createElement('canvas');
  cv2.width = 160; cv2.height = 100;
  const x = cv2.getContext('2d');
  const sky = x.createLinearGradient(0, 0, 0, 100);
  sky.addColorStop(0, '#3a7bd5'); sky.addColorStop(0.55, '#f6b26b'); sky.addColorStop(1, '#e06666');
  x.fillStyle = sky; x.fillRect(0, 0, 160, 100);
  x.fillStyle = '#ffe599'; x.beginPath(); x.arc(112, 52, 14, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#2d4a3e'; x.beginPath(); x.moveTo(0, 100); x.lineTo(0, 66); x.lineTo(38, 44); x.lineTo(70, 70); x.lineTo(100, 50); x.lineTo(160, 78); x.lineTo(160, 100); x.fill();
  x.fillStyle = '#5b8c5a'; x.fillRect(0, 86, 160, 14);
  return cv2.toDataURL('image/png');
})();
function renderFilterGrid() {
  const c = clip(state.selected);
  const m = c && media(c.mediaId);
  const src = m && (m.type === 'video' || m.type === 'image') && m.thumb ? m.thumb : sampleThumb;
  const cur = c?.fx?.preset || null;
  filterGrid.innerHTML = FILTERS.map((f) => {
    const v = cssPreview(fxParams({ preset: f.id }));
    return `<div class="fx-tile filt${cur === f.id ? ' on' : ''}" draggable="true" data-filter="${f.id}" title="${esc(f.name)}" role="button" tabindex="0">
      <span class="fprev"><img src="${src}" alt="" style="filter:${v.filter}">
        ${v.tint ? `<i class="tint" style="background:${v.tint}"></i>` : ''}
        ${v.fade ? `<i class="fade" style="opacity:${v.fade.toFixed(2)}"></i>` : ''}
        ${v.vig ? `<i class="vig" style="opacity:${v.vig.toFixed(2)}"></i>` : ''}</span><em>${esc(f.name)}</em></div>`;
  }).join('');
}
function applyFilter(c, id) {
  const m = c && media(c.mediaId);
  if (!m || (m.type !== 'video' && m.type !== 'image')) { toast('Filtreler video ve görsel klipler içindir.'); return false; }
  lastFilter = id;
  edit(() => { c.fx = { ...FX_DEFAULT, ...(c.fx || {}), preset: id }; });
  inspFor = undefined; renderInspector();
  if (!$('#filterPane').hidden) renderFilterGrid();
  return true;
}
function pickFilter(id) {
  const c = clip(state.selected);
  if (!c) { lastFilter = id; toast('Önce bir klip seç ya da filtreyi klibin üstüne sürükle.'); return; }
  applyFilter(c, id);
}
filterGrid.addEventListener('click', (e) => { const t = e.target.closest('[data-filter]'); if (t) pickFilter(t.dataset.filter); });
filterGrid.addEventListener('keydown', (e) => {
  const t = e.target.closest('[data-filter]');
  if (t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); pickFilter(t.dataset.filter); }
});
filterGrid.addEventListener('dragstart', (e) => {
  const t = e.target.closest('[data-filter]');
  if (!t) return;
  e.dataTransfer.setData('application/x-sae-filter', t.dataset.filter);
  e.dataTransfer.effectAllowed = 'copy';
});
on('applyFilter', ({ clipId, id }) => { const c = clip(clipId); if (c && applyFilter(c, id)) select(c.id); });
on('select', () => { if (!$('#filterPane').hidden) renderFilterGrid(); });
$('#filterAll').addEventListener('click', () => {
  const src = clip(state.selected);
  const fx = src?.fx ? { ...src.fx } : { ...FX_DEFAULT, preset: lastFilter };
  let n = 0;
  edit(() => {
    for (const c of state.clips) {
      const m = media(c.mediaId);
      if (!m || (m.type !== 'video' && m.type !== 'image')) continue;
      c.fx = { ...fx }; n++;
    }
  });
  inspFor = undefined; renderInspector();
  toast(n ? `"${FILTERS.find((f) => f.id === fx.preset)?.name || 'Yok'}" ve renk ayarları ${n} klibe uygulandı.` : 'Uygulanacak video ya da görsel klip yok.');
});

function fxInspector(c) {
  const cur = c.fx?.preset || 'none';
  return `<h4>Renk ve filtre</h4>
    <label class="field col"><span>Filtre</span><select id="fxPreset">${FILTERS.map((f) => `<option value="${f.id}"${f.id === cur ? ' selected' : ''}>${esc(f.name)}</option>`).join('')}</select></label>
    ${cur !== 'none' ? slider('fx.amount', 'Filtre yoğunluğu', 0, 100, 1, '%', 100) : ''}
    ${slider('fx.bright', 'Parlaklık', -100, 100, 1, '', 100)}
    ${slider('fx.contrast', 'Kontrast', -100, 100, 1, '', 100)}
    ${slider('fx.sat', 'Doygunluk', -100, 100, 1, '', 100)}
    ${slider('fx.temp', 'Sıcaklık', -100, 100, 1, '', 100)}
    ${slider('fx.hue', 'Renk tonu', -100, 100, 1, '', 100)}
    ${slider('fx.fade', 'Soluklaştır', 0, 100, 1, '', 100)}
    ${slider('fx.vig', 'Kenar karartma', 0, 100, 1, '', 100)}
    ${slider('fx.blur', 'Bulanıklık', 0, 100, 1, '', 100)}
    <button class="btn ghost sm" id="fxReset">Renkleri sıfırla</button>`;
}
function bindFxInspector() {
  $('#fxPreset')?.addEventListener('change', (e) => { const c = clip(state.selected); if (c) applyFilter(c, e.target.value); });
  $('#fxReset')?.addEventListener('click', () => {
    const c = clip(state.selected);
    if (!c) return;
    edit(() => { c.fx = null; });
    inspFor = undefined; renderInspector();
    if (!$('#filterPane').hidden) renderFilterGrid();
  });
}


// ---------- Hız ----------
let speedEditing = false;
function bindSpeed() {
  const r = $('#spRange', insp);
  r.addEventListener('input', () => {
    const c = clip(state.selected);
    if (!c) return;
    if (!speedEditing) { checkpoint(); speedEditing = true; }
    setSpeed(c, Math.pow(10, Number(r.value)));
    emit('change');
    engine.invalidate();
  });
  r.addEventListener('change', () => { speedEditing = false; commit(); });
  $$('[data-sp]', insp).forEach((b) => b.addEventListener('click', () => {
    const c = clip(state.selected);
    if (c) edit(() => setSpeed(c, Number(b.dataset.sp)));
  }));
  $$('canvas[data-cv]', insp).forEach((cv) => drawCurveIcon(cv, cv.dataset.cv === 'beat' ? beatPattern(120, 4) : CURVES.find((k) => k.id === cv.dataset.cv).k));
  $$('[data-curve]', insp).forEach((b) => b.addEventListener('click', async () => {
    const c = clip(state.selected);
    if (!c) return;
    let k;
    if (b.dataset.curve === 'beat') {
      const bt = await projectBeats();
      if (!bt) { toast('Önce zaman çizelgesine bir müzik ekle. Ritmi ondan bulurum.'); return; }
      k = beatPattern(bt.bpm || 120, c.dur);
    } else k = CURVES.find((x) => x.id === b.dataset.curve).k;
    edit(() => { setCurve(c, k); c.curveId = b.dataset.curve; });
    if (!state.playing) { engine.seek(c.start); engine.play(); }
  }));
  $('#curveOff', insp)?.addEventListener('click', () => { const c = clip(state.selected); if (c) edit(() => { setCurve(c, null); delete c.curveId; }); });
}
function drawCurveIcon(cv, k) {
  const g = cv.getContext('2d'), W = cv.width, H = cv.height;
  g.clearRect(0, 0, W, H);
  const y = (v) => H - 4 - (Math.log10(v) + 1) / 2.30103 * (H - 8);
  g.strokeStyle = 'rgba(255,255,255,.18)'; g.beginPath(); g.moveTo(0, y(1)); g.lineTo(W, y(1)); g.stroke();
  g.strokeStyle = '#f2c94c'; g.lineWidth = 2; g.beginPath();
  for (let i = 0; i <= 48; i++) { const v = curveF(k, i / 48); if (i) g.lineTo(i / 48 * W, y(v)); else g.moveTo(0, y(v)); }
  g.stroke();
}
// Her vuruşta yavaşlayıp aralarda hızlanan eğri (klip süresine göre)
function beatPattern(bpm, dur) {
  const beats = Math.max(1, Math.round(dur * bpm / 60));
  const per = [0.45, 1.6, 2.6, 1.6];
  const k = [];
  for (let i = 0; i < beats; i++) for (const v of per) k.push(v);
  k.push(per[0]);
  return k.length > 400 ? k.filter((_, i) => i % Math.ceil(k.length / 400) === 0) : k;
}
// Projedeki müziğin ritmi (en uzun ses klibi)
async function projectBeats() {
  const cand = state.clips.filter((c) => { const m = media(c.mediaId); return m && m.type === 'audio' && m.ready; }).sort((a, b) => b.dur - a.dur)[0];
  if (!cand) return null;
  const m = media(cand.mediaId);
  if (!m.beats) { try { m.beats = await detectBeats(m); } catch { return null; } }
  return m.beats;
}

// ---------- Sesi ayır ----------
function detachAudio() {
  const c = clip(state.selected);
  if (!c) return;
  let ac = null;
  edit(() => {
    const tr = state.tracks.find((x) => x.kind === 'audio' && !overlaps(x.id, c.start, c.dur)) || addTrack('audio');
    ac = { ...copyClip(c), id: uid('c'), trackId: tr.id, kind: 'audio', linkId: c.id, tin: null, tout: null, fx: null, muted: false };
    state.clips.push(ac);
    c.audioOff = true;
  });
  inspFor = undefined; renderInspector();
  toast('Ses ayrı bir ses klibine alındı. Artık tek başına taşıyıp kesebilirsin.');
}
// ---------- Ses temizleme, vokal ayırma, ters oynatma, sabitleme (masaüstü) ----------
const DESK_ONLY = '<p class="hint">Bu işlemler SarıAiEdit masaüstü uygulamasında çalışır.</p>';
function videoTools() {
  return `<h4>Görüntü işlemleri</h4>
    <div class="row-btns job-btns"><button class="btn ghost sm" data-job="stabilize">${ICON('wand')} Görüntüyü sabitle</button>
    <button class="btn ghost sm" data-job="reverse">${ICON('wand')} Ters oynat</button></div>
    ${J.canJobs() ? '<p class="hint">Titreyen çekimi düzeltir ya da klibi tersten oynatır. Klibin seçili bölümü işlenir.</p>' : DESK_ONLY}`;
}
function audioTools(m) {
  return `<h4>Ses temizleme</h4>
    <div class="row-btns job-btns"><button class="btn ghost sm" data-job="dn-light" title="Uğultu ve hışırtıyı hafifçe azaltır">Gürültü azalt: hafif</button>
    <button class="btn ghost sm" data-job="dn-ai" title="Yapay zekâ konuşmayı korur, fan, trafik, rüzgâr gibi sesleri bastırır">Gürültü azalt: güçlü</button></div>
    <button class="btn ghost sm" data-job="sep">${ICON('music')} Vokal ve müziği ayır</button>
    ${m.type === 'audio' ? `<button class="btn ghost sm" data-job="reverse">${ICON('wand')} Ters oynat</button>` : ''}
    ${J.canJobs() ? '<p class="hint">Güçlü temizleme konuşma için yapılmıştır. Ayırma, şarkıyı vokal ve müzik olarak iki ayrı ses klibine böler.</p>' : DESK_ONLY}`;
}
// ---------- Bölünmüş ekran ve resim içinde resim ----------
const LAYOUTS = [
  { id: 'full', name: 'Tam ekran', box: null },
  { id: 'left', name: 'Sol yarı', box: { x: 0, y: 0, w: 0.5, h: 1 } },
  { id: 'right', name: 'Sağ yarı', box: { x: 0.5, y: 0, w: 0.5, h: 1 } },
  { id: 'top', name: 'Üst yarı', box: { x: 0, y: 0, w: 1, h: 0.5 } },
  { id: 'bottom', name: 'Alt yarı', box: { x: 0, y: 0.5, w: 1, h: 0.5 } },
  { id: 'l3', name: 'Sol üçte bir', box: { x: 0, y: 0, w: 1 / 3, h: 1 } },
  { id: 'm3', name: 'Orta üçte bir', box: { x: 1 / 3, y: 0, w: 1 / 3, h: 1 } },
  { id: 'r3', name: 'Sağ üçte bir', box: { x: 2 / 3, y: 0, w: 1 / 3, h: 1 } },
  { id: 'tl', name: 'Sol üst çeyrek', box: { x: 0, y: 0, w: 0.5, h: 0.5 } },
  { id: 'tr', name: 'Sağ üst çeyrek', box: { x: 0.5, y: 0, w: 0.5, h: 0.5 } },
  { id: 'bl', name: 'Sol alt çeyrek', box: { x: 0, y: 0.5, w: 0.5, h: 0.5 } },
  { id: 'br', name: 'Sağ alt çeyrek', box: { x: 0.5, y: 0.5, w: 0.5, h: 0.5 } },
  { id: 'pip-tr', name: 'Köşede küçük: sağ üst', box: { x: 0.65, y: 0.05, w: 0.3, h: 0.3, round: 0.08, border: true } },
  { id: 'pip-br', name: 'Köşede küçük: sağ alt', box: { x: 0.65, y: 0.65, w: 0.3, h: 0.3, round: 0.08, border: true } },
  { id: 'pip-bl', name: 'Köşede küçük: sol alt', box: { x: 0.05, y: 0.65, w: 0.3, h: 0.3, round: 0.08, border: true } },
  { id: 'pip-tl', name: 'Köşede küçük: sol üst', box: { x: 0.05, y: 0.05, w: 0.3, h: 0.3, round: 0.08, border: true } },
];
const layoutOf = (c) => (c.box ? (LAYOUTS.find((l) => l.box && ['x', 'y', 'w', 'h'].every((k) => Math.abs(l.box[k] - c.box[k]) < 1e-3)) || {}).id : 'full');
function layoutIcon(l) {
  const b = l.box || { x: 0, y: 0, w: 1, h: 1 };
  return `<svg viewBox="0 0 32 18" width="32" height="18"><rect x=".5" y=".5" width="31" height="17" rx="2" fill="none" stroke="currentColor" opacity=".45"/><rect x="${1 + b.x * 30}" y="${1 + b.y * 16}" width="${b.w * 30}" height="${b.h * 16}" rx="${b.round ? 2 : 0.5}" fill="currentColor"/></svg>`;
}
function layoutInspector(c) {
  const cur = layoutOf(c);
  return `<h4>Yerleşim</h4>
    <div class="layout-grid">${LAYOUTS.map((l) => `<button class="layout-tile${cur === l.id ? ' on' : ''}" data-layout="${l.id}" title="${esc(l.name)}">${layoutIcon(l)}</button>`).join('')}</div>
    ${c.box ? `<label class="field check"><span>Çerçeve</span><input type="checkbox" id="boxBorder"${c.box.border ? ' checked' : ''}></label>
      <label class="field check"><span>Yuvarlak köşe</span><input type="checkbox" id="boxRound"${c.box.round ? ' checked' : ''}></label>` : ''}
    <p class="hint">Bölünmüş ekran için iki klibi alt alta iki katmana koyup birine sol, ötekine sağ yarıyı seç. Köşedeki küçük görüntüyü oynatıcıda sürükleyip büyütebilirsin.</p>`;
}
function bindLayout() {
  $$('[data-layout]', insp).forEach((b) => b.addEventListener('click', () => {
    const l = LAYOUTS.find((x) => x.id === b.dataset.layout);
    edit(() => {
      const c = clip(state.selected);
      if (l.box) c.box = { ...l.box }; else delete c.box;
      Object.assign(c, { x: 0, y: 0, scale: 1 });
      if (c.kf) { delete c.kf.x; delete c.kf.y; delete c.kf.scale; }
    });
    inspFor = undefined; renderInspector(); updateBox(); engine.invalidate();
  }));
  const tog = (id, fn) => $(id)?.addEventListener('change', (e) => { edit(() => fn(clip(state.selected).box, e.target.checked)); engine.invalidate(); });
  tog('#boxBorder', (b, on) => { b.border = on; });
  tog('#boxRound', (b, on) => { b.round = on ? 0.08 : 0; });
}

// ---------- Bölge bulanıklaştırma ----------
function addBlurFor(c) {
  if (!c) return;
  let bc = null;
  edit(() => {
    const vt = state.tracks.filter((t) => t.kind === 'video');
    const idx = vt.findIndex((t) => t.id === c.trackId);
    // klibin üstündeki katmanlardan boş olanı, yoksa en üste yeni katman
    let tr = vt.slice(0, Math.max(0, idx)).reverse().find((t) => !overlaps(t.id, c.start, c.dur));
    if (!tr) tr = addTrack('video');
    bc = { id: uid('c'), mediaId: 'blur', trackId: tr.id, start: c.start, in: 0, dur: c.dur, volume: 1, opacity: 1, scale: 1,
      x: 0, y: -0.1, bw: 0.28, bh: 0.32, blurAmt: 0.6, blurMode: 'blur', blurShape: 'oval' };
    state.clips.push(bc);
  });
  select(bc.id);
  toast('Bulanık bölge eklendi. Oynatıcıda sürükleyip gizlemek istediğin yerin üstüne getir.');
}
function blurInspector(c) {
  const opt = (k, v, label) => `<button class="btn ghost sm${(c[k] || (k === 'blurMode' ? 'blur' : 'oval')) === v ? ' on' : ''}" data-bo="${k}:${v}">${label}</button>`;
  return `
    <h3>${ICON('eyeoff')}<span>Bulanıklaştırma</span></h3>
    <dl class="stats">
      <div><dt>Başlangıç</dt><dd data-v="start"></dd></div>
      <div><dt>Süre</dt><dd data-v="dur"></dd></div>
      <div><dt>Katman</dt><dd data-v="track"></dd></div>
    </dl>
    <h4>Nasıl gizlensin</h4>
    <div class="row-btns blur-opts">${opt('blurMode', 'blur', 'Bulanık')}${opt('blurMode', 'pixel', 'Pikselli')}</div>
    <div class="row-btns blur-opts">${opt('blurShape', 'oval', 'Oval')}${opt('blurShape', 'rect', 'Dikdörtgen')}</div>
    ${slider('blurAmt', 'Yoğunluk', 0, 100, 1, '%', 100)}
    <h4>Bölge</h4>
    ${slider('bw', 'Genişlik', 3, 100, 1, '%', 100)}
    ${slider('bh', 'Yükseklik', 3, 100, 1, '%', 100)}
    ${slider('x', 'Yatay konum', -60, 60, 1, '%', 100)}
    ${slider('y', 'Dikey konum', -60, 60, 1, '%', 100)}
    <p class="hint">Gizlenen şey hareket ediyorsa ◆ ile birkaç anda konum kaydet, bölge onu takip etsin. Altındaki tüm katmanlar bulanıklaşır.</p>
    <div class="insp-actions">
      <button class="btn ghost" id="iSplit">${ICON('split')} Böl</button>
      <button class="btn ghost danger" id="iDel">${ICON('trash')} Sil</button>
    </div>`;
}
function bindBlurInspector() {
  $$('[data-bo]', insp).forEach((b) => b.addEventListener('click', () => {
    const [k, v] = b.dataset.bo.split(':');
    edit(() => { clip(state.selected)[k] = v; });
    $$(`[data-bo^="${k}:"]`, insp).forEach((x) => x.classList.toggle('on', x === b));
    engine.invalidate();
  }));
}

function mixTools(c) {
  const lv = c.duck ? (DUCK_LEVELS.find((d) => Math.abs(d.v - c.duck.level) < 0.01) || DUCK_LEVELS[1]).id : 'orta';
  return `<label class="field check" title="Müzik gibi arka plan sesleri için. Başka bir klipte konuşma olan yerlerde bu ses kendiliğinden kısılır."><span>Konuşma olunca bu sesi kıs</span><input type="checkbox" id="duckOn"${c.duck ? ' checked' : ''}></label>
    ${c.duck ? `<div class="row-btns" id="duckLv"><span class="muted sm-lbl">Ne kadar</span>${DUCK_LEVELS.map((d) => `<button class="btn ghost sm${d.id === lv ? ' on' : ''}" data-duck="${d.v}">${d.name}</button>`).join('')}</div>` : ''}
    <button class="btn ghost sm" id="loudBtn" title="Klibin ses yüksekliğini ölçüp YouTube'un kullandığı -14 LUFS düzeyine getirir">${ICON('wand')} Ses seviyesini eşitle</button>`;
}
function bindMix() {
  $('#duckOn')?.addEventListener('change', (e) => {
    edit(() => { const c = clip(state.selected); if (e.target.checked) c.duck = { level: 0.3 }; else delete c.duck; });
    inspFor = undefined; renderInspector();
    if (e.target.checked) toast('Bu ses, konuşma olan yerlerde kendiliğinden kısılacak.');
  });
  $$('[data-duck]', insp).forEach((b) => b.addEventListener('click', () => {
    edit(() => { clip(state.selected).duck = { level: Number(b.dataset.duck) }; });
    $$('[data-duck]', insp).forEach((x) => x.classList.toggle('on', x === b));
  }));
  $('#loudBtn')?.addEventListener('click', async (e) => {
    const c = clip(state.selected);
    e.currentTarget.disabled = true;
    try {
      const r = await measureClip(c, -14);
      edit(() => { clip(c.id).volume = Math.round(r.vol * 100) / 100; });
      syncInspectorValues();
      toast(`Ölçülen ses yüksekliği ${r.lufs.toFixed(1).replace('.', ',')} LUFS. Ses düzeyi %${Math.round(r.vol * 100)} yapıldı.`);
    } catch (err) { toast(err.message || 'Ses ölçülemedi.'); }
    finally { const b = $('#loudBtn'); if (b) b.disabled = false; }
  });
}
function bindJobs() {
  $$('[data-job]', insp).forEach((b) => {
    if (!J.canJobs()) { b.disabled = true; return; }
    b.addEventListener('click', async () => {
      const c = clip(state.selected);
      if (!c) return;
      if (J.jobRunning()) { toast('Başka bir işlem sürüyor, bitince tekrar dene.'); return; }
      const k = b.dataset.job;
      $$('[data-job]', insp).forEach((x) => { x.disabled = true; });
      try {
        if (k === 'dn-light' || k === 'dn-ai') {
          await J.cleanAudio(c, k === 'dn-ai' ? 'ai' : 'light');
          toast('Gürültü azaltıldı. Beğenmezsen Ctrl+Z ile geri alabilirsin.');
        } else if (k === 'sep') {
          await J.separateVocals(c);
          toast('Vokal ve müzik iki ayrı ses klibine ayrıldı.');
        } else {
          await J.videoJob(c, k);
          toast(k === 'reverse' ? 'Klip artık tersten oynuyor.' : 'Görüntü sabitlendi.');
        }
      } catch (err) {
        toast(err.message || 'İşlem yapılamadı.');
      }
      inspFor = undefined; renderInspector();
    });
  });
}
function reattachAudio() {
  const c = clip(state.selected);
  if (!c) return;
  edit(() => {
    state.clips = state.clips.filter((x) => x.linkId !== c.id);
    c.audioOff = false;
  });
  inspFor = undefined; renderInspector();
}


// ---------- Müzik ve ses efektleri ----------
const musicList = $('#musicList'), sfxList = $('#sfxList');
musicList.innerHTML = MUSIC.map((m) => `<div class="snd-row" draggable="true" data-snd="${m.id}">
  <button class="snd-play" data-play="${m.id}" title="Dinle">${ICON('play')}</button>
  <div class="snd-txt"><b>${esc(m.name)}</b><small>${esc(m.mood)} · ${fmtTime(m.dur, false)}</small></div>
  <button class="icon-btn snd-add" data-addsnd="${m.id}" title="Oynatma kafasına ekle">${ICON('plus')}</button></div>`).join('');
sfxList.innerHTML = SFX.map((m) => `<div class="snd-tile" draggable="true" data-snd="${m.id}">
  <button class="snd-play" data-play="${m.id}" title="Dinle">${ICON('play')}</button>
  <span>${esc(m.name)}</span>
  <button class="icon-btn snd-add" data-addsnd="${m.id}" title="Oynatma kafasına ekle">${ICON('plus')}</button></div>`).join('');

let previewEl = null, previewId = null;
function stopPreview() {
  if (previewEl) { previewEl.pause(); URL.revokeObjectURL(previewEl.src); }
  previewEl = null;
  $$('[data-play]').forEach((b) => { b.innerHTML = ICON('play'); b.classList.remove('on'); });
  previewId = null;
}
async function togglePreview(id, btn) {
  if (previewId === id) { stopPreview(); return; }
  stopPreview();
  previewId = id;
  btn.classList.add('on');
  btn.innerHTML = '<i class="spin"></i>';
  try {
    const f = await renderSound(id);
    if (previewId !== id) return;
    previewEl = new Audio(URL.createObjectURL(f));
    previewEl.onended = stopPreview;
    await previewEl.play();
    btn.innerHTML = ICON('pause');
  } catch { stopPreview(); toast('Ses çalınamadı.'); }
}
const soundMedia = new Map(); // ses kimliği -> medya
async function soundToMedia(id) {
  let m = soundMedia.get(id);
  if (m && state.media.includes(m)) return m;
  const f = await renderSound(id);
  const ms = await importFiles([f]);
  m = ms && ms[0];
  if (m) soundMedia.set(id, m);
  return m;
}
async function addSound(id, trackId = null, t = state.time, isNew = false) {
  try {
    const m = await soundToMedia(id);
    if (!m) return;
    const tr = trackId && track(trackId);
    placeMedia(m, tr && tr.kind === 'audio' ? trackId : null, t, isNew);
  } catch { toast('Ses eklenemedi.'); }
}
$('#soundPane').addEventListener('click', (e) => {
  const p = e.target.closest('[data-play]');
  if (p) { togglePreview(p.dataset.play, p); return; }
  const a = e.target.closest('[data-addsnd]');
  if (a) addSound(a.dataset.addsnd);
});
$('#soundPane').addEventListener('dragstart', (e) => {
  const t = e.target.closest('[data-snd]');
  if (!t) return;
  e.dataTransfer.setData('application/x-sae-sound', t.dataset.snd);
  e.dataTransfer.effectAllowed = 'copy';
});
on('dropSound', ({ id, trackId, t, isNew }) => addSound(id, trackId, t, isNew));

// ---------- Çıkartmalar ve Shorts şablonları ----------
const stickerGrid = $('#stickerGrid'), tplGrid = $('#tplGrid');
// Küçük önizleme tuvaline sığacak ölçek
function stickerPreviewClip(d) {
  const W = 160, H = 120;
  const scale = d.full ? 0.85 : Math.min((W * 0.86) / (d.w * 0.2 * H), (H * 0.86) / (d.h * 0.2 * H));
  return { start: 0, dur: d.dur, scale, x: 0, y: 0, opacity: 1, sticker: { id: d.id, color: d.color, text: d.text || '', text2: d.text2 || '', rot: 0 } };
}
const stkRest = { subscribe: 0.45, like: 1.5, countdown: 0.2, circle: 1.5, check: 1.5, progress: 6 };
function paintStickerTile(cv, d, t) {
  const g2 = cv.getContext('2d');
  g2.clearRect(0, 0, cv.width, cv.height);
  drawSticker(g2, stickerPreviewClip(d), t, cv.width, cv.height);
}
let stkAnim = null;
function renderStickerPane() {
  if (!stickerGrid.childElementCount) {
    stickerGrid.innerHTML = STICKERS.map((d) => `<div class="stk-tile" draggable="true" data-stk="${d.id}" role="button" tabindex="0" title="${esc(d.name)}">
      <canvas width="160" height="120"></canvas><em>${esc(d.name)}</em></div>`).join('');
    tplGrid.innerHTML = TEMPLATES.map((tp) => `<div class="tpl-tile" data-tpl="${tp.id}" role="button" tabindex="0">
      <canvas width="90" height="160"></canvas><div><b>${esc(tp.name)}</b><span>${esc(tp.desc)}</span></div></div>`).join('');
  }
  $$('[data-stk]', stickerGrid).forEach((el) => { const d = stickerById(el.dataset.stk); paintStickerTile($('canvas', el), d, stkRest[d.id] ?? 1.2); });
  $$('[data-tpl]', tplGrid).forEach((el) => paintTemplate($('canvas', el), TEMPLATES.find((x) => x.id === el.dataset.tpl)));
}
// Fareyle üstüne gelince çıkartma oynar
stickerGrid.addEventListener('pointerover', (e) => {
  const el = e.target.closest('[data-stk]');
  if (!el || stkAnim?.el === el) return;
  if (stkAnim) cancelAnimationFrame(stkAnim.raf);
  const d = stickerById(el.dataset.stk), cv = $('canvas', el), t0 = performance.now();
  stkAnim = { el };
  const step = () => {
    const t = ((performance.now() - t0) / 1000) % (d.dur + 0.4);
    paintStickerTile(cv, d, Math.min(t, d.dur - 0.01));
    stkAnim.raf = requestAnimationFrame(step);
  };
  step();
});
stickerGrid.addEventListener('pointerleave', () => {
  if (!stkAnim) return;
  cancelAnimationFrame(stkAnim.raf);
  const d = stickerById(stkAnim.el.dataset.stk);
  paintStickerTile($('canvas', stkAnim.el), d, stkRest[d.id] ?? 1.2);
  stkAnim = null;
});
function addSticker(id) {
  engine.pause();
  const d = stickerById(id);
  placeSticker(id, null, state.time, false, d.full ? { dur: Math.max(3, duration() - state.time) || d.dur } : {});
}
stickerGrid.addEventListener('click', (e) => { const t = e.target.closest('[data-stk]'); if (t) addSticker(t.dataset.stk); });
stickerGrid.addEventListener('keydown', (e) => {
  const t = e.target.closest('[data-stk]');
  if (t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); addSticker(t.dataset.stk); }
});
stickerGrid.addEventListener('dragstart', (e) => {
  const t = e.target.closest('[data-stk]');
  if (!t) return;
  e.dataTransfer.setData('application/x-sae-sticker', t.dataset.stk);
  e.dataTransfer.effectAllowed = 'copy';
});

// Şablonun zamanlarını videonun süresine göre çöz
function tplSpan(it, D) {
  if (it.at != null) { const dur = Math.min(it.dur, D); const s = it.at < 0 ? D + it.at : it.at; return [Math.max(0, Math.min(s, D - dur)), dur]; }
  return [it.a * D, Math.max(MIN_DUR, (it.b - it.a) * D)];
}
function tplText(it) {
  return styleText(it.style, { content: it.content, ...(it.size ? { size: it.size } : {}), ...(it.box ? { box: true, shadow: false } : {}) });
}
function paintTemplate(cv, tp) {
  const g2 = cv.getContext('2d'), W = cv.width, H = cv.height;
  const gr = g2.createLinearGradient(0, 0, W, H); gr.addColorStop(0, '#2b3350'); gr.addColorStop(1, '#141824');
  g2.fillStyle = gr; g2.fillRect(0, 0, W, H);
  const D = 12, t = D * 0.55;
  for (const it of tp.items) {
    const [s, dur] = tplSpan(it, D);
    const c = { start: s, dur, x: it.x || 0, y: it.y, scale: it.scale || 1, opacity: 1 };
    const tt = it.at != null ? s + Math.min(dur * 0.6, 2.2) : t;
    if (tt < s || tt >= s + dur) continue;
    if (it.kind === 'text') { c.text = tplText(it); loadFont(c.text, () => paintTemplate(cv, tp)); drawText(g2, c, tt, W, H); } else { c.sticker = { ...stickerById(it.id), id: it.id, sound: false }; drawSticker(g2, c, tt, W, H); }
  }
}
function applyTemplate(id) {
  const tp = TEMPLATES.find((x) => x.id === id);
  if (!tp) return;
  engine.pause();
  const D = duration() > 1 ? duration() : 15;
  const vertical = state.project.w === 1080 && state.project.h === 1920;
  if (!vertical) { state.project.w = 1080; state.project.h = 1920; emit('project'); }
  let last = null;
  const ids = [];
  edit(() => {
    for (const it of tp.items) {
      const [s, dur] = tplSpan(it, D);
      const tr = it.same && last ? last : addTrack('video');
      last = tr;
      if (it.kind === 'text') ids.push(addTextClip(tr.id, s, tplText(it), it.y, dur).id);
      else {
        const c = placeStickerRaw(it, tr, s, dur);
        ids.push(c.id);
      }
    }
  });
  engine.preloadSounds(tp.items.filter((x) => x.kind === 'sticker').flatMap((x) => (stickerById(x.id).sounds || []).map((s) => s.id)));
  const firstText = ids.map((i) => clip(i)).find((c) => c && c.text);
  if (firstText) select(firstText.id);
  toast(vertical ? `"${tp.name}" şablonu eklendi.` : `"${tp.name}" şablonu eklendi, proje dikey 9:16 yapıldı.`);
}
function placeStickerRaw(it, tr, s, dur) {
  const d = stickerById(it.id);
  const c = { id: uid('c'), mediaId: 'sticker', trackId: tr.id, start: s, in: 0, dur, volume: 1, opacity: 1,
    scale: it.scale || 1, x: it.x || 0, y: it.y ?? 0, sticker: { id: d.id, color: d.color, text: d.text || '', text2: d.text2 || '', rot: 0, sound: !!d.sounds } };
  state.clips.push(c);
  return c;
}
tplGrid.addEventListener('click', (e) => { const t = e.target.closest('[data-tpl]'); if (t) applyTemplate(t.dataset.tpl); });
tplGrid.addEventListener('keydown', (e) => {
  const t = e.target.closest('[data-tpl]');
  if (t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); applyTemplate(t.dataset.tpl); }
});

function stickerInspector(c) {
  const S = c.sticker, d = stickerById(S.id);
  return `
    <h3>${ICON('star')}<span>${esc(d.name)}</span></h3>
    <dl class="stats">
      <div><dt>Başlangıç</dt><dd data-v="start"></dd></div>
      <div><dt>Süre</dt><dd data-v="dur"></dd></div>
      <div><dt>Katman</dt><dd data-v="track"></dd></div>
    </dl>
    <h4>Çıkartma</h4>
    ${d.text != null && d.id !== 'countdown' && d.text !== undefined ? `<label class="field col"><span>Yazı</span><input type="text" data-sk="text" value="${esc(S.text)}" spellcheck="false"></label>` : ''}
    ${d.text2 ? `<label class="field col"><span>Tıklandıktan sonra</span><input type="text" data-sk="text2" value="${esc(S.text2)}" spellcheck="false"></label>` : ''}
    <label class="field"><span>Renk</span><input type="color" data-sk="color" value="${S.color}"></label>
    ${d.rot ? slider('sticker.rot', 'Yön', -180, 180, 5, '°', 1) : ''}
    ${d.sounds ? `<label class="field check"><span>Kendi sesi</span><input type="checkbox" data-sk="sound"${S.sound ? ' checked' : ''}></label>` : ''}
    <h4>Görüntü</h4>
    ${slider('scale', 'Ölçek', 10, 300, 1, '%', 100)}
    ${slider('opacity', 'Opaklık', 0, 100, 1, '%', 100)}
    ${slider('x', 'Yatay konum', -100, 100, 1, '%', 100)}
    ${slider('y', 'Dikey konum', -100, 100, 1, '%', 100)}
    ${slider('rot', 'Döndürme', -180, 180, 1, '°', 1)}
    <button class="btn ghost sm" id="resetVis">Boyutu sıfırla</button>
    ${motionInspector(c)}
    <div class="insp-actions">
      <button class="btn ghost" id="iSplit">${ICON('split')} Böl</button>
      <button class="btn ghost danger" id="iDel">${ICON('trash')} Sil</button>
    </div>`;
}
function bindStickerInspector() {
  const begin = () => { if (!inspEditing) { checkpoint(); inspEditing = true; } };
  const end = () => { if (inspEditing) { inspEditing = false; commit(); } };
  $$('[data-sk]', insp).forEach((el) => {
    const k = el.dataset.sk, isChk = el.type === 'checkbox';
    el.addEventListener(isChk ? 'change' : 'input', () => {
      const c = clip(state.selected); if (!c || !c.sticker) return;
      begin();
      c.sticker[k] = isChk ? el.checked : el.value;
      engine.invalidate(); updateBox(); emit('drag');
      if (isChk) end();
    });
    if (!isChk) { el.addEventListener('change', end); el.addEventListener('blur', end); }
  });
}

// ---------- Otomatik altyazı ve Türkçe seslendirme (masaüstü) ----------
let lastCues = [];
function initAiPanes() {
  if (!AI.aiReady()) {
    $('#subsHint').textContent = 'Otomatik altyazı SarıAiEdit masaüstü uygulamasında çalışır. Bu tarayıcı önizlemesinde kapalıdır.';
    $('#subsForm').hidden = true;
    return;
  }
  $('#ttsBox').hidden = false;
}
const subProg = (p, label) => {
  const box = $('#subProg');
  box.hidden = p == null;
  if (p == null) return;
  $('i', box).style.width = Math.round(p * 100) + '%';
  $('span', box).textContent = label;
};
function removeAutoSubs() {
  const ids = new Set(state.clips.filter((c) => c.autoSub).map((c) => c.trackId));
  state.clips = state.clips.filter((c) => !c.autoSub);
  // içi boşalan altyazı katmanlarını da kaldır
  state.tracks = state.tracks.filter((t) => !ids.has(t.id) || state.clips.some((c) => c.trackId === t.id));
  if (state.selected && !clip(state.selected)) state.selected = null;
}
$('#subGo').addEventListener('click', async () => {
  if (!AI.audibleClips().length) { toast('Timeline\'da sesi olan bir klip yok.'); return; }
  engine.pause();
  const btn = $('#subGo');
  btn.disabled = true;
  $('#subDone').hidden = true;
  subProg(0, 'Ses hazırlanıyor…');
  try {
    const cues = await AI.transcribeTimeline({ lang: $('#subLang').value, maxWords: Number($('#subWords').value) },
      (p, name) => subProg(p, `Dinleniyor: ${name} (%${Math.round(p * 100)})`));
    if (!cues.length) { toast('Konuşma bulunamadı.'); return; }
    const styleId = $('#subStyle').value;
    edit(() => {
      removeAutoSubs();
      const tr = addTrack('video');
      tr.name = 'Altyazı';
      for (const q of cues) {
        const c = addTextClip(tr.id, q.start, styleText(styleId, { content: q.text, size: styleId === 'caption' ? 0.055 : 0.07, animIn: 'fade', animOut: 'fade', animDur: 0.15 }), styleId === 'caption' ? 0.36 : 0.3, Math.max(MIN_DUR, q.end - q.start));
        c.autoSub = true;
      }
    });
    lastCues = cues;
    $('#subDone').hidden = false;
    toast(`${cues.length} altyazı eklendi. Yanlış kelimeyi altyazıya tıklayıp düzeltebilirsin.`);
  } catch (err) {
    toast('Altyazı oluşturulamadı: ' + err.message);
  } finally {
    btn.disabled = false;
    subProg(null);
  }
});
$('#subClear').addEventListener('click', () => { edit(removeAutoSubs); $('#subDone').hidden = true; });
$('#subSrt').addEventListener('click', async () => {
  // Kullanıcı altyazıları düzeltmiş olabilir; güncel hâlini al
  const cues = state.clips.filter((c) => c.autoSub).sort((a, b) => a.start - b.start)
    .map((c) => ({ start: c.start, end: clipEnd(c), text: c.text.content }));
  if (!cues.length && !lastCues.length) return;
  const name = (state.project.name || 'altyazi').replace(/[\\/:*?"<>|]+/g, '') + '.srt';
  const r = await saveFile(new Blob([AI.toSrt(cues.length ? cues : lastCues)], { type: 'text/plain' }), name);
  if (r === 'saved-desktop') toast('Altyazı dosyası kaydedildi.');
});

let ttsAudio = null;
async function ttsMake() {
  const text = $('#ttsText').value.trim();
  if (!text) { toast('Önce seslendirilecek metni yaz.'); return null; }
  return AI.speak(text, $('#ttsVoice').value, Number($('#ttsSpeed').value));
}
$('#ttsPlay').addEventListener('click', async () => {
  const b = $('#ttsPlay');
  if (ttsAudio) { ttsAudio.pause(); ttsAudio = null; b.innerHTML = `${ICON('play')}Dinle`; return; }
  b.disabled = true;
  try {
    const f = await ttsMake();
    if (!f) return;
    ttsAudio = new Audio(URL.createObjectURL(f));
    ttsAudio.onended = () => { ttsAudio = null; b.innerHTML = `${ICON('play')}Dinle`; };
    await ttsAudio.play();
    b.innerHTML = `${ICON('pause')}Durdur`;
  } catch (err) { toast('Seslendirilemedi: ' + err.message); } finally { b.disabled = false; }
});
$('#ttsAdd').addEventListener('click', async () => {
  const b = $('#ttsAdd');
  b.disabled = true;
  try {
    const f = await ttsMake();
    if (!f) return;
    const [m] = await importFiles([f]);
    if (!m) return;
    const t = state.time;
    const c = placeMedia(m, null, t);
    if (c && $('#ttsSub').checked) {
      const text = $('#ttsText').value.trim();
      const cues = AI.splitCaption(text, c.start, clipEnd(c), 5);
      edit(() => {
        const tr = state.tracks.find((x) => x.kind === 'video' && x.name === 'Altyazı' && cues.every((q) => !overlaps(x.id, q.start, q.end - q.start))) || Object.assign(addTrack('video'), { name: 'Altyazı' });
        for (const q of cues) { const tc = addTextClip(tr.id, q.start, styleText('caption', { content: q.text, animIn: 'fade', animOut: 'fade', animDur: 0.15 }), 0.36, q.end - q.start); tc.autoSub = true; }
      });
    }
    toast('Seslendirme timeline\'a eklendi.');
  } catch (err) { toast('Seslendirilemedi: ' + err.message); } finally { b.disabled = false; }
});
initAiPanes();

// ---------- Hareket: hazır zoom ve kaydırma efektleri (anahtar karelerle) ----------
const MOTIONS = [
  { id: 'zin', name: 'Yakınlaş', kf: (d, c) => ({ scale: [[0, c.scale || 1], [d, (c.scale || 1) * 1.3]] }) },
  { id: 'zout', name: 'Uzaklaş', kf: (d, c) => ({ scale: [[0, (c.scale || 1) * 1.3], [d, c.scale || 1]] }) },
  { id: 'punch', name: 'Ani zoom', kf: (d, c) => ({ scale: [[0, c.scale || 1], [Math.min(0.18, d / 3), (c.scale || 1) * 1.35, 'lin'], [d, (c.scale || 1) * 1.4]] }) },
  { id: 'punchout', name: 'Ani uzaklaş', kf: (d, c) => ({ scale: [[0, (c.scale || 1) * 1.4], [Math.min(0.18, d / 3), c.scale || 1, 'lin']] }) },
  { id: 'kbl', name: 'Sola kaydır', kf: (d, c) => ({ scale: [[0, 1.25 * (c.scale || 1)]], x: [[0, 0.08], [d, -0.08]] }) },
  { id: 'kbr', name: 'Sağa kaydır', kf: (d, c) => ({ scale: [[0, 1.25 * (c.scale || 1)]], x: [[0, -0.08], [d, 0.08]] }) },
  { id: 'kbu', name: 'Yukarı kaydır', kf: (d, c) => ({ scale: [[0, 1.25 * (c.scale || 1)]], y: [[0, 0.08], [d, -0.08]] }) },
  { id: 'kenburns', name: 'Ken Burns', kf: (d, c) => ({ scale: [[0, c.scale || 1], [d, (c.scale || 1) * 1.22]], x: [[0, -0.04], [d, 0.04]], y: [[0, 0.03], [d, -0.03]] }) },
  { id: 'shake', name: 'Sarsıntı', kf: (d) => ({ x: Array.from({ length: Math.max(2, Math.round(d * 12)) + 1 }, (_, i, a) => [d * i / (a.length - 1), i === 0 || i === a.length - 1 ? 0 : (Math.random() - 0.5) * 0.03, 'lin']), scale: [[0, 1.06]] }) },
  { id: 'spin', name: 'Dönerek gel', kf: (d, c) => ({ rot: [[0, -90], [Math.min(0.6, d / 2), 0]], scale: [[0, 0.2 * (c.scale || 1)], [Math.min(0.6, d / 2), c.scale || 1]] }) },
  { id: 'fadein', name: 'Belirerek gel', kf: (d) => ({ opacity: [[0, 0], [Math.min(0.6, d / 2), 1]] }) },
];
function motionInspector(c) {
  return `<h4>Hareket</h4>
    <div class="motion-grid">${MOTIONS.map((mo) => `<button class="btn ghost sm" data-motion="${mo.id}">${esc(mo.name)}</button>`).join('')}</div>
    ${c.kf ? '<button class="btn ghost sm" id="kfClear">Hareketi ve anahtar kareleri kaldır</button>' : ''}
    <p class="hint">◆ işaretiyle o andaki ölçek, konum, opaklık ve dönüşe anahtar kare koyabilirsin. Program aradaki geçişi yumuşak yapar.</p>`;
}
function bindMotion() {
  $$('[data-motion]', insp).forEach((b) => b.addEventListener('click', () => {
    const c = clip(state.selected);
    const mo = MOTIONS.find((x) => x.id === b.dataset.motion);
    if (!c || !mo) return;
    edit(() => {
      const base = { scale: propAt(c, 'scale', c.start), x: 0, y: 0 };
      const spec = mo.kf(c.dur, base);
      c.kf = {};
      for (const [k, L] of Object.entries(spec)) c.kf[k] = L.map(([t, v, e]) => (e ? { t, v, e } : { t, v }));
    });
    if (state.time < c.start || state.time >= clipEnd(c)) engine.seek(c.start);
    engine.play();
    inspFor = undefined; renderInspector();
  }));
  $('#kfClear')?.addEventListener('click', () => {
    edit(() => { const c = clip(state.selected); for (const k of KF_PROPS) if (hasKf(c, k)) c[k] = propAt(c, k, c.start); delete c.kf; });
    inspFor = undefined; renderInspector(); engine.invalidate();
  });
}

// ---------- Yeşil perde ----------
function chromaInspector(c, m) {
  if (m.type !== 'video' && m.type !== 'image') return '';
  const ck = c.chroma;
  return `<h4>Yeşil perde</h4>
    <label class="field check"><span>Arka planı sil (renk anahtarı)</span><input type="checkbox" id="ckOn"${ck && ck.on ? ' checked' : ''}></label>
    ${ck && ck.on ? `<label class="field"><span>Silinecek renk</span><input type="color" id="ckColor" value="${ck.color}"><button class="btn ghost sm" id="ckPick" title="Görüntünün köşelerinden bul">Otomatik bul</button></label>
    <label class="field"><span>Benzerlik</span><input type="range" id="ckSim" min="0.01" max="0.4" step="0.005" value="${ck.sim}"></label>
    <label class="field"><span>Kenar yumuşaklığı</span><input type="range" id="ckSmooth" min="0.005" max="0.3" step="0.005" value="${ck.smooth}"></label>
    <label class="field"><span>Yeşil yansımayı azalt</span><input type="range" id="ckSpill" min="0" max="0.4" step="0.01" value="${ck.spill}"></label>` : ''}`;
}
function bindChroma() {
  const c = () => clip(state.selected);
  $('#ckOn')?.addEventListener('change', (e) => {
    const cc = c(); if (!cc) return;
    edit(() => {
      if (e.target.checked) {
        cc.chroma = { ...CHROMA_DEFAULT, ...(cc.chroma || {}), on: true };
        const m = media(cc.mediaId), p = engine.poolEntry(cc.id);
        const src = m.type === 'image' ? m.img : p && p.el.readyState >= 2 ? p.el : null;
        if (src && !cc.chroma.picked) { cc.chroma.color = guessKeyColor(src, m.type === 'image' ? m.width : src.videoWidth, m.type === 'image' ? m.height : src.videoHeight); cc.chroma.picked = true; }
      } else if (cc.chroma) cc.chroma.on = false;
    });
    inspFor = undefined; renderInspector(); engine.invalidate();
  });
  $('#ckPick')?.addEventListener('click', () => {
    const cc = c(), m = media(cc.mediaId), p = engine.poolEntry(cc.id);
    const src = m.type === 'image' ? m.img : p && p.el.readyState >= 2 ? p.el : null;
    if (!src) return;
    edit(() => { cc.chroma.color = guessKeyColor(src, m.type === 'image' ? m.width : src.videoWidth, m.type === 'image' ? m.height : src.videoHeight); });
    $('#ckColor').value = cc.chroma.color; engine.invalidate();
  });
  const live = (id, k, num) => {
    const el = $(id); if (!el) return;
    el.addEventListener('input', () => { const cc = c(); if (!inspEditing) { checkpoint(); inspEditing = true; } cc.chroma[k] = num ? Number(el.value) : el.value; engine.invalidate(); });
    el.addEventListener('change', () => { inspEditing = false; commit(); });
  };
  live('#ckColor', 'color', false); live('#ckSim', 'sim', true); live('#ckSmooth', 'smooth', true); live('#ckSpill', 'spill', true);
}

// ---------- Ses kaydı (mikrofon) ----------
let rec = null;
$('#recBtn').addEventListener('click', async () => {
  const lbl = $('#recLbl'), btn = $('#recBtn');
  if (rec) { rec.mr.stop(); return; }
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch {
    toast('Mikrofona ulaşılamadı. Windows ayarlarında mikrofon iznini kontrol et.');
    return;
  }
  const type = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg'].find((x) => MediaRecorder.isTypeSupported(x)) || '';
  const mr = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
  const chunks = [];
  const t0 = state.time;
  const withVideo = $('#recPlay').checked;
  const started = performance.now();
  mr.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  mr.onstop = async () => {
    stream.getTracks().forEach((tr) => tr.stop());
    clearInterval(rec.tick);
    rec = null;
    btn.classList.remove('recording'); lbl.textContent = 'Kaydı başlat';
    if (withVideo) engine.pause();
    const blob = new Blob(chunks, { type: mr.mimeType || 'audio/webm' });
    if (blob.size < 2000) { toast('Kayıt çok kısa oldu.'); return; }
    const d = new Date();
    const name = `Ses kaydı ${String(d.getHours()).padStart(2, '0')}.${String(d.getMinutes()).padStart(2, '0')}.${String(d.getSeconds()).padStart(2, '0')}.webm`;
    let file;
    try { // webm kaydının süresi belirsiz olabildiği için WAV'a çeviriyoruz
      const ac = new OfflineAudioContext(1, 1, 48000);
      const buf = await ac.decodeAudioData(await blob.arrayBuffer());
      file = AI.wavFile(buf.getChannelData(0), buf.sampleRate, name.replace('.webm', '.wav'));
    } catch { file = new File([blob], name, { type: blob.type }); }
    const [m] = await importFiles([file]);
    if (!m) return;
    const tr = state.tracks.find((x) => x.kind === 'audio' && !state.clips.some((c) => c.trackId === x.id && c.start < t0 + m.duration && clipEnd(c) > t0));
    placeMedia(m, tr ? tr.id : null, t0, !tr);
    toast('Ses kaydı eklendi.');
  };
  mr.start(250);
  rec = { mr, tick: setInterval(() => { lbl.textContent = 'Kaydı bitir · ' + fmtTime((performance.now() - started) / 1000, false); }, 250) };
  btn.classList.add('recording'); lbl.textContent = 'Kaydı bitir · 0:00';
  if (withVideo) { engine.seek(t0); engine.play(); }
});

// ---------- Ritim: vuruşları bul, görselleri ritme diz, videoları ritimde böl ----------
function beatInspector(m) {
  if (!m.beats) return `<h4>Ritim</h4><button class="btn ghost sm" id="beatFind">Müziğin ritmini bul</button><p class="hint">Vuruşlar zaman çizelgesinde işaretlenir, klipler vuruşlara yapışır.</p>`;
  return `<h4>Ritim</h4><p class="hint">Yaklaşık ${Math.round(m.beats.bpm) || '?'} BPM, ${m.beats.beats.length} vuruş bulundu.</p>
    <label class="field"><span>Kaç vuruşta bir</span><select id="beatEvery"><option value="1">Her vuruşta</option><option value="2" selected>2 vuruşta bir</option><option value="4">4 vuruşta bir (ölçü başı)</option></select></label>
    <button class="btn sm" id="beatArrange">Görselleri ritme diz</button>
    <button class="btn ghost sm" id="beatSplit">Videoları ritimde böl</button>`;
}
// Bir müzik klibinin vuruşları, timeline zamanında
export function clipBeats(c, every = 1) {
  const m = media(c.mediaId);
  if (!m || !m.beats) return [];
  const a = c.in, b = c.in + srcLen(c);
  return m.beats.beats.filter((t) => t >= a && t <= b).map((t) => timeAtSrc(c, t)).filter((_, i) => i % every === 0);
}
function mainVisualTrack() {
  const vis = state.tracks.filter((t) => t.kind === 'video');
  let best = null, n = -1;
  for (const t of vis) { const k = state.clips.filter((c) => c.trackId === t.id && ['video', 'image'].includes(media(c.mediaId)?.type)).length; if (k > n) { n = k; best = t; } }
  return n > 0 ? best : null;
}
function bindBeat() {
  $('#beatFind', insp)?.addEventListener('click', async (e) => {
    const c = clip(state.selected), m = c && media(c.mediaId);
    if (!m) return;
    e.target.disabled = true; e.target.textContent = 'Ritim aranıyor…';
    try { m.beats = await detectBeats(m); } catch { toast('Bu sesin ritmi bulunamadı.'); }
    inspFor = undefined; renderInspector(); emit('change');
    if (m.beats) toast(`${m.beats.beats.length} vuruş bulundu.`);
  });
  const every = () => Number($('#beatEvery', insp)?.value || 2);
  $('#beatArrange', insp)?.addEventListener('click', () => {
    const c = clip(state.selected), tr = mainVisualTrack();
    if (!c || !tr) { toast('Önce zaman çizelgesine görsel ya da video ekle.'); return; }
    const beats = clipBeats(c, every());
    const items = state.clips.filter((x) => x.trackId === tr.id).sort((a, b) => a.start - b.start);
    if (beats.length < 2) { toast('Yeterli vuruş yok.'); return; }
    edit(() => {
      // ilk klip müziğin başladığı yerde ya da ilk vuruşta başlar
      const iv = beats[1] - beats[0];
      let t = c.start;
      for (const x of items) {
        const nextB = beats.find((b) => b > t + iv * 0.5);
        const target = nextB != null ? nextB : t + iv;
        let d = target - t;
        const mm = media(x.mediaId);
        if (!isStill(mm)) d = Math.min(d, (mm.duration - x.in) / spd(x));
        x.start = t; x.dur = Math.max(MIN_DUR, d);
        if (x.curve) setCurve(x, null);
        t += x.dur;
      }
    });
    toast(`${items.length} klip vuruşlara göre dizildi.`);
  });
  $('#beatSplit', insp)?.addEventListener('click', () => {
    const c = clip(state.selected), tr = mainVisualTrack();
    if (!c || !tr) { toast('Önce zaman çizelgesine video ekle.'); return; }
    const beats = clipBeats(c, every());
    let n = 0;
    edit(() => {
      for (const t of beats) {
        const x = state.clips.find((y) => y.trackId === tr.id && media(y.mediaId)?.type === 'video' && t > y.start + 0.1 && t < clipEnd(y) - 0.1);
        if (x && splitClip(x, t)) n++;
      }
    });
    toast(n ? `Videolar ${n} yerden vuruşlarda bölündü.` : 'Vuruşlara denk gelen video bulunamadı.');
  });
}

// ---------- Proje: kaydet, aç, otomatik kayıt ----------
async function doSave(saveAs = false) {
  try {
    const r = await P.saveProject({ saveAs });
    if (r.ok) toast(r.path ? 'Proje kaydedildi.' : 'Proje dosyası indirildi.');
  } catch (err) { toast('Proje kaydedilemedi: ' + (err.message || err)); }
  updateDirty();
}
async function doOpen() {
  if (P.isDirty() && state.clips.length && !confirmLose()) return;
  if (!isDesktop()) { $('#projFile').click(); return; }
  try { afterOpen(await P.openProject()); } catch (err) { toast(err.message || 'Proje açılamadı.'); }
}
function confirmLose() { return window.confirm('Kaydedilmemiş değişiklikler var. Yine de devam edilsin mi?'); }
function afterOpen(r) {
  if (!r || !r.ok) return;
  $('#projName').value = state.project.name;
  inspFor = undefined; renderInspector(); renderBin(); fit(); engine.seek(0);
  rememberProject();
  toast(r.missing && r.missing.length ? `Proje açıldı. Bulunamayan dosya: ${r.missing.slice(0, 3).join(', ')}${r.missing.length > 3 ? '…' : ''}` : 'Proje açıldı.');
  updateDirty();
}
$('#saveBtn').addEventListener('click', () => doSave(false));
$('#openBtn').addEventListener('click', doOpen);
$('#projFile').addEventListener('change', async (e) => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try { afterOpen(await P.openProject(f)); } catch (err) { toast(err.message || 'Proje açılamadı.'); }
});
function updateDirty() { const d = $('.dirty-dot'); if (d) d.hidden = !P.isDirty(); }
on('change', updateDirty);
on('saved', updateDirty);
// Kapatırken kaydedilmemiş iş varsa sor (masaüstünde otomatik kayıt da var)
addEventListener('beforeunload', (e) => { if (P.isDirty() && state.clips.length && !isDesktop()) { e.preventDefault(); e.returnValue = ''; } });
P.startAutosave();

// ---------- Açılış ekranı ----------
// Son projeler listesine küçük resimle birlikte yaz
function rememberProject() {
  if (!isDesktop() || !P.currentPath()) return;
  const p = P.currentPath();
  setTimeout(() => {
    if (p !== P.currentPath()) return;
    window.sae.recentAdd({ path: p, name: state.project.name, thumb: makeThumb(), duration: state.clips.reduce((m, c) => Math.max(m, clipEnd(c)), 0) });
  }, 700); // ilk kare çizilsin
}
on('saved', rememberProject);
async function openFromHome(path) {
  try {
    const r = await P.openProject(null, path);
    if (!r.ok) return;
    hideHome();
    afterOpen(r);
  } catch (err) { toast(err.message || 'Proje açılamadı.'); }
}
if (isDesktop()) {
  initHome({
    hasWork: () => state.clips.length > 0 || state.media.length > 0,
    beforeHome: async () => { engine.pause(); await P.autosaveNow().catch(() => {}); },
    create: async () => {
      if (!(state.clips.length || state.media.length || P.currentPath())) { hideHome(); return; }
      await P.autosaveNow().catch(() => {}); // kaydedilmemiş iş kart olarak kalır
      sessionStorage.setItem('sae-yeni', '1');
      location.reload();
    },
    openDialog: () => openFromHome(),
    renamed: (path, name) => { // açık olan projeyse düzenleyicideki ad da değişsin
      if (path === P.currentPath()) { state.project.name = name; $('#projName').value = name; }
    },
    open: openFromHome,
    unsaved: async () => (await P.recoverable()).filter((x) => x.key !== P.currentAutoKey()),
    recover: async (it) => {
      try { await P.autosaveNow(); const r = await P.recover(it); hideHome(); afterOpen({ ok: true, ...r }); } catch { toast('Kurtarma dosyası açılamadı.'); }
    },
  });
}


// ===================== Ek özellikler: pano, grup, işaret, sağ tık menüleri =====================
// İç pano: kopyalanan klipler ve özellikler
let clipBoard = null, propBoard = null;
const pickedClips = () => (state.picked.length ? state.picked : [state.selected]).map(clip).filter(Boolean);
function copyClips(cut) {
  const list = pickedClips();
  if (!list.length) { toast('Kopyalamak için önce bir klip seç.'); return; }
  clipBoard = { a: Math.min(...list.map((c) => c.start)), clips: list.map(copyClip) };
  if (cut) deleteSelected();
  toast(cut ? `${list.length} klip kesildi. Ctrl+V ile oynatma kafasına yapıştırabilirsin.` : `${list.length} klip kopyalandı.`);
}
function pasteClips() {
  if (!clipBoard) { toast('Panoda klip yok. Önce Ctrl+C ile kopyala.'); return; }
  const t = state.time, ids = [], map = new Map(), groups = new Map();
  edit(() => {
    for (const src of clipBoard.clips) {
      const nc = { ...copyClip(src), id: uid('c'), start: t + (src.start - clipBoard.a) };
      map.set(src.id, nc.id);
      if (src.group) { if (!groups.has(src.group)) groups.set(src.group, uid('g')); nc.group = groups.get(src.group); }
      const kind = clipKind(src);
      let tr = track(src.trackId);
      if (!tr || tr.kind !== kind || tr.locked || overlaps(tr.id, nc.start, nc.dur)) tr = state.tracks.find((x) => x.kind === kind && !x.locked && !overlaps(x.id, nc.start, nc.dur)) || addTrack(kind);
      nc.trackId = tr.id;
      state.clips.push(nc);
      ids.push(nc.id);
    }
    for (const id of ids) { const c = clip(id); if (c.linkId) { if (map.has(c.linkId)) c.linkId = map.get(c.linkId); else delete c.linkId; } }
  });
  selectMany(ids);
}
const PROP_KEYS = ['scale', 'opacity', 'x', 'y', 'rot', 'fx', 'grade', 'blend', 'mask', 'anim', 'flipH', 'flipV', 'crop', 'chroma', 'box', 'volume', 'fadeIn', 'fadeOut', 'keepPitch'];
function copyProps() {
  const c = clip(state.selected);
  if (!c) { toast('Özelliklerini kopyalamak için bir klip seç.'); return; }
  propBoard = JSON.parse(JSON.stringify(Object.fromEntries(PROP_KEYS.map((k) => [k, c[k]]))));
  toast('Klibin özellikleri kopyalandı (görüntü, renk, filtre, maske, animasyon, ses).');
}
function pasteProps() {
  if (!propBoard) { toast('Önce bir klibin özelliklerini kopyala (Ctrl+Alt+C).'); return; }
  const list = pickedClips().filter((c) => !locked(c));
  if (!list.length) { toast('Yapıştırmak için klip seç.'); return; }
  edit(() => {
    for (const c of list) for (const k of PROP_KEYS) {
      const v = propBoard[k];
      if (v === undefined) delete c[k]; else c[k] = JSON.parse(JSON.stringify(v));
    }
  });
  engine.invalidate(); inspFor = undefined; renderInspector();
  toast(`Özellikler ${list.length} klibe yapıştırıldı.`);
}
function groupSel() {
  const list = pickedClips();
  if (list.length < 2) { toast('Gruplamak için en az iki klip seç (Ctrl ya da Shift ile tıkla).'); return; }
  const g = uid('g');
  edit(() => list.forEach((c) => { c.group = g; }));
  toast(`${list.length} klip gruplandı. Artık birlikte seçilip taşınır.`);
}
function ungroupSel() {
  const list = pickedClips().filter((c) => c.group);
  if (!list.length) { toast('Seçili klipler gruplu değil.'); return; }
  edit(() => list.forEach((c) => { delete c.group; }));
  toast('Grup çözüldü.');
}
function toggleDisable() {
  const list = pickedClips().filter((c) => !locked(c));
  if (!list.length) { toast('Devre dışı bırakmak için bir klip seç.'); return; }
  const off2 = !list[0].disabled;
  edit(() => list.forEach((c) => { if (off2) c.disabled = true; else delete c.disabled; }));
  engine.invalidate();
  toast(off2 ? 'Klip devre dışı. Görünmez ve sesi çıkmaz, dışa aktarmaya da girmez.' : 'Klip yeniden etkin.');
}
function mirrorSel() {
  const list = pickedClips().filter((c) => !locked(c) && ['video', 'image', 'sticker'].includes(media(c.mediaId)?.type));
  if (!list.length) { toast('Aynalamak için bir görüntü klibi seç.'); return; }
  edit(() => list.forEach((c) => { c.flipH = !c.flipH; }));
  engine.invalidate(); inspFor = undefined; renderInspector();
}
function addMarker() {
  let m = null;
  edit(() => { m = toggleMarker(state.time); });
  toast(m ? `İşaret eklendi: ${fmtTime(state.time, false)}. Klipler işarete yapışır.` : 'İşaret kaldırıldı.');
}
function seekMarker(dir) {
  const L = state.markers.map((m) => m.t).filter((t) => (dir > 0 ? t > state.time + 1e-3 : t < state.time - 1e-3));
  if (!L.length) { toast(dir > 0 ? 'İleride işaret yok.' : 'Geride işaret yok.'); return; }
  engine.pause(); engine.seek(dir > 0 ? Math.min(...L) : Math.max(...L));
}
async function renameClip(c) {
  const m = media(c.mediaId);
  const v = await PRO.askName('Klibi yeniden adlandır', c.name || m?.name || '');
  if (v != null) edit(() => { c.name = v; });
}
async function renameTrack(t) {
  const v = await PRO.askName('Katmanı yeniden adlandır', t.name);
  if (v != null) edit(() => { t.name = v; });
}
async function renameMedia(m) {
  const v = await PRO.askName('Medyayı yeniden adlandır', m.name);
  if (v != null) { m.name = v; emit('media'); emit('change'); }
}
// Klibi değiştir: aynı yer ve süre, başka dosya
function replaceClip(c) {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = clipKind(c) === 'audio' ? 'audio/*,video/*' : 'video/*,image/*';
  inp.onchange = async () => {
    const f = inp.files[0];
    if (!f) return;
    const [m] = await importFiles([f]);
    if (!m || !m.ready) { toast('Dosya açılamadı.'); return; }
    if (clipKind(c) === 'audio' && m.type === 'image') { toast('Ses klibi bir görselle değiştirilemez.'); return; }
    edit(() => {
      c.mediaId = m.id; c.in = 0;
      if (!isStill(m)) c.dur = Math.min(c.dur, (m.duration || c.dur) / spd(c));
      delete c.reversed;
    });
    engine.invalidate();
    inspFor = undefined; renderInspector(); // sağ panel yeni dosyanın adını göstersin
    toast(`Klip değiştirildi: ${m.name}`);
  };
  inp.click();
}
function renderEffects() {
  PRO.renderEffectPane((id) => {
    const c = clip(state.selected);
    if (c && c.mediaId === 'effect') { edit(() => { c.effect.id = id; }); engine.invalidate(); inspFor = undefined; renderInspector(); renderEffects(); return; }
    placeEffect(id, null, state.time);
    engine.invalidate();
  });
}
on('select', () => { if (!$('#effectPane').hidden) renderEffects(); });

// Ses değiştirici
function voiceTools() {
  return `<h4>Ses değiştirici</h4>
    <div class="voice-grid">${J.VOICE_PRESETS.map((v) => `<button class="btn ghost sm" data-voice="${v.id}">${esc(v.name)}</button>`).join('')}</div>
    ${J.canJobs() ? '<p class="hint">Sesi seçtiğin karaktere çevirir. Videodaki ses ayrı bir ses klibine alınır, beğenmezsen Ctrl+Z.</p>' : DESK_ONLY}`;
}
function bindVoice() {
  $$('[data-voice]', insp).forEach((b) => {
    if (!J.canJobs()) { b.disabled = true; return; }
    b.addEventListener('click', async () => {
      const c = clip(state.selected);
      if (!c) return;
      if (J.jobRunning()) { toast('Başka bir işlem sürüyor, bitince tekrar dene.'); return; }
      $$('[data-voice]', insp).forEach((x) => { x.disabled = true; });
      try { await J.changeVoice(c, b.dataset.voice); toast('Ses değiştirildi. Beğenmezsen Ctrl+Z ile geri alabilirsin.'); }
      catch (err) { toast(err.message || 'Ses değiştirilemedi.'); }
      inspFor = undefined; renderInspector();
    });
  });
}

// ---------- Sağ tık menüleri ----------
const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 5];
function clipMenu(c, x, y) {
  if (!state.picked.includes(c.id)) select(c.id); // menüdeki işlemler tıklanan klibe uygulanır
  const m = media(c.mediaId), many = state.picked.length > 1;
  const vis = ['video', 'image', 'sticker'].includes(m?.type) && clipKind(c) === 'video';
  const timed = m && (m.type === 'video' || m.type === 'audio');
  const lk = locked(c);
  PRO.showMenu(x, y, [
    { label: 'Kopyala', key: 'Ctrl+C', act: () => copyClips(false) },
    { label: 'Kes', key: 'Ctrl+X', act: () => copyClips(true), disabled: lk },
    { label: 'Yapıştır', key: 'Ctrl+V', act: pasteClips, disabled: !clipBoard },
    { label: 'Çoğalt', key: 'Ctrl+D', act: duplicateSelected, disabled: lk },
    { label: 'Özellikleri kopyala', key: 'Ctrl+Alt+C', act: copyProps },
    { label: 'Özellikleri yapıştır', key: 'Ctrl+Alt+V', act: pasteProps, disabled: !propBoard || lk },
    { label: 'Sil', key: 'Delete', act: () => deleteSelected(), disabled: lk },
    { label: 'Sil ve boşluğu kapat', key: 'Shift+Delete', act: () => deleteSelected(true), disabled: lk },
    '-',
    { label: 'Böl', key: 'S', act: splitAtPlayhead, disabled: lk },
    { label: 'Başını kırp', key: 'Q', act: () => trimToPlayhead('l'), disabled: lk },
    { label: 'Sonunu kırp', key: 'W', act: () => trimToPlayhead('r'), disabled: lk },
    vis && { label: 'Düzenle', disabled: lk, sub: [
      { label: 'Yatay ayna', key: 'H', on: !!c.flipH, act: mirrorSel },
      { label: 'Dikey ters çevir', on: !!c.flipV, act: () => { edit(() => pickedClips().forEach((k) => { k.flipV = !k.flipV; })); engine.invalidate(); inspFor = undefined; renderInspector(); } },
      { label: '90° döndür', act: () => { edit(() => pickedClips().forEach((k) => { k.rot = ((Math.round((k.rot || 0) / 90) * 90 + 90 + 180) % 360 + 360) % 360 - 180; })); engine.invalidate(); inspFor = undefined; renderInspector(); } },
      { label: 'Kırp', on: !!c.crop, act: () => { edit(() => { if (!c.crop) c.crop = { l: 0, r: 0, t: 0, b: 0 }; }); inspFor = undefined; renderInspector(); $('#eCrop')?.scrollIntoView({ block: 'center', behavior: 'smooth' }); } },
      m.type === 'video' && { label: 'Kareyi dondur', act: async () => { try { await FR.freezeFrame(c, state.time); toast('Kare 3 saniye donduruldu.'); } catch (err) { toast(err.message || 'Kare dondurulamadı.'); } } },
      m.type === 'video' && { label: 'Ters oynat', disabled: !J.canJobs(), act: async () => { try { await J.videoJob(c, 'reverse'); toast('Klip artık tersten oynuyor.'); } catch (err) { toast(err.message || 'Ters çevrilemedi.'); } } },
    ] },
    timed && { label: 'Hız', disabled: lk, sub: SPEEDS.map((v) => ({ label: String(v).replace('.', ',') + 'x', on: !c.curve && Math.abs(spd(c) - v) < 0.001, act: () => { edit(() => pickedClips().forEach((k) => { const km = media(k.mediaId); if (km && (km.type === 'video' || km.type === 'audio')) { delete k.curve; delete k.curveId; setSpeed(k, v); } })); inspFor = undefined; renderInspector(); } })) },
    m?.type === 'video' && clipKind(c) === 'video' && !c.audioOff && { label: 'Sesi ayır', act: detachAudio, disabled: lk },
    c.audioOff && { label: 'Sesi geri birleştir', act: reattachAudio, disabled: lk },
    timed && { label: c.muted ? 'Sesi aç' : 'Sesi kapat', key: 'Shift+M', act: toggleClipMute },
    m?.type === 'video' && { label: 'Sahneleri böl', act: () => openAuto('scene'), disabled: lk },
    '-',
    { label: 'Grupla', key: 'Ctrl+G', act: groupSel, disabled: !many },
    { label: 'Grubu çöz', key: 'Ctrl+Shift+G', act: ungroupSel, disabled: !pickedClips().some((k) => k.group) },
    { label: c.disabled ? 'Klibi etkinleştir' : 'Klibi devre dışı bırak', key: 'V', act: toggleDisable, disabled: lk },
    m && !['text', 'sticker', 'blur', 'effect'].includes(m.type) && { label: 'Klibi değiştir…', act: () => replaceClip(c), disabled: lk },
    { label: 'Yeniden adlandır…', act: () => renameClip(c) },
    '-',
    { label: many ? `Seçilen ${state.picked.length} klibi dışa aktar…` : 'Seçilen klibi dışa aktar…', act: () => openExport(true) },
    m?.path && isDesktop() && { label: 'Dosya konumunu aç', act: () => window.sae.reveal(m.path) },
  ]);
}
function laneMenu(o) {
  PRO.showMenu(o.x, o.y, [
    { label: 'Yapıştır', key: 'Ctrl+V', act: pasteClips, disabled: !clipBoard },
    { label: 'Tüm klipleri seç', key: 'Ctrl+A', act: () => selectMany(state.clips.filter((c) => !locked(c)).map((c) => c.id)) },
    o.trackId && { label: 'Bu katmandaki klipleri seç', act: () => selectMany(state.clips.filter((c) => c.trackId === o.trackId).map((c) => c.id)) },
    { label: 'Oynatma kafasından sonrakileri seç', act: () => selectMany(state.clips.filter((c) => c.start >= state.time - 1e-3 && !locked(c)).map((c) => c.id)) },
    '-',
    { label: 'İşaret ekle / kaldır', key: 'M', act: addMarker },
    { label: 'Önceki işarete git', act: () => seekMarker(-1), disabled: !state.markers.length },
    { label: 'Sonraki işarete git', act: () => seekMarker(1), disabled: !state.markers.length },
    { label: 'Tüm işaretleri sil', act: () => edit(() => { state.markers = []; }), disabled: !state.markers.length },
    '-',
    { label: 'Yeni video katmanı', act: () => edit(() => addTrack('video')) },
    { label: 'Yeni ses katmanı', act: () => edit(() => addTrack('audio')) },
    { label: 'Yakalama', key: 'N', on: state.snap, act: () => $('#snapBtn').click() },
  ]);
}
function trackMenu(o) {
  const t = track(o.trackId);
  if (!t) return;
  const n = state.clips.filter((c) => c.trackId === t.id).length;
  PRO.showMenu(o.x, o.y, [
    { label: 'Yeniden adlandır…', act: () => renameTrack(t) },
    { label: t.locked ? 'Kilidi aç' : 'Katmanı kilitle', on: !!t.locked, act: () => edit(() => { t.locked = !t.locked; }) },
    t.kind === 'video' && { label: t.hidden ? 'Katmanı göster' : 'Katmanı gizle', on: !!t.hidden, act: () => edit(() => { t.hidden = !t.hidden; }) },
    { label: t.muted ? 'Sesi aç' : 'Sesi kapat', on: !!t.muted, act: () => edit(() => { t.muted = !t.muted; }) },
    { label: 'Katmandaki klipleri seç', act: () => selectMany(state.clips.filter((c) => c.trackId === t.id).map((c) => c.id)), disabled: !n },
    '-',
    { label: 'Katmanı sil', act: () => { edit(() => { state.clips = state.clips.filter((c) => c.trackId !== t.id); state.tracks = state.tracks.filter((x) => x.id !== t.id); }); select(null); toast(n ? `${t.name} ve içindeki ${n} klip silindi. Geri almak için Ctrl+Z.` : `${t.name} silindi.`); } },
  ]);
}
function rulerMenu(o) {
  PRO.showMenu(o.x, o.y, [
    { label: 'Buraya işaret ekle / kaldır', act: () => { engine.seek(o.t); addMarker(); } },
    { label: 'Önceki işarete git', act: () => seekMarker(-1), disabled: !state.markers.length },
    { label: 'Sonraki işarete git', act: () => seekMarker(1), disabled: !state.markers.length },
    { label: 'Tüm işaretleri sil', act: () => edit(() => { state.markers = []; }), disabled: !state.markers.length },
  ]);
}
on('ctx', (o) => {
  if (o.kind === 'clip') { const c = clip(o.clipId); if (c) clipMenu(c, o.x, o.y); }
  else if (o.kind === 'lane') laneMenu(o);
  else if (o.kind === 'track') trackMenu(o);
  else if (o.kind === 'ruler') rulerMenu(o);
});
// Oynatıcıda sağ tık: seçili görüntünün menüsü
$('#stage').addEventListener('contextmenu', (e) => {
  e.preventDefault();
  const a = activeVisual();
  if (a) clipMenu(a.c, e.clientX, e.clientY);
  else PRO.showMenu(e.clientX, e.clientY, [
    { label: 'Yapıştır', key: 'Ctrl+V', act: pasteClips, disabled: !clipBoard },
    { label: 'İşaret ekle / kaldır', key: 'M', act: addMarker },
    { label: 'Bu kareyi kapak yap', act: async () => { coverBlob = await (canFrameExport() ? frameBlob(state.time).catch(() => FR.coverBlob(state.time)) : FR.coverBlob(state.time)); edit(() => { state.project.cover = { t: state.time }; }); toast('Kapak resmi seçildi.'); } },
  ]);
});
// Medya kutusunda sağ tık
binList.addEventListener('contextmenu', (e) => {
  const it = e.target.closest('[data-media]');
  if (!it) return;
  e.preventDefault();
  const m = media(it.dataset.media);
  if (!m) return;
  const n = state.clips.filter((c) => c.mediaId === m.id).length;
  PRO.showMenu(e.clientX, e.clientY, [
    { label: 'Oynatma kafasına ekle', act: () => placeMedia(m, null, state.time), disabled: !m.ready },
    { label: 'Yeni katmana ekle', act: () => placeMedia(m, null, state.time, true), disabled: !m.ready },
    { label: 'Yeniden adlandır…', act: () => renameMedia(m) },
    { label: 'Timeline\'daki kliplerini seç', act: () => selectMany(state.clips.filter((c) => c.mediaId === m.id).map((c) => c.id)), disabled: !n },
    m.path && isDesktop() && { label: 'Dosya konumunu aç', act: () => window.sae.reveal(m.path) },
    '-',
    { label: n ? `Kutudan kaldır (önce ${n} klibi sil)` : 'Kutudan kaldır', act: () => removeMedia(m.id), disabled: n > 0 },
  ]);
});
