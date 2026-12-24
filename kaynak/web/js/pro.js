// SarıAiEdit — ek özellikler için arayüz parçaları:
// ayna, kırpma, karıştırma modu, maske, gelişmiş renk (HSL, eğriler, renk tekerleği, LUT), klip animasyonları,
// efekt kutusu ve sağ tık menüsü. app.js bu dosyadaki HTML üreticilerini ve bağlayıcıları kullanır.
import { state, clip, media, edit, checkpoint, commit, emit, uid } from './store.js';
import { paintThumb } from './fx-thumbs.js';
import { HSL_COLORS, WHEELS, CURVE_CH, parseCube, curveTable } from './grade.js';
import { ANIM_IN, ANIM_OUT, ANIM_LOOP } from './anim.js';
import { EFFECTS, effectById, applyEffect } from './effects.js';
import { MASKS } from './engine.js';
import * as engine from './engine.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const ICON = (n) => `<svg class="ic"><use href="#i-${n}"/></svg>`;
const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

export const BLENDS = [
  ['normal', 'Normal'], ['multiply', 'Çarp (koyulaştır)'], ['screen', 'Ekran (aydınlat)'], ['overlay', 'Bindirme'],
  ['darken', 'Koyulaştır'], ['lighten', 'Aydınlat'], ['color-dodge', 'Renk soldurma'], ['color-burn', 'Renk yakma'],
  ['hard-light', 'Sert ışık'], ['soft-light', 'Yumuşak ışık'], ['difference', 'Fark'], ['exclusion', 'Dışlama'],
  ['hue', 'Ton'], ['saturation', 'Doygunluk'], ['color', 'Renk'], ['luminosity', 'Parlaklık'], ['lighter', 'Ekle (parlat)'],
];

// ---------- Düzenle: ayna, döndür, kırp, karıştırma ----------
export function editInspector(c, slider) {
  const cr = c.crop;
  return `<h4>Düzenle</h4>
    <div class="row-btns edit-btns">
      <button class="btn ghost sm${c.flipH ? ' on' : ''}" id="eFlipH" title="Yatay ayna (H)">${ICON('flip')} Ayna</button>
      <button class="btn ghost sm${c.flipV ? ' on' : ''}" id="eFlipV" title="Dikey ters çevir">${ICON('flip')} Dikey çevir</button>
      <button class="btn ghost sm" id="eRot90" title="90 derece döndür">↻ 90°</button>
      <button class="btn ghost sm${cr ? ' on' : ''}" id="eCrop">${ICON('crop')} Kırp</button>
    </div>
    ${cr ? `<div class="crop-box">
      <div class="row-btns crop-ratios">${['serbest', '16:9', '9:16', '1:1', '4:3', '3:4', '21:9'].map((r) => `<button class="btn ghost sm" data-cr="${r}">${r === 'serbest' ? 'Serbest' : r}</button>`).join('')}</div>
      ${slider('crop.l', 'Soldan', 0, 45, 0.5, '%', 100)}
      ${slider('crop.r', 'Sağdan', 0, 45, 0.5, '%', 100)}
      ${slider('crop.t', 'Üstten', 0, 45, 0.5, '%', 100)}
      ${slider('crop.b', 'Alttan', 0, 45, 0.5, '%', 100)}
      <button class="btn ghost sm" id="cropOff">Kırpmayı kaldır</button>
    </div>` : ''}
    <label class="field col"><span>Karıştırma modu</span><select id="eBlend">${BLENDS.map(([v, n]) => `<option value="${v}"${(c.blend || 'normal') === v ? ' selected' : ''}>${n}</option>`).join('')}</select></label>`;
}
export function bindEdit(rerender) {
  const c = () => clip(state.selected);
  $('#eFlipH')?.addEventListener('click', () => { edit(() => { c().flipH = !c().flipH; }); rerender(); });
  $('#eFlipV')?.addEventListener('click', () => { edit(() => { c().flipV = !c().flipV; }); rerender(); });
  $('#eRot90')?.addEventListener('click', () => { edit(() => { const x = c(); x.rot = ((Math.round((x.rot || 0) / 90) * 90 + 90 + 180) % 360 + 360) % 360 - 180; }); rerender(); });
  $('#eCrop')?.addEventListener('click', () => { edit(() => { const x = c(); x.crop = x.crop ? null : { l: 0, r: 0, t: 0, b: 0 }; if (!x.crop) delete x.crop; }); rerender(); });
  $('#cropOff')?.addEventListener('click', () => { edit(() => { delete c().crop; }); rerender(); });
  $$('[data-cr]').forEach((b) => b.addEventListener('click', () => {
    const x = c(), m = media(x.mediaId);
    const sw = m.width || 16, sh = m.height || 9;
    edit(() => {
      if (b.dataset.cr === 'serbest') { x.crop = { l: 0, r: 0, t: 0, b: 0 }; return; }
      const [a, d] = b.dataset.cr.split(':').map(Number), want = a / d, have = sw / sh;
      if (have > want) { const f = (1 - want / have) / 2; x.crop = { l: f, r: f, t: 0, b: 0 }; }
      else { const f = (1 - have / want) / 2; x.crop = { l: 0, r: 0, t: f, b: f }; }
    });
    rerender();
  }));
  $('#eBlend')?.addEventListener('change', (e) => { edit(() => { const x = c(); if (e.target.value === 'normal') delete x.blend; else x.blend = e.target.value; }); engine.invalidate(); });
}

// ---------- Maske ----------
export function maskInspector(c, slider) {
  const M = c.mask;
  return `<h4>Maske</h4>
    <div class="mask-grid"><button class="mask-tile${!M ? ' on' : ''}" data-mask="">${maskIcon('')}<span>Yok</span></button>${MASKS.map((k) => `<button class="mask-tile${M && M.type === k.id ? ' on' : ''}" data-mask="${k.id}">${maskIcon(k.id)}<span>${k.name}</span></button>`).join('')}</div>
    ${M ? `${slider('mask.x', 'Yatay konum', -100, 100, 1, '%', 100)}
      ${slider('mask.y', 'Dikey konum', -100, 100, 1, '%', 100)}
      ${M.type !== 'line' ? slider('mask.w', M.type === 'mirror' ? 'Genişlik' : 'Genişlik', 5, 200, 1, '%', 100) : ''}
      ${M.type !== 'line' && M.type !== 'mirror' ? slider('mask.h', 'Yükseklik', 5, 200, 1, '%', 100) : M.type === 'mirror' ? slider('mask.h', 'Şerit kalınlığı', 5, 200, 1, '%', 100) : ''}
      ${slider('mask.rot', 'Döndürme', -180, 180, 1, '°', 1)}
      ${slider('mask.feather', 'Kenar yumuşaklığı', 0, 100, 1, '%', 100)}
      ${M.type === 'rect' ? slider('mask.round', 'Köşe yuvarlaklığı', 0, 100, 1, '%', 100) : ''}
      <label class="field check"><span>Maskeyi ters çevir</span><input type="checkbox" id="mInv"${M.invert ? ' checked' : ''}></label>` : ''}`;
}
function maskIcon(id) {
  const p = {
    '': '<circle cx="12" cy="12" r="8" stroke-dasharray="2 2"/><path d="M6 18L18 6"/>',
    line: '<path d="M3 13h18"/><rect x="3" y="13" width="18" height="7" fill="currentColor" opacity=".35" stroke="none"/>',
    mirror: '<rect x="3" y="8" width="18" height="8" fill="currentColor" opacity=".35"/>',
    circle: '<circle cx="12" cy="12" r="7" fill="currentColor" opacity=".35"/>',
    rect: '<rect x="5" y="6" width="14" height="12" rx="2" fill="currentColor" opacity=".35"/>',
    heart: '<path d="M12 19s-7-4.5-7-9.5A3.6 3.6 0 0112 7a3.6 3.6 0 017 2.5C19 14.5 12 19 12 19z" fill="currentColor" opacity=".35"/>',
    star: '<path d="M12 3.5l2.5 5.3 5.8.7-4.3 4 1.2 5.8L12 16.4l-5.2 2.9L8 13.5l-4.3-4 5.8-.7z" fill="currentColor" opacity=".35"/>',
  }[id];
  return `<svg viewBox="0 0 24 24" class="ic">${p}</svg>`;
}
export function bindMask(rerender) {
  $$('[data-mask]').forEach((b) => b.addEventListener('click', () => {
    const c = clip(state.selected), t = b.dataset.mask;
    edit(() => {
      if (!t) delete c.mask;
      else c.mask = { x: 0, y: 0, w: 0.6, h: 0.6, rot: 0, feather: 0.05, round: 0, invert: false, ...(c.mask || {}), type: t };
    });
    engine.invalidate(); rerender();
  }));
  $('#mInv')?.addEventListener('change', (e) => { edit(() => { clip(state.selected).mask.invert = e.target.checked; }); engine.invalidate(); });
}

// ---------- Animasyon (giriş / çıkış / döngü) ----------
let animTab = 'in';
export function animInspector(c) {
  const A = c.anim || {};
  const list = animTab === 'in' ? ANIM_IN : animTab === 'out' ? ANIM_OUT : ANIM_LOOP;
  const cur = A[animTab] && A[animTab].type;
  const dur = animTab === 'loop' ? (A.loop?.speed || 1) : (A[animTab]?.dur || 0.5);
  return `<h4>Animasyon</h4>
    <div class="seg seg3">${[['in', 'Giriş'], ['out', 'Çıkış'], ['loop', 'Döngü']].map(([k, n]) => `<button data-at="${k}" class="${animTab === k ? 'on' : ''}">${n}${A[k] && A[k].type ? ' •' : ''}</button>`).join('')}</div>
    <div class="anim-grid"><button class="btn ghost sm${!cur ? ' on' : ''}" data-an="">Yok</button>${list.map((a) => `<button class="btn ghost sm${cur === a.id ? ' on' : ''}" data-an="${a.id}">${esc(a.name)}</button>`).join('')}</div>
    ${cur ? `<label class="field"><span>${animTab === 'loop' ? 'Hız' : 'Süre'}</span><input type="range" id="anDur" min="${animTab === 'loop' ? 0.2 : 0.1}" max="${animTab === 'loop' ? 4 : 3}" step="0.05" value="${dur}"><output id="anDurO">${animTab === 'loop' ? dur.toFixed(2).replace('.', ',') + 'x' : dur.toFixed(2).replace('.', ',') + ' sn'}</output></label>` : ''}`;
}
export function bindAnim(rerender) {
  $$('[data-at]').forEach((b) => b.addEventListener('click', () => { animTab = b.dataset.at; rerender(); }));
  $$('[data-an]').forEach((b) => b.addEventListener('click', () => {
    const c = clip(state.selected), t = b.dataset.an;
    edit(() => {
      const A = c.anim ? { ...c.anim } : {};
      if (!t) delete A[animTab];
      else A[animTab] = animTab === 'loop' ? { type: t, speed: A.loop?.speed || 1 } : { type: t, dur: A[animTab]?.dur || Math.min(0.6, c.dur / 3) };
      if (Object.keys(A).length) c.anim = A; else delete c.anim;
    });
    // önizleme: giriş için başa, çıkış için sona yakın oynat
    if (t) {
      const at = animTab === 'out' ? Math.max(c.start, c.start + c.dur - (c.anim.out.dur || 0.5) - 0.3) : c.start;
      engine.seek(at); engine.play();
      setTimeout(() => engine.pause(), Math.min(2500, ((animTab === 'loop' ? 2 : (c.anim[animTab].dur || 0.5) + 0.6)) * 1000));
    }
    rerender();
  }));
  let editing = false;
  $('#anDur')?.addEventListener('input', (e) => {
    const c = clip(state.selected);
    if (!c?.anim?.[animTab]) return;
    if (!editing) { checkpoint(); editing = true; }
    const v = Number(e.target.value);
    if (animTab === 'loop') c.anim.loop.speed = v; else c.anim[animTab].dur = v;
    $('#anDurO').textContent = v.toFixed(2).replace('.', ',') + (animTab === 'loop' ? 'x' : ' sn');
    engine.invalidate();
  });
  $('#anDur')?.addEventListener('change', () => { editing = false; commit(); });
}

// ---------- Gelişmiş renk ----------
let gradeTab = 'hsl', hslSel = 'red', curveSel = 'rgb';
const G = (c) => (c.grade ||= {});
export function gradeInspector(c) {
  const gr = c.grade || {};
  const hv = (gr.hsl && gr.hsl[hslSel]) || {};
  const luts = Object.entries(state.luts);
  return `<h4>Gelişmiş renk ayarı</h4>
    <div class="seg seg4">${[['hsl', 'HSL'], ['curve', 'Eğriler'], ['wheel', 'Renk tekerleği'], ['lut', 'LUT']].map(([k, n]) => `<button data-gt="${k}" class="${gradeTab === k ? 'on' : ''}">${n}</button>`).join('')}</div>
    ${gradeTab === 'hsl' ? `<div class="hsl-dots">${HSL_COLORS.map((h) => `<button class="hsl-dot${hslSel === h.id ? ' on' : ''}${gr.hsl && gr.hsl[h.id] && (gr.hsl[h.id].h || gr.hsl[h.id].s || gr.hsl[h.id].l) ? ' set' : ''}" data-hc="${h.id}" title="${h.name}" style="--c:${h.css}"></button>`).join('')}</div>
      ${['h', 's', 'l'].map((k) => `<label class="field"><span>${{ h: 'Ton', s: 'Doygunluk', l: 'Parlaklık' }[k]}</span><input type="range" data-hsl="${k}" min="-100" max="100" step="1" value="${Math.round((hv[k] || 0) * 100)}"><output>${Math.round((hv[k] || 0) * 100)}</output></label>`).join('')}
      <p class="hint">Yalnızca seçtiğin rengi değiştirir. Örneğin gökyüzünü daha mavi, yeşillikleri daha canlı yapabilirsin.</p>` : ''}
    ${gradeTab === 'curve' ? `<div class="hsl-dots">${CURVE_CH.map((h) => `<button class="hsl-dot ch${curveSel === h.id ? ' on' : ''}" data-cc="${h.id}" title="${h.name}" style="--c:${h.css}"></button>`).join('')}<span class="muted">${CURVE_CH.find((x) => x.id === curveSel).name}</span></div>
      <canvas id="gCurve" class="g-curve" width="480" height="480"></canvas>
      <p class="hint">Boş yere tıklayınca nokta eklenir, noktayı sürükleyerek eğriyi değiştirirsin, çift tıklayınca silinir.</p>` : ''}
    ${gradeTab === 'wheel' ? `<div class="g-wheels">${WHEELS.map((w) => { const v = (gr.wheels && gr.wheels[w.id]) || {}; return `<div class="g-wheel"><canvas width="200" height="200" data-wh="${w.id}"></canvas><span>${w.name}</span><input type="range" data-wl="${w.id}" min="-100" max="100" step="1" value="${Math.round((v.lum || 0) * 100)}" title="Parlaklık"></div>`; }).join('')}</div>
      <p class="hint">Tekerlekte sürükleyerek o bölgeye renk ver. Alttaki çubuk o bölgenin parlaklığıdır.</p>` : ''}
    ${gradeTab === 'lut' ? `<label class="field col"><span>LUT</span><select id="gLut"><option value="">Yok</option>${luts.map(([id, l]) => `<option value="${id}"${gr.lut === id ? ' selected' : ''}>${esc(l.name)}</option>`).join('')}</select></label>
      <button class="btn ghost sm" id="gLutImp">${ICON('upload')} LUT dosyası içe aktar (.cube)</button>
      ${gr.lut ? `<label class="field"><span>Yoğunluk</span><input type="range" id="gLutAmt" min="0" max="100" step="1" value="${Math.round((gr.lutAmt ?? 1) * 100)}"><output>${Math.round((gr.lutAmt ?? 1) * 100)}%</output></label>` : ''}
      <p class="hint">Hazır renk görünümleri (.cube) yükleyebilirsin. Bir kez yüklenen LUT tüm kliplerde seçilebilir ve projeyle birlikte kaydedilir.</p>` : ''}
    <div class="row-btns"><button class="btn ghost sm" id="gReset">Renk ayarını sıfırla</button><button class="btn ghost sm" id="gAll">Tümüne uygula</button></div>`;
}
export function bindGrade(rerender, toast) {
  const cur = () => clip(state.selected);
  $$('[data-gt]').forEach((b) => b.addEventListener('click', () => { gradeTab = b.dataset.gt; rerender(); }));
  $$('[data-hc]').forEach((b) => b.addEventListener('click', () => { hslSel = b.dataset.hc; rerender(); }));
  $$('[data-cc]').forEach((b) => b.addEventListener('click', () => { curveSel = b.dataset.cc; rerender(); }));
  let editing = false;
  const begin = () => { if (!editing) { checkpoint(); editing = true; } };
  const end = () => { if (editing) { editing = false; commit(); } };
  $$('[data-hsl]').forEach((inp) => {
    inp.addEventListener('input', () => {
      begin();
      const g = G(cur()); g.hsl ||= {}; g.hsl[hslSel] ||= {};
      g.hsl[hslSel][inp.dataset.hsl] = Number(inp.value) / 100;
      inp.nextElementSibling.textContent = inp.value;
      engine.invalidate();
    });
    inp.addEventListener('change', end);
  });
  // eğri düzenleyici
  const cv = $('#gCurve');
  if (cv) {
    const pts = () => { const g = G(cur()); g.curves ||= {}; return (g.curves[curveSel] ||= [[0, 0], [1, 1]]); };
    const peek = () => (cur()?.grade?.curves?.[curveSel]) || [[0, 0], [1, 1]]; // çizerken klibi değiştirme
    const draw = () => {
      const x = cv.getContext('2d'), W = cv.width, H = cv.height, P = peek();
      x.clearRect(0, 0, W, H);
      x.fillStyle = '#101115'; x.fillRect(0, 0, W, H);
      x.strokeStyle = '#2b2e36'; x.lineWidth = 1;
      for (let i = 1; i < 4; i++) { x.beginPath(); x.moveTo(i * W / 4, 0); x.lineTo(i * W / 4, H); x.moveTo(0, i * H / 4); x.lineTo(W, i * H / 4); x.stroke(); }
      x.strokeStyle = '#3a3e49'; x.beginPath(); x.moveTo(0, H); x.lineTo(W, 0); x.stroke();
      const tb = curveTable(P), col = CURVE_CH.find((h) => h.id === curveSel).css;
      x.strokeStyle = col; x.lineWidth = 3; x.beginPath();
      for (let i = 0; i < 256; i++) { const px = i / 255 * W, py = H - tb[i] * H; if (i) x.lineTo(px, py); else x.moveTo(px, py); }
      x.stroke();
      for (const [a, b] of P) { x.fillStyle = '#fff'; x.beginPath(); x.arc(a * W, H - b * H, 9, 0, Math.PI * 2); x.fill(); x.strokeStyle = col; x.lineWidth = 3; x.stroke(); }
    };
    draw();
    let dragI = -1;
    const at = (e) => { const r = cv.getBoundingClientRect(); return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / r.height))]; };
    cv.addEventListener('pointerdown', (e) => {
      begin();
      const [u, v] = at(e), P = pts();
      const r = cv.getBoundingClientRect(), tol = 14 / r.width;
      dragI = P.findIndex(([a, b]) => Math.hypot(a - u, b - v) < tol * 1.5);
      if (dragI < 0) { P.push([u, v]); P.sort((a, b) => a[0] - b[0]); dragI = P.findIndex((p) => p[0] === u && p[1] === v); }
      cv.setPointerCapture(e.pointerId);
      draw(); engine.invalidate();
    });
    cv.addEventListener('pointermove', (e) => {
      if (dragI < 0) return;
      const [u, v] = at(e), P = pts();
      const lo = dragI === 0 ? 0 : P[dragI - 1][0] + 0.01, hi = dragI === P.length - 1 ? 1 : P[dragI + 1][0] - 0.01;
      P[dragI] = [dragI === 0 || dragI === P.length - 1 ? P[dragI][0] : Math.min(hi, Math.max(lo, u)), v];
      draw(); engine.invalidate();
    });
    const up = () => { if (dragI >= 0) { dragI = -1; end(); } };
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    cv.addEventListener('dblclick', (e) => {
      const [u, v] = at(e), P = peek();
      const i = P.findIndex(([a, b]) => Math.hypot(a - u, b - v) < 0.05);
      if (i > 0 && i < P.length - 1) { edit(() => { pts().splice(i, 1); }); draw(); engine.invalidate(); }
    });
  }
  // renk tekerlekleri
  $$('[data-wh]').forEach((cw) => {
    const id = cw.dataset.wh;
    const val = () => { const g = G(cur()); g.wheels ||= {}; return (g.wheels[id] ||= { hue: 0, amt: 0, lum: 0 }); };
    const draw = () => {
      const x = cw.getContext('2d'), W = cw.width, R = W / 2 - 6;
      x.clearRect(0, 0, W, W);
      const cg = x.createConicGradient ? x.createConicGradient(0, W / 2, W / 2) : null;
      if (cg) { for (let i = 0; i <= 12; i++) cg.addColorStop(i / 12, `hsl(${i * 30},85%,55%)`); x.fillStyle = cg; }
      else x.fillStyle = '#888';
      x.beginPath(); x.arc(W / 2, W / 2, R, 0, Math.PI * 2); x.fill();
      const rg = x.createRadialGradient(W / 2, W / 2, 0, W / 2, W / 2, R);
      rg.addColorStop(0, 'rgba(40,40,44,1)'); rg.addColorStop(1, 'rgba(40,40,44,0)');
      x.fillStyle = rg; x.beginPath(); x.arc(W / 2, W / 2, R, 0, Math.PI * 2); x.fill();
      const v = cur()?.grade?.wheels?.[id] || { hue: 0, amt: 0 }, a = v.hue * Math.PI / 180;
      const px = W / 2 + Math.cos(a) * v.amt * R, py = W / 2 + Math.sin(a) * v.amt * R;
      x.strokeStyle = '#fff'; x.lineWidth = 3; x.beginPath(); x.arc(px, py, 9, 0, Math.PI * 2); x.stroke();
    };
    draw();
    let on = false;
    const set = (e) => {
      const r = cw.getBoundingClientRect(), dx = e.clientX - r.left - r.width / 2, dy = e.clientY - r.top - r.height / 2;
      const R = r.width / 2 - 3, d = Math.min(1, Math.hypot(dx, dy) / R);
      const v = val(); v.amt = d < 0.04 ? 0 : d; v.hue = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360;
      draw(); engine.invalidate();
    };
    cw.addEventListener('pointerdown', (e) => { on = true; begin(); cw.setPointerCapture(e.pointerId); set(e); });
    cw.addEventListener('pointermove', (e) => { if (on) set(e); });
    cw.addEventListener('pointerup', () => { on = false; end(); });
    cw.addEventListener('dblclick', () => { edit(() => { const v = val(); v.amt = 0; }); draw(); engine.invalidate(); });
  });
  $$('[data-wl]').forEach((inp) => {
    inp.addEventListener('input', () => { begin(); const g = G(cur()); g.wheels ||= {}; (g.wheels[inp.dataset.wl] ||= { hue: 0, amt: 0, lum: 0 }).lum = Number(inp.value) / 100; engine.invalidate(); });
    inp.addEventListener('change', end);
  });
  $('#gLut')?.addEventListener('change', (e) => { edit(() => { const g = G(cur()); g.lut = e.target.value || null; if (g.lutAmt == null) g.lutAmt = 1; }); engine.invalidate(); rerender(); });
  $('#gLutAmt')?.addEventListener('input', (e) => { begin(); G(cur()).lutAmt = Number(e.target.value) / 100; e.target.nextElementSibling.textContent = e.target.value + '%'; engine.invalidate(); });
  $('#gLutAmt')?.addEventListener('change', end);
  $('#gLutImp')?.addEventListener('click', () => importLut((id) => { edit(() => { const g = G(cur()); g.lut = id; g.lutAmt = 1; }); engine.invalidate(); rerender(); }, toast));
  $('#gReset')?.addEventListener('click', () => { edit(() => { delete cur().grade; }); engine.invalidate(); rerender(); });
  $('#gAll')?.addEventListener('click', () => {
    const src = cur(); if (!src) return;
    let n = 0;
    edit(() => { for (const c of state.clips) { const m = media(c.mediaId); if (c !== src && m && (m.type === 'video' || m.type === 'image')) { c.grade = src.grade ? JSON.parse(JSON.stringify(src.grade)) : undefined; if (!c.grade) delete c.grade; n++; } } });
    engine.invalidate();
    toast(`Renk ayarı ${n} klibe daha uygulandı.`);
  });
}
// .cube dosyası seçtirip state.luts'a ekler
export function importLut(done, toast) {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = '.cube';
  inp.onchange = async () => {
    const f = inp.files[0];
    if (!f) return;
    try {
      const L = parseCube(await f.text(), f.name.replace(/\.cube$/i, ''));
      const id = uid('lut');
      state.luts[id] = L;
      toast(`LUT yüklendi: ${L.name}`);
      done?.(id);
    } catch (err) { toast(err.message || 'LUT okunamadı.'); }
  };
  inp.click();
}

// ---------- Efekt klibi ayarları ----------
export function effectInspector(c, slider) {
  const e = effectById(c.effect?.id);
  return `<h3>${ICON('sparkle')}<span>${esc(e.name)}</span></h3>
    <dl class="stats"><div><dt>Başlangıç</dt><dd data-v="start"></dd></div><div><dt>Süre</dt><dd data-v="dur"></dd></div><div><dt>Katman</dt><dd data-v="track"></dd></div></dl>
    <h4>Efekt</h4>
    <label class="field col"><span>Efekt türü</span><select id="effSel">${EFFECTS.map((x) => `<option value="${x.id}"${x.id === e.id ? ' selected' : ''}>${esc(x.cat)} · ${esc(x.name)}</option>`).join('')}</select></label>
    ${slider('effect.amt', 'Yoğunluk', 0, 100, 1, '%', 100)}
    ${slider('effect.speed', 'Hız', 10, 300, 1, '%', 100)}
    <p class="hint">Efekt, bu katmanın altındaki tüm görüntüyü etkiler. Süresini timeline'da kenarlarından çekerek değiştirebilirsin.</p>
    <div class="insp-actions"><button class="btn ghost" id="iSplit">${ICON('split')} Böl</button><button class="btn ghost danger" id="iDel">${ICON('trash')} Sil</button></div>`;
}
export function bindEffect(rerender) {
  $('#effSel')?.addEventListener('change', (e) => { edit(() => { clip(state.selected).effect.id = e.target.value; }); engine.invalidate(); rerender(); });
}

// ---------- Efekt kutusu (sol panel) ----------
let effCat = 'Tümü', effAnim = null;
const paintEff = (cv, id, t) => paintThumb(cv, id, t);
export function renderEffectPane(onPick) {
  const cats = ['Tümü', ...new Set(EFFECTS.map((e) => e.cat))];
  $('#effCats').innerHTML = cats.map((c) => `<button class="${c === effCat ? 'on' : ''}" data-ecat="${esc(c)}">${esc(c)}</button>`).join('');
  const list = EFFECTS.filter((e) => effCat === 'Tümü' || e.cat === effCat);
  const grid = $('#effectGrid');
  const sel = clip(state.selected);
  grid.innerHTML = list.map((e) => `<button class="fx-tile${sel && sel.effect && sel.effect.id === e.id ? ' on' : ''}" draggable="true" data-eff="${e.id}" title="${esc(e.name)}"><canvas width="192" height="108" data-ecv="${e.id}"></canvas><span>${esc(e.name)}</span></button>`).join('');
  $$('[data-ecv]', grid).forEach((cv) => paintEff(cv, cv.dataset.ecv, null));
  $$('[data-ecat]').forEach((b) => b.addEventListener('click', () => { effCat = b.dataset.ecat; renderEffectPane(onPick); }));
  $$('[data-eff]', grid).forEach((b) => {
    b.addEventListener('click', () => onPick(b.dataset.eff));
    b.addEventListener('dragstart', (e) => { e.dataTransfer.setData('application/x-sae-effect', b.dataset.eff); e.dataTransfer.effectAllowed = 'copy'; });
    // üstüne gelince canlı önizleme
    b.addEventListener('pointerenter', () => {
      const cv = $('canvas', b), t0 = performance.now();
      cancelAnimationFrame(effAnim);
      const loop = () => { paintEff(cv, b.dataset.eff, (performance.now() - t0) / 1000); effAnim = requestAnimationFrame(loop); };
      loop();
    });
    b.addEventListener('pointerleave', () => { cancelAnimationFrame(effAnim); paintEff($('canvas', b), b.dataset.eff, null); });
  });
}

// ---------- Sağ tık menüsü ----------
// items: { label, key, act, disabled, on, sub: [...] } ya da '-'
let menuEl = null;
export function showMenu(x, y, items) {
  hideMenu();
  menuEl = $('#ctxMenu');
  menuEl.innerHTML = '';
  menuEl.append(buildMenu(items));
  menuEl.hidden = false;
  const r = menuEl.firstChild.getBoundingClientRect();
  menuEl.style.left = Math.min(x, innerWidth - r.width - 6) + 'px';
  menuEl.style.top = Math.min(y, innerHeight - r.height - 6) + 'px';
  const me = menuEl;
  setTimeout(() => {
    if (menuEl !== me) return; // menü bu arada kapandıysa dinleyici bırakma
    addEventListener('pointerdown', outside, true);
    addEventListener('keydown', escKey, true);
    addEventListener('blur', hideMenu);
  });
}
function buildMenu(items) {
  const ul = document.createElement('div');
  ul.className = 'ctx-list';
  for (const it of items) {
    if (!it) continue;
    if (it === '-') { const s = document.createElement('div'); s.className = 'ctx-sep'; ul.append(s); continue; }
    const b = document.createElement('button');
    b.className = 'ctx-item' + (it.sub ? ' has-sub' : '') + (it.on ? ' on' : '');
    b.disabled = !!it.disabled;
    b.innerHTML = `<span class="ctx-check">${it.on ? '✓' : ''}</span><span class="ctx-l">${esc(it.label)}</span><kbd>${esc(it.key || '')}</kbd>${it.sub ? '<i class="ctx-arrow">›</i>' : ''}`;
    if (it.sub) {
      const sub = buildMenu(it.sub);
      sub.classList.add('ctx-sub');
      b.append(sub);
      b.addEventListener('pointerenter', () => {
        sub.style.left = ''; sub.style.right = ''; sub.style.top = '';
        const r = sub.getBoundingClientRect();
        if (r.right > innerWidth) { sub.style.left = 'auto'; sub.style.right = '100%'; }
        if (r.bottom > innerHeight) sub.style.top = `${innerHeight - r.bottom - 4}px`;
      });
    } else b.addEventListener('click', (e) => { e.stopPropagation(); hideMenu(); it.act?.(); });
    ul.append(b);
  }
  return ul;
}
function outside(e) { if (menuEl && !menuEl.contains(e.target)) hideMenu(); }
function escKey(e) { if (menuEl && e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); hideMenu(); } }
export function hideMenu() {
  if (!menuEl) return;
  menuEl.hidden = true; menuEl.innerHTML = '';
  menuEl = null;
  removeEventListener('pointerdown', outside, true);
  removeEventListener('keydown', escKey, true);
  removeEventListener('blur', hideMenu);
}

// ---------- Ad sorma penceresi (Electron'da prompt() çalışmaz) ----------
export function askName(title, value, label = 'Yeni ad') {
  return new Promise((resolve) => {
    const dlg = $('#nameDlg'), inp = $('#nInput');
    $('#nTitle').textContent = title; $('#nLabel').textContent = label;
    inp.value = value || '';
    dlg.hidden = false;
    setTimeout(() => { inp.focus(); inp.select(); });
    const finish = (v) => { dlg.hidden = true; ok.removeEventListener('click', onOk); inp.removeEventListener('keydown', onKey); closes.forEach((b) => b.removeEventListener('click', onCancel)); resolve(v); };
    const ok = $('#nOk'), closes = $$('#nameDlg [data-close]');
    const onOk = () => finish(inp.value.trim() || null);
    const onCancel = () => finish(null);
    const onKey = (e) => { if (e.key === 'Enter') { e.preventDefault(); onOk(); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onCancel(); } };
    ok.addEventListener('click', onOk);
    inp.addEventListener('keydown', onKey);
    closes.forEach((b) => b.addEventListener('click', onCancel));
  });
}
export { emit };
