// SarıAiEdit — çizilen kareyi ekran kartında video renk düzenine (BT.709, NV12) çevirip okur.
// RGB kareye göre belleği üçte birinden azına indirir ve 4K'da işlemciyi yormaz.
const VS = `#version 300 es
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
const FS = `#version 300 es
precision highp float; precision highp int;
uniform sampler2D tex; uniform ivec2 size;
out vec4 o;
vec3 at(int x, int y) { return texelFetch(tex, ivec2(clamp(x, 0, size.x - 1), clamp(y, 0, size.y - 1)), 0).rgb; }
float Y(vec3 c) { return (16.0 + 219.0 * dot(c, vec3(0.2126, 0.7152, 0.0722))) / 255.0; }
vec2 UV(int cx, int cy) {
  int x = cx * 2, y = cy * 2;
  vec3 c = (at(x - 1, y) + 2.0 * at(x, y) + at(x + 1, y) + at(x - 1, y + 1) + 2.0 * at(x, y + 1) + at(x + 1, y + 1)) / 8.0;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  return vec2(128.0 + 224.0 * (c.b - l) / 1.8556, 128.0 + 224.0 * (c.r - l) / 1.5748) / 255.0;
}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  if (p.y < size.y) { int x = p.x * 4; o = vec4(Y(at(x, p.y)), Y(at(x + 1, p.y)), Y(at(x + 2, p.y)), Y(at(x + 3, p.y))); }
  else { int y = p.y - size.y; o = vec4(UV(p.x * 2, y), UV(p.x * 2 + 1, y)); }
}`;

const chan = new MessageChannel();
const waiters = [];
chan.port1.onmessage = () => waiters.shift()?.();
const breathe = () => new Promise((r) => { waiters.push(r); chan.port2.postMessage(0); }); // kısılmayan bekleme

export class Nv12Reader {
  // Çıktı genişliği 4'ün katına tamamlanır (w), fazlası sonradan kırpılır
  constructor(W, H, ring = 3) {
    this.W = W; this.H = H; this.w = Math.ceil(W / 4) * 4; this.size = this.w * H * 3 / 2;
    const gl = this.gl = new OffscreenCanvas(1, 1).getContext('webgl2', { antialias: false, alpha: true, powerPreference: 'high-performance' });
    if (!gl) throw new Error('Ekran kartı çizimi (WebGL2) açılamadı.');
    if (gl.getParameter(gl.MAX_TEXTURE_SIZE) < Math.max(W, H * 1.5)) throw new Error('Ekran kartı bu boyutu desteklemiyor.');
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader'); return s; };
    const pr = gl.createProgram();
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr) || 'program');
    gl.useProgram(pr);
    gl.uniform2i(gl.getUniformLocation(pr, 'size'), W, H);
    this.src = this.#tex();
    const dst = this.#tex();
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, this.w / 4, H * 3 / 2);
    gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer());
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, dst, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('Ekran kartı tamponu kurulamadı.');
    gl.viewport(0, 0, this.w / 4, H * 3 / 2);
    gl.disable(gl.DITHER); gl.disable(gl.BLEND);
    gl.bindTexture(gl.TEXTURE_2D, this.src);
    this.free = [];
    for (let i = 0; i < ring; i++) {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, b); gl.bufferData(gl.PIXEL_PACK_BUFFER, this.size, gl.STREAM_READ);
      this.free.push(b);
    }
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
  }
  #tex() {
    const gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return t;
  }
  get busy() { return this.free.length === 0; }
  // Kareyi ekran kartına verir; okunacak iş kaydını döndürür
  submit(canvas) {
    const gl = this.gl;
    if (gl.isContextLost()) throw new Error('Ekran kartı bağlantısı koptu.');
    const buf = this.free.shift();
    if (!buf) throw new Error('Boş okuma tamponu yok.');
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buf);
    gl.readPixels(0, 0, this.w / 4, this.H * 3 / 2, gl.RGBA, gl.UNSIGNED_BYTE, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    return { buf, sync };
  }
  async read(job, out) {
    const gl = this.gl, t0 = performance.now();
    for (;;) {
      const s = gl.clientWaitSync(job.sync, 0, 0);
      if (s === gl.ALREADY_SIGNALED || s === gl.CONDITION_SATISFIED) break;
      if (s === gl.WAIT_FAILED || gl.isContextLost()) throw new Error('Ekran kartı bağlantısı koptu.');
      if (performance.now() - t0 > 60000) throw new Error('Ekran kartı yanıt vermedi.');
      await breathe();
    }
    gl.deleteSync(job.sync);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, job.buf);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, out);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.free.push(job.buf);
    return out;
  }
  close() { this.gl.getExtension('WEBGL_lose_context')?.loseContext(); }
}
