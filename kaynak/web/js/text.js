// SarıAiEdit — yazı ve başlıklar: hazır stiller, giriş/çıkış animasyonları ve tuvale çizim.

export const FONTS = [
  'Manrope', 'Montserrat', 'Poppins', 'Anton', 'Bebas Neue', 'Bangers', 'Pacifico', 'Playfair Display', 'Permanent Marker',
];

export const ANIMS = [
  { id: 'none', label: 'Yok' },
  { id: 'fade', label: 'Belirme' },
  { id: 'up', label: 'Aşağıdan kayma' },
  { id: 'down', label: 'Yukarıdan kayma' },
  { id: 'left', label: 'Sağdan kayma' },
  { id: 'right', label: 'Soldan kayma' },
  { id: 'pop', label: 'Zıplayarak büyüme' },
  { id: 'zoom', label: 'Uzaktan yaklaşma' },
  { id: 'type', label: 'Daktilo' },
  { id: 'blur', label: 'Bulanıktan netleşme' },
  { id: 'write', label: 'Kalemle yazma (tahta)' },
];

const base = {
  content: 'Yazını buraya yaz', font: 'Manrope', weight: 800, size: 0.08, color: '#ffffff',
  box: false, boxColor: '#000000', boxAlpha: 0.6, stroke: 0, strokeColor: '#000000',
  shadow: true, glow: '', upper: false, align: 'center', italic: false,
  animIn: 'fade', animOut: 'fade', animDur: 0.5,
};

// Hazır stiller. y: ekranda dikey konum (−0.5 üst, 0 orta, 0.5 alt).
export const STYLES = [
  { id: 'plain', name: 'Sade', y: 0, t: {} },
  { id: 'title', name: 'Büyük başlık', y: -0.05, t: { font: 'Anton', weight: 400, size: 0.14, upper: true, animIn: 'pop', animOut: 'fade' } },
  { id: 'board', name: 'Tahta kalemi', y: 0, t: { font: 'Permanent Marker', weight: 400, size: 0.09, color: '#1f2937', shadow: false, animIn: 'write', animOut: 'fade', content: 'Tahtaya yaz' } },
  { id: 'caption', name: 'Altyazı kutusu', y: 0.36, t: { size: 0.055, weight: 700, box: true, boxAlpha: 0.65, shadow: false, animIn: 'fade', animOut: 'fade', animDur: 0.25, content: 'Altyazı metni' } },
  { id: 'lower', name: 'Alt bant', y: 0.3, t: { font: 'Montserrat', size: 0.05, box: true, boxColor: '#ff4d6d', boxAlpha: 1, shadow: false, animIn: 'right', animOut: 'right', content: 'Adın Soyadın' } },
  { id: 'neon', name: 'Neon', y: 0, t: { font: 'Bebas Neue', weight: 400, size: 0.13, color: '#fdf6ff', glow: '#ff3df2', shadow: false, animIn: 'blur', animOut: 'fade' } },
  { id: 'comic', name: 'Çizgi roman', y: 0, t: { font: 'Bangers', weight: 400, size: 0.12, color: '#ffd93b', stroke: 0.12, strokeColor: '#111111', animIn: 'pop', animOut: 'zoom', content: 'VAY BE!' } },
  { id: 'script', name: 'El yazısı', y: 0, t: { font: 'Pacifico', weight: 400, size: 0.1, color: '#ffffff', animIn: 'up', animOut: 'fade' } },
  { id: 'highlight', name: 'Sarı vurgu', y: 0.1, t: { font: 'Poppins', weight: 800, size: 0.07, color: '#111111', box: true, boxColor: '#ffe14d', boxAlpha: 1, shadow: false, animIn: 'left', animOut: 'left' } },
  { id: 'elegant', name: 'Zarif', y: 0, t: { font: 'Playfair Display', weight: 700, size: 0.09, color: '#f6ead2', animIn: 'zoom', animOut: 'fade', animDur: 0.8 } },
  { id: 'marker', name: 'Keçeli kalem', y: 0, t: { font: 'Permanent Marker', weight: 400, size: 0.1, color: '#ffffff', stroke: 0.06, strokeColor: '#1f6bff', animIn: 'type', animOut: 'fade', animDur: 1 } },
];

export function styleText(id, keep = {}) {
  const s = STYLES.find((x) => x.id === id) || STYLES[0];
  return { ...base, ...s.t, ...keep, styleId: s.id };
}
export const styleY = (id) => (STYLES.find((x) => x.id === id) || STYLES[0]).y;

// Yazı tiplerini tuval için yükle
const loaded = new Set();
export function loadFont(T, onReady) {
  const key = `${T.weight} ${T.font}`;
  if (loaded.has(key) || !document.fonts) return;
  loaded.add(key);
  document.fonts.load(`${T.italic ? 'italic ' : ''}${T.weight} 48px "${T.font}"`).then(onReady, () => {});
}

const ease = (p) => 1 - (1 - p) ** 3;
const back = (p) => { const k = 1.70158; return 1 + (k + 1) * (p - 1) ** 3 + k * (p - 1) ** 2; };

function anim(kind, p, st, W, H, sign) {
  const e = ease(p);
  switch (kind) {
    case 'fade': st.alpha *= e; break;
    case 'up': st.dy += (1 - e) * 0.07 * H * sign; st.alpha *= e; break;
    case 'down': st.dy -= (1 - e) * 0.07 * H * sign; st.alpha *= e; break;
    case 'left': st.dx += (1 - e) * 0.15 * W * sign; st.alpha *= e; break;
    case 'right': st.dx -= (1 - e) * 0.15 * W * sign; st.alpha *= e; break;
    case 'pop': st.sc *= 0.3 + 0.7 * Math.max(0, back(p)); st.alpha *= Math.min(1, p * 3); break;
    case 'zoom': st.sc *= 1.8 - 0.8 * e; st.alpha *= e; break;
    case 'type': st.reveal = Math.min(st.reveal, p); break;
    case 'blur': st.blur += (1 - e) * 0.03 * H; st.alpha *= e; break;
    default:
  }
}

function setFont(g, T, px) {
  g.font = `${T.italic ? 'italic ' : ''}${T.weight} ${px}px "${T.font}", Manrope, sans-serif`;
}

function measure(g, c, H, sc) {
  const T = c.text;
  const px = Math.max(4, T.size * H * sc);
  setFont(g, T, px);
  const lines = (T.upper ? T.content.toLocaleUpperCase('tr') : T.content).split('\n');
  const widths = lines.map((l) => g.measureText(l || ' ').width);
  const lh = px * 1.18;
  const pad = T.box ? px * 0.38 : px * 0.05;
  const w = Math.max(...widths) + pad * 2 + (T.stroke ? T.stroke * px : 0);
  const h = lines.length * lh + pad * 2 - px * 0.18;
  return { px, lines, widths, lh, pad, w, h };
}

// Seçim kutusu için yazının yeri (animasyonsuz).
export function textBox(g, c, W, H) {
  const k = measure(g, c, H, c.scale);
  return { x: W / 2 + c.x * W - k.w / 2, y: H / 2 + c.y * H - k.h / 2, w: k.w, h: k.h };
}

// Kalemle yazma: harf harf, önce kontur çizilir sonra içi dolar; kalem yazının ucunda gezer
export function writeDur(c) {
  const T = c.text;
  const n = (T.content || '').replace(/\s/g, '').length;
  return Math.max(0.6, Math.min(c.dur * 0.85, n * 0.15));
}
export function drawPen(g, x, y, px, wob = 0) {
  g.save();
  g.translate(x, y);
  g.rotate(-0.65 + wob);
  const L = px * 1.6, w = px * 0.2;
  g.shadowColor = 'rgba(0,0,0,.3)'; g.shadowBlur = px * 0.15; g.shadowOffsetX = px * 0.06; g.shadowOffsetY = px * 0.1;
  g.fillStyle = '#e5e7eb'; // uç
  g.beginPath(); g.moveTo(0, 0); g.lineTo(w * 0.5, -w * 1.1); g.lineTo(-w * 0.5, -w * 1.1); g.closePath(); g.fill();
  g.shadowColor = 'transparent';
  g.fillStyle = '#111827'; g.beginPath(); g.moveTo(0, 0); g.lineTo(w * 0.18, -w * 0.4); g.lineTo(-w * 0.18, -w * 0.4); g.closePath(); g.fill();
  g.fillStyle = '#2563eb'; // gövde
  g.beginPath(); g.roundRect(-w / 2, -w * 1.1 - L, w, L, w * 0.25); g.fill();
  g.fillStyle = '#1e3a8a'; g.fillRect(-w / 2, -w * 1.1 - L * 0.25, w, L * 0.08);
  g.restore();
}
function drawWriting(g, c, local, W, H) {
  const T = c.text;
  const st = { sc: c.scale };
  const k = measure(g, c, H, st.sc);
  const cx = W / 2 + c.x * W, cy = H / 2 + c.y * H;
  const left = cx - k.w / 2, top = cy - k.h / 2;
  const chars = k.lines.reduce((n, l) => n + l.replace(/\s/g, '').length, 0) || 1;
  const p = Math.min(1, local / writeDur(c)) * chars;
  g.save();
  g.globalAlpha = c.opacity;
  setFont(g, T, k.px);
  g.textBaseline = 'alphabetic'; g.textAlign = 'left'; g.lineJoin = 'round'; g.lineCap = 'round';
  let idx = 0, pen = null;
  k.lines.forEach((line, i) => {
    const lw = k.widths[i];
    const x0 = T.align === 'left' ? left + k.pad : T.align === 'right' ? left + k.w - k.pad - lw : cx - lw / 2;
    const y = top + k.pad + k.px * 0.92 + i * k.lh;
    for (let j = 0; j < line.length; j++) {
      const ch = line[j];
      if (/\s/.test(ch)) continue;
      const x = x0 + g.measureText(line.slice(0, j)).width;
      const cw = g.measureText(ch).width;
      const q = Math.max(0, Math.min(1, p - idx));
      idx++;
      if (q <= 0) continue;
      if (q < 1) {
        // kontur: dash ile kısmen çizilmiş harf
        const L = k.px * 4;
        g.save();
        g.setLineDash([L * Math.min(1, q / 0.7), L * 2]);
        g.lineWidth = Math.max(1, k.px * 0.035);
        g.strokeStyle = T.color;
        g.strokeText(ch, x, y);
        g.restore();
        if (q > 0.55) { g.save(); g.globalAlpha *= (q - 0.55) / 0.45; g.fillStyle = T.color; g.fillText(ch, x, y); g.restore(); }
        pen = { x: x + cw * Math.min(1, q * 1.1), y: y - k.px * (0.15 + 0.45 * Math.abs(Math.sin(q * Math.PI * 2.5))) };
      } else {
        if (T.stroke > 0) { g.lineWidth = T.stroke * k.px; g.strokeStyle = T.strokeColor; g.strokeText(ch, x, y); }
        g.fillStyle = T.color; g.fillText(ch, x, y);
      }
    }
  });
  if (pen && local < writeDur(c)) drawPen(g, pen.x, pen.y, k.px, Math.sin(local * 9) * 0.05);
  g.restore();
}

export function drawText(g, c, t, W, H) {
  const T = c.text;
  const local = t - c.start;
  if (T.animIn === 'write' && local < writeDur(c) && c.dur - local > Math.max(0.05, Math.min(T.animDur, c.dur / 2))) { drawWriting(g, c, local, W, H); return; }
  const d = Math.max(0.05, Math.min(T.animDur, c.dur / 2));
  const st = { alpha: c.opacity, dx: 0, dy: 0, sc: c.scale, reveal: 1, blur: 0 };
  if (local < d && T.animIn !== 'write') anim(T.animIn, Math.max(0, local / d), st, W, H, 1);
  if (c.dur - local < d) anim(T.animOut, Math.max(0, (c.dur - local) / d), st, W, H, -1);
  if (st.alpha <= 0.002 || st.sc <= 0.01) return;

  const k = measure(g, c, H, st.sc);
  const cx = W / 2 + c.x * W + st.dx, cy = H / 2 + c.y * H + st.dy;
  const left = cx - k.w / 2, top = cy - k.h / 2;
  g.save();
  g.globalAlpha = Math.min(1, st.alpha);
  if (st.blur > 0.3) g.filter = `blur(${st.blur.toFixed(1)}px)`;
  if (T.box) {
    g.save();
    g.globalAlpha *= T.boxAlpha;
    g.fillStyle = T.boxColor;
    g.beginPath();
    const r = k.px * 0.22;
    if (g.roundRect) g.roundRect(left, top, k.w, k.h, r); else g.rect(left, top, k.w, k.h);
    g.fill();
    g.restore();
  }
  setFont(g, T, k.px);
  g.textBaseline = 'alphabetic';
  g.textAlign = 'left';
  g.lineJoin = 'round';
  const total = k.lines.reduce((n, l) => n + l.length, 0);
  let budget = st.reveal >= 1 ? Infinity : Math.floor(st.reveal * total);
  k.lines.forEach((line, i) => {
    if (budget <= 0) return;
    const shown = budget === Infinity ? line : line.slice(0, budget);
    if (budget !== Infinity) budget -= line.length;
    const lw = k.widths[i];
    const x = T.align === 'left' ? left + k.pad : T.align === 'right' ? left + k.w - k.pad - lw : cx - lw / 2;
    const y = top + k.pad + k.px * 0.92 + i * k.lh;
    if (T.glow) {
      g.save();
      g.shadowColor = T.glow; g.shadowBlur = k.px * 0.45; g.fillStyle = T.glow;
      g.fillText(shown, x, y); g.fillText(shown, x, y);
      g.restore();
    }
    if (T.stroke > 0) {
      g.lineWidth = T.stroke * k.px;
      g.strokeStyle = T.strokeColor;
      g.strokeText(shown, x, y);
    }
    if (T.shadow) { g.shadowColor = 'rgba(0,0,0,.55)'; g.shadowBlur = k.px * 0.12; g.shadowOffsetY = k.px * 0.04; }
    g.fillStyle = T.color;
    g.fillText(shown, x, y);
    g.shadowColor = 'transparent';
  });
  g.restore();
}
