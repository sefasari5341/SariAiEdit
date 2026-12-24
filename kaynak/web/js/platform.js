// SarıAiEdit — çalıştığı ortama bağlı işler (dosya kaydetme).
// Tarayıcıda claude.ai sayfası içindeyse oradaki indirme izni kullanılır,
// normal tarayıcıda ve ileride Electron'da düz indirme bağlantısı kullanılır.

let dlReady = null;
export let lastSavedPath = null;

export function initPlatform() {
  try {
    if (window.claude && typeof window.claude.use === 'function') {
      dlReady = window.claude.use('downloads').catch(() => null);
    }
  } catch { dlReady = null; }
}

async function claudeDownloads() {
  if (!dlReady) return null;
  // use() boş dönerse uzun sürebilir; kullanıcıyı bekletmeyelim
  return Promise.race([dlReady, new Promise((r) => setTimeout(() => r(null), 1500))]);
}

// Dönen değer: 'saved' | 'declined' | 'fallback' | 'failed'
export const isDesktop = () => !!(window.sae && window.sae.desktop);

export async function saveFile(blob, filename) {
  if (isDesktop()) {
    try {
      const r = await window.sae.save(filename, await blob.arrayBuffer());
      if (r.ok) { lastSavedPath = r.path; return 'saved-desktop'; }
      return 'declined';
    } catch { return 'failed'; }
  }
  const dl = await claudeDownloads();
  if (dl) {
    try { await dl.save({ filename, data: blob }); return 'saved'; }
    catch (e) {
      if (e && e.code === 'declined') return 'declined';
      if (e && e.code === 'rate_limited') return 'failed';
    }
  }
  try {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    return 'fallback';
  } catch { return 'failed'; }
}

// Kare kare dışa aktarılan dosya zaten diskte; seçilen yere kopyalanır
export async function saveExport(name) {
  try {
    const r = await window.sae.xSave(name);
    if (r.ok) { lastSavedPath = r.path; return 'saved-desktop'; }
    return r.canceled ? 'declined' : 'failed';
  } catch { return 'failed'; }
}
