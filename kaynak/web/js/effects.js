// SarıAiEdit — video efektleri. Efekt klibi timeline'da bir katmana konur ve süresince
// altındaki tüm katmanların görüntüsünü işler (efekt katmanı).
// İnternet gerekmez; her şey tuval (canvas 2D) ile çizilir. Rastgelelik zamana bağlıdır,
// böylece önizleme ve dışa aktarma aynı görüntüyü verir.

export const EFFECTS = [
  { id: 'shake', name: 'Sarsıntı', cat: 'Hareket' },
  { id: 'zoomPulse', name: 'Nabız zoom', cat: 'Hareket' },
  { id: 'zoomBlur', name: 'Hız bulanıklığı', cat: 'Hareket' },
  { id: 'wave', name: 'Dalgalanma', cat: 'Hareket' },
  { id: 'glitch', name: 'Arıza (glitch)', cat: 'Arıza' },
  { id: 'rgbSplit', name: 'Renk kayması', cat: 'Arıza' },
  { id: 'vhs', name: 'VHS', cat: 'Retro' },
  { id: 'pixelate', name: 'Pikselleş', cat: 'Arıza' },
  { id: 'grain', name: 'Film greni', cat: 'Retro' },
  { id: 'oldFilm', name: 'Eski film', cat: 'Retro' },
  { id: 'lightLeak', name: 'Işık sızıntısı', cat: 'Işık' },
  { id: 'flash', name: 'Flaş', cat: 'Işık' },
  { id: 'strobe', name: 'Yanıp sönme', cat: 'Işık' },
  { id: 'bloom', name: 'Parlama', cat: 'Işık' },
  { id: 'dream', name: 'Rüya', cat: 'Işık' },
  { id: 'letterbox', name: 'Sinema şeridi', cat: 'Temel' },
  { id: 'vignette', name: 'Kenar karartma', cat: 'Temel' },
  { id: 'negative', name: 'Negatif', cat: 'Temel' },
  { id: 'nightVision', name: 'Gece görüşü', cat: 'Temel' },
  { id: 'mirror', name: 'Ayna', cat: 'Bölme' },
  { id: 'split4', name: 'Dörtlü ekran', cat: 'Bölme' },
  { id: 'split3', name: 'Üçlü ekran', cat: 'Bölme' },
  { id: 'snow', name: 'Kar yağışı', cat: 'Parti' },
  { id: 'rain', name: 'Yağmur', cat: 'Parti' },
  { id: 'confetti', name: 'Konfeti', cat: 'Parti' },
  { id: 'hearts', name: 'Kalp yağmuru', cat: 'Parti' },
  { id: 'sparkle', name: 'Parıltı', cat: 'Parti' },
  { id: 'bokeh', name: 'Bokeh ışıklar', cat: 'Parti' },
];
export const effectById = (id) => EFFECTS.find((e) => e.id === id) || EFFECTS[0];
export const effectData = (id) => ({ id, amt: 0.7, speed: 1 });

// tekrarlanabilir rastgele sayı
function rng(seed) {
  let s = (Math.floor(seed) * 2654435761) >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
const scr = [];
function scratch(i, w, h) {
  let c = scr[i];
  if (!c) { c = document.createElement('canvas'); scr[i] = c; }
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  return c;
}
// tuvalin o anki görüntüsünün kopyası
function snapshot(g, W, H, i = 0) {
  const c = scratch(i, W, H), x = c.getContext('2d');
  x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'copy'; x.filter = 'none';
  x.drawImage(g.canvas, 0, 0);
  x.globalCompositeOperation = 'source-over';
  return c;
}

// Parçacıklar: her parçacık zamana göre konumu hesaplanan, sonsuz döngüdeki bir nesne
function particles(g, W, H, t, n, draw, seed = 7) {
  const r = rng(seed);
  for (let i = 0; i < n; i++) draw(r(), r(), r(), r(), i, t);
}

// g: çizilmekte olan tuval; lt: efekt klibinin başından geçen süre; e: {id, amt, speed}
export function applyEffect(g, e, lt, W, H) {
  const a = Math.max(0, Math.min(1, e.amt ?? 0.7)), sp = e.speed || 1, t = lt * sp;
  const frame = Math.floor(t * 30);
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.filter = 'none';
  switch (e.id) {
    case 'shake': {
      const S = snapshot(g, W, H), k = a * 0.04;
      const ox = (Math.sin(t * 53) + Math.sin(t * 31)) * 0.5 * W * k, oy = (Math.cos(t * 47) + Math.sin(t * 23)) * 0.5 * H * k;
      const sc = 1 + k * 2.2;
      g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
      g.translate(W / 2 + ox, H / 2 + oy); g.rotate(Math.sin(t * 29) * k * 0.5); g.scale(sc, sc); g.translate(-W / 2, -H / 2);
      g.drawImage(S, 0, 0);
      break;
    }
    case 'zoomPulse': {
      const S = snapshot(g, W, H), ph = (t * 2) % 1, k = 1 + a * 0.18 * Math.pow(1 - ph, 3);
      g.translate(W / 2, H / 2); g.scale(k, k); g.translate(-W / 2, -H / 2);
      g.drawImage(S, 0, 0);
      break;
    }
    case 'zoomBlur': {
      const S = snapshot(g, W, H), n = 8;
      for (let i = 1; i <= n; i++) {
        const k = 1 + a * 0.08 * i / n * (0.6 + 0.4 * Math.sin(t * 3));
        g.globalAlpha = 0.5 / (i + 1);
        g.setTransform(k, 0, 0, k, W / 2 * (1 - k), H / 2 * (1 - k));
        g.drawImage(S, 0, 0);
      }
      break;
    }
    case 'wave': {
      const S = snapshot(g, W, H), rows = 60, h = H / rows;
      for (let i = 0; i < rows; i++) {
        const off = Math.sin(i * 0.35 + t * 5) * W * 0.02 * a;
        g.drawImage(S, 0, i * h, W, h + 1, off, i * h, W, h + 1);
      }
      break;
    }
    case 'glitch': {
      const S = snapshot(g, W, H), r = rng(frame + 11);
      const burst = r() < 0.35 + a * 0.4 ? 1 : 0.25;
      const rows = 18;
      for (let i = 0; i < rows; i++) {
        const y = r() * H, h = H * (0.01 + r() * 0.06), off = (r() - 0.5) * W * 0.12 * a * burst;
        g.drawImage(S, 0, y, W, h, off, y, W, h);
      }
      g.globalCompositeOperation = 'screen'; g.globalAlpha = 0.35 * a * burst;
      g.drawImage(S, W * 0.012 * a, 0);
      g.globalCompositeOperation = 'source-over';
      break;
    }
    case 'rgbSplit': {
      const S = snapshot(g, W, H), d = W * 0.012 * a * (0.6 + 0.4 * Math.sin(t * 4));
      const tint = (col, dx) => {
        const c = scratch(1, W, H), x = c.getContext('2d');
        x.globalCompositeOperation = 'copy'; x.drawImage(S, 0, 0);
        x.globalCompositeOperation = 'multiply'; x.fillStyle = col; x.fillRect(0, 0, W, H);
        x.globalCompositeOperation = 'destination-in'; x.drawImage(S, 0, 0);
        x.globalCompositeOperation = 'source-over';
        g.drawImage(c, dx, 0);
      };
      g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
      g.globalCompositeOperation = 'lighter';
      tint('#ff0000', -d); tint('#00ff00', 0); tint('#0000ff', d);
      g.globalCompositeOperation = 'source-over';
      break;
    }
    case 'vhs': {
      const S = snapshot(g, W, H), r = rng(frame);
      g.filter = `blur(${(W / 1920 * 1.2).toFixed(2)}px) saturate(1.25) contrast(1.05)`;
      g.drawImage(S, 0, 0);
      g.filter = 'none';
      g.globalCompositeOperation = 'screen'; g.globalAlpha = 0.25 * a;
      g.drawImage(S, W * 0.006, 0);
      g.globalCompositeOperation = 'source-over'; g.globalAlpha = 0.12 * a; g.fillStyle = '#000';
      const lh = Math.max(2, Math.round(H / 270));
      for (let y = 0; y < H; y += lh * 2) g.fillRect(0, y, W, lh);
      // kayan bozuk bant
      const by = ((t * 0.25) % 1) * H * 1.2 - H * 0.1, bh = H * 0.05;
      g.globalAlpha = 0.5 * a;
      g.drawImage(S, 0, by, W, bh, (r() - 0.5) * W * 0.04, by, W, bh);
      g.globalAlpha = 0.08 * a; g.fillStyle = '#fff';
      for (let i = 0; i < 120; i++) g.fillRect(r() * W, r() * H, W * 0.01 * r(), 1.5);
      break;
    }
    case 'pixelate': {
      const S = snapshot(g, W, H), cell = Math.max(2, Math.round(W * (0.005 + 0.035 * a)));
      const c = scratch(1, Math.max(1, Math.round(W / cell)), Math.max(1, Math.round(H / cell))), x = c.getContext('2d');
      x.imageSmoothingEnabled = true; x.drawImage(S, 0, 0, c.width, c.height);
      g.imageSmoothingEnabled = false; g.drawImage(c, 0, 0, c.width, c.height, 0, 0, W, H); g.imageSmoothingEnabled = true;
      break;
    }
    case 'grain': {
      const n = noiseTile(frame), p = g.createPattern(n, 'repeat');
      g.globalCompositeOperation = 'overlay'; g.globalAlpha = 0.55 * a; g.fillStyle = p;
      const s = W / 1280; g.scale(s, s); g.fillRect(0, 0, W / s, H / s);
      break;
    }
    case 'oldFilm': {
      const S = snapshot(g, W, H), r = rng(frame);
      g.filter = `sepia(${(0.7 * a).toFixed(2)}) contrast(1.1) brightness(${(0.95 + r() * 0.1 * a).toFixed(3)})`;
      g.drawImage(S, (r() - 0.5) * W * 0.003, (r() - 0.5) * H * 0.004);
      g.filter = 'none';
      g.globalAlpha = 0.5 * a; g.strokeStyle = 'rgba(30,20,10,.8)'; g.lineWidth = Math.max(1, W / 1200);
      for (let i = 0; i < 3; i++) if (r() < 0.6) { const x = r() * W; g.beginPath(); g.moveTo(x, 0); g.lineTo(x + (r() - 0.5) * 20, H); g.stroke(); }
      g.fillStyle = 'rgba(20,15,10,.7)';
      for (let i = 0; i < 6; i++) if (r() < 0.4) { g.beginPath(); g.arc(r() * W, r() * H, W * 0.002 * (1 + r() * 3), 0, Math.PI * 2); g.fill(); }
      vign(g, W, H, 0.6 * a);
      break;
    }
    case 'lightLeak': {
      g.globalCompositeOperation = 'screen';
      for (let i = 0; i < 2; i++) {
        const cx = W * (0.5 + 0.55 * Math.sin(t * 0.7 + i * 2.4)), cy = H * (0.4 + 0.4 * Math.cos(t * 0.5 + i));
        const gr = g.createRadialGradient(cx, cy, 0, cx, cy, Math.hypot(W, H) * 0.55);
        gr.addColorStop(0, i ? 'rgba(255,90,40,.9)' : 'rgba(255,205,120,.9)'); gr.addColorStop(0.45, i ? 'rgba(220,30,60,.35)' : 'rgba(255,120,40,.35)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.globalAlpha = a * (0.55 + 0.25 * Math.sin(t * 1.3 + i));
        g.fillStyle = gr; g.fillRect(0, 0, W, H);
      }
      break;
    }
    case 'flash': {
      const ph = (t * 1.2) % 1, k = Math.pow(Math.max(0, 1 - ph * 4), 2);
      g.globalAlpha = k * a; g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
      break;
    }
    case 'strobe': {
      if (Math.floor(t * 8) % 2) { g.globalAlpha = 0.85 * a; g.fillStyle = '#000'; g.fillRect(0, 0, W, H); }
      break;
    }
    case 'bloom': case 'dream': {
      const S = snapshot(g, W, H), dream = e.id === 'dream';
      const c = scratch(1, Math.round(W / 4), Math.round(H / 4)), x = c.getContext('2d');
      x.filter = `blur(${dream ? 6 : 4}px) brightness(${dream ? 1.1 : 1.3})`; x.clearRect(0, 0, c.width, c.height); x.drawImage(S, 0, 0, c.width, c.height); x.filter = 'none';
      g.globalCompositeOperation = 'screen'; g.globalAlpha = a * (dream ? 0.8 : 0.65);
      g.drawImage(c, 0, 0, W, H);
      if (dream) { g.globalCompositeOperation = 'soft-light'; g.globalAlpha = a * 0.4; g.fillStyle = '#ffb3e6'; g.fillRect(0, 0, W, H); }
      break;
    }
    case 'letterbox': {
      const h = H * 0.12 * a * Math.min(1, lt * 3);
      g.fillStyle = '#000'; g.fillRect(0, 0, W, h); g.fillRect(0, H - h, W, h);
      break;
    }
    case 'vignette': vign(g, W, H, a); break;
    case 'negative': {
      g.globalCompositeOperation = 'difference'; g.globalAlpha = a; g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
      break;
    }
    case 'nightVision': {
      const S = snapshot(g, W, H);
      g.filter = 'grayscale(1) brightness(1.3) contrast(1.2)'; g.drawImage(S, 0, 0); g.filter = 'none';
      g.globalCompositeOperation = 'multiply'; g.globalAlpha = a; g.fillStyle = '#39ff6a'; g.fillRect(0, 0, W, H);
      g.globalCompositeOperation = 'source-over';
      const n = noiseTile(frame); g.globalAlpha = 0.25 * a; g.fillStyle = g.createPattern(n, 'repeat'); g.fillRect(0, 0, W, H);
      vign(g, W, H, 0.8 * a);
      break;
    }
    case 'mirror': {
      const S = snapshot(g, W, H);
      g.save(); g.beginPath(); g.rect(W / 2, 0, W / 2, H); g.clip();
      g.translate(W, 0); g.scale(-1, 1); g.drawImage(S, 0, 0); g.restore();
      break;
    }
    case 'split4': case 'split3': {
      const S = snapshot(g, W, H);
      g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
      if (e.id === 'split4') for (let i = 0; i < 4; i++) g.drawImage(S, (i % 2) * W / 2, Math.floor(i / 2) * H / 2, W / 2, H / 2);
      else for (let i = 0; i < 3; i++) g.drawImage(S, W / 3, 0, W / 3, H, i * W / 3, 0, W / 3, H);
      break;
    }
    case 'snow': particles(g, W, H, t, Math.round(80 + 220 * a), (rx, ry, rs, rp) => {
      const y = ((ry + t * (0.05 + rs * 0.1)) % 1) * H * 1.05 - H * 0.02, x = (rx * W + Math.sin(t * (0.6 + rp) + rp * 6) * W * 0.02);
      g.globalAlpha = 0.5 + rs * 0.5; g.fillStyle = '#fff'; g.beginPath(); g.arc(x, y, W * (0.0015 + rs * 0.003), 0, Math.PI * 2); g.fill();
    }); break;
    case 'rain': {
      g.strokeStyle = 'rgba(200,220,255,.55)'; g.lineWidth = Math.max(1, W / 1400);
      particles(g, W, H, t, Math.round(100 + 300 * a), (rx, ry, rs) => {
        const y = ((ry + t * (0.9 + rs * 0.6)) % 1) * H * 1.1 - H * 0.05, x = rx * W - y * 0.08, L = H * (0.03 + rs * 0.03);
        g.globalAlpha = 0.4 + rs * 0.5; g.beginPath(); g.moveTo(x, y); g.lineTo(x - L * 0.08, y + L); g.stroke();
      });
      g.globalAlpha = 0.12 * a; g.fillStyle = '#0a1830'; g.fillRect(0, 0, W, H);
      break;
    }
    case 'confetti': {
      const cols = ['#ff4d6d', '#ffd23b', '#3bd6ff', '#7cff6b', '#b46bff', '#ff9a2e'];
      particles(g, W, H, t, Math.round(60 + 180 * a), (rx, ry, rs, rp, i) => {
        const y = ((ry + t * (0.12 + rs * 0.12)) % 1) * H * 1.1 - H * 0.05, x = rx * W + Math.sin(t * 2 + rp * 9) * W * 0.02;
        const s = W * (0.004 + rs * 0.005);
        g.save(); g.translate(x, y); g.rotate(t * (2 + rp * 4) + rp * 6); g.scale(1, Math.abs(Math.sin(t * 3 + rp * 7)) + 0.15);
        g.fillStyle = cols[i % cols.length]; g.fillRect(-s, -s * 0.5, s * 2, s); g.restore();
      });
      break;
    }
    case 'hearts': {
      particles(g, W, H, t, Math.round(14 + 40 * a), (rx, ry, rs, rp) => {
        const y = H * 1.05 - ((ry + t * (0.08 + rs * 0.08)) % 1) * H * 1.15, x = rx * W + Math.sin(t * 1.5 + rp * 8) * W * 0.03;
        const s = W * (0.012 + rs * 0.02);
        g.globalAlpha = 0.6 + 0.4 * rs; g.fillStyle = rp > 0.5 ? '#ff3b6b' : '#ff8fb1';
        heart(g, x, y, s);
      });
      break;
    }
    case 'sparkle': {
      particles(g, W, H, t, Math.round(20 + 60 * a), (rx, ry, rs, rp) => {
        const k = Math.max(0, Math.sin((t * (1 + rs) + rp) * Math.PI * 2));
        if (k < 0.05) return;
        const x = rx * W, y = ry * H, s = W * (0.006 + rs * 0.012) * k;
        g.globalAlpha = k; g.fillStyle = '#fff8d8';
        g.beginPath(); g.moveTo(x, y - s * 2); g.lineTo(x + s * 0.3, y - s * 0.3); g.lineTo(x + s * 2, y); g.lineTo(x + s * 0.3, y + s * 0.3);
        g.lineTo(x, y + s * 2); g.lineTo(x - s * 0.3, y + s * 0.3); g.lineTo(x - s * 2, y); g.lineTo(x - s * 0.3, y - s * 0.3); g.closePath(); g.fill();
      });
      break;
    }
    case 'bokeh': {
      g.globalCompositeOperation = 'screen';
      const cols = ['255,200,120', '255,140,180', '140,200,255', '255,240,200'];
      particles(g, W, H, t, Math.round(12 + 30 * a), (rx, ry, rs, rp, i) => {
        const x = (rx * W + Math.sin(t * 0.4 + rp * 7) * W * 0.04), y = (ry * H + Math.cos(t * 0.3 + rp * 5) * H * 0.04), R = W * (0.02 + rs * 0.05);
        const gr = g.createRadialGradient(x, y, 0, x, y, R);
        gr.addColorStop(0, `rgba(${cols[i % 4]},${(0.35 * a).toFixed(2)})`); gr.addColorStop(0.7, `rgba(${cols[i % 4]},${(0.2 * a).toFixed(2)})`); gr.addColorStop(1, `rgba(${cols[i % 4]},0)`);
        g.fillStyle = gr; g.beginPath(); g.arc(x, y, R, 0, Math.PI * 2); g.fill();
      });
      break;
    }
    default: break;
  }
  g.restore();
}

function vign(g, W, H, a) {
  const d = Math.hypot(W, H) / 2, gr = g.createRadialGradient(W / 2, H / 2, d * 0.35, W / 2, H / 2, d);
  gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, `rgba(0,0,0,${(0.9 * a).toFixed(3)})`);
  g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.fillStyle = gr; g.fillRect(0, 0, W, H);
}
function heart(g, x, y, s) {
  g.beginPath();
  g.moveTo(x, y + s * 0.3);
  g.bezierCurveTo(x - s, y - s * 0.4, x - s * 0.5, y - s, x, y - s * 0.45);
  g.bezierCurveTo(x + s * 0.5, y - s, x + s, y - s * 0.4, x, y + s * 0.3);
  g.fill();
}
const noiseCache = new Map();
function noiseTile(frame) {
  const k = frame % 8;
  if (noiseCache.has(k)) return noiseCache.get(k);
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const x = c.getContext('2d'), d = x.createImageData(256, 256), r = rng(k * 97 + 3);
  for (let i = 0; i < d.data.length; i += 4) { const v = r() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; }
  x.putImageData(d, 0, 0);
  noiseCache.set(k, c);
  return c;
}
