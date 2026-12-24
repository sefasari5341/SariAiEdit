// SarıAiEdit — Windows masaüstü uygulaması (Electron ana süreç).
// Düzenleyicinin web dosyalarını app:// adresinden açar, dosya kaydetmeyi ve FFmpeg ile
// ekran kartı destekli MP4 dönüştürmeyi sağlar.
const { app, BrowserWindow, protocol, net, ipcMain, dialog, shell, Menu, utilityProcess, MessageChannelMain, powerSaveBlocker } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');
const { pathToFileURL } = require('url');
const { Readable } = require('stream');

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

const WEB = path.join(__dirname, 'web');
const FFMPEG = app.isPackaged
  ? path.join(process.resourcesPath, 'ffmpeg', 'ffmpeg.exe')
  : path.join(__dirname, 'vendor', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');

const AI_DIR = app.isPackaged ? path.join(process.resourcesPath, 'ai') : path.join(__dirname, 'vendor', 'ai');

const MEDIA_EXT = /\.(mp4|m4v|mov|webm|mkv|avi|wmv|mpg|mpeg|ts|mts|m2ts|3gp|flv|ogv|mp3|wav|m4a|aac|ogg|oga|opus|flac|wma|aif|aiff|png|jpe?g|gif|webp|bmp|avif|heic|tiff?)$/i;

const MIME = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska', ogv: 'video/ogg', avi: 'video/x-msvideo',
  mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', avif: 'image/avif' };
// Video sarmak için parça parça okuma (HTTP Range)
function serveFile(p, range) {
  const size = fs.statSync(p).size;
  const type = MIME[path.extname(p).slice(1).toLowerCase()] || 'application/octet-stream';
  const m = /bytes=(\d*)-(\d*)/.exec(range || '');
  if (m && size > 0) {
    let start = m[1] === '' ? Math.max(0, size - Number(m[2])) : Number(m[1]);
    let end = m[1] !== '' && m[2] !== '' ? Math.min(Number(m[2]), size - 1) : size - 1;
    if (start >= size || start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    const body = Readable.toWeb(fs.createReadStream(p, { start, end }));
    return new Response(body, { status: 206, headers: { 'Content-Type': type, 'Content-Length': String(end - start + 1), 'Content-Range': `bytes ${start}-${end}/${size}`, 'Accept-Ranges': 'bytes' } });
  }
  return new Response(Readable.toWeb(fs.createReadStream(p)), { status: 200, headers: { 'Content-Type': type, 'Content-Length': String(size), 'Accept-Ranges': 'bytes' } });
}

let win;
function createWindow() {
  win = new BrowserWindow({
    width: 1480, height: 900, minWidth: 1000, minHeight: 640,
    backgroundColor: '#0e0f12', title: 'SarıAiEdit', show: false,
    icon: path.join(__dirname, 'build', 'icon.ico'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true },
  });
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  win.loadURL('app://editor/index.html');
  // Dış bağlantılar varsayılan tarayıcıda açılsın
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

// Program yalnız bir kez açılır: ikinci açılışta var olan pencere öne gelir
const ilk = app.requestSingleInstanceLock();
if (!ilk) app.quit();
app.on('second-instance', () => {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
});

app.whenReady().then(() => {
  if (!ilk) return;
  Menu.setApplicationMenu(null);
  protocol.handle('app', (req) => {
    const u = new URL(req.url);
    // Projedeki medya dosyaları: app://editor/__file/<yol> (aynı köken, böylece kareler okunabilir)
    if (u.pathname.startsWith('/__file/')) {
      const p = decodeURIComponent(u.pathname.slice(8));
      if (!path.isAbsolute(p) || !MEDIA_EXT.test(p) || !fs.existsSync(p)) return new Response('Bulunamadı', { status: 404 });
      return serveFile(p, req.headers.get('range'));
    }
    const rel = decodeURIComponent(u.pathname).replace(/^\/+/, '') || 'index.html';
    const file = path.normalize(path.join(WEB, rel));
    if (!file.startsWith(WEB)) return new Response('Bulunamadı', { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
  createWindow();
});
app.on('window-all-closed', () => app.quit());

// ---- Dosya kaydetme ----
ipcMain.handle('sae:save', async (_e, { name, data }) => {
  const r = await dialog.showSaveDialog(win, {
    title: 'Videoyu kaydet',
    defaultPath: path.join(app.getPath('videos'), name),
    filters: [{ name: 'Video', extensions: [path.extname(name).slice(1) || 'mp4'] }],
  });
  if (r.canceled || !r.filePath) return { ok: false, canceled: true };
  await fs.promises.writeFile(r.filePath, Buffer.from(data));
  return { ok: true, path: r.filePath };
});
ipcMain.handle('sae:reveal', (_e, p) => { if (typeof p === 'string' && fs.existsSync(p)) shell.showItemInFolder(p); });

// ---- FFmpeg ----
function run(args, onLine, exe = FFMPEG, onStart) {
  return new Promise((resolve) => {
    const p = spawn(exe, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    onStart?.(p);
    let err = '';
    p.stderr.on('data', (d) => { const s = d.toString(); err = (err + s).slice(-4000); onLine?.(s); });
    p.on('error', (e) => resolve({ code: -1, err: String(e) }));
    p.on('close', (code) => resolve({ code, err }));
  });
}

// Hangi ekran kartı kodlayıcısı gerçekten çalışıyor? Küçük bir deneme kodlamasıyla bakar.
let encCache = null;
async function encoders() {
  if (encCache) return encCache;
  const out = [];
  for (const enc of ['h264_nvenc', 'hevc_nvenc', 'av1_nvenc', 'h264_amf', 'hevc_amf', 'av1_amf', 'h264_qsv', 'hevc_qsv', 'av1_qsv']) {
    const r = await run(['-hide_banner', '-f', 'lavfi', '-i', 'color=black:s=256x256:d=0.2', '-c:v', enc, '-f', 'null', '-']);
    if (r.code === 0) out.push(enc);
  }
  encCache = out;
  return out;
}
ipcMain.handle('sae:encoders', async () => (fs.existsSync(FFMPEG) ? encoders() : []));

// Kaydedilen WebM'i seçilen kodlayıcıyla MP4'e çevirir. Ekran kartı çalışmazsa işlemciyle (x264) yapar.
ipcMain.handle('sae:transcode', async (e, { data, codec, quality, duration, cover = null, loudnorm = false }) => {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'sae-'));
  const src = path.join(dir, 'in.webm'), dst = path.join(dir, 'out.mp4'), cov = path.join(dir, 'kapak.png');
  await fs.promises.writeFile(src, Buffer.from(data));
  if (cover) await fs.promises.writeFile(cov, Buffer.from(cover));
  const coverIn = cover ? ['-i', cov] : [];
  const coverOut = cover ? ['-map', '0:v:0', '-map', '0:a?', '-map', '1:v:0', '-c:v:1', 'mjpeg', '-disposition:v:1', 'attached_pic'] : [];
  // Tümüyle sessiz videoda ses dengeleme FFmpeg'i hataya düşürür, o zaman atlanır
  if (loudnorm) {
    const v = await run(['-hide_banner', '-i', src, '-vn', '-af', 'volumedetect', '-f', 'null', '-']);
    const mx = /max_volume: (-?[\d.]+) dB/.exec(v.err);
    loudnorm = !!mx && Number(mx[1]) > -60;
  }
  const af = loudnorm ? ['-af', 'loudnorm=I=-14:TP=-1.5:LRA=11', '-ar', '48000'] : [];
  const q = { high: 18, mid: 23, low: 28 }[quality] || 23;
  const tries = [];
  if (codec && codec !== 'libx264') tries.push(codec);
  tries.push('libx264');
  let used = null, last = '';
  for (const enc of tries) {
    const v = enc === 'libx264'
      ? ['-c:v:0', 'libx264', '-preset', 'medium', '-crf', String(q)]
      : enc.endsWith('_nvenc')
        ? ['-c:v:0', enc, '-preset', 'p5', '-rc', 'vbr', '-cq', String(q + 1), '-b:v:0', '0']
        : ['-c:v:0', enc, '-b:v:0', ({ high: '40M', mid: '16M', low: '6M' }[quality] || '16M')];
    // Kayıtta kare hızı yazmaz; belirtilmezse FFmpeg saniyede 1000 kareye tamamlayabiliyor
    const args = ['-hide_banner', '-y', '-i', src, ...coverIn, ...coverOut, ...v, '-r:v:0', '30', '-pix_fmt:v:0', 'yuv420p',
      ...af, '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', dst];
    const r = await run(args, (s) => {
      const m = /time=(\d+):(\d+):(\d+\.\d+)/.exec(s);
      if (m && duration) e.sender.send('sae:progress', Math.min(1, (+m[1] * 3600 + +m[2] * 60 + +m[3]) / duration));
    });
    if (r.code === 0) { used = enc; break; }
    last = r.err;
  }
  try {
    if (!used) return { ok: false, error: last.split('\n').filter(Boolean).slice(-3).join(' ') };
    const out = await fs.promises.readFile(dst);
    return { ok: true, used, data: out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) };
  } finally {
    fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

// ---- Kare kare dışa aktarma ----
// Sayfa her kareyi çizip buraya yollar, FFmpeg tek seferde MP4'e sıkıştırır (ara dosya ve ikinci sıkıştırma yok).
let X = null; // { dir, n, aud, proc, port, err, args... }
const xDirPrefix = 'sae-aktar-';
// Önceki çalışmadan kalmış geçici dosyalar (program zorla kapatıldıysa)
async function xSweep() {
  for (const f of await fs.promises.readdir(os.tmpdir()).catch(() => [])) {
    if (!f.startsWith(xDirPrefix)) continue;
    const p = path.join(os.tmpdir(), f);
    const st = await fs.promises.stat(p).catch(() => null);
    if (st && st.isDirectory() && Date.now() - st.mtimeMs > 24 * 3600e3) await fs.promises.rm(p, { recursive: true, force: true }).catch(() => {});
  }
}
async function xEnd() {
  const x = X; X = null;
  if (!x) return;
  xStopProc(x);
  for (const p of x.kids) p.kill();
  if (x.block != null) powerSaveBlocker.stop(x.block);
  if (win && !win.isDestroyed()) win.webContents.setBackgroundThrottling(true);
  await x.closed;
  await fs.promises.rm(x.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
}
function xStopProc(x) {
  try { x.port?.close(); } catch { /* yok say */ }
  x.port = null;
  if (x.proc) { x.proc.stdin.destroy(); x.proc.kill(); x.proc = null; }
}
app.on('will-quit', () => { if (X) { xStopProc(X); for (const p of X.kids) p.kill(); try { fs.rmSync(X.dir, { recursive: true, force: true }); } catch { /* yok say */ } } });
// Kodlayıcı ayarları: en iyiden en sadeye. Ekran kartının desteklemediği ayar kısa bir denemeyle elenir.
// quality: high | mid | low | custom (custom ise br = { kbps, mode: 'cbr' | 'vbr' })
const SW = { h264: 'libx264', hevc: 'libx265', av1: 'libaom-av1' };
function xVideoArgs(enc, quality, fps, br) {
  const q = { high: 16, mid: 20, low: 26 }[quality] || 20;
  const gop = String(Math.max(12, Math.round(fps * 2)));
  const custom = quality === 'custom' && br && br.kbps > 0;
  const kb = custom ? Math.round(br.kbps) : 0, cbr = custom && br.mode === 'cbr';
  // özel bit hızı: ortak sınırlar
  const rate = custom ? ['-b:v:0', `${kb}k`, '-maxrate:v:0', `${cbr ? kb : Math.round(kb * 1.5)}k`, '-bufsize:v:0', `${kb * 2}k`] : [];
  if (enc.endsWith('_nvenc')) {
    const cq = String(enc.startsWith('av1') ? q + 14 : enc.startsWith('hevc') ? q + 3 : q + 1);
    const base = custom ? ['-c:v:0', enc, '-rc', cbr ? 'cbr' : 'vbr', ...rate, '-g', gop] : ['-c:v:0', enc, '-rc', 'vbr', '-cq', cq, '-b:v:0', '0', '-g', gop];
    return [
      [...base, '-preset', 'p6', '-tune', 'hq', '-multipass', 'qres', '-spatial-aq', '1', '-temporal-aq', '1', '-rc-lookahead', '20', '-bf', '3', '-b_ref_mode', 'middle'],
      [...base, '-preset', 'p5', '-tune', 'hq', '-spatial-aq', '1'],
      [...base, '-preset', 'p5'],
    ];
  }
  const fixed = { high: '80M', mid: '40M', low: '12M' }[quality] || '40M';
  if (enc.endsWith('_amf')) {
    if (custom) return [['-c:v:0', enc, '-quality', 'quality', '-rc', cbr ? 'cbr' : 'vbr_peak', ...rate, '-g', gop], ['-c:v:0', enc, '-b:v:0', `${kb}k`]];
    const aq = q + (enc.startsWith('av1') ? 8 : enc.startsWith('hevc') ? 3 : 0); // aynı kalitede daha küçük dosya
    return [['-c:v:0', enc, '-quality', 'quality', '-rc', 'cqp', '-qp_i', String(aq), '-qp_p', String(aq + 2), '-g', gop], ['-c:v:0', enc, '-b:v:0', fixed]];
  }
  if (enc.endsWith('_qsv')) {
    if (custom) return [['-c:v:0', enc, '-preset', 'slower', ...rate, '-g', gop], ['-c:v:0', enc, '-b:v:0', `${kb}k`]];
    return [['-c:v:0', enc, '-preset', 'slower', '-global_quality', String(q + 1), '-g', gop], ['-c:v:0', enc, '-b:v:0', fixed]];
  }
  if (enc === 'libx265') {
    const qq = custom ? rate : ['-crf', String(q + 3)];
    return [['-c:v:0', 'libx265', '-preset', 'medium', ...qq, '-g', gop, '-x265-params', 'log-level=error'], ['-c:v:0', 'libx265', '-preset', 'fast', ...qq]];
  }
  if (enc === 'libaom-av1' || enc === 'libsvtav1') {
    const qq = custom ? rate : ['-crf', String(q + 12), '-b:v:0', '0'];
    return [['-c:v:0', 'libaom-av1', '-cpu-used', '6', '-row-mt', '1', '-tiles', '2x2', ...qq, '-g', gop], ['-c:v:0', 'libaom-av1', '-cpu-used', '8', ...qq]];
  }
  return [['-c:v:0', 'libx264', '-preset', 'medium', ...(custom ? [...rate, ...(cbr ? ['-x264-params', 'nal-hrd=cbr'] : [])] : ['-crf', String(q)]), '-g', gop]];
}
const xSrc = (o) => ['-f', 'rawvideo', '-pixel_format', 'nv12', '-video_size', `${o.w}x${o.h}`, '-framerate', o.rate];
const xTags = ['-color_range:v:0', 'tv', '-colorspace:v:0', 'bt709', '-color_primaries:v:0', 'bt709', '-color_trc:v:0', 'bt709'];
const xVf = (o) => ['-filter:v:0', `${o.cw !== o.w ? `crop=${o.cw}:${o.h}:0:0,` : ''}setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709`];

ipcMain.handle('sae:xBegin', async () => {
  if (!fs.existsSync(FFMPEG)) return { ok: false, error: 'FFmpeg bulunamadı.' };
  await xEnd();
  xSweep();
  X = { dir: await fs.promises.mkdtemp(path.join(os.tmpdir(), xDirPrefix)), n: 0, aud: new Map(), kids: new Set(), mix: 0, peak: 0, closed: null };
  X.block = powerSaveBlocker.start('prevent-app-suspension'); // bilgisayar uyumasın
  win.webContents.setBackgroundThrottling(false);             // pencere arkada kalınca yavaşlamasın
  return { ok: true };
});
// Hangi ayarların bu boyutta gerçekten çalıştığını birkaç boş kareyle dener
ipcMain.handle('sae:xProbe', async (_e, o) => {
  const [a, b] = o.rate.split('/').map(Number);
  let err = '';
  for (const v of xVideoArgs(o.codec, o.quality, a / (b || 1), o.br)) {
    const r = await run(['-hide_banner', '-f', 'lavfi', '-i', `color=black:s=${o.cw}x${o.h}:r=${o.rate}`, '-frames:v', '8', '-pix_fmt', 'yuv420p', ...v, ...xTags, '-f', 'null', '-']);
    if (r.code === 0) return { ok: true, v };
    err = r.err;
  }
  return { ok: false, error: err.split('\n').filter(Boolean).slice(-2).join(' ') };
});
// Bir klibin kullandığı ses aralığını ham örneklere açar (48 kHz, iki kanal)
ipcMain.handle('sae:xAudio', async (_e, { src, start, dur, audioOnly }) => {
  const x = X;
  if (!x) return { ok: false, error: 'Dışa aktarma açık değil.' };
  const id = ++x.n, out = path.join(x.dir, `ses-${id}.f32`);
  let input = src && src.path;
  if (!input) {
    input = path.join(x.dir, `girdi-${id}${String(src.ext || '.bin').replace(/[^.\w]/g, '')}`);
    await fs.promises.writeFile(input, Buffer.from(src.data));
  } else if (!path.isAbsolute(input) || !fs.existsSync(input)) return { ok: false, error: 'Kaynak dosya bulunamadı: ' + path.basename(String(input)) };
  // Dosyanın 0 anı: ilk paketin zamanı (eksi değer, kodlayıcının başa eklediği ve çalınmayan örneklerdir)
  const pr = await run(['-hide_banner', '-i', input]);
  if (!/Stream #\S+.*Audio:/.test(pr.err)) return { ok: true, frames: 0 }; // videoda ses yok
  const s0 = Math.max(0, Number((/start: (-?[\d.]+)/.exec(pr.err) || [])[1]) || 0) + start;
  // Yarım saniye önceden okunup tam örnekte kesilir. Yalnızca ses dosyaları (ör. değişken hızlı MP3) baştan okunur.
  const seek = audioOnly || start < 1 ? [] : ['-ss', (start - 0.5).toFixed(6)];
  const args = ['-hide_banner', '-y', '-copyts', ...seek, '-i', input, '-map', '0:a:0', '-vn',
    '-af', `atrim=start=${s0.toFixed(6)}:duration=${dur.toFixed(6)},asetpts=PTS-${s0.toFixed(6)}/TB,aresample=48000:async=1:first_pts=0`, '-ac', '2', '-f', 'f32le', out];
  const r = await new Promise((resolve) => {
    const p = spawn(FFMPEG, args, { windowsHide: true });
    x.kids.add(p);
    let err = '';
    p.stderr.on('data', (d) => { err = (err + d).slice(-6000); });
    p.on('error', (e2) => { x.kids.delete(p); resolve({ code: -1, err: String(e2) }); });
    p.on('close', (code) => { x.kids.delete(p); resolve({ code, err }); });
  });
  if (r.code !== 0) return ffErr(r);
  const size = (await fs.promises.stat(out)).size;
  x.aud.set(id, await fs.promises.open(out, 'r'));
  return { ok: true, id, frames: Math.floor(size / 8) };
});
ipcMain.handle('sae:xRead', async (_e, { id, off, len }) => {
  const h = X?.aud.get(id);
  if (!h) throw new Error('Ses dosyası kapalı.');
  const b = new Uint8Array(len);
  const { bytesRead } = await h.read(b, 0, len, off);
  return bytesRead === len ? b : b.slice(0, bytesRead);
});
ipcMain.handle('sae:xAudioWrite', async (_e, data) => {
  if (!X) throw new Error('Dışa aktarma açık değil.');
  X.mixFile ||= await fs.promises.open(path.join(X.dir, 'karisim.f32'), 'w');
  await X.mixFile.write(data);
  X.mix += data.byteLength;
  for (const v of new Float32Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength))) if (v > X.peak || -v > X.peak) X.peak = Math.abs(v);
});
// FFmpeg'i açar; kareler ayrı bir kanaldan (MessagePort) gelir
ipcMain.handle('sae:xStart', async (e, o) => {
  const x = X;
  if (!x) return { ok: false, error: 'Dışa aktarma açık değil.' };
  xStopProc(x);
  await x.closed;
  for (const [id, h] of x.aud) { await h.close().catch(() => {}); await fs.promises.unlink(path.join(x.dir, `ses-${id}.f32`)).catch(() => {}); }
  x.aud.clear();
  if (x.mixFile) { await x.mixFile.close(); x.mixFile = null; }
  const args = ['-hide_banner', '-y', '-thread_queue_size', '4', ...xSrc(o), '-i', 'pipe:0'];
  let idx = 1; const maps = ['-map', '0:v:0'], extra = [];
  if (x.mix && !o.noAudio) { args.push('-f', 'f32le', '-ar', '48000', '-ac', '2', '-i', path.join(x.dir, 'karisim.f32')); maps.push('-map', `${idx++}:a:0`);
    extra.push(...(o.loudnorm && x.peak > 0.001 ? ['-af', 'loudnorm=I=-14:TP=-1.5:LRA=11'] : []), '-ar', '48000', '-c:a', 'aac', '-b:a', o.quality === 'low' ? '192k' : '320k'); }
  if (o.cover) {
    const cov = path.join(x.dir, 'kapak.png');
    await fs.promises.writeFile(cov, Buffer.from(o.cover));
    args.push('-i', cov); maps.push('-map', `${idx++}:v:0`);
    extra.push('-c:v:1', 'mjpeg', '-q:v:1', '3', '-disposition:v:1', 'attached_pic');
  }
  x.out = path.join(x.dir, o.format === 'mov' ? 'video.mov' : 'video.mp4');
  args.push(...maps, ...xVf(o), '-pix_fmt:v:0', 'yuv420p', ...o.v, ...xTags, ...extra,
    ...(o.codec.startsWith('hevc') || o.codec === 'libx265' ? ['-tag:v:0', 'hvc1'] : []), '-movflags', '+faststart', x.out);
  const p = spawn(FFMPEG, args, { windowsHide: true });
  x.proc = p; x.err = '';
  let done;
  x.closed = new Promise((r) => { done = r; });
  x.result = new Promise((r) => { p.on('error', (er) => { x.err += er; r(-1); done(); }); p.on('close', (c) => { r(c); done(); }); });
  p.stderr.on('data', (d) => { x.err = (x.err + d).slice(-6000); });
  p.stdin.on('error', () => {}); // kodlayıcı kapanırsa aşağıda yakalanır
  const { port1, port2 } = new MessageChannelMain();
  x.port = port1;
  port1.on('message', (ev) => {
    const b = ev.data;
    if (x.proc !== p || p.exitCode !== null || p.stdin.destroyed) { port1.postMessage({ err: xErr(x) }); return; }
    p.stdin.write(Buffer.from(b.buffer, b.byteOffset, b.byteLength), (er) => { try { port1.postMessage(er ? { err: xErr(x) } : 1); } catch { /* kapandı */ } });
  });
  port1.start();
  e.sender.postMessage('sae:xPort', null, [port2]);
  return { ok: true };
});
const xErr = (x) => (x.err || '').split('\n').filter((l) => l.trim() && !/^frame=/.test(l)).slice(-3).join(' ') || 'kodlayıcı kapandı';
ipcMain.handle('sae:xFinish', async () => {
  const x = X;
  if (!x || !x.proc) return { ok: false, error: 'Dışa aktarma açık değil.' };
  x.proc.stdin.end();
  const code = await x.result;
  if (X !== x) return { ok: false, error: 'iptal' };
  x.proc = null;
  try { x.port?.close(); } catch { /* yok say */ }
  x.port = null;
  if (code !== 0) return { ok: false, error: xErr(x) };
  if (x.mix) fs.promises.unlink(path.join(x.dir, 'karisim.f32')).catch(() => {});
  if (x.block != null) { powerSaveBlocker.stop(x.block); x.block = null; }
  win.webContents.setBackgroundThrottling(true);
  return { ok: true, path: x.out, size: (await fs.promises.stat(x.out)).size };
});
ipcMain.handle('sae:xEnd', () => xEnd());
// Yalnızca ses: karışımı istenen biçimde ayrı bir dosyaya yazar (video kodlanmadan önce çağrılır)
ipcMain.handle('sae:xAudioOut', async (_e, { format = 'mp3', loudnorm = false, quality = 'mid' }) => {
  const x = X;
  if (!x) return { ok: false, error: 'Dışa aktarma açık değil.' };
  if (x.mixFile) { await x.mixFile.close(); x.mixFile = null; }
  if (!x.mix) return { ok: false, error: 'Projede ses yok.' };
  const F = {
    mp3: ['mp3', ['-c:a', 'libmp3lame', '-b:a', quality === 'low' ? '192k' : '320k']],
    wav: ['wav', ['-c:a', 'pcm_s16le']],
    aac: ['m4a', ['-c:a', 'aac', '-b:a', quality === 'low' ? '192k' : '320k', '-movflags', '+faststart']],
    flac: ['flac', ['-c:a', 'flac']],
  }[format] || ['mp3', ['-c:a', 'libmp3lame', '-b:a', '320k']];
  const out = path.join(x.dir, `ses.${F[0]}`);
  const r = await run(['-hide_banner', '-y', '-f', 'f32le', '-ar', '48000', '-ac', '2', '-i', path.join(x.dir, 'karisim.f32'),
    ...(loudnorm && x.peak > 0.001 ? ['-af', 'loudnorm=I=-14:TP=-1.5:LRA=11'] : []), '-ar', '48000', ...F[1], out]);
  if (r.code !== 0) return ffErr(r);
  x.audioOut = out;
  return { ok: true, path: out, size: (await fs.promises.stat(out)).size };
});
// GIF: biten videodan iki geçişte (önce renk paleti) üretilir
ipcMain.handle('sae:xGif', async (e, { height = 320, fps = 15, duration = 0 }) => {
  const x = X;
  if (!x || !x.out || !fs.existsSync(x.out)) return { ok: false, error: 'Önce video oluşturulmalı.' };
  const out = path.join(x.dir, 'hareketli.gif');
  const vf = `fps=${fps},scale=-2:${height}:flags=lanczos,split[a][b];[a]palettegen=max_colors=256:stats_mode=diff[p];[b][p]paletteuse=dither=sierra2_4a:diff_mode=rectangle`;
  const r = await run(['-hide_banner', '-y', '-i', x.out, '-filter_complex', vf, '-loop', '0', out], (s2) => {
    const m = /time=(\d+):(\d+):(\d+\.\d+)/.exec(s2);
    if (m && duration) e.sender.send('sae:progress', Math.min(1, (+m[1] * 3600 + +m[2] * 60 + +m[3]) / duration));
  });
  if (r.code !== 0) return ffErr(r);
  x.gif = out;
  return { ok: true, path: out, size: (await fs.promises.stat(out)).size };
});
// Dışa aktarma klasörü
ipcMain.handle('sae:defaultDir', () => app.getPath('videos'));
// Küçük metin dosyası okuma (LUT .cube dosyaları için)
ipcMain.handle('sae:readText', async (_e, p) => {
  if (typeof p !== 'string' || !path.isAbsolute(p) || !/\.cube$/i.test(p) || !fs.existsSync(p)) return null;
  const st = await fs.promises.stat(p);
  if (st.size > 64 * 1024 * 1024) return null;
  return fs.promises.readFile(p, 'utf8');
});
ipcMain.handle('sae:pickDir', async (_e, cur) => {
  const r = await dialog.showOpenDialog(win, { title: 'Kaydedilecek klasörü seç', defaultPath: cur && fs.existsSync(cur) ? cur : app.getPath('videos'), properties: ['openDirectory', 'createDirectory'] });
  return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
});
// Hazırlanan dosyaları (video, ses, GIF) seçilen klasöre aynı adla kopyalar; var olanın üstüne yazmaz
ipcMain.handle('sae:xSaveAll', async (_e, { dir, name, kinds }) => {
  const x = X;
  if (!x) return { ok: false, error: 'Kaydedilecek dosya yok.' };
  try {
    if (!dir || !path.isAbsolute(dir)) dir = app.getPath('videos');
    await fs.promises.mkdir(dir, { recursive: true });
    const base = safeName(name);
    const saved = [];
    for (const k of kinds) {
      const src = k === 'video' ? x.out : k === 'audio' ? x.audioOut : k === 'gif' ? x.gif : null;
      if (!src || !fs.existsSync(src)) continue;
      const ext = path.extname(src);
      let dst = path.join(dir, base + ext), n = 2;
      while (fs.existsSync(dst)) dst = path.join(dir, `${base} (${n++})${ext}`);
      await fs.promises.copyFile(src, dst);
      saved.push({ kind: k, path: dst, size: (await fs.promises.stat(dst)).size });
    }
    return { ok: true, saved };
  } catch (err) { return { ok: false, error: String(err.message || err) }; }
});
// Hazırlanan dosyanın oynatma adresi
ipcMain.handle('sae:xFile', (_e, k) => (X ? (k === 'audio' ? X.audioOut : k === 'gif' ? X.gif : X.out) || null : null));
// Biten videoyu seçilen yere kopyalar (büyük dosyalar belleğe alınmaz)
ipcMain.handle('sae:xSave', async (_e, name) => {
  if (!X || !X.out || !fs.existsSync(X.out)) return { ok: false };
  const src = X.out;
  const r = await dialog.showSaveDialog(win, { title: 'Videoyu kaydet', defaultPath: path.join(app.getPath('videos'), name), filters: [{ name: 'Video', extensions: [path.extname(src).slice(1) || 'mp4'] }] });
  if (r.canceled || !r.filePath) return { ok: false, canceled: true };
  await fs.promises.copyFile(src, r.filePath);
  return { ok: true, path: r.filePath };
});

// ---- Yapay zekâ işçisi: altyazı ve seslendirme (internetsiz) ----
// İki ayrı işçi: 'ai' (altyazı, seslendirme, gürültü) ve 'sep' (vokal/müzik ayırma, ayrı kütüphane sürümü)
const procs = {};
let aiSeq = 0;
const aiWait = new Map();
const OUT_DIR = () => path.join(app.getPath('userData'), 'islenmis');
function worker(kind) {
  if (procs[kind]) return procs[kind];
  const file = kind === 'sep' ? 'sep-worker.js' : 'ai-worker.js';
  const w = app.isPackaged ? path.join(AI_DIR, file) : path.join(__dirname, file);
  const proc = utilityProcess.fork(w, [AI_DIR, OUT_DIR()], { serviceName: 'SarıAiEdit yapay zekâ' });
  proc.on('message', (m) => {
    const wt = aiWait.get(m.id);
    if (!wt) return;
    if (m.progress != null) { wt.sender.send('sae:aiprogress', { id: m.id, progress: m.progress }); return; }
    aiWait.delete(m.id);
    wt.resolve(m);
  });
  proc.on('exit', () => {
    procs[kind] = null;
    for (const [id, wt] of aiWait) if (wt.kind === kind) { wt.resolve({ ok: false, error: 'Yapay zekâ işlemi beklenmedik şekilde kapandı.' }); aiWait.delete(id); }
  });
  procs[kind] = proc;
  return proc;
}
ipcMain.handle('sae:ai', async (e, req) => {
  if (!fs.existsSync(path.join(AI_DIR, 'models'))) return { ok: false, error: 'Yapay zekâ bileşenleri kurulu değil.' };
  const kind = 'ai';
  return new Promise((resolve) => {
    const id = ++aiSeq;
    aiWait.set(id, { resolve, sender: e.sender, kind });
    worker(kind).postMessage({ ...req, id });
  }).then((m) => ({ ...m, reqId: req.reqId }));
});
app.on('will-quit', () => { for (const k of Object.keys(procs)) if (procs[k]) procs[k].kill(); });

// ---- FFmpeg ile klip işleme: gürültü azaltma, ters oynatma, sabitleme, proxy ----
let filterList = null;
async function hasFilter(name) {
  if (!filterList) filterList = await new Promise((res) => {
    let o = '';
    const p = spawn(FFMPEG, ['-hide_banner', '-filters'], { windowsHide: true });
    p.stdout.on('data', (d) => { o += d; });
    p.on('error', () => res(''));
    p.on('close', () => res(o));
  });
  return new RegExp('\\s' + name + '\\s').test(filterList);
}
// Kaynak: diskteki dosyanın yolu ya da (program içinde üretilmiş medya için) baytları
async function resolveSrc(src) {
  await fs.promises.mkdir(OUT_DIR(), { recursive: true });
  if (src && src.path && path.isAbsolute(src.path) && fs.existsSync(src.path)) return { input: src.path, tmpIn: null };
  if (!src || !src.data) return { error: 'Kaynak dosya yok.' };
  const tmpIn = path.join(OUT_DIR(), 'girdi-' + Date.now() + String(src.ext || '.bin').replace(/[^.\w]/g, ''));
  await fs.promises.writeFile(tmpIn, Buffer.from(src.data));
  return { input: tmpIn, tmpIn };
}
// Ses dalgası: FFmpeg sesi akış halinde okur, saniyede 100 tepe değeri döner (dosya ne kadar büyük olursa olsun az bellek)
ipcMain.handle('sae:peaks', async (_e, { path: file }) => {
  if (!fs.existsSync(FFMPEG) || !file || !path.isAbsolute(file) || !fs.existsSync(file)) return null;
  return new Promise((resolve) => {
    const RATE = 8000, PER = RATE / 100;
    const p = spawn(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-i', file, '-vn', '-ac', '1', '-ar', String(RATE), '-f', 'f32le', 'pipe:1'], { windowsHide: true });
    const peaks = [];
    let cur = 0, n = 0, rest = Buffer.alloc(0);
    p.stdout.on('data', (d) => {
      const b = rest.length ? Buffer.concat([rest, d]) : d;
      const full = b.length - (b.length % 4);
      for (let i = 0; i < full; i += 4) {
        const v = Math.abs(b.readFloatLE(i));
        if (v > cur) cur = v;
        if (++n === PER) { peaks.push(cur); cur = 0; n = 0; }
      }
      rest = b.subarray(full);
    });
    p.on('error', () => resolve(null));
    p.on('close', (code) => {
      if (n) peaks.push(cur);
      resolve(code === 0 && peaks.length ? Buffer.from(new Float32Array(peaks).buffer) : null);
    });
  });
});
const ffErr = (r) => ({ ok: false, error: r.err.split('\n').filter(Boolean).slice(-2).join(' ') });

// Yapay zekâ ile ses işleri: vokal/müzik ayırma ve güçlü gürültü azaltma.
// Önce FFmpeg sesi ham örneklere çevirir, sonra ilgili işçi işler ve WAV yazar.
ipcMain.handle('sae:aijob', async (e, { kind, src, start = 0, dur = 0 }) => {
  if (!fs.existsSync(FFMPEG)) return { ok: false, error: 'FFmpeg bulunamadı.' };
  const sepOk = fs.existsSync(path.join(AI_DIR, 'sep', 'models', 'spleeter-2stems', 'vocals.fp16.onnx'));
  if (kind === 'separate' && !sepOk) return { ok: false, error: 'Ses ayırma bileşeni kurulu değil.' };
  if (kind === 'denoise-ai' && !fs.existsSync(path.join(AI_DIR, 'models', 'gtcrn_simple.onnx'))) return { ok: false, error: 'Gürültü azaltma bileşeni kurulu değil.' };
  if (kind !== 'separate' && kind !== 'denoise-ai') return { ok: false, error: 'Bilinmeyen işlem.' };
  const s = await resolveSrc(src);
  if (s.error) return { ok: false, error: s.error };
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const raw = path.join(OUT_DIR(), `ham-${id}.f32`);
  const range = dur > 0 ? ['-ss', String(start), '-t', String(dur)] : [];
  const fmt = kind === 'separate' ? ['-ac', '2', '-ar', '44100'] : ['-ac', '1', '-ar', '16000'];
  const total = dur || 0;
  e.sender.send('sae:progress', 0.02);
  const r = await run(['-hide_banner', '-y', ...range, '-i', s.input, '-vn', ...fmt, '-f', 'f32le', raw], (l) => {
    const m = /time=(\d+):(\d+):(\d+\.\d+)/.exec(l);
    if (m && total) e.sender.send('sae:progress', Math.min(0.15, 0.15 * (+m[1] * 3600 + +m[2] * 60 + +m[3]) / total));
  });
  if (s.tmpIn) fs.promises.unlink(s.tmpIn).catch(() => {});
  if (r.code !== 0) return ffErr(r);
  const wkind = kind === 'separate' ? 'sep' : 'ai';
  const msg = kind === 'separate'
    ? { type: 'separate', raw, sampleRate: 44100 }
    : { type: 'denoise', raw, out: path.join(OUT_DIR(), `temiz-${id}.wav`) };
  const m = await new Promise((resolve) => {
    const rid = ++aiSeq;
    aiWait.set(rid, { resolve, sender: { send: (_c, p) => e.sender.send('sae:progress', 0.15 + 0.85 * p.progress) }, kind: wkind });
    worker(wkind).postMessage({ ...msg, id: rid });
  });
  if (!m.ok) fs.promises.unlink(raw).catch(() => {});
  return m.ok ? { ok: true, ...m.result } : { ok: false, error: m.error };
});

// Ters çevirme: görüntü 4 sn'lik parçalar halinde ters çevrilip tersten birleştirilir (bellek dolmasın diye),
// ses tek seferde ters çevrilip eklenir.
async function reverseVideo(e, input, start, dur, out, id) {
  const total = dur || 0;
  if (!total) return { code: 1, err: 'Süre bilinmiyor' };
  const probe = await run(['-hide_banner', '-i', input]);
  const hasAudio = /Stream #\S+.*Audio:/.test(probe.err);
  const parts = [];
  const STEP = 4;
  for (let a = 0, i = 0; a < total - 0.001; a += STEP, i++) {
    const len = Math.min(STEP, total - a);
    const part = path.join(OUT_DIR(), `ters-${id}-${i}.mp4`);
    const r = await run(['-hide_banner', '-y', '-ss', String(start + a), '-t', String(len), '-i', input, '-an', '-vf', 'reverse',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '17', '-pix_fmt', 'yuv420p', '-video_track_timescale', '90000', part]);
    if (r.code !== 0) { parts.forEach((x) => fs.promises.unlink(x).catch(() => {})); return r; }
    parts.push(part);
    e.sender.send('sae:progress', Math.min(0.9, (a + len) / total * 0.9));
  }
  const list = path.join(OUT_DIR(), `ters-${id}.txt`);
  await fs.promises.writeFile(list, parts.slice().reverse().map((x) => `file '${x.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'));
  const args = ['-hide_banner', '-y', '-f', 'concat', '-safe', '0', '-i', list];
  if (hasAudio) args.push('-ss', String(start), '-t', String(total), '-i', input, '-filter_complex', '[1:a]areverse[a]', '-map', '0:v', '-map', '[a]', '-c:a', 'aac', '-b:a', '192k');
  args.push('-c:v', 'copy', '-movflags', '+faststart', out);
  const r = await run(args);
  parts.forEach((x) => fs.promises.unlink(x).catch(() => {}));
  fs.promises.unlink(list).catch(() => {});
  return r;
}

// Yapay zekâ ile netleştirme (Real-ESRGAN, ekran kartında). Disk dolmasın diye video küçük parçalar
// halinde karelere ayrılır, büyütülür, yeniden videoya çevrilir; sonda parçalar ve asıl ses birleştirilir.
const UP_DIR = app.isPackaged ? path.join(process.resourcesPath, 'netlestir') : path.join(__dirname, 'vendor', 'netlestir');
const UP_EXE = path.join(UP_DIR, 'realesrgan-ncnn-vulkan.exe');
const UP_MODES = { fast: { model: 'realesr-animevideov3', scale: 2, chunk: 90 }, quality: { model: 'realesrgan-x4plus', scale: 4, chunk: 24 } };
let upJob = null;
const stopEnhance = () => { if (upJob) { upJob.cancelled = true; upJob.child?.kill(); } };
ipcMain.handle('sae:cancelJob', () => stopEnhance());
app.on('will-quit', stopEnhance);

// ex: dışa aktarma sonrası netleştirmede hedef boyut, kare hızı ve kodlayıcı ayarları
async function enhanceVideo(e, input, start, dur, out, id, mode, ex = null) {
  const fail = (err) => ({ code: 1, err });
  const M = UP_MODES[mode];
  if (!M || !fs.existsSync(UP_EXE)) return fail('Netleştirme bileşeni kurulu değil.');
  if (!(dur > 0)) return fail('Süre bilinmiyor');
  const probe = (await run(['-hide_banner', '-i', input])).err;
  const video = /Stream #.*Video:.*/.exec(probe)?.[0] || '';
  const size = /\b(\d{2,5})x(\d{2,5})\b/.exec(video);
  if (!ex && size && Math.min(+size[1], +size[2]) >= 2160) return fail('Bu video zaten 4K, netleştirmeye gerek yok.');
  const rate = ex?.rate?.split('/').map(Number);
  const fps = rate ? rate[0] / (rate[1] || 1) : Math.min(120, parseFloat(/([\d.]+) fps/.exec(video)?.[1]) || 30);
  const fpsArg = ex?.rate || String(fps);
  // 720p'den 4K'ya 3 kat, 1080p'den 2 kat büyütülür
  const scale = ex && size && mode === 'fast' ? Math.min(3, Math.max(2, Math.round(Math.min(ex.w, ex.h) / Math.min(+size[1], +size[2])))) : M.scale;
  // Renkler kaymasın: karelere ayırırken ve geri çevirirken aynı renk matrisi kullanılır
  const hd = !!ex || (size && Math.min(+size[1], +size[2]) >= 720);
  const tags = hd ? ['-color_range:v:0', 'tv', '-colorspace:v:0', 'bt709', '-color_primaries:v:0', 'bt709', '-color_trc:v:0', 'bt709'] : [];
  const fit = ex ? `scale=${ex.w}:${ex.h}` : "scale=w='min(iw,3840)':h='min(ih,3840)':force_original_aspect_ratio=decrease:force_divisible_by=2";
  const hasAudio = /Stream #\S+.*Audio:/.test(probe);
  const work = path.join(OUT_DIR(), `net-${id}`);
  const inDir = path.join(work, 'k'), outDir = path.join(work, 'b');
  const job = upJob = { cancelled: false, child: null };
  const step = async (args, exe) => {
    if (job.cancelled) return { code: 1, err: 'İşlem durduruldu.' };
    const r = await run(args, null, exe, (p) => { job.child = p; });
    return job.cancelled ? { code: 1, err: 'İşlem durduruldu.' } : r;
  };
  const total = Math.max(1, Math.round(dur * fps));
  const parts = [];
  let tile = 0;
  try {
    for (let first = 0, i = 0; first < total; first += M.chunk, i++) {
      await fs.promises.rm(inDir, { recursive: true, force: true });
      await fs.promises.rm(outDir, { recursive: true, force: true });
      await fs.promises.mkdir(inDir, { recursive: true });
      await fs.promises.mkdir(outDir, { recursive: true });
      const count = Math.min(M.chunk, total - first);
      let r = await step(['-hide_banner', '-y', '-ss', String(start + first / fps), '-i', input, '-an', '-vf', `fps=${fpsArg}${hd ? ',scale=in_color_matrix=bt709' : ''},format=rgb24`, '-frames:v', String(count), path.join(inDir, '%05d.png')]);
      if (r.code !== 0) return r;
      const made = (await fs.promises.readdir(inDir)).length;
      if (!made) break;
      const upArgs = () => ['-i', inDir, '-o', outDir, '-m', path.join(UP_DIR, 'models'), '-n', M.model, '-s', String(scale), '-t', String(tile), '-f', 'jpg'];
      const timer = setInterval(async () => {
        const n = (await fs.promises.readdir(outDir).catch(() => [])).length;
        e.sender.send('sae:progress', Math.min(0.98, (first + n) / total));
      }, 700);
      try {
        r = await step(upArgs(), UP_EXE);
        const done = async () => (await fs.promises.readdir(outDir)).length >= made;
        // Ekran kartı belleği yetmezse daha küçük parçalarla yeniden dener
        if (!job.cancelled && !tile && (r.code !== 0 || !(await done()))) { tile = 128; r = await step(upArgs(), UP_EXE); }
        if (r.code !== 0 || !(await done())) return job.cancelled ? r : fail('Netleştirme tamamlanamadı. Ekran kartı belleği yetmemiş olabilir.');
      } finally { clearInterval(timer); }
      const part = path.join(work, `p${i}.mp4`);
      r = await step(['-hide_banner', '-y', '-framerate', fpsArg, '-i', path.join(outDir, '%05d.jpg'),
        '-vf', `${fit}${hd ? ':out_color_matrix=bt709:out_range=tv' : ''},format=yuv420p`,
        ...(ex ? ex.v : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '17']), ...tags, '-video_track_timescale', '90000', part]);
      if (r.code !== 0) return r;
      parts.push(part);
    }
    if (!parts.length) return fail('Videodan kare alınamadı.');
    const list = path.join(work, 'liste.txt');
    await fs.promises.writeFile(list, parts.map((x) => `file '${x.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'));
    const args = ['-hide_banner', '-y', '-f', 'concat', '-safe', '0', '-i', list];
    if (ex) { // dışa aktarılan dosyanın sesi ve kapak resmi olduğu gibi alınır
      args.push('-i', input, '-map', '0:v', '-map', '1:a?', '-c:a', 'copy');
      if (ex.cover) args.push('-map', '1:v:1?', '-disposition:v:1', 'attached_pic');
      if (ex.hevc) args.push('-tag:v:0', 'hvc1');
    } else if (hasAudio) args.push('-ss', String(start), '-t', String(dur), '-i', input, '-map', '0:v', '-map', '1:a:0', '-c:a', 'aac', '-b:a', '192k');
    args.push('-c:v', 'copy', '-movflags', '+faststart', out);
    return await step(args);
  } finally {
    upJob = null;
    await fs.promises.rm(work, { recursive: true, force: true }).catch(() => {});
  }
}

// Dışa aktarılan videoyu yapay zekâ ile istenen boyuta büyütür (1080p işlenen video 4K olur)
ipcMain.handle('sae:xUpscale', async (e, { mode, w, h, rate, duration, v, codec, cover }) => {
  const x = X;
  if (!x || !x.out || !fs.existsSync(x.out)) return { ok: false, error: 'Önce video oluşturulmalı.' };
  await fs.promises.mkdir(OUT_DIR(), { recursive: true });
  const out = path.join(x.dir, 'net' + path.extname(x.out));
  const hevc = codec.startsWith('hevc') || codec === 'libx265';
  const r = await enhanceVideo(e, x.out, 0, duration, out, 'x' + Date.now().toString(36), mode, { w, h, rate, v, hevc, cover });
  if (r.code !== 0) return { ok: false, error: r.err.split('\n').filter((l) => l.trim()).slice(-2).join(' ') };
  if (X !== x) return { ok: false, error: 'iptal' };
  await fs.promises.rm(x.out, { force: true });
  x.out = out;
  return { ok: true, path: out, size: (await fs.promises.stat(out)).size };
});

// Ses değiştirici ön ayarları
const VOICES = {
  chipmunk: 'rubberband=pitch=1.65:formant=shifted',
  high: 'rubberband=pitch=1.3',
  deep: 'rubberband=pitch=0.72',
  monster: 'rubberband=pitch=0.55,aecho=0.8:0.6:25:0.35,volume=1.3',
  robot: "afftfilt=real='hypot(re,im)*sin(0)':imag='hypot(re,im)*cos(0)':win_size=512:overlap=0.75,volume=8,alimiter=limit=0.95",
  alien: 'rubberband=pitch=1.25,flanger=delay=4:depth=6:speed=0.8,vibrato=f=7:d=0.3',
  echo: 'aecho=0.8:0.85:280|560:0.35|0.18',
  hall: 'aecho=0.8:0.88:45|90|140|210:0.45|0.35|0.25|0.15',
  radio: 'highpass=f=450,lowpass=f=3200,acrusher=bits=10:mix=0.15,volume=1.6',
  phone: 'highpass=f=320,lowpass=f=3300,volume=1.7',
  megaphone: 'highpass=f=650,lowpass=f=4200,acrusher=bits=6:mix=0.25,volume=2',
  vibrato: 'vibrato=f=6:d=0.55',
  chorus: 'chorus=0.6:0.9:50|60|40:0.4|0.32|0.3:0.25|0.4|0.3:2|2.3|1.3',
};
ipcMain.handle('sae:ffjob', async (e, { kind, src, start = 0, dur = 0, duration = 0, audio = false, preset = '' }) => {
  if (!fs.existsSync(FFMPEG)) return { ok: false, error: 'FFmpeg bulunamadı.' };
  const s = await resolveSrc(src);
  if (s.error) return { ok: false, error: s.error };
  const input = s.input, tmpIn = s.tmpIn;
  const ch = kind === 'proxy' ? 'sae:proxyprogress' : 'sae:progress';
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const range = dur > 0 ? ['-ss', String(start), '-t', String(dur)] : [];
  const vEnc = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '17', '-pix_fmt', 'yuv420p'];
  let out, args, args1 = null;
  if (kind === 'denoise' || kind === 'denoise-strong') {
    out = path.join(OUT_DIR(), `temiz-${id}.wav`);
    const af = kind === 'denoise' ? 'highpass=f=70,afftdn=nf=-28:nr=12:tn=1' : 'highpass=f=80,afftdn=nf=-22:nr=24:tn=1,lowpass=f=14000';
    args = ['-hide_banner', '-y', ...range, '-i', input, '-vn', '-af', af, '-ar', '48000', '-c:a', 'pcm_s16le', out];
  } else if (kind === 'voice') {
    if (!VOICES[preset]) return { ok: false, error: 'Bilinmeyen ses efekti.' };
    out = path.join(OUT_DIR(), `ses-degisik-${id}.wav`);
    args = ['-hide_banner', '-y', ...range, '-i', input, '-vn', '-af', VOICES[preset], '-ar', '48000', '-c:a', 'pcm_s16le', out];
  } else if (kind === 'reverse' && audio) {
    out = path.join(OUT_DIR(), `ters-${id}.wav`);
    args = ['-hide_banner', '-y', ...range, '-i', input, '-vn', '-af', 'areverse', '-c:a', 'pcm_s16le', out];
  } else if (kind === 'reverse') {
    out = path.join(OUT_DIR(), `ters-${id}.mp4`);
    try {
      const r = await reverseVideo(e, input, start, dur || duration, out, id);
      return r.code === 0 ? { ok: true, path: out } : ffErr(r);
    } finally { if (tmpIn) fs.promises.unlink(tmpIn).catch(() => {}); }
  } else if (kind === 'enhance') {
    out = path.join(OUT_DIR(), `net-${id}.mp4`);
    try {
      await fs.promises.mkdir(OUT_DIR(), { recursive: true });
      const r = await enhanceVideo(e, input, start, dur || duration, out, id, preset);
      if (r.code === 0) return { ok: true, path: out };
      await fs.promises.rm(out, { force: true });
      return /^(İşlem|Netleştirme|Bu video|Videodan|Süre)/.test(r.err) ? { ok: false, error: r.err } : ffErr(r);
    } finally { if (tmpIn) fs.promises.unlink(tmpIn).catch(() => {}); }
  } else if (kind === 'stabilize') {
    out = path.join(OUT_DIR(), `sabit-${id}.mp4`);
    if (await hasFilter('vidstabdetect')) {
      const trf = path.join(OUT_DIR(), `sabit-${id}.trf`);
      const trfArg = trf.replace(/\\/g, '/').replace(/:/g, '\\:');
      args1 = ['-hide_banner', '-y', ...range, '-i', input, '-vf', `vidstabdetect=shakiness=6:accuracy=12:result='${trfArg}'`, '-f', 'null', '-'];
      args = ['-hide_banner', '-y', ...range, '-i', input, '-vf', `vidstabtransform=input='${trfArg}':smoothing=18:zoom=4,unsharp=5:5:0.6`, ...vEnc, '-c:a', 'aac', '-b:a', '192k', out];
    } else {
      args = ['-hide_banner', '-y', ...range, '-i', input, '-vf', 'deshake=rx=48:ry=48,scale=trunc(iw*1.04/2)*2:trunc(ih*1.04/2)*2,crop=iw/1.04:ih/1.04', ...vEnc, '-c:a', 'aac', '-b:a', '192k', out];
    }
  } else if (kind === 'proxy') {
    out = path.join(OUT_DIR(), `proxy-${id}.mp4`);
    args = ['-hide_banner', '-y', '-i', input, '-vf', 'scale=-2:720', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26', '-g', '15', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', out];
  } else return { ok: false, error: 'Bilinmeyen işlem.' };
  const total = dur || duration || 0;
  const prog = (s, k = 1, base = 0) => {
    const m = /time=(\d+):(\d+):(\d+\.\d+)/.exec(s);
    if (m && total) e.sender.send(ch, Math.min(1, base + k * (+m[1] * 3600 + +m[2] * 60 + +m[3]) / total));
  };
  try {
    if (args1) {
      const r1 = await run(args1, (s) => prog(s, 0.5));
      if (r1.code !== 0) return ffErr(r1);
    }
    const r = await run(args, (s) => prog(s, args1 ? 0.5 : 1, args1 ? 0.5 : 0));
    if (args1) fs.promises.unlink(out.replace(/\.mp4$/, '.trf')).catch(() => {});
    if (r.code !== 0) return ffErr(r);
    return { ok: true, path: out };
  } finally {
    if (tmpIn) fs.promises.unlink(tmpIn).catch(() => {});
  }
});

// ---- Proje kaydetme, açma, otomatik kayıt ve yedek ----
const PROJ_DIR = () => path.join(app.getPath('documents'), 'SarıAiEdit Projeleri');
const AUTO_DIR = () => path.join(app.getPath('userData'), 'otomatik-kayit');
const BACKUP_DIR = () => path.join(app.getPath('userData'), 'yedekler');
const safeName = (s) => String(s || 'Proje').replace(/[\\/:*?"<>|]+/g, '').trim().slice(0, 80) || 'Proje';

async function backup(file) {
  try {
    if (!fs.existsSync(file)) return;
    await fs.promises.mkdir(BACKUP_DIR(), { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    await fs.promises.copyFile(file, path.join(BACKUP_DIR(), `${path.basename(file, '.sae')} ${stamp}.sae`));
    const all = (await fs.promises.readdir(BACKUP_DIR())).filter((f) => f.endsWith('.sae'))
      .map((f) => ({ f, t: fs.statSync(path.join(BACKUP_DIR(), f)).mtimeMs })).sort((a, b) => b.t - a.t);
    for (const x of all.slice(30)) await fs.promises.unlink(path.join(BACKUP_DIR(), x.f)).catch(() => {});
  } catch { /* yedek alınamazsa kaydı engelleme */ }
}

ipcMain.handle('sae:projSave', async (_e, { text, path: p, name }) => {
  let file = typeof p === 'string' && p.endsWith('.sae') ? p : null;
  if (!file) {
    await fs.promises.mkdir(PROJ_DIR(), { recursive: true }).catch(() => {});
    const r = await dialog.showSaveDialog(win, {
      title: 'Projeyi kaydet', defaultPath: path.join(PROJ_DIR(), safeName(name) + '.sae'),
      filters: [{ name: 'SarıAiEdit projesi', extensions: ['sae'] }],
    });
    if (r.canceled || !r.filePath) return { ok: false, canceled: true };
    file = r.filePath;
  }
  await backup(file);
  const tmp = file + '.tmp';
  await fs.promises.writeFile(tmp, text, 'utf8');
  await fs.promises.rename(tmp, file);
  return { ok: true, path: file };
});
ipcMain.handle('sae:projOpen', async (_e, p) => {
  let file = typeof p === 'string' ? p : null;
  if (!file) {
    const r = await dialog.showOpenDialog(win, {
      title: 'Proje aç', defaultPath: PROJ_DIR(), properties: ['openFile'],
      filters: [{ name: 'SarıAiEdit projesi', extensions: ['sae'] }],
    });
    if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
    file = r.filePaths[0];
  }
  if (!file.endsWith('.sae')) return { ok: false };
  return { ok: true, path: file, text: await fs.promises.readFile(file, 'utf8') };
});
// Açılış ekranındaki son projeler listesi (dosyalar silinmez, yalnızca liste tutulur)
const RECENT = () => path.join(app.getPath('userData'), 'son-projeler.json');
async function readRecent() {
  try { const o = JSON.parse(await fs.promises.readFile(RECENT(), 'utf8')); return { items: o.items || [], hidden: o.hidden || [] }; }
  catch { return { items: [], hidden: [] }; }
}
const writeRecent = (o) => fs.promises.writeFile(RECENT(), JSON.stringify(o), 'utf8').catch(() => {});
// Proje kartının görseli: zaman çizelgesindeki ilk videonun/görselin giriş karesi
const coverCache = new Map();
async function projectCover(file) {
  try {
    const key = file + '|' + (await fs.promises.stat(file)).mtimeMs;
    if (coverCache.has(key)) return coverCache.get(key);
    const o = JSON.parse(await fs.promises.readFile(file, 'utf8'));
    const media = new Map((o.media || []).map((m) => [m.id, m]));
    const first = [...(o.clips || [])].sort((a, b) => a.start - b.start).find((c) => {
      const m = media.get(c.mediaId);
      return m && (m.type === 'video' || m.type === 'image') && m.path && fs.existsSync(m.path);
    });
    let cover = '';
    if (first && fs.existsSync(FFMPEG)) {
      const m = media.get(first.mediaId);
      const seek = m.type === 'video' && first.in > 0 ? ['-ss', String(first.in)] : [];
      cover = await new Promise((resolve) => {
        const p = spawn(FFMPEG, ['-hide_banner', '-loglevel', 'error', ...seek, '-i', m.path, '-frames:v', '1', '-vf', 'scale=320:320:force_original_aspect_ratio=increase,crop=320:320', '-f', 'mjpeg', 'pipe:1'], { windowsHide: true });
        const parts = [];
        p.stdout.on('data', (d) => parts.push(d));
        p.on('error', () => resolve(''));
        p.on('close', (code) => resolve(code === 0 && parts.length ? 'data:image/jpeg;base64,' + Buffer.concat(parts).toString('base64') : ''));
      });
    }
    coverCache.set(key, cover);
    return cover;
  } catch { return ''; }
}
ipcMain.handle('sae:recentList', async () => {
  const { items, hidden } = await readRecent();
  const list = [...items];
  // Proje klasöründe olup listede olmayanları da göster
  try {
    for (const f of await fs.promises.readdir(PROJ_DIR())) {
      const p = path.join(PROJ_DIR(), f);
      if (!f.endsWith('.sae') || hidden.includes(p) || list.some((x) => x.path === p)) continue;
      list.push({ path: p, name: f.slice(0, -4), time: (await fs.promises.stat(p)).mtimeMs, thumb: '', duration: 0 });
    }
  } catch { /* klasör henüz yok */ }
  const shown = list.filter((x) => fs.existsSync(x.path)).sort((a, b) => b.time - a.time).slice(0, 40);
  for (const x of shown) x.thumb = (await projectCover(x.path)) || x.thumb;
  return shown;
});
ipcMain.handle('sae:recentAdd', async (_e, { path: p, name, thumb, duration }) => {
  if (typeof p !== 'string' || !p.endsWith('.sae')) return false;
  const o = await readRecent();
  o.items = [{ path: p, name: safeName(name), time: Date.now(), thumb: String(thumb || ''), duration: Number(duration) || 0 }, ...o.items.filter((x) => x.path !== p)].slice(0, 40);
  o.hidden = o.hidden.filter((x) => x !== p);
  await writeRecent(o);
  return true;
});
// Karttan isim değiştirme: proje dosyasının içindeki adı ve listeyi günceller (dosya adı değişmez)
ipcMain.handle('sae:projRename', async (_e, { path: p, name }) => {
  const file = path.normalize(String(p));
  const clean = String(name || '').trim().slice(0, 80);
  if (!clean || !file.endsWith('.sae') || !fs.existsSync(file)) return { ok: false };
  try {
    const unsaved = file.startsWith(AUTO_DIR());
    const o = JSON.parse(await fs.promises.readFile(file, 'utf8'));
    if (o.format !== 'SariAiEdit-proje') return { ok: false };
    o.project = { ...o.project, name: clean };
    if (!unsaved) await backup(file);
    await fs.promises.writeFile(file + '.tmp', JSON.stringify(o), 'utf8');
    await fs.promises.rename(file + '.tmp', file);
    if (unsaved) {
      const meta = JSON.parse(await fs.promises.readFile(file + '.json', 'utf8'));
      await fs.promises.writeFile(file + '.json', JSON.stringify({ ...meta, name: clean }), 'utf8');
    } else {
      const r = await readRecent();
      const it = r.items.find((x) => x.path === p);
      if (it) it.name = clean;
      else r.items.push({ path: p, name: clean, time: Date.now(), thumb: '', duration: 0 });
      await writeRecent(r);
    }
    return { ok: true, name: clean };
  } catch (err) { return { ok: false, error: String(err.message || err) }; }
});
// Karttan kopyalama: projenin ikinci bir kaydını oluşturur (videolar çoğaltılmaz)
ipcMain.handle('sae:projCopy', async (_e, p) => {
  const file = path.normalize(String(p));
  if (!file.endsWith('.sae') || !fs.existsSync(file)) return { ok: false };
  try {
    const o = JSON.parse(await fs.promises.readFile(file, 'utf8'));
    if (o.format !== 'SariAiEdit-proje') return { ok: false };
    const unsaved = file.startsWith(AUTO_DIR());
    const base = unsaved ? (JSON.parse(await fs.promises.readFile(file + '.json', 'utf8')).name || 'Adsız proje') : (o.project?.name || path.basename(file, '.sae'));
    const name = `${base.slice(0, 70)} (kopya)`;
    o.project = { ...o.project, name };
    if (unsaved) {
      const key = 'p' + Date.now().toString(36) + 'k';
      await fs.promises.writeFile(autoFile(key), JSON.stringify(o), 'utf8');
      await fs.promises.writeFile(autoFile(key) + '.json', JSON.stringify({ key, name, projectPath: null, time: Date.now() }), 'utf8');
    } else {
      let dst = path.join(path.dirname(file), safeName(name) + '.sae'), n = 2;
      while (fs.existsSync(dst)) dst = path.join(path.dirname(file), `${safeName(name)} ${n++}.sae`);
      await fs.promises.writeFile(dst, JSON.stringify(o), 'utf8');
      const r = await readRecent();
      const src = r.items.find((x) => x.path === p);
      r.items.push({ path: dst, name, time: Date.now(), thumb: src?.thumb || '', duration: src?.duration || 0 });
      r.hidden = r.hidden.filter((x) => x !== dst);
      await writeRecent(r);
    }
    return { ok: true, name };
  } catch (err) { return { ok: false, error: String(err.message || err) }; }
});
ipcMain.handle('sae:recentRemove', async (_e, p) => {
  const o = await readRecent();
  o.items = o.items.filter((x) => x.path !== p);
  if (!o.hidden.includes(p)) o.hidden.push(p);
  await writeRecent(o);
  return true;
});
ipcMain.handle('sae:exists', (_e, p) => typeof p === 'string' && path.isAbsolute(p) && fs.existsSync(p));
const autoFile = (key) => path.join(AUTO_DIR(), String(key).replace(/[^a-z0-9]/gi, '') + '.sae');
ipcMain.handle('sae:autosave', async (_e, { key, text, name, projectPath }) => {
  if (!key) return false;
  await fs.promises.mkdir(AUTO_DIR(), { recursive: true });
  const meta = JSON.stringify({ key, name: safeName(name), projectPath: projectPath || null, time: Date.now() });
  await fs.promises.writeFile(autoFile(key) + '.json', meta, 'utf8');
  await fs.promises.writeFile(autoFile(key) + '.tmp', text, 'utf8');
  await fs.promises.rename(autoFile(key) + '.tmp', autoFile(key));
  return true;
});
ipcMain.handle('sae:autosaveList', async () => {
  try {
    const out = [];
    for (const f of await fs.promises.readdir(AUTO_DIR())) {
      if (!f.endsWith('.sae.json')) continue;
      try {
        const meta = JSON.parse(await fs.promises.readFile(path.join(AUTO_DIR(), f), 'utf8'));
        const p = path.join(AUTO_DIR(), f.slice(0, -5));
        if (fs.existsSync(p)) out.push({ ...meta, path: p, thumb: await projectCover(p) });
      } catch { /* bozuk kayıt */ }
    }
    return out.sort((a, b) => b.time - a.time);
  } catch { return []; }
});
ipcMain.handle('sae:autosaveRead', async (_e, p) => {
  const file = path.normalize(String(p));
  if (!file.startsWith(AUTO_DIR()) || !file.endsWith('.sae')) return { ok: false };
  return { ok: true, text: await fs.promises.readFile(file, 'utf8') };
});
ipcMain.handle('sae:autosaveClear', async (_e, key) => {
  const del = async (k) => { for (const f of [autoFile(k), autoFile(k) + '.json']) await fs.promises.unlink(f).catch(() => {}); };
  if (key === '*') { for (const f of await fs.promises.readdir(AUTO_DIR()).catch(() => [])) if (f.endsWith('.sae.json')) await del(f.slice(0, -9)); return true; }
  if (key) await del(key);
  return true;
});
