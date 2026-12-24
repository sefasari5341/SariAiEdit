// SarıAiEdit — yeşil perde (chroma key). Ekran kartında (WebGL) çalışır.
// Seçilen rengi YCbCr uzayında renk farkına göre saydam yapar, kenarları yumuşatır
// ve kalan yeşil yansımayı (spill) azaltır.

const VS = `attribute vec2 p; varying vec2 uv; void main(){ uv = vec2((p.x+1.0)*0.5, 1.0-(p.y+1.0)*0.5); gl_Position = vec4(p,0.0,1.0); }`;
const FS = `precision mediump float;
varying vec2 uv; uniform sampler2D tex; uniform vec3 key; uniform float sim; uniform float smooth; uniform float spill;
vec2 cbcr(vec3 c){ return vec2(-0.169*c.r - 0.331*c.g + 0.5*c.b, 0.5*c.r - 0.419*c.g - 0.081*c.b); }
void main(){
  vec4 c = texture2D(tex, uv);
  float d = distance(cbcr(c.rgb), cbcr(key));
  float a = smoothstep(sim, sim + smooth, d);
  // yansıma azaltma: anahtar renge yakın pikselde o kanalı bastır
  float s = pow(clamp(1.0 - (d - sim) / max(0.0001, spill), 0.0, 1.0), 1.5) * step(0.0001, spill);
  float gray = dot(c.rgb, vec3(0.299, 0.587, 0.114));
  vec3 rgb = mix(c.rgb, vec3(gray), s * 0.8);
  gl_FragColor = vec4(rgb * a, c.a * a);
}`;

let gl = null, glCanvas = null, prog = null, tex = null, loc = {};
function setup() {
  if (gl) return gl;
  glCanvas = document.createElement('canvas');
  gl = glCanvas.getContext('webgl', { premultipliedAlpha: true, preserveDrawingBuffer: true });
  if (!gl) return null;
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(prog);
  gl.useProgram(prog);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const p = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(p);
  gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
  tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  for (const n of ['key', 'sim', 'smooth', 'spill']) loc[n] = gl.getUniformLocation(prog, n);
  return gl;
}

export const CHROMA_DEFAULT = { on: true, color: '#00d639', sim: 0.12, smooth: 0.08, spill: 0.12 };
const hexRgb = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };

// Kaynağı anahtarlanmış bir tuval olarak döndürür (sw x sh, en çok cap genişlik)
export function keyed(src, sw, sh, ck, cap = 1920) {
  if (!setup()) return src;
  const k = Math.min(1, cap / sw);
  const w = Math.max(1, Math.round(sw * k)), h = Math.max(1, Math.round(sh * k));
  if (glCanvas.width !== w || glCanvas.height !== h) { glCanvas.width = w; glCanvas.height = h; }
  gl.viewport(0, 0, w, h);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  try {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
  } catch { return src; }
  gl.uniform3fv(loc.key, hexRgb(ck.color || CHROMA_DEFAULT.color));
  gl.uniform1f(loc.sim, ck.sim ?? CHROMA_DEFAULT.sim);
  gl.uniform1f(loc.smooth, Math.max(0.001, ck.smooth ?? CHROMA_DEFAULT.smooth));
  gl.uniform1f(loc.spill, ck.spill ?? CHROMA_DEFAULT.spill);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  return glCanvas;
}

// Bir karenin köşelerinden perde rengini tahmin et
export function guessKeyColor(src, sw, sh) {
  const c = document.createElement('canvas');
  c.width = 32; c.height = Math.max(1, Math.round(32 * sh / sw));
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(src, 0, 0, c.width, c.height);
  const d = g.getImageData(0, 0, c.width, c.height).data;
  const pts = [[1, 1], [c.width - 2, 1], [1, c.height - 2], [c.width - 2, c.height - 2], [c.width >> 1, 1]];
  let r = 0, gg = 0, b = 0;
  for (const [x, y] of pts) { const i = (y * c.width + x) * 4; r += d[i]; gg += d[i + 1]; b += d[i + 2]; }
  const h = (v) => Math.round(v / pts.length).toString(16).padStart(2, '0');
  return '#' + h(r) + h(gg) + h(b);
}
