// SarıAiEdit — hareketli çıkartmalar. Hepsi tuvale kodla çizilir; hazır görsel ya da logo kullanılmaz.

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const backOut = (p) => { const s = 1.7; p -= 1; return p * p * ((s + 1) * p + s) + 1; };
const easeOut = (p) => 1 - Math.pow(1 - p, 3);
const ease = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);

// sounds: çıkartmanın başından itibaren saniye cinsinden, ses kütüphanesindeki efektler
export const STICKERS = [
  { id: 'subscribe', name: 'Abone ol', color: '#e53935', text: 'ABONE OL', text2: 'ABONE OLUNDU', w: 2.3, h: 0.62, dur: 4, sounds: [{ at: 1.3, id: 'click' }, { at: 1.55, id: 'ding' }] },
  { id: 'like', name: 'Beğen', color: '#2f80ed', text: 'BEĞEN', w: 1, h: 1.25, dur: 3, sounds: [{ at: 0.8, id: 'pop' }] },
  { id: 'heart', name: 'Kalp', color: '#ff3b6b', w: 1, h: 1.1, dur: 3, sounds: [{ at: 0.1, id: 'pop' }] },
  { id: 'bell', name: 'Bildirim zili', color: '#ffb300', text: 'Bildirimleri aç', w: 1.5, h: 1.3, dur: 3, sounds: [{ at: 0.4, id: 'bell' }] },
  { id: 'comment', name: 'Yorum yap', color: '#ffffff', text: 'Yorum yap', w: 1.4, h: 1.2, dur: 3, sounds: [{ at: 0.1, id: 'notify' }] },
  { id: 'share', name: 'Paylaş', color: '#00c389', text: 'Paylaş', w: 1, h: 1.25, dur: 3, sounds: [{ at: 0.1, id: 'swish' }] },
  { id: 'arrow', name: 'Ok', color: '#ffd400', w: 0.8, h: 1.1, dur: 3, rot: true },
  { id: 'wow', name: 'Vay!', color: '#ffd400', text: 'VAY!', w: 1.5, h: 1.2, dur: 2.5, sounds: [{ at: 0.05, id: 'impact' }] },
  { id: 'pin', name: 'Konum', color: '#e53935', text: 'İstanbul', w: 1.4, h: 1.35, dur: 3, sounds: [{ at: 0.35, id: 'pop' }] },
  { id: 'new', name: 'Yeni etiketi', color: '#7c4dff', text: 'YENİ', w: 1.3, h: 0.55, dur: 3 },
  { id: 'countdown', name: 'Geri sayım', color: '#ffffff', w: 1, h: 1, dur: 3, sounds: [{ at: 0, id: 'click' }, { at: 1, id: 'click' }, { at: 2, id: 'click' }] },
  { id: 'smile', name: 'Gülen yüz', color: '#ffc928', w: 1, h: 1, dur: 3 },
  { id: 'fire', name: 'Ateş', color: '#ff6a00', w: 0.85, h: 1.1, dur: 3 },
  { id: 'circle', name: 'Daire içine al', color: '#ff2d2d', w: 1.6, h: 1.1, dur: 2.5, sounds: [{ at: 0.05, id: 'swish' }] },
  { id: 'check', name: 'Onay', color: '#22c55e', w: 1, h: 1, dur: 2.5, sounds: [{ at: 0.35, id: 'success' }] },
  { id: 'swipe', name: 'Yukarı kaydır', color: '#ffffff', text: 'Yukarı kaydır', w: 1.3, h: 1.3, dur: 3 },
  { id: 'progress', name: 'İlerleme çubuğu', color: '#ffd400', w: 4.6, h: 0.09, dur: 10, full: true },
];
export const stickerById = (id) => STICKERS.find((s) => s.id === id) || STICKERS[0];
export function stickerData(id) {
  const d = stickerById(id);
  return { id: d.id, color: d.color, text: d.text || '', text2: d.text2 || '', rot: 0, sound: !!d.sounds };
}

// Çıkartmanın tuvaldeki kutusu
export function stickerBox(c, W, H) {
  const d = stickerById(c.sticker.id);
  const S = H * 0.2 * c.scale;
  const w = d.full ? W * c.scale : d.w * S, h = d.h * S;
  return { x: W / 2 + c.x * W - w / 2, y: H / 2 + c.y * H - h / 2, w, h };
}

function rr(g, x, y, w, h, r) {
  g.beginPath();
  if (g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h);
}
function font(g, px, weight = 800) { g.font = `${weight} ${Math.round(px)}px Manrope, Montserrat, sans-serif`; }
function fitText(g, text, maxW, px, weight = 800) {
  font(g, px, weight);
  const w = g.measureText(text).width;
  if (w > maxW) font(g, px * maxW / w, weight);
}
function shadow(g, S) { g.shadowColor = 'rgba(0,0,0,.35)'; g.shadowBlur = S * 0.08; g.shadowOffsetY = S * 0.03; }
function noShadow(g) { g.shadowColor = 'transparent'; g.shadowBlur = 0; g.shadowOffsetY = 0; }

function bellPath(g, s) { // merkez (0,0), boyut s
  g.beginPath();
  g.moveTo(-s * 0.42, s * 0.28);
  g.quadraticCurveTo(-s * 0.32, s * 0.18, -s * 0.32, -s * 0.05);
  g.bezierCurveTo(-s * 0.32, -s * 0.36, -s * 0.14, -s * 0.46, 0, -s * 0.46);
  g.bezierCurveTo(s * 0.14, -s * 0.46, s * 0.32, -s * 0.36, s * 0.32, -s * 0.05);
  g.quadraticCurveTo(s * 0.32, s * 0.18, s * 0.42, s * 0.28);
  g.closePath();
}
function drawBell(g, s, color, angle = 0) {
  g.save(); g.rotate(angle);
  g.fillStyle = color;
  bellPath(g, s); g.fill();
  g.beginPath(); g.arc(0, s * 0.36, s * 0.09, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.arc(0, -s * 0.5, s * 0.06, 0, Math.PI * 2); g.fill();
  g.restore();
}
function thumbPath(g, s) { // başparmak yukarı simgesi
  g.beginPath();
  g.moveTo(-s * 0.42, -s * 0.05); g.lineTo(-s * 0.22, -s * 0.05); g.lineTo(-s * 0.22, s * 0.42); g.lineTo(-s * 0.42, s * 0.42); g.closePath();
  g.moveTo(-s * 0.15, -s * 0.05);
  g.lineTo(s * 0.02, -s * 0.38);
  g.quadraticCurveTo(s * 0.08, -s * 0.5, s * 0.14, -s * 0.38);
  g.quadraticCurveTo(s * 0.16, -s * 0.25, s * 0.1, -s * 0.1);
  g.lineTo(s * 0.36, -s * 0.1);
  g.quadraticCurveTo(s * 0.46, -s * 0.08, s * 0.44, s * 0.04);
  g.lineTo(s * 0.36, s * 0.36);
  g.quadraticCurveTo(s * 0.33, s * 0.42, s * 0.26, s * 0.42);
  g.lineTo(-s * 0.15, s * 0.42);
  g.closePath();
}
function heartPath(g, s) {
  g.beginPath();
  g.moveTo(0, s * 0.38);
  g.bezierCurveTo(-s * 0.55, s * 0.02, -s * 0.5, -s * 0.48, 0, -s * 0.2);
  g.bezierCurveTo(s * 0.5, -s * 0.48, s * 0.55, s * 0.02, 0, s * 0.38);
  g.closePath();
}
function cursor(g, x, y, s, press) {
  g.save(); g.translate(x, y); g.scale(press, press);
  g.beginPath();
  g.moveTo(0, 0); g.lineTo(0, s * 0.62); g.lineTo(s * 0.16, s * 0.47); g.lineTo(s * 0.27, s * 0.72);
  g.lineTo(s * 0.37, s * 0.67); g.lineTo(s * 0.26, s * 0.43); g.lineTo(s * 0.46, s * 0.43); g.closePath();
  g.fillStyle = '#fff'; g.strokeStyle = '#111'; g.lineWidth = s * 0.05; g.lineJoin = 'round';
  g.fill(); g.stroke();
  g.restore();
}
function pill(g, text, y, S, bg = 'rgba(0,0,0,.65)', fg = '#fff') {
  fitText(g, text, S * 1.6, S * 0.17, 800);
  const tw = g.measureText(text).width, ph = S * 0.28;
  rr(g, -tw / 2 - S * 0.12, y - ph / 2, tw + S * 0.24, ph, ph / 2);
  g.fillStyle = bg; g.fill();
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 0, y + S * 0.01);
}

export function drawSticker(g, c, t, W, H) {
  const st = c.sticker, d = stickerById(st.id);
  const local = t - c.start;
  const S = H * 0.2 * c.scale;
  const cx = W / 2 + c.x * W, cy = H / 2 + c.y * H;
  if (d.id === 'progress') { // videonun ilerlemesini gösteren ince çubuk, tam genişlikte
    const bw = W * c.scale, bh = Math.max(4, S * 0.09), x = cx - bw / 2, y = cy - bh / 2;
    g.save(); g.globalAlpha = c.opacity;
    g.fillStyle = 'rgba(255,255,255,.25)'; g.fillRect(x, y, bw, bh);
    g.fillStyle = st.color || d.color; g.fillRect(x, y, bw * clamp01(local / c.dur), bh);
    g.restore();
    return;
  }
  const inP = clamp01(local / 0.35), outP = clamp01((c.dur - local) / 0.3);
  const pop = backOut(inP) * (0.6 + 0.4 * easeOut(outP));
  const alpha = c.opacity * Math.min(1, inP * 2) * outP;
  if (alpha <= 0.002) return;
  const col = st.color || d.color;
  g.save();
  g.globalAlpha = alpha;
  g.translate(cx, cy);
  g.scale(pop, pop);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  switch (d.id) {
    case 'subscribe': {
      const bw = S * 1.9, bh = S * 0.46, clickAt = 1.3;
      const done = local >= clickAt;
      const press = local > clickAt - 0.1 && local < clickAt + 0.12 ? 0.93 : 1;
      g.save(); g.scale(press, press);
      shadow(g, S);
      rr(g, -bw / 2 - S * 0.1, -bh / 2, bw, bh, bh * 0.22);
      g.fillStyle = done ? '#606060' : col; g.fill();
      noShadow(g);
      g.fillStyle = '#fff';
      fitText(g, done ? (st.text2 || 'ABONE OLUNDU') : (st.text || 'ABONE OL'), bw * 0.8, bh * 0.42, 800);
      g.fillText(done ? (st.text2 || 'ABONE OLUNDU') : (st.text || 'ABONE OL'), -S * 0.1, bh * 0.03);
      g.restore();
      // zil
      const ring = done ? Math.sin((local - clickAt) * 18) * Math.max(0, 1 - (local - clickAt) / 1.2) * 0.5 : 0;
      g.save(); g.translate(bw / 2 + S * 0.12, 0);
      g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.arc(0, 0, bh * 0.48, 0, Math.PI * 2); g.fill();
      drawBell(g, bh * 0.62, '#fff', ring);
      g.restore();
      // tıklama halkası
      if (local > clickAt && local < clickAt + 0.5) {
        const p = (local - clickAt) / 0.5;
        g.strokeStyle = `rgba(255,255,255,${(1 - p) * 0.8})`; g.lineWidth = S * 0.03;
        g.beginPath(); g.arc(S * 0.2, S * 0.05, S * 0.1 + p * S * 0.35, 0, Math.PI * 2); g.stroke();
      }
      // imleç
      if (local > 0.5 && local < 2.4) {
        const p = ease(clamp01((local - 0.55) / 0.65));
        const x = S * 1.3 + (S * 0.2 - S * 1.3) * p, y = S * 0.75 + (S * 0.05 - S * 0.75) * p;
        g.globalAlpha = alpha * clamp01((2.4 - local) / 0.3);
        cursor(g, x, y, S * 0.42, press);
      }
      break;
    }
    case 'like': {
      const tap = 0.8;
      const b = local > tap ? 1 + 0.25 * Math.sin(Math.min(1, (local - tap) / 0.35) * Math.PI) : 1;
      g.save(); g.translate(0, -S * 0.12); g.scale(b, b);
      shadow(g, S);
      g.fillStyle = col; g.beginPath(); g.arc(0, 0, S * 0.42, 0, Math.PI * 2); g.fill();
      noShadow(g);
      g.rotate(local > tap ? -0.25 * Math.sin(Math.min(1, (local - tap) / 0.35) * Math.PI) : 0);
      thumbPath(g, S * 0.5);
      if (local > tap) { g.fillStyle = '#fff'; g.fill(); } else { g.strokeStyle = '#fff'; g.lineWidth = S * 0.04; g.lineJoin = 'round'; g.stroke(); }
      g.restore();
      if (local > tap && local < tap + 0.7) {
        const p = (local - tap) / 0.7;
        for (let i = 0; i < 8; i++) {
          const a = i / 8 * Math.PI * 2, r = S * (0.45 + p * 0.3);
          g.fillStyle = i % 2 ? '#fff' : col; g.globalAlpha = alpha * (1 - p);
          g.beginPath(); g.arc(Math.cos(a) * r, -S * 0.12 + Math.sin(a) * r, S * 0.04 * (1 - p * 0.5), 0, Math.PI * 2); g.fill();
        }
        g.globalAlpha = alpha;
      }
      if (st.text) pill(g, st.text, S * 0.48, S);
      break;
    }
    case 'heart': {
      const beat = 1 + 0.1 * Math.max(0, Math.sin(local * Math.PI * 2.4)) ** 6;
      for (let i = 0; i < 5; i++) {
        const ph = ((local * 0.6 + i / 5) % 1);
        g.globalAlpha = alpha * (1 - ph) * 0.8;
        g.save(); g.translate(Math.sin(i * 2.1 + local * 2) * S * 0.35, S * 0.2 - ph * S * 0.75);
        g.fillStyle = col; heartPath(g, S * 0.2); g.fill(); g.restore();
      }
      g.globalAlpha = alpha;
      g.save(); g.scale(beat, beat); shadow(g, S);
      const gr = g.createLinearGradient(0, -S * 0.4, 0, S * 0.4); gr.addColorStop(0, '#fff'); gr.addColorStop(0.08, col); gr.addColorStop(1, col);
      g.fillStyle = gr; heartPath(g, S * 0.9); g.fill(); g.restore();
      break;
    }
    case 'bell': {
      const ang = Math.sin(local * 14) * 0.45 * Math.max(0.15, 1 - local / 1.5);
      g.save(); g.translate(0, -S * 0.12); shadow(g, S);
      g.translate(0, -S * 0.32); drawBell(g, S * 0.72, col, ang); g.restore();
      g.save(); g.translate(0, -S * 0.45);
      g.strokeStyle = col; g.lineWidth = S * 0.035; g.lineCap = 'round';
      const wv = clamp01(Math.sin(local * 7)) * (local < 2 ? 1 : 0);
      for (const sgn of [-1, 1]) for (let i = 0; i < 2; i++) {
        g.globalAlpha = alpha * wv; g.beginPath(); g.arc(0, -S * 0.02, S * (0.48 + i * 0.12), sgn > 0 ? -0.5 : Math.PI - 0.1, sgn > 0 ? 0.1 : Math.PI + 0.5); g.stroke();
      }
      g.restore(); g.globalAlpha = alpha;
      if (st.text) pill(g, st.text, S * 0.48, S);
      break;
    }
    case 'comment': {
      g.save(); g.translate(0, -S * 0.12); shadow(g, S);
      rr(g, -S * 0.55, -S * 0.36, S * 1.1, S * 0.62, S * 0.18); g.fillStyle = col; g.fill();
      g.beginPath(); g.moveTo(-S * 0.25, S * 0.24); g.lineTo(-S * 0.35, S * 0.44); g.lineTo(-S * 0.05, S * 0.25); g.fill();
      noShadow(g);
      for (let i = 0; i < 3; i++) {
        const j = Math.max(0, Math.sin(local * 7 - i * 0.9)) * S * 0.07;
        g.fillStyle = '#5b6170'; g.beginPath(); g.arc((i - 1) * S * 0.24, -S * 0.05 - j, S * 0.07, 0, Math.PI * 2); g.fill();
      }
      g.restore();
      if (st.text) pill(g, st.text, S * 0.48, S);
      break;
    }
    case 'share': {
      const k = 1 + 0.06 * Math.sin(local * 5);
      g.save(); g.translate(0, -S * 0.12); g.scale(k, k); shadow(g, S);
      rr(g, -S * 0.4, -S * 0.4, S * 0.8, S * 0.8, S * 0.2); g.fillStyle = col; g.fill(); noShadow(g);
      g.strokeStyle = '#fff'; g.lineWidth = S * 0.07; g.lineCap = 'round'; g.lineJoin = 'round';
      const dx = Math.sin(local * 5) * S * 0.03;
      g.beginPath(); g.moveTo(-S * 0.2, S * 0.18); g.quadraticCurveTo(-S * 0.18, -S * 0.1, S * 0.12 + dx, -S * 0.1); g.stroke();
      g.beginPath(); g.moveTo(S * 0.02 + dx, -S * 0.22); g.lineTo(S * 0.16 + dx, -S * 0.1); g.lineTo(S * 0.02 + dx, S * 0.02); g.stroke();
      g.restore();
      if (st.text) pill(g, st.text, S * 0.48, S);
      break;
    }
    case 'arrow': {
      g.rotate((st.rot || 0) * Math.PI / 180);
      const bob = Math.abs(Math.sin(local * 5)) * S * 0.15;
      g.translate(0, bob - S * 0.08); shadow(g, S);
      g.beginPath();
      g.moveTo(-S * 0.13, -S * 0.5); g.lineTo(S * 0.13, -S * 0.5); g.lineTo(S * 0.13, S * 0.05); g.lineTo(S * 0.34, S * 0.05);
      g.lineTo(0, S * 0.45); g.lineTo(-S * 0.34, S * 0.05); g.lineTo(-S * 0.13, S * 0.05); g.closePath();
      g.fillStyle = col; g.fill(); noShadow(g);
      g.strokeStyle = 'rgba(0,0,0,.6)'; g.lineWidth = S * 0.03; g.lineJoin = 'round'; g.stroke();
      break;
    }
    case 'wow': {
      const wob = 1 + 0.04 * Math.sin(local * 12);
      g.save(); g.rotate(-0.12 + 0.03 * Math.sin(local * 6)); g.scale(wob, wob); shadow(g, S);
      g.beginPath();
      const n = 14;
      for (let i = 0; i < n * 2; i++) {
        const a = i / (n * 2) * Math.PI * 2, r = (i % 2 ? 0.42 : 0.6) * S * (i % 4 === 0 ? 1.06 : 1);
        const x = Math.cos(a) * r * 1.25, y = Math.sin(a) * r;
        if (i) g.lineTo(x, y); else g.moveTo(x, y);
      }
      g.closePath(); g.fillStyle = col; g.fill(); noShadow(g);
      g.strokeStyle = '#111'; g.lineWidth = S * 0.035; g.lineJoin = 'round'; g.stroke();
      fitText(g, st.text || 'VAY!', S * 0.95, S * 0.34, 900);
      g.lineWidth = S * 0.06; g.strokeStyle = '#111'; g.strokeText(st.text || 'VAY!', 0, S * 0.02);
      g.fillStyle = '#e53935'; g.fillText(st.text || 'VAY!', 0, S * 0.02);
      g.restore();
      break;
    }
    case 'pin': {
      const drop = local < 0.35 ? -S * 0.6 * (1 - easeOut(local / 0.35)) : -Math.abs(Math.sin((local - 0.35) * 9)) * S * 0.06 * Math.max(0, 1 - (local - 0.35) / 0.8);
      g.save(); g.translate(0, -S * 0.15 + drop);
      g.fillStyle = 'rgba(0,0,0,.25)'; g.beginPath(); g.ellipse(0, S * 0.36 - drop, S * 0.16, S * 0.04, 0, 0, Math.PI * 2); g.fill();
      shadow(g, S);
      g.beginPath(); g.moveTo(0, S * 0.35);
      g.bezierCurveTo(-S * 0.12, S * 0.12, -S * 0.3, 0, -S * 0.3, -S * 0.18);
      g.arc(0, -S * 0.18, S * 0.3, Math.PI, 0);
      g.bezierCurveTo(S * 0.3, 0, S * 0.12, S * 0.12, 0, S * 0.35);
      g.fillStyle = col; g.fill(); noShadow(g);
      g.fillStyle = '#fff'; g.beginPath(); g.arc(0, -S * 0.18, S * 0.11, 0, Math.PI * 2); g.fill();
      g.restore();
      if (st.text) pill(g, st.text, S * 0.5, S, '#fff', '#111');
      break;
    }
    case 'new': {
      const bw = S * 1.15, bh = S * 0.42;
      g.save(); g.rotate(-0.06); shadow(g, S);
      rr(g, -bw / 2, -bh / 2, bw, bh, bh * 0.25); g.fillStyle = col; g.fill(); noShadow(g);
      g.save(); rr(g, -bw / 2, -bh / 2, bw, bh, bh * 0.25); g.clip();
      const sx = -bw + ((local % 1.6) / 1.6) * bw * 2.4;
      const gr = g.createLinearGradient(sx - S * 0.2, 0, sx + S * 0.2, 0);
      gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(-bw / 2, -bh / 2, bw, bh); g.restore();
      g.fillStyle = '#fff'; fitText(g, st.text || 'YENİ', bw * 0.8, bh * 0.55, 900); g.fillText(st.text || 'YENİ', 0, bh * 0.04);
      g.restore();
      break;
    }
    case 'countdown': {
      const seg = c.dur / 3, i = Math.min(2, Math.floor(local / seg)), p = (local - i * seg) / seg;
      g.lineWidth = S * 0.06;
      g.strokeStyle = 'rgba(255,255,255,.25)'; g.beginPath(); g.arc(0, 0, S * 0.42, 0, Math.PI * 2); g.stroke();
      g.strokeStyle = col; g.lineCap = 'round'; g.beginPath(); g.arc(0, 0, S * 0.42, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - p)); g.stroke();
      const k = backOut(clamp01(p / 0.25));
      g.save(); g.scale(k, k); shadow(g, S);
      g.fillStyle = col; font(g, S * 0.55, 900); g.fillText(String(3 - i), 0, S * 0.04); g.restore();
      break;
    }
    case 'smile': {
      const bob = Math.sin(local * 4) * 0.08;
      g.rotate(bob); shadow(g, S);
      g.fillStyle = col; g.beginPath(); g.arc(0, 0, S * 0.45, 0, Math.PI * 2); g.fill(); noShadow(g);
      const blink = (local % 2.2) > 2.05 ? 0.15 : 1;
      g.fillStyle = '#3b2a12';
      for (const sx of [-1, 1]) { g.beginPath(); g.ellipse(sx * S * 0.15, -S * 0.1, S * 0.055, S * 0.08 * blink, 0, 0, Math.PI * 2); g.fill(); }
      g.strokeStyle = '#3b2a12'; g.lineWidth = S * 0.045; g.lineCap = 'round';
      g.beginPath(); g.arc(0, S * 0.02, S * 0.24, 0.2 * Math.PI, 0.8 * Math.PI); g.stroke();
      g.fillStyle = 'rgba(255,90,90,.35)';
      for (const sx of [-1, 1]) { g.beginPath(); g.ellipse(sx * S * 0.28, S * 0.08, S * 0.07, S * 0.04, 0, 0, Math.PI * 2); g.fill(); }
      break;
    }
    case 'fire': {
      const layers = [[col, 1], ['#ffb300', 0.7], ['#fff3b0', 0.4]];
      layers.forEach(([fc, k], li) => {
        const f = (n) => Math.sin(local * (9 + li * 3) + n) * S * 0.04 * k;
        g.save(); g.translate(0, S * 0.36); g.scale(k, k);
        g.beginPath(); g.moveTo(0, 0);
        g.bezierCurveTo(-S * 0.42, -S * 0.02, -S * 0.38 + f(1), -S * 0.45, -S * 0.08 + f(2), -S * 0.62);
        g.bezierCurveTo(-S * 0.1, -S * 0.42, S * 0.02, -S * 0.38, S * 0.05 + f(3), -S * 0.82);
        g.bezierCurveTo(S * 0.3 + f(4), -S * 0.55, S * 0.42, -S * 0.25, S * 0.34, -S * 0.12);
        g.bezierCurveTo(S * 0.3, -S * 0.02, S * 0.2, 0, 0, 0);
        g.closePath(); g.fillStyle = fc; g.fill(); g.restore();
      });
      break;
    }
    case 'circle': {
      const p = ease(clamp01(local / 0.6));
      g.strokeStyle = col; g.lineWidth = S * 0.05; g.lineCap = 'round';
      g.beginPath();
      const steps = 60, total = Math.PI * 2.15;
      for (let i = 0; i <= steps * p; i++) {
        const a = -Math.PI * 0.6 + (i / steps) * total;
        const r = 1 + 0.04 * Math.sin(i * 0.4);
        const x = Math.cos(a) * S * 0.75 * r, y = Math.sin(a) * S * 0.48 * r * (1 + i / steps * 0.05);
        if (i) g.lineTo(x, y); else g.moveTo(x, y);
      }
      g.stroke();
      break;
    }
    case 'check': {
      shadow(g, S);
      g.fillStyle = col; g.beginPath(); g.arc(0, 0, S * 0.42, 0, Math.PI * 2); g.fill(); noShadow(g);
      const p = ease(clamp01((local - 0.2) / 0.45));
      g.strokeStyle = '#fff'; g.lineWidth = S * 0.08; g.lineCap = 'round'; g.lineJoin = 'round';
      const pts = [[-S * 0.2, 0], [-S * 0.05, S * 0.15], [S * 0.22, -S * 0.14]];
      g.beginPath(); g.moveTo(...pts[0]);
      if (p < 0.4) g.lineTo(pts[0][0] + (pts[1][0] - pts[0][0]) * p / 0.4, pts[0][1] + (pts[1][1] - pts[0][1]) * p / 0.4);
      else { g.lineTo(...pts[1]); const q = (p - 0.4) / 0.6; g.lineTo(pts[1][0] + (pts[2][0] - pts[1][0]) * q, pts[1][1] + (pts[2][1] - pts[1][1]) * q); }
      g.stroke();
      break;
    }
    case 'swipe': {
      g.strokeStyle = col; g.lineWidth = S * 0.07; g.lineCap = 'round'; g.lineJoin = 'round';
      for (let i = 0; i < 3; i++) {
        const ph = (local * 1.2 + i / 3) % 1;
        g.globalAlpha = alpha * Math.sin(ph * Math.PI);
        const y = S * 0.25 - ph * S * 0.55;
        g.beginPath(); g.moveTo(-S * 0.22, y + S * 0.12); g.lineTo(0, y - S * 0.06); g.lineTo(S * 0.22, y + S * 0.12); g.stroke();
      }
      g.globalAlpha = alpha;
      if (st.text) pill(g, st.text, S * 0.5, S);
      break;
    }
  }
  g.restore();
}

// Çıkartmanın sesleri (timeline'daki mutlak zamanlar)
export function stickerSounds(c) {
  if (!c.sticker?.sound) return [];
  const d = stickerById(c.sticker.id);
  return (d.sounds || []).filter((s) => s.at < c.dur).map((s) => ({ at: c.start + (d.id === 'countdown' ? s.at * c.dur / 3 : s.at), id: s.id }));
}

// Dikey (9:16) Shorts şablonları. Zamanlar: a/b videonun oranı (0–1), ya da at/dur saniye
// (at eksiyse videonun sonundan geriye sayılır). Yazılar ve çıkartmalar yeni katmanlara eklenir.
export const TEMPLATES = [
  { id: 'hook', name: 'Başlık ve altyazı', desc: 'Üstte başlık, altta altyazı, ilerleme çubuğu, sonda abone ol', items: [
    { kind: 'sticker', id: 'progress', a: 0, b: 1, y: -0.495 },
    { kind: 'text', style: 'title', content: 'BAŞLIĞINI YAZ', y: -0.33, size: 0.075, a: 0, b: 1 },
    { kind: 'text', style: 'caption', content: 'Altyazını buraya yaz', y: 0.27, size: 0.04, a: 0, b: 1 },
    { kind: 'sticker', id: 'subscribe', at: -4, dur: 4, y: 0.4, scale: 0.55 },
  ] },
  { id: 'fact', name: 'Biliyor muydun?', desc: 'Vurgulu soru, bilgi kutusu, YENİ etiketi ve beğen', items: [
    { kind: 'text', style: 'highlight', content: 'BİLİYOR MUYDUN?', y: -0.36, size: 0.055, a: 0, b: 1 },
    { kind: 'sticker', id: 'new', at: 0.3, dur: 3, x: 0.28, y: -0.27, scale: 0.4 },
    { kind: 'text', style: 'plain', content: 'İlginç bilgini buraya yaz', y: 0.26, size: 0.045, box: true, a: 0.1, b: 1 },
    { kind: 'sticker', id: 'like', at: -3, dur: 3, x: 0.3, y: 0.4, scale: 0.5 },
  ] },
  { id: 'top3', name: 'İlk 3 listesi', desc: 'Başlık ve sırayla 3., 2., 1. maddeler', items: [
    { kind: 'text', style: 'comic', content: 'EN İYİ 3', y: -0.36, size: 0.09, a: 0, b: 1 },
    { kind: 'text', style: 'lower', content: '3. Birinci madde', y: 0.28, size: 0.045, a: 0, b: 1 / 3 },
    { kind: 'text', style: 'lower', content: '2. İkinci madde', y: 0.28, size: 0.045, a: 1 / 3, b: 2 / 3, same: true },
    { kind: 'text', style: 'lower', content: '1. Üçüncü madde', y: 0.28, size: 0.045, a: 2 / 3, b: 1, same: true },
    { kind: 'sticker', id: 'fire', at: -2.5, dur: 2.5, x: 0.32, y: -0.36, scale: 0.45 },
  ] },
  { id: 'ask', name: 'Sence hangisi?', desc: 'Soru başlığı, yorum yap ve ok çıkartmaları', items: [
    { kind: 'text', style: 'comic', content: 'SENCE HANGİSİ?', y: -0.35, size: 0.08, a: 0, b: 1 },
    { kind: 'sticker', id: 'arrow', at: 0.5, dur: 3, y: -0.2, scale: 0.45 },
    { kind: 'sticker', id: 'comment', at: -4, dur: 4, y: 0.33, scale: 0.6 },
  ] },
  { id: 'vlog', name: 'Gezi vlogu', desc: 'El yazısı başlık, konum iğnesi ve kalp', items: [
    { kind: 'text', style: 'script', content: 'Bugün buradayız', y: -0.33, size: 0.07, a: 0, b: 0.6 },
    { kind: 'sticker', id: 'pin', at: 0.4, dur: 4, y: 0.3, scale: 0.6 },
    { kind: 'sticker', id: 'heart', at: -3, dur: 3, x: 0.3, y: 0.38, scale: 0.45 },
  ] },
];
