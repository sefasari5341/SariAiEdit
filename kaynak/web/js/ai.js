// SarıAiEdit — internetsiz yapay zekâ özellikleri (masaüstü uygulamasında çalışır):
// otomatik altyazı (konuşmayı yazıya dökme) ve Türkçe seslendirme.
import { state, media, track, srcLen, timeAtSrc } from './store.js';
import { isDesktop } from './platform.js';

export const aiReady = () => isDesktop() && typeof window.sae.ai === 'function';

async function call(req, onProgress) {
  const r = await window.sae.ai(req, onProgress);
  if (!r || !r.ok) throw new Error((r && r.error) || 'Yapay zekâ işlemi yapılamadı.');
  return r.result;
}

// Medyanın sesini 16 kHz tek kanala çevir (Whisper bunu ister)
const pcmCache = new Map();
export async function pcm16k(m) {
  if (pcmCache.has(m.id)) return pcmCache.get(m.id);
  const ab = await m.file.arrayBuffer();
  const tmp = new OfflineAudioContext(1, 16000, 16000);
  const buf = await tmp.decodeAudioData(ab);
  const len = Math.ceil(buf.duration * 16000);
  const off = new OfflineAudioContext(1, Math.max(1, len), 16000);
  const src = off.createBufferSource();
  src.buffer = buf;
  src.connect(off.destination);
  src.start();
  const out = (await off.startRendering()).getChannelData(0);
  pcmCache.set(m.id, out);
  return out;
}

// Bir medyanın tamamını yazıya döker. Sonuç kaynak dosyadaki saniyelerle gelir.
const asrCache = new Map();
async function transcribeMedia(m, lang, onProgress) {
  const key = m.id + ':' + lang;
  if (asrCache.has(key)) return asrCache.get(key);
  const samples = await pcm16k(m);
  const r = await call({ type: 'asr', samples, lang }, onProgress);
  asrCache.set(key, r.segments);
  return r.segments;
}

// Timeline'da sesi duyulan klipler (ses katmanı ya da sesi ayrılmamış video)
export function audibleClips() {
  return state.clips.filter((c) => {
    const m = media(c.mediaId), tr = track(c.trackId);
    return m && (m.type === 'video' || m.type === 'audio') && m.file && !c.muted && !c.audioOff && tr && !tr.muted;
  }).sort((a, b) => a.start - b.start);
}

// Konuşmaları timeline zamanına çevirip kısa altyazı parçalarına böler
export async function transcribeTimeline({ lang = 'tr', maxWords = 5 } = {}, onProgress) {
  const clips = audibleClips();
  const medias = [...new Set(clips.map((c) => c.mediaId))].map(media);
  const done = new Map();
  for (let i = 0; i < medias.length; i++) {
    const m = medias[i];
    done.set(m.id, await transcribeMedia(m, lang, (p) => onProgress?.((i + p) / medias.length, m.name)));
  }
  const cues = [];
  for (const c of clips) {
    const a = c.in, b = c.in + srcLen(c);
    for (const s of done.get(c.mediaId) || []) {
      if (s.end <= a || s.start >= b) continue;
      // Kesilmiş bölümün dışında kalan kelimeleri oranla at
      const words = s.text.split(/\s+/).filter(Boolean);
      const span = s.end - s.start;
      const keepFrom = Math.max(0, (a - s.start) / span), keepTo = Math.min(1, (b - s.start) / span);
      const w0 = Math.floor(keepFrom * words.length), w1 = Math.ceil(keepTo * words.length);
      const kept = words.slice(w0, w1);
      if (!kept.length) continue;
      const st = Math.max(s.start, a), en = Math.min(s.end, b);
      for (const part of chunkWords(kept, maxWords, st, en)) {
        cues.push({ start: timeAtSrc(c, part.start), end: timeAtSrc(c, part.end), text: part.text });
      }
    }
  }
  cues.sort((x, y) => x.start - y.start);
  // Üst üste binen parçaları düzelt
  for (let i = 1; i < cues.length; i++) if (cues[i].start < cues[i - 1].end) cues[i - 1].end = Math.max(cues[i - 1].start + 0.2, cues[i].start);
  return cues;
}

// Bilinen bir metni verilen zamana kısa parçalar hâlinde yay (seslendirme altyazısı)
export function splitCaption(text, start, end, maxWords = 5) {
  return chunkWords(text.split(/\s+/).filter(Boolean), maxWords, start, end);
}
function chunkWords(words, maxWords, start, end) {
  const groups = [];
  let cur = [];
  for (const w of words) {
    cur.push(w);
    const len = cur.join(' ').length;
    if (cur.length >= maxWords || len > 34 || /[.!?…]$/.test(w)) { groups.push(cur); cur = []; }
  }
  if (cur.length) groups.push(cur);
  const total = groups.reduce((s, g) => s + g.join(' ').length + 2, 0);
  let t = start;
  return groups.map((g) => {
    const d = (end - start) * (g.join(' ').length + 2) / total;
    const part = { start: t, end: t + d, text: g.join(' ') };
    t += d;
    return part;
  });
}

// SRT dosyası metni
export function toSrt(cues) {
  const ts = (s) => {
    const ms = Math.round(s * 1000);
    const p = (n, l = 2) => String(n).padStart(l, '0');
    return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
  };
  return cues.map((c, i) => `${i + 1}\n${ts(c.start)} --> ${ts(c.end)}\n${c.text}\n`).join('\n');
}

// ---- Türkçe seslendirme ----
export const VOICES = [
  { id: 'fahrettin', name: 'Fahrettin' },
  { id: 'fettah', name: 'Fettah' },
];
export async function speak(text, voice = 'fahrettin', speed = 1) {
  const r = await call({ type: 'tts', text, voice, speed });
  return wavFile(r.samples, r.sampleRate, `Seslendirme - ${text.slice(0, 24).trim()}.wav`);
}
export function wavFile(samples, sr, name) {
  const n = samples.length, b = new DataView(new ArrayBuffer(44 + n * 2));
  const w = (o, s) => { for (let i = 0; i < s.length; i++) b.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); b.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true);
  b.setUint16(22, 1, true); b.setUint32(24, sr, true); b.setUint32(28, sr * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true);
  w(36, 'data'); b.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) b.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 32767, true);
  return new File([b.buffer], name, { type: 'audio/wav' });
}
