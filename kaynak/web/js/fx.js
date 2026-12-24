// SarıAiEdit — renk filtreleri, klip geçişleri ve geçiş sesleri.
// Bu dosya yalnızca tuval (canvas 2D) ve WebAudio kullanır, başka kütüphaneye bağlı değildir.

// ---------- Filtreler ----------
// b: parlaklık, c: kontrast, s: doygunluk (çarpan, 1 = değişmez), h: ton kaydırma (derece),
// sepia / gray: 0..1, temp: -1 (soğuk) .. 1 (sıcak), fade: soluklaştırma 0..1, vig: kenar karartma 0..1
const N = { b: 1, c: 1, s: 1, h: 0, sepia: 0, gray: 0, temp: 0, fade: 0, vig: 0 };
export const FILTERS = [
  { id: 'none', name: 'Yok', p: {} },
  { id: 'vivid', name: 'Canlı', p: { c: 1.1, s: 1.45 } },
  { id: 'warm', name: 'Sıcak', p: { temp: 0.5, s: 1.1 } },
  { id: 'cool', name: 'Soğuk', p: { temp: -0.5, s: 0.95 } },
  { id: 'golden', name: 'Altın saat', p: { temp: 0.75, s: 1.2, b: 1.05 } },
  { id: 'cinema', name: 'Sinema', p: { c: 1.2, s: 0.85, temp: -0.18, vig: 0.35, b: 0.95 } },
  { id: 'drama', name: 'Dramatik', p: { c: 1.45, s: 1.1, vig: 0.55, b: 0.92 } },
  { id: 'faded', name: 'Soluk', p: { fade: 0.5, s: 0.75, c: 0.9 } },
  { id: 'pastel', name: 'Pastel', p: { s: 0.65, b: 1.1, fade: 0.3, c: 0.9 } },
  { id: 'vintage', name: 'Eski film', p: { sepia: 0.55, c: 0.9, fade: 0.35, vig: 0.4 } },
  { id: 'retro', name: 'Retro', p: { sepia: 0.3, s: 1.3, c: 1.1, temp: 0.3 } },
  { id: 'mint', name: 'Nane', p: { h: 15, s: 0.9, temp: -0.2, b: 1.05 } },
  { id: 'night', name: 'Gece', p: { temp: -0.6, b: 0.8, s: 0.8, h: -10 } },
  { id: 'bw', name: 'Siyah beyaz', p: { gray: 1, c: 1.15 } },
  { id: 'noir', name: 'Kara film', p: { gray: 1, c: 1.5, b: 0.9, vig: 0.6 } },
];
export const filterById = (id) => FILTERS.find((f) => f.id === id) || FILTERS[0];

// Klip ayarları: hazır filtre + yoğunluk + elle ayarlar (-1..1, bulanıklık/soluk/vinyet 0..1)
export const FX_DEFAULT = { preset: 'none', amount: 1, bright: 0, contrast: 0, sat: 0, temp: 0, hue: 0, fade: 0, vig: 0, blur: 0 };
export const fxActive = (fx) => !!fx && Object.keys(FX_DEFAULT).some((k) => k !== 'amount' && fx[k] !== FX_DEFAULT[k]);

// Etkin değerleri hesapla
export function fxParams(fx) {
  const f = { ...FX_DEFAULT, ...(fx || {}) };
  const pr = { ...N, ...filterById(f.preset).p };
  const a = f.amount;
  const q = {};
  for (const k of Object.keys(N)) q[k] = N[k] + (pr[k] - N[k]) * a;
  q.b *= 1 + f.bright * 0.5;
  q.c *= 1 + f.contrast * 0.6;
  q.s = Math.max(0, q.s * (1 + f.sat));
  q.h += f.hue * 180;
  q.temp = Math.max(-1, Math.min(1, q.temp + f.temp));
  q.fade = Math.max(0, Math.min(1, q.fade + f.fade));
  q.vig = Math.max(0, Math.min(1, q.vig + f.vig));
  q.blur = f.blur;
  return q;
}

// Tuval ve CSS için aynı filtre dizesi
export function filterString(q, W = 1920, extraBlur = 0) {
  const parts = [];
  if (Math.abs(q.b - 1) > 0.001) parts.push(`brightness(${q.b.toFixed(3)})`);
  if (Math.abs(q.c - 1) > 0.001) parts.push(`contrast(${q.c.toFixed(3)})`);
  if (Math.abs(q.s - 1) > 0.001) parts.push(`saturate(${q.s.toFixed(3)})`);
  if (Math.abs(q.h) > 0.1) parts.push(`hue-rotate(${q.h.toFixed(1)}deg)`);
  if (q.sepia > 0.001) parts.push(`sepia(${q.sepia.toFixed(3)})`);
  if (q.gray > 0.001) parts.push(`grayscale(${q.gray.toFixed(3)})`);
  const bl = (q.blur || 0) * 24 * (W / 1920) + extraBlur;
  if (bl > 0.05) parts.push(`blur(${bl.toFixed(2)}px)`);
  return parts.length ? parts.join(' ') : 'none';
}

// Sıcaklık, soluklaştırma ve vinyet: klibin kapladığı dikdörtgene çizilir.
export function drawOverlays(g, r, q, alpha) {
  if (!r) return;
  g.save();
  g.filter = 'none';
  g.beginPath();
  g.rect(r.x, r.y, r.w, r.h);
  g.clip();
  if (Math.abs(q.temp) > 0.01) {
    g.globalCompositeOperation = 'soft-light';
    g.globalAlpha = alpha * Math.min(1, Math.abs(q.temp) * 0.85);
    g.fillStyle = q.temp > 0 ? 'rgb(255,140,30)' : 'rgb(30,120,255)';
    g.fillRect(r.x, r.y, r.w, r.h);
  }
  if (q.fade > 0.01) {
    g.globalCompositeOperation = 'screen';
    g.globalAlpha = alpha * q.fade;
    g.fillStyle = 'rgb(62,58,66)';
    g.fillRect(r.x, r.y, r.w, r.h);
  }
  if (q.vig > 0.01) {
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = alpha;
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2, d = Math.hypot(r.w, r.h) / 2;
    const gr = g.createRadialGradient(cx, cy, d * 0.42, cx, cy, d);
    gr.addColorStop(0, 'rgba(0,0,0,0)');
    gr.addColorStop(1, `rgba(0,0,0,${(q.vig * 0.88).toFixed(3)})`);
    g.fillStyle = gr;
    g.fillRect(r.x, r.y, r.w, r.h);
  }
  g.restore();
}

// Panel önizlemesi için CSS karşılığı (yaklaşık)
export function cssPreview(q) {
  return {
    filter: filterString(q, 160),
    tint: Math.abs(q.temp) > 0.01 ? `${q.temp > 0 ? 'rgba(255,140,30,' : 'rgba(30,120,255,'}${Math.min(1, Math.abs(q.temp) * 0.85).toFixed(2)})` : '',
    fade: q.fade,
    vig: q.vig,
  };
}

// ---------- Geçişler ----------
export const TRANSITIONS = [
  { id: 'fade', name: 'Çapraz geçiş', sound: 'soft' },
  { id: 'black', name: 'Siyaha geçiş', sound: 'soft' },
  { id: 'flash', name: 'Beyaz parlama', sound: 'hit' },
  { id: 'slideL', name: 'Sola kaydır', sound: 'whoosh' },
  { id: 'slideR', name: 'Sağa kaydır', sound: 'whoosh' },
  { id: 'slideU', name: 'Yukarı kaydır', sound: 'whoosh' },
  { id: 'slideD', name: 'Aşağı kaydır', sound: 'whoosh' },
  { id: 'wipeL', name: 'Sola sil', sound: 'swish' },
  { id: 'wipeR', name: 'Sağa sil', sound: 'swish' },
  { id: 'diag', name: 'Çapraz sil', sound: 'swish' },
  { id: 'circle', name: 'Daire açılış', sound: 'rise' },
  { id: 'zoom', name: 'Yakınlaş', sound: 'rise' },
  { id: 'zoomOut', name: 'Uzaklaş', sound: 'fall' },
  { id: 'blur', name: 'Bulanık geçiş', sound: 'soft' },
  { id: 'spin', name: 'Döndür', sound: 'whoosh' },
  { id: 'glitch', name: 'Parazit', sound: 'static' },
  { id: 'wipeU', name: 'Yukarı sil', sound: 'swish' },
  { id: 'wipeD', name: 'Aşağı sil', sound: 'swish' },
  { id: 'diag2', name: 'Ters çapraz', sound: 'swish' },
  { id: 'circleOut', name: 'Daire kapanış', sound: 'fall' },
  { id: 'split', name: 'Ortadan aç', sound: 'swish' },
  { id: 'splitH', name: 'Yatay perde', sound: 'swish' },
  { id: 'blinds', name: 'Jaluzi', sound: 'swish' },
  { id: 'vblinds', name: 'Dikey jaluzi', sound: 'swish' },
  { id: 'checker', name: 'Dama', sound: 'swish' },
  { id: 'clock', name: 'Saat yönü', sound: 'swish' },
  { id: 'diamond', name: 'Elmas', sound: 'rise' },
  { id: 'heart', name: 'Kalp', sound: 'rise' },
  { id: 'star', name: 'Yıldız', sound: 'rise' },
  { id: 'doors', name: 'Kapı açılışı', sound: 'whoosh' },
  { id: 'coverL', name: 'Üstüne kay', sound: 'whoosh' },
  { id: 'coverU', name: 'Alttan çık', sound: 'whoosh' },
  { id: 'whip', name: 'Hızlı kaydırma', sound: 'whoosh' },
  { id: 'cube', name: 'Küp', sound: 'whoosh' },
  { id: 'flip', name: 'Kart çevir', sound: 'swish' },
  { id: 'pixel', name: 'Pikselleş', sound: 'static' },
  { id: 'shake', name: 'Sarsıntı', sound: 'hit' },
  { id: 'rgb', name: 'Renk kayması', sound: 'static' },
  { id: 'leak', name: 'Işık sızıntısı', sound: 'soft' },
  { id: 'zoomSpin', name: 'Dönerek yakınlaş', sound: 'rise' },
];
export const transById = (id) => TRANSITIONS.find((t) => t.id === id);
export const TRANS_DEFAULT_DUR = 0.6;

const ease = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);

// A: giden katman, B: gelen katman (ikisi de proje boyutunda tuval, biri yoksa null). p: 0..1
export function drawTransition(g, A, B, type, p, W, H) {
  if (MASKS[type]) { drawMask(g, A, B, type, p, W, H); return; }
  if (isWipe(type)) {
    if (!B) { drawWipeOut(g, A, type, p, W, H); return; }
    if (A) { g.save(); g.globalAlpha = 1; g.drawImage(A, 0, 0); g.restore(); }
    drawWipeIn(g, B, type, p, W, H);
    return;
  }
  const e = ease(Math.max(0, Math.min(1, p)));
  const put = (L, alpha = 1) => { if (L && alpha > 0.001) { g.globalAlpha = alpha; g.drawImage(L, 0, 0); } };
  const fill = (color, alpha) => { if (alpha > 0.001) { g.globalAlpha = alpha; g.fillStyle = color; g.fillRect(0, 0, W, H); } };
  g.save();
  switch (type) {
    case 'black':
    case 'flash': {
      const col = type === 'black' ? '#000' : '#fff';
      if (A && B) {
        if (e < 0.5) { put(A); fill(col, e * 2); } else { put(B); fill(col, (1 - e) * 2); }
      } else if (A) { put(A); fill(col, e); } else { put(B); fill(col, 1 - e); }
      break;
    }
    case 'slideL': case 'slideR': case 'slideU': case 'slideD': {
      const dx = type === 'slideL' ? -1 : type === 'slideR' ? 1 : 0;
      const dy = type === 'slideU' ? -1 : type === 'slideD' ? 1 : 0;
      if (A) { g.save(); g.translate(dx * W * e, dy * H * e); put(A); g.restore(); }
      if (B) { g.save(); g.translate(-dx * W * (1 - e), -dy * H * (1 - e)); put(B); g.restore(); }
      break;
    }
    case 'zoom': case 'zoomOut': {
      const inward = type === 'zoom';
      const at = (L, sc, alpha) => {
        if (!L) return;
        g.save(); g.translate(W / 2, H / 2); g.scale(sc, sc); g.translate(-W / 2, -H / 2);
        put(L, alpha); g.restore();
      };
      if (A && B) { // B arkada yerine oturur, A önde büyüyerek / küçülerek kaybolur
        at(B, inward ? 1.25 - 0.25 * e : 0.8 + 0.2 * e, 1);
        at(A, inward ? 1 + 0.6 * e : 1 - 0.35 * e, 1 - e);
      } else if (B) at(B, inward ? 0.6 + 0.4 * e : 1.5 - 0.5 * e, e);
      else at(A, inward ? 1 + 0.6 * e : 1 - 0.35 * e, 1 - e);
      break;
    }
    case 'blur': {
      const amt = Math.sin(Math.PI * e) * 26 * (W / 1920);
      if (A) { g.filter = `blur(${amt.toFixed(2)}px)`; put(A, B ? 1 - e * 0.25 : 1 - e); }
      if (B) { g.filter = `blur(${amt.toFixed(2)}px)`; put(B, e); }
      g.filter = 'none';
      break;
    }
    case 'spin': {
      if (A) {
        g.save(); g.translate(W / 2, H / 2); g.rotate(e * Math.PI * 0.6); g.scale(1 - e * 0.8, 1 - e * 0.8); g.translate(-W / 2, -H / 2);
        put(A, 1 - e * 0.6); g.restore();
      }
      if (B) {
        g.save(); g.translate(W / 2, H / 2); g.rotate(-(1 - e) * Math.PI * 0.6); g.scale(0.2 + 0.8 * e, 0.2 + 0.8 * e); g.translate(-W / 2, -H / 2);
        put(B, Math.min(1, e * 1.6)); g.restore();
      }
      break;
    }
    case 'glitch': {
      const L = (A && B) ? (e < 0.5 ? A : B) : (A || B);
      const strength = (A && B) ? Math.sin(Math.PI * e) : (A ? e : 1 - e);
      const show = (A && B) ? 1 : (A ? 1 - e * e : 1 - (1 - e) * (1 - e));
      if (strength < 0.02) { put(L, show); break; }
      const rows = 14;
      let seed = Math.floor(p * 40) + 7;
      const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
      const sh = H / rows;
      for (let i = 0; i < rows; i++) {
        const off = (rnd() - 0.5) * W * 0.16 * strength * (rnd() > 0.45 ? 1 : 0.15);
        g.globalAlpha = show;
        g.drawImage(L, 0, i * sh, W, sh + 1, off, i * sh, W, sh + 1);
      }
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = 0.18 * strength * show;
      g.drawImage(L, W * 0.012 * strength, 0);
      g.globalCompositeOperation = 'source-over';
      break;
    }
    case 'doors': {
      if (B) { if (A) put(B); }
      const half = (L, side, off) => { g.save(); g.translate(off, 0); g.beginPath(); g.rect(side ? W / 2 : 0, 0, W / 2 + 1, H); g.clip(); put(L); g.restore(); };
      if (A) { half(A, 0, -W / 2 * e); half(A, 1, W / 2 * e); }
      else if (B) { half(B, 0, -W / 2 * (1 - e)); half(B, 1, W / 2 * (1 - e)); }
      break;
    }
    case 'coverL': case 'coverU': {
      const L = type === 'coverL';
      if (B) { put(A); g.save(); if (L) g.translate(W * (1 - e), 0); else g.translate(0, H * (1 - e)); put(B); g.restore(); }
      else if (A) { g.save(); if (L) g.translate(-W * e, 0); else g.translate(0, H * e); put(A); g.restore(); }
      break;
    }
    case 'whip': {
      const bl = Math.sin(Math.PI * e) * 30 * (W / 1920);
      g.filter = bl > 0.1 ? `blur(${bl.toFixed(2)}px)` : 'none';
      if (A) { g.save(); g.translate(-W * e, 0); put(A); g.restore(); }
      if (B) { g.save(); g.translate(W * (1 - e), 0); put(B); g.restore(); }
      g.filter = 'none';
      break;
    }
    case 'cube': {
      const wa = W * (1 - e), wb = W * e;
      if (A && wa > 0.5) { g.globalAlpha = 1; g.drawImage(A, 0, 0, W, H, 0, 0, wa, H); g.globalAlpha = 0.45 * e; g.fillStyle = '#000'; g.fillRect(0, 0, wa, H); }
      if (B && wb > 0.5) { g.globalAlpha = 1; g.drawImage(B, 0, 0, W, H, wa, 0, wb, H); g.globalAlpha = 0.45 * (1 - e); g.fillStyle = '#000'; g.fillRect(wa, 0, wb, H); }
      break;
    }
    case 'flip': {
      const sx = Math.abs(1 - 2 * e);
      const L = (A && B) ? (e < 0.5 ? A : B) : A ? (e < 0.5 ? A : null) : (e >= 0.5 ? B : null);
      if (L && sx > 0.01) { g.save(); g.translate(W / 2, H / 2); g.scale(sx, 1 - (1 - sx) * 0.08); g.translate(-W / 2, -H / 2); put(L); g.restore(); }
      break;
    }
    case 'pixel': {
      const L = (A && B) ? (e < 0.5 ? A : B) : (A || B);
      const k = (A && B) ? Math.sin(Math.PI * e) : (A ? e : 1 - e);
      const show = (A && B) ? 1 : (A ? 1 - e * e : 1 - (1 - e) * (1 - e));
      const cell = Math.max(1, Math.round(k * W / 28));
      if (cell <= 1) { put(L, show); break; }
      const sw = Math.max(1, Math.round(W / cell)), sh = Math.max(1, Math.round(H / cell));
      const tmp = scratch(sw, sh);
      const tg = tmp.getContext('2d'); tg.clearRect(0, 0, sw, sh); tg.drawImage(L, 0, 0, sw, sh);
      g.imageSmoothingEnabled = false; g.globalAlpha = show; g.drawImage(tmp, 0, 0, sw, sh, 0, 0, W, H); g.imageSmoothingEnabled = true;
      break;
    }
    case 'shake': {
      const k = Math.sin(Math.PI * e), sc = 1 + 0.06 * k;
      const ox = Math.sin(e * 47) * W * 0.035 * k, oy = Math.cos(e * 39) * H * 0.03 * k;
      g.translate(W / 2 + ox, H / 2 + oy); g.scale(sc, sc); g.translate(-W / 2, -H / 2);
      if (A && B) { put(e < 0.5 ? A : B); } else if (A) put(A, 1 - e); else put(B, e);
      break;
    }
    case 'rgb': {
      const k = (A && B) ? Math.sin(Math.PI * e) : (A ? e : 1 - e);
      const L = (A && B) ? (e < 0.5 ? A : B) : (A || B);
      const show = (A && B) ? 1 : (A ? 1 - e : e);
      put(L, show);
      if (k > 0.02) {
        const d = W * 0.025 * k;
        g.globalCompositeOperation = 'lighter';
        for (const [dx, col] of [[-d, 'rgba(255,0,60,'], [d, 'rgba(0,200,255,']]) {
          g.save(); g.globalAlpha = 0.5 * k * show; g.drawImage(L, dx, 0);
          g.globalCompositeOperation = 'multiply'; g.globalAlpha = 0.2 * k; g.fillStyle = col + '1)'; g.fillRect(0, 0, W, H); g.restore();
        }
        g.globalCompositeOperation = 'source-over';
      }
      break;
    }
    case 'leak': {
      if (A && B) { put(A); put(B, e); } else if (A) put(A, 1 - e); else put(B, e);
      const k = Math.sin(Math.PI * e);
      if (k > 0.02) {
        g.globalCompositeOperation = 'screen'; g.globalAlpha = k * 0.9;
        const gr = g.createRadialGradient(W * (0.2 + 0.6 * e), H * 0.35, 0, W * (0.2 + 0.6 * e), H * 0.35, Math.hypot(W, H) * 0.6);
        gr.addColorStop(0, 'rgba(255,214,140,1)'); gr.addColorStop(0.35, 'rgba(255,120,40,0.75)'); gr.addColorStop(1, 'rgba(120,20,0,0)');
        g.fillStyle = gr; g.fillRect(0, 0, W, H); g.globalCompositeOperation = 'source-over';
      }
      break;
    }
    case 'zoomSpin': {
      const at = (L, sc, r, alpha) => { if (!L) return; g.save(); g.translate(W / 2, H / 2); g.rotate(r); g.scale(sc, sc); g.translate(-W / 2, -H / 2); put(L, alpha); g.restore(); };
      if (A && B) { if (e < 0.5) at(A, 1 + 2 * e, e * 1.2, 1); else at(B, 2 - (e - 0.5) * 2, -(1 - e) * 1.2, 1); }
      else if (A) at(A, 1 + e, e * 1.2, 1 - e);
      else at(B, 2 - e, -(1 - e) * 1.2, e);
      break;
    }
    default: { // fade
      if (A && B) { put(A); put(B, e); } else if (A) put(A, 1 - e); else put(B, e);
    }
  }
  g.restore();
}

// Silme çıkışları için ayrı ve sade bir çizim (A kaybolur, alttaki katman görünür)
export function drawWipeOut(g, A, type, p, W, H) {
  const e = ease(p);
  g.save(); g.beginPath();
  if (type === 'wipeL') g.rect(0, 0, W * (1 - e), H); else if (type === 'wipeR') g.rect(W * e, 0, W * (1 - e) + 1, H);
  else if (type === 'diag') { const k = e * (W + H) * 1.02; g.moveTo(k, 0); g.lineTo(W + H, 0); g.lineTo(W + H, H); g.lineTo(k - H, H); g.closePath(); }
  else { const r = Math.hypot(W, H) / 2 * (1 - e); g.arc(W / 2, H / 2, Math.max(0.5, r), 0, Math.PI * 2); }
  g.clip(); g.globalAlpha = 1; g.drawImage(A, 0, 0); g.restore();
}
// Silme ve daire geçişlerinde gelen klibin tek başına girişi
export function drawWipeIn(g, B, type, p, W, H) {
  const e = ease(p);
  g.save(); g.beginPath();
  if (type === 'wipeL') g.rect(W * (1 - e), 0, W * e + 1, H);
  else if (type === 'wipeR') g.rect(0, 0, W * e, H);
  else if (type === 'diag') { const k = e * (W + H) * 1.02; g.moveTo(0, 0); g.lineTo(k, 0); g.lineTo(k - H, H); g.lineTo(0, H); g.closePath(); }
  else g.arc(W / 2, H / 2, Math.hypot(W, H) / 2 * e + 0.5, 0, Math.PI * 2);
  g.clip(); g.globalAlpha = 1; g.drawImage(B, 0, 0); g.restore();
}
// ---------- Şekilli geçişler: maske, gelen klibin görünen bölgesini çizer (e: 0..1) ----------
const MASKS = {
  wipeU: (g, e, W, H) => g.rect(0, H * (1 - e), W, H * e + 1),
  wipeD: (g, e, W, H) => g.rect(0, 0, W, H * e),
  diag2: (g, e, W, H) => { const k = e * (W + H) * 1.02; g.moveTo(W, 0); g.lineTo(W - k, 0); g.lineTo(W - k + H, H); g.lineTo(W, H); g.closePath(); },
  circleOut: (g, e, W, H) => { g.rect(0, 0, W, H); const r = Math.max(0.5, Math.hypot(W, H) / 2 * (1 - e)); g.moveTo(W / 2 + r, H / 2); g.arc(W / 2, H / 2, r, 0, Math.PI * 2); },
  split: (g, e, W, H) => g.rect(W / 2 * (1 - e), 0, W * e + 1, H),
  splitH: (g, e, W, H) => g.rect(0, H / 2 * (1 - e), W, H * e + 1),
  blinds: (g, e, W, H) => { const n = 8, h = H / n; for (let i = 0; i < n; i++) g.rect(0, i * h, W, h * e + 0.5); },
  vblinds: (g, e, W, H) => { const n = 12, w = W / n; for (let i = 0; i < n; i++) g.rect(i * w, 0, w * e + 0.5, H); },
  checker: (g, e, W, H) => {
    const nx = 8, ny = Math.max(3, Math.round(8 * H / W)), cw = W / nx, ch = H / ny;
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
      const d = ((i + j) % 2) * 0.35 + (i / nx) * 0.15;
      const q = Math.max(0, Math.min(1, (e - d) / 0.5));
      if (q > 0) g.rect(i * cw + cw * (1 - q) / 2, j * ch + ch * (1 - q) / 2, cw * q + 0.5, ch * q + 0.5);
    }
  },
  clock: (g, e, W, H) => { if (e <= 0) return; const R = Math.hypot(W, H); g.moveTo(W / 2, H / 2); g.arc(W / 2, H / 2, R, -Math.PI / 2, -Math.PI / 2 + e * Math.PI * 2); g.closePath(); },
  diamond: (g, e, W, H) => { const a = e * W * 1.05, b = e * H * 1.05; g.moveTo(W / 2, H / 2 - b); g.lineTo(W / 2 + a, H / 2); g.lineTo(W / 2, H / 2 + b); g.lineTo(W / 2 - a, H / 2); g.closePath(); },
  heart: (g, e, W, H) => {
    const s = e * Math.max(W, H) * 1.9; if (s < 1) return;
    const cx = W / 2, cy = H / 2 - s * 0.12;
    g.moveTo(cx, cy + s * 0.32);
    g.bezierCurveTo(cx - s * 0.62, cy - s * 0.08, cx - s * 0.32, cy - s * 0.52, cx, cy - s * 0.22);
    g.bezierCurveTo(cx + s * 0.32, cy - s * 0.52, cx + s * 0.62, cy - s * 0.08, cx, cy + s * 0.32);
    g.closePath();
  },
  star: (g, e, W, H) => {
    const R = e * Math.hypot(W, H) * 1.15, r = R * 0.48; if (R < 1) return;
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 5 + e * 0.6, rr = i % 2 ? r : R;
      const x = W / 2 + Math.cos(a) * rr, y = H / 2 + Math.sin(a) * rr;
      if (i) g.lineTo(x, y); else g.moveTo(x, y);
    }
    g.closePath();
  },
};
function drawMask(g, A, B, type, p, W, H) {
  const e = ease(Math.max(0, Math.min(1, p)));
  const f = MASKS[type];
  const rule = type === 'circleOut' ? 'evenodd' : 'nonzero';
  g.save(); g.globalAlpha = 1;
  if (B) {
    if (A) g.drawImage(A, 0, 0);
    g.beginPath(); f(g, e, W, H); g.clip(rule); g.drawImage(B, 0, 0);
  } else if (A) { // çıkış: A'dan maskenin kapladığı yer silinir, alttaki katman görünür
    const t = scratch(W, H, 1), tg = t.getContext('2d');
    tg.globalCompositeOperation = 'copy'; tg.drawImage(A, 0, 0);
    tg.globalCompositeOperation = 'destination-out'; tg.beginPath(); f(tg, e, W, H); tg.fill(rule);
    tg.globalCompositeOperation = 'source-over';
    g.drawImage(t, 0, 0);
  }
  g.restore();
}
const scr = [];
function scratch(w, h, i = 0) {
  if (!scr[i]) scr[i] = document.createElement('canvas');
  const c = scr[i];
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  return c;
}
export const isWipe = (type) => type === 'wipeL' || type === 'wipeR' || type === 'diag' || type === 'circle';

// ---------- Geçiş sesleri (programın kendi ürettiği sesler, dosya gerekmez) ----------
let noiseBuf = null;
function noise(a) {
  if (noiseBuf && noiseBuf.sampleRate === a.sampleRate) return noiseBuf;
  const len = Math.floor(a.sampleRate * 2);
  noiseBuf = a.createBuffer(1, len, a.sampleRate);
  const d = noiseBuf.getChannelData(0);
  let s = 12345;
  for (let i = 0; i < len; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; d[i] = (s / 0x3fffffff) - 1; }
  return noiseBuf;
}

// kind: whoosh | swish | soft | rise | fall | hit | static ; dur: saniye
export function playTransitionSound(a, dest, kind, dur, when = 0, vol = 0.8) {
  if (!a || !dest) return;
  const t0 = Math.max(a.currentTime, when || a.currentTime);
  vol *= 0.55; // gürültü kaynağı çok güçlü, videonun sesini bastırmasın
  const D = Math.max(0.25, Math.min(1.6, dur * (kind === 'hit' ? 0.7 : 1.15)));
  const out = a.createGain();
  out.gain.value = 0;
  out.connect(dest);
  const src = a.createBufferSource();
  src.buffer = noise(a);
  const bp = a.createBiquadFilter();
  bp.type = 'bandpass';
  const lp = a.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 9000;
  src.connect(bp).connect(lp).connect(out);
  const peak = t0 + D * (kind === 'rise' ? 0.8 : kind === 'fall' || kind === 'hit' ? 0.12 : 0.5);
  const end = t0 + D;
  const f = bp.frequency;
  const lin = (p, v, t) => p.linearRampToValueAtTime(v, t);
  const exp = (p, v, t) => p.exponentialRampToValueAtTime(v, t);
  switch (kind) {
    case 'swish': bp.Q.value = 2.2; f.setValueAtTime(1200, t0); exp(f, 5200, peak); exp(f, 2200, end); break;
    case 'soft': bp.Q.value = 0.8; f.setValueAtTime(500, t0); exp(f, 1400, peak); exp(f, 600, end); vol *= 0.55; break;
    case 'rise': bp.Q.value = 3; f.setValueAtTime(300, t0); exp(f, 4200, peak); exp(f, 5000, end); break;
    case 'fall': bp.Q.value = 3; f.setValueAtTime(4200, t0); exp(f, 900, peak); exp(f, 250, end); break;
    case 'hit': bp.Q.value = 0.7; f.setValueAtTime(3000, t0); exp(f, 800, end); vol *= 0.9; break;
    case 'static': bp.Q.value = 0.5; f.setValueAtTime(2500, t0); lin(f, 2500, end); vol *= 0.45; break;
    default: bp.Q.value = 1.6; f.setValueAtTime(350, t0); exp(f, 2600, peak); exp(f, 500, end); // whoosh
  }
  const gn = out.gain;
  gn.setValueAtTime(0.0001, t0);
  if (kind === 'static') {
    for (let x = t0; x < end; x += 0.045) { gn.setValueAtTime(vol * (0.3 + ((x * 997) % 1) * 0.7), x); gn.setValueAtTime(0.0001, x + 0.03); }
  } else {
    exp(gn, vol, peak);
    exp(gn, 0.0001, end);
  }
  // "Vuruş" için alçak tonlu bir darbe ekle
  if (kind === 'hit' || kind === 'rise') {
    const o = a.createOscillator(), og = a.createGain();
    og.gain.value = 0;
    o.type = 'sine';
    o.frequency.setValueAtTime(kind === 'hit' ? 140 : 90, kind === 'hit' ? t0 : peak);
    exp(o.frequency, 45, end + 0.2);
    og.gain.setValueAtTime(0.0001, t0);
    og.gain.setValueAtTime(0.0001, kind === 'hit' ? t0 : peak - 0.01);
    exp(og.gain, vol * 0.7, (kind === 'hit' ? t0 : peak) + 0.015);
    exp(og.gain, 0.0001, end + 0.2);
    o.connect(og).connect(dest);
    o.start(t0); o.stop(end + 0.25);
  }
  src.start(t0, 0, D + 0.05);
  src.onended = () => { try { out.disconnect(); } catch { /* yok say */ } };
}
