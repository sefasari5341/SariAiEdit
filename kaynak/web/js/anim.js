// SarıAiEdit — video, görsel ve çıkartma klipleri için giriş, çıkış ve döngü animasyonları.
// c.anim = { in: {type, dur}, out: {type, dur}, loop: {type, speed} }
// Her an için bir dönüşüm hesaplanır: kayma (tuval oranı), ölçek, döndürme, saydamlık, bulanıklık.

export const ANIM_IN = [
  { id: 'fade', name: 'Belirme' },
  { id: 'zoomIn', name: 'Yakınlaşarak' },
  { id: 'zoomOut', name: 'Uzaklaşarak' },
  { id: 'left', name: 'Soldan kay' },
  { id: 'right', name: 'Sağdan kay' },
  { id: 'up', name: 'Aşağıdan çık' },
  { id: 'down', name: 'Yukarıdan in' },
  { id: 'spin', name: 'Dönerek' },
  { id: 'bounce', name: 'Zıplayarak' },
  { id: 'blur', name: 'Bulanıktan netleş' },
  { id: 'swing', name: 'Sallanarak' },
  { id: 'flip', name: 'Çevrilerek' },
  { id: 'drop', name: 'Düşerek' },
  { id: 'pop', name: 'Patlayarak' },
  { id: 'wipe', name: 'Açılarak' },
];
export const ANIM_OUT = ANIM_IN.map((a) => ({ ...a, name: {
  fade: 'Kaybolma', zoomIn: 'Küçülerek', zoomOut: 'Büyüyerek', left: 'Sola kay', right: 'Sağa kay', up: 'Aşağı in',
  down: 'Yukarı çık', spin: 'Dönerek', bounce: 'Zıplayarak', blur: 'Bulanıklaşarak', swing: 'Sallanarak', flip: 'Çevrilerek',
  drop: 'Yükselerek', pop: 'Sönerek', wipe: 'Kapanarak' }[a.id] }));
export const ANIM_LOOP = [
  { id: 'pulse', name: 'Nabız' },
  { id: 'shake', name: 'Titreşim' },
  { id: 'sway', name: 'Salınım' },
  { id: 'float', name: 'Süzülme' },
  { id: 'spin', name: 'Dönme' },
  { id: 'heart', name: 'Kalp atışı' },
  { id: 'jelly', name: 'Jöle' },
  { id: 'flicker', name: 'Titrek ışık' },
  { id: 'zoomLoop', name: 'Yavaş yakınlaşma' },
];

const easeOut = (p) => 1 - Math.pow(1 - p, 3);
const back = (p) => { const s = 1.70158; return 1 + (s + 1) * Math.pow(p - 1, 3) + s * Math.pow(p - 1, 2); };
const bounceOut = (p) => {
  const n = 7.5625, d = 2.75;
  if (p < 1 / d) return n * p * p;
  if (p < 2 / d) return n * (p -= 1.5 / d) * p + 0.75;
  if (p < 2.5 / d) return n * (p -= 2.25 / d) * p + 0.9375;
  return n * (p -= 2.625 / d) * p + 0.984375;
};

// type, p: 0 (başlangıç, görünmez) .. 1 (yerinde)
function enter(type, p, o) {
  const e = easeOut(p), q = 1 - e;
  switch (type) {
    case 'fade': o.a *= e; break;
    case 'zoomIn': o.s *= 0.4 + 0.6 * e; o.a *= Math.min(1, p * 2); break;
    case 'zoomOut': o.s *= 1 + 0.8 * q; o.a *= Math.min(1, p * 2); break;
    case 'left': o.x -= q * 1.1; break;
    case 'right': o.x += q * 1.1; break;
    case 'up': o.y += q * 1.1; break;
    case 'down': o.y -= q * 1.1; break;
    case 'spin': o.r -= q * 360; o.s *= 0.3 + 0.7 * e; o.a *= Math.min(1, p * 2); break;
    case 'bounce': o.y -= (1 - bounceOut(p)) * 0.9; break;
    case 'blur': o.blur += q * 30; o.a *= Math.min(1, p * 1.6); break;
    case 'swing': o.r += Math.sin(p * Math.PI * 3) * 25 * q; o.a *= Math.min(1, p * 3); break;
    case 'flip': o.sx *= Math.max(0.001, e); break;
    case 'drop': o.y -= (1 - back(p)) * 0.6; o.a *= Math.min(1, p * 3); break;
    case 'pop': o.s *= Math.max(0.001, back(p)); break;
    case 'wipe': o.clip = e; break;
    default: break;
  }
}

function loopAt(type, t, speed, o) {
  const w = t * (speed || 1);
  switch (type) {
    case 'pulse': o.s *= 1 + 0.05 * Math.sin(w * Math.PI * 2); break;
    case 'shake': o.x += Math.sin(w * 61) * 0.006; o.y += Math.cos(w * 47) * 0.006; break;
    case 'sway': o.r += Math.sin(w * Math.PI * 1.2) * 6; break;
    case 'float': o.y += Math.sin(w * Math.PI) * 0.02; break;
    case 'spin': o.r += (w * 90) % 360; break;
    case 'heart': { const k = (w % 1); o.s *= 1 + (k < 0.15 ? Math.sin(k / 0.15 * Math.PI) * 0.08 : k < 0.35 ? Math.sin((k - 0.15) / 0.2 * Math.PI) * 0.05 : 0); break; }
    case 'jelly': o.sx *= 1 + Math.sin(w * Math.PI * 3) * 0.05; o.s *= 1 - Math.sin(w * Math.PI * 3) * 0.025; break;
    case 'flicker': o.a *= 0.75 + 0.25 * (0.5 + 0.5 * Math.sin(w * 37) * Math.sin(w * 13)); break;
    case 'zoomLoop': o.s *= 1 + 0.08 * ((w * 0.25) % 1); break;
    default: break;
  }
}

export const animActive = (c) => !!(c.anim && ((c.anim.in && c.anim.in.type) || (c.anim.out && c.anim.out.type) || (c.anim.loop && c.anim.loop.type)));
export const animDur = (a, c) => Math.max(0.1, Math.min(a.dur || 0.5, c.dur * 0.5));

// Klibin o andaki animasyon dönüşümü
export function animState(c, t) {
  const o = { x: 0, y: 0, s: 1, sx: 1, r: 0, a: 1, blur: 0, clip: 1 };
  if (!animActive(c)) return o;
  const lt = t - c.start, A = c.anim;
  if (A.in && A.in.type) { const d = animDur(A.in, c); if (lt < d) enter(A.in.type, Math.max(0, lt / d), o); }
  if (A.out && A.out.type) { const d = animDur(A.out, c); const rest = c.dur - lt; if (rest < d) enter(A.out.type, Math.max(0, rest / d), o); }
  if (A.loop && A.loop.type) loopAt(A.loop.type, lt, A.loop.speed, o);
  return o;
}
