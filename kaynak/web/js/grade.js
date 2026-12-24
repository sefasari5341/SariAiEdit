// SarıAiEdit — gelişmiş renk ayarı: HSL (8 renk), eğriler, renk tekerlekleri ve LUT (.cube).
// Ekran kartında (WebGL2) tek geçişte çalışır. Yeşil perde gibi saydam kaynakları da bozmaz.
import { state } from './store.js';

export const HSL_COLORS = [
  { id: 'red', name: 'Kırmızı', hue: 0, css: '#ff3b3b' },
  { id: 'orange', name: 'Turuncu', hue: 30, css: '#ff9a2e' },
  { id: 'yellow', name: 'Sarı', hue: 60, css: '#ffe23b' },
  { id: 'green', name: 'Yeşil', hue: 120, css: '#3bd65a' },
  { id: 'cyan', name: 'Camgöbeği', hue: 180, css: '#2ee0e0' },
  { id: 'blue', name: 'Mavi', hue: 225, css: '#3b6dff' },
  { id: 'purple', name: 'Mor', hue: 275, css: '#9b4dff' },
  { id: 'magenta', name: 'Pembe', hue: 315, css: '#ff3bc4' },
];
export const WHEELS = [
  { id: 'lift', name: 'Gölgeler' },
  { id: 'gamma', name: 'Orta tonlar' },
  { id: 'gain', name: 'Parlak yerler' },
  { id: 'offset', name: 'Genel' },
];
export const CURVE_CH = [
  { id: 'rgb', name: 'Tümü', css: '#ffffff' },
  { id: 'r', name: 'Kırmızı', css: '#ff5a5a' },
  { id: 'g', name: 'Yeşil', css: '#4ee07a' },
  { id: 'b', name: 'Mavi', css: '#5a8cff' },
];

const isId = (pts) => !pts || pts.length < 2 || (pts.length === 2 && pts[0][0] === 0 && pts[0][1] === 0 && pts[1][0] === 1 && pts[1][1] === 1);
// Renk ayarı gerçekten bir şey değiştiriyor mu?
export function gradeActive(gr) {
  if (!gr) return false;
  if (gr.lut && state.luts[gr.lut] && (gr.lutAmt ?? 1) > 0) return true;
  if (gr.hsl && Object.values(gr.hsl).some((v) => v && (v.h || v.s || v.l))) return true;
  if (gr.curves && Object.values(gr.curves).some((p) => !isId(p))) return true;
  if (gr.wheels && Object.values(gr.wheels).some((w) => w && (w.amt || w.lum))) return true;
  return false;
}

// Eğri noktalarından 256 değerlik tablo (yumuşak, taşmayan Hermite eğrisi)
export function curveTable(pts) {
  const out = new Float32Array(256);
  if (isId(pts)) { for (let i = 0; i < 256; i++) out[i] = i / 255; return out; }
  const P = [...pts].sort((a, b) => a[0] - b[0]);
  const n = P.length, d = [], m = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) d.push((P[i + 1][1] - P[i][1]) / Math.max(1e-6, P[i + 1][0] - P[i][0]));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(d[i]) < 1e-9) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], h = a * a + b * b;
    if (h > 9) { const t = 3 / Math.sqrt(h); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  for (let k = 0; k < 256; k++) {
    const x = k / 255;
    let i = 0;
    while (i < n - 2 && x > P[i + 1][0]) i++;
    let y;
    if (x <= P[0][0]) y = P[0][1];
    else if (x >= P[n - 1][0]) y = P[n - 1][1];
    else {
      const x0 = P[i][0], x1 = P[i + 1][0], h = x1 - x0, t = (x - x0) / h;
      const t2 = t * t, t3 = t2 * t;
      y = (2 * t3 - 3 * t2 + 1) * P[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * P[i + 1][1] + (t3 - t2) * h * m[i + 1];
    }
    out[k] = Math.min(1, Math.max(0, y));
  }
  return out;
}

// .cube dosyasını okur: { name, size, data: Float32Array (r,g,b sırasıyla, kırmızı en hızlı değişen) }
export function parseCube(text, name = 'LUT') {
  let size = 0, title = name;
  const vals = [];
  let dmin = [0, 0, 0], dmax = [1, 1, 1];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line[0] === '#') continue;
    const up = line.toUpperCase();
    if (up.startsWith('TITLE')) { title = line.replace(/^TITLE\s*/i, '').replace(/^"|"$/g, '') || name; continue; }
    if (up.startsWith('LUT_3D_SIZE')) { size = parseInt(line.split(/\s+/)[1], 10); continue; }
    if (up.startsWith('LUT_1D_SIZE')) throw new Error('Yalnızca 3B LUT (.cube) dosyaları destekleniyor.');
    if (up.startsWith('DOMAIN_MIN')) { dmin = line.split(/\s+/).slice(1, 4).map(Number); continue; }
    if (up.startsWith('DOMAIN_MAX')) { dmax = line.split(/\s+/).slice(1, 4).map(Number); continue; }
    if (/^[A-Z_]/.test(up)) continue;
    const p = line.split(/\s+/).map(Number);
    if (p.length >= 3 && p.every((v) => Number.isFinite(v))) vals.push(p[0], p[1], p[2]);
  }
  if (!size || size < 2 || size > 128) throw new Error('LUT dosyasında boyut bilgisi bulunamadı.');
  if (vals.length < size * size * size * 3) throw new Error('LUT dosyası eksik ya da bozuk.');
  const data = new Float32Array(size * size * size * 3);
  for (let i = 0; i < data.length; i++) {
    const c = i % 3;
    data[i] = (vals[i] - dmin[c]) / Math.max(1e-6, dmax[c] - dmin[c]);
  }
  return { name: title, size, data };
}

// ---------- WebGL2 ----------
const VS = `#version 300 es
in vec2 p; out vec2 uv;
void main(){ uv = vec2((p.x+1.0)*0.5, 1.0-(p.y+1.0)*0.5); gl_Position = vec4(p,0.0,1.0); }`;
const FS = `#version 300 es
precision highp float; precision highp sampler3D;
in vec2 uv; out vec4 o;
uniform sampler2D tex; uniform sampler2D curves; uniform sampler3D lut;
uniform float useCurves, useHsl, useWheels, useLut, lutAmt, lutSize;
uniform vec3 hsl[8];
uniform vec3 lift, gam, gain, offs;
vec3 rgb2hsl(vec3 c){
  float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));
  float l = (mx + mn) * 0.5, h = 0.0, s = 0.0, d = mx - mn;
  if (d > 1e-5) {
    s = l > 0.5 ? d / (2.0 - mx - mn) : d / (mx + mn);
    if (mx == c.r) h = (c.g - c.b) / d + (c.g < c.b ? 6.0 : 0.0);
    else if (mx == c.g) h = (c.b - c.r) / d + 2.0;
    else h = (c.r - c.g) / d + 4.0;
    h /= 6.0;
  }
  return vec3(h, s, l);
}
float h2c(float p, float q, float t){
  t = fract(t);
  if (t < 1.0/6.0) return p + (q - p) * 6.0 * t;
  if (t < 0.5) return q;
  if (t < 2.0/3.0) return p + (q - p) * (2.0/3.0 - t) * 6.0;
  return p;
}
vec3 hsl2rgb(vec3 c){
  if (c.y < 1e-5) return vec3(c.z);
  float q = c.z < 0.5 ? c.z * (1.0 + c.y) : c.z + c.y - c.z * c.y, p = 2.0 * c.z - q;
  return vec3(h2c(p, q, c.x + 1.0/3.0), h2c(p, q, c.x), h2c(p, q, c.x - 1.0/3.0));
}
const float HUES[8] = float[8](0.0, 30.0, 60.0, 120.0, 180.0, 225.0, 275.0, 315.0);
void main(){
  vec4 c = texture(tex, uv);
  float a = c.a;
  vec3 v = c.rgb;
  if (useWheels > 0.5) {
    v = v + offs;
    v = v * gain + lift * (1.0 - v);
    v = pow(max(v, vec3(0.0)), 1.0 / max(gam, vec3(0.05)));
  }
  if (useHsl > 0.5) {
    vec3 h = rgb2hsl(clamp(v, 0.0, 1.0));
    float hd = h.x * 360.0;
    vec3 acc = vec3(0.0);
    for (int i = 0; i < 8; i++) {
      float d = abs(mod(hd - HUES[i] + 540.0, 360.0) - 180.0);
      float w = max(0.0, 1.0 - d / 38.0);
      w = w * w * (3.0 - 2.0 * w) * smoothstep(0.02, 0.25, h.y);
      acc += hsl[i] * w;
    }
    h.x = fract(h.x + acc.x * 30.0 / 360.0);
    h.y = clamp(h.y * (1.0 + acc.y), 0.0, 1.0);
    h.z = clamp(h.z + acc.z * 0.25 * (1.0 - abs(2.0 * h.z - 1.0)), 0.0, 1.0);
    v = hsl2rgb(h);
  }
  v = clamp(v, 0.0, 1.0);
  if (useCurves > 0.5) {
    v = vec3(texture(curves, vec2(v.r * 255.0/256.0 + 0.5/256.0, 0.5)).a,
             texture(curves, vec2(v.g * 255.0/256.0 + 0.5/256.0, 0.5)).a,
             texture(curves, vec2(v.b * 255.0/256.0 + 0.5/256.0, 0.5)).a);
    v = vec3(texture(curves, vec2(v.r * 255.0/256.0 + 0.5/256.0, 0.5)).r,
             texture(curves, vec2(v.g * 255.0/256.0 + 0.5/256.0, 0.5)).g,
             texture(curves, vec2(v.b * 255.0/256.0 + 0.5/256.0, 0.5)).b);
  }
  if (useLut > 0.5) {
    vec3 q = v * (lutSize - 1.0) / lutSize + 0.5 / lutSize;
    v = mix(v, texture(lut, q).rgb, lutAmt);
  }
  o = vec4(clamp(v, 0.0, 1.0) * a, a);
}`;

let gl = null, cvs = null, prog = null, tex = null, curveTex = null, lutTex = null, loc = {}, failed = false;
let lutLoaded = null, curveKey = '';
function setup() {
  if (gl || failed) return gl;
  cvs = document.createElement('canvas');
  gl = cvs.getContext('webgl2', { premultipliedAlpha: true, preserveDrawingBuffer: true, alpha: true });
  if (!gl) { failed = true; return null; }
  const sh = (type, src) => {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.warn('grade shader:', gl.getShaderInfoLog(s));
    return s;
  };
  prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.warn('grade link:', gl.getProgramInfoLog(prog)); failed = true; gl = null; return null; }
  gl.useProgram(prog);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const p = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(p);
  gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
  const mk = (target) => {
    const t = gl.createTexture();
    gl.bindTexture(target, t);
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (target === gl.TEXTURE_3D) gl.texParameteri(target, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
    return t;
  };
  tex = mk(gl.TEXTURE_2D); curveTex = mk(gl.TEXTURE_2D); lutTex = mk(gl.TEXTURE_3D);
  for (const n of ['tex', 'curves', 'lut', 'useCurves', 'useHsl', 'useWheels', 'useLut', 'lutAmt', 'lutSize', 'hsl', 'lift', 'gam', 'gain', 'offs']) loc[n] = gl.getUniformLocation(prog, n);
  gl.uniform1i(loc.tex, 0); gl.uniform1i(loc.curves, 1); gl.uniform1i(loc.lut, 2);
  return gl;
}

// Tekerlek: ton (derece) + miktar (0..1) + parlaklık (-1..1) -> renk kayması
function wheelVec(w) {
  if (!w) return [0, 0, 0];
  const a = (w.hue || 0) * Math.PI / 180, k = w.amt || 0;
  // tonun RGB karşılığı, ortalaması sıfır (parlaklığı değiştirmeden renge iter)
  const r = Math.cos(a), g = Math.cos(a - 2 * Math.PI / 3), b = Math.cos(a + 2 * Math.PI / 3);
  return [r * k, g * k, b * k];
}

// Kaynağı renk ayarlı bir tuval olarak döndürür
export function graded(src, sw, sh, gr, cap = 1920) {
  if (!gradeActive(gr) || !setup()) return src;
  const k = Math.min(1, cap / sw);
  const w = Math.max(1, Math.round(sw * k)), h = Math.max(1, Math.round(sh * k));
  if (cvs.width !== w || cvs.height !== h) { cvs.width = w; cvs.height = h; }
  gl.viewport(0, 0, w, h);
  gl.useProgram(prog);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); } catch { return src; }
  // eğriler: r,g,b kanalları ve a = tüm kanallar
  const cv = gr.curves || {};
  const useCurves = ['rgb', 'r', 'g', 'b'].some((ch) => !isId(cv[ch]));
  gl.uniform1f(loc.useCurves, useCurves ? 1 : 0);
  if (useCurves) {
    const key = JSON.stringify(cv);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, curveTex);
    if (key !== curveKey) {
      curveKey = key;
      const R = curveTable(cv.r), G = curveTable(cv.g), B = curveTable(cv.b), M = curveTable(cv.rgb);
      const px = new Uint8Array(256 * 4);
      for (let i = 0; i < 256; i++) { px[i * 4] = R[i] * 255; px[i * 4 + 1] = G[i] * 255; px[i * 4 + 2] = B[i] * 255; px[i * 4 + 3] = M[i] * 255; }
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, px);
    }
  }
  // HSL
  const H = gr.hsl || {};
  const useHsl = HSL_COLORS.some((c) => H[c.id] && (H[c.id].h || H[c.id].s || H[c.id].l));
  gl.uniform1f(loc.useHsl, useHsl ? 1 : 0);
  if (useHsl) gl.uniform3fv(loc.hsl, new Float32Array(HSL_COLORS.flatMap((c) => { const v = H[c.id] || {}; return [v.h || 0, v.s || 0, v.l || 0]; })));
  // tekerlekler
  const W = gr.wheels || {};
  const useWheels = WHEELS.some((x) => W[x.id] && (W[x.id].amt || W[x.id].lum));
  gl.uniform1f(loc.useWheels, useWheels ? 1 : 0);
  if (useWheels) {
    const L = wheelVec(W.lift), G = wheelVec(W.gamma), N = wheelVec(W.gain), O = wheelVec(W.offset);
    const lum = (x) => (W[x]?.lum || 0);
    gl.uniform3f(loc.lift, L[0] * 0.25 + lum('lift') * 0.25, L[1] * 0.25 + lum('lift') * 0.25, L[2] * 0.25 + lum('lift') * 0.25);
    gl.uniform3f(loc.gam, 1 + G[0] * 0.5 + lum('gamma') * 0.6, 1 + G[1] * 0.5 + lum('gamma') * 0.6, 1 + G[2] * 0.5 + lum('gamma') * 0.6);
    gl.uniform3f(loc.gain, 1 + N[0] * 0.5 + lum('gain') * 0.6, 1 + N[1] * 0.5 + lum('gain') * 0.6, 1 + N[2] * 0.5 + lum('gain') * 0.6);
    gl.uniform3f(loc.offs, O[0] * 0.15 + lum('offset') * 0.15, O[1] * 0.15 + lum('offset') * 0.15, O[2] * 0.15 + lum('offset') * 0.15);
  }
  // LUT
  const L = gr.lut && state.luts[gr.lut];
  gl.uniform1f(loc.useLut, L ? 1 : 0);
  if (L) {
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_3D, lutTex);
    if (lutLoaded !== gr.lut) {
      lutLoaded = gr.lut;
      const n = L.size, px = new Uint8Array(n * n * n * 4), d = L.data;
      for (let i = 0; i < n * n * n; i++) { px[i * 4] = d[i * 3] * 255; px[i * 4 + 1] = d[i * 3 + 1] * 255; px[i * 4 + 2] = d[i * 3 + 2] * 255; px[i * 4 + 3] = 255; }
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, n, n, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, px);
    }
    gl.uniform1f(loc.lutAmt, gr.lutAmt ?? 1);
    gl.uniform1f(loc.lutSize, L.size);
  }
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  return cvs;
}
