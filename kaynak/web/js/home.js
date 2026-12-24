// SarıAiEdit — açılış ekranı: yeni proje, proje aç, son projeler ve kaydedilmemiş işler.
// Yalnızca masaüstünde çalışır. Düzenleyicinin üstünde duran bir katmandır.

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const when = (t) => {
  const d = new Date(t);
  return `${d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' })} ${d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}`;
};
const clock = (s) => {
  if (!(s > 0)) return '';
  const n = Math.round(s), h = Math.floor(n / 3600), m = Math.floor(n / 60) % 60, x = n % 60;
  const p = (v) => String(v).padStart(2, '0');
  return h ? `${h}:${p(m)}:${p(x)}` : `${p(m)}:${p(x)}`;
};

let api = null;
export const isHomeOpen = () => !!$('home') && !$('home').hidden;

export function hideHome() { $('home').hidden = true; }

export async function showHome() {
  $('home').hidden = false;
  $('homeBack').hidden = !api.hasWork();
  await render();
}

// Önizleme ekranındaki kareden küçük resim
export function makeThumb() {
  const src = $('cv');
  if (!src || !src.width || !src.height) return '';
  const c = document.createElement('canvas');
  c.width = 320; c.height = 180;
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, 320, 180);
  const k = Math.min(320 / src.width, 180 / src.height);
  g.drawImage(src, (320 - src.width * k) / 2, (180 - src.height * k) / 2, src.width * k, src.height * k);
  return c.toDataURL('image/jpeg', 0.72);
}

const card = (attr, thumb, name, sub, badge, len) => `
  <div class="home-card" ${attr}>
    <button class="home-open" title="${esc(name)}">
      <span class="home-thumb">${thumb ? `<img src="${esc(thumb)}" alt="">` : '<svg class="ic"><use href="#i-folder"/></svg>'}${badge ? `<em>${badge}</em>` : ''}${len ? `<i>${len}</i>` : ''}</span>
    </button>
    <div class="home-name"><b title="${esc(name)}">${esc(name)}</b><button class="home-ren" title="Yeniden adlandır" aria-label="Yeniden adlandır"><svg class="ic" viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4"/></svg></button><button class="home-ren home-copy" title="Kopyala" aria-label="Kopyala"><svg class="ic" viewBox="0 0 24 24"><path d="M9 9h11v11H9zM5 15H4V4h11v1"/></svg></button></div>
    <small>${esc(sub)}</small>
    <button class="home-x" title="Listeden kaldır" aria-label="Listeden kaldır">×</button>
  </div>`;

async function render() {
  const [unsaved, recent] = await Promise.all([api.unsaved().catch(() => []), window.sae.recentList().catch(() => [])]);
  const list = $('homeList');
  list.innerHTML =
    unsaved.map((u, i) => card(`data-unsaved="${i}"`, u.thumb, u.name || 'Adsız proje', when(u.time), 'Kaydedilmemiş', '')).join('') +
    recent.map((r, i) => card(`data-recent="${i}"`, r.thumb, r.name, when(r.time), '', clock(r.duration))).join('');
  $('homeEmpty').hidden = !!(unsaved.length + recent.length);
  list.onclick = async (e) => {
    const el = e.target.closest('.home-card');
    if (!el) return;
    const u = el.dataset.unsaved != null ? unsaved[+el.dataset.unsaved] : null;
    const r = el.dataset.recent != null ? recent[+el.dataset.recent] : null;
    if (e.target.closest('.home-copy')) {
      const res = await window.sae.projCopy(u ? u.path : r.path).catch(() => ({ ok: false }));
      if (!res.ok) window.alert('Proje kopyalanamadı.');
      await render();
      return;
    }
    if (e.target.closest('.home-name')) {
      rename(el, u ? u.path : r.path, u ? (u.name || 'Adsız proje') : r.name);
      return;
    }
    if (e.target.closest('.home-x')) {
      if (u) {
        if (!window.confirm(`“${u.name}” projesinin kaydedilmemiş hali kalıcı olarak silinsin mi?`)) return;
        await window.sae.autosaveClear(u.key);
      } else await window.sae.recentRemove(r.path); // yalnızca listeden; dosya silinmez
      await render();
      return;
    }
    if (!e.target.closest('.home-open')) return;
    if (u) await api.recover(u); else await api.open(r.path);
  };
}

// Adı kartın üstünde düzenle: Enter ya da dışarı tıklama kaydeder, Esc vazgeçer
function rename(el, path, old) {
  const row = el.querySelector('.home-name');
  if (row.querySelector('input')) return;
  const inp = document.createElement('input');
  inp.value = old; inp.maxLength = 80; inp.setAttribute('aria-label', 'Proje adı');
  row.replaceChildren(inp);
  inp.focus(); inp.select();
  let done = false;
  const finish = async (save) => {
    if (done) return;
    done = true;
    const name = inp.value.trim();
    if (save && name && name !== old) {
      const res = await window.sae.projRename({ path, name }).catch(() => ({ ok: false }));
      if (res.ok) api.renamed(path, res.name);
      else window.alert('İsim değiştirilemedi.');
    }
    await render();
  };
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    if (e.key === 'Escape') { e.preventDefault(); finish(false); }
  });
  inp.addEventListener('blur', () => finish(true));
}

export function initHome(callbacks) {
  api = callbacks;
  $('homeBtn').hidden = false;
  $('homeBtn').addEventListener('click', async () => { await api.beforeHome(); await showHome(); });
  $('homeBack').addEventListener('click', hideHome);
  $('homeNew').addEventListener('click', () => api.create());
  $('homeOpen').addEventListener('click', () => api.openDialog());
  // Açılış ekranı açıkken düzenleyicinin kısayolları çalışmasın
  addEventListener('keydown', (e) => {
    if (!isHomeOpen()) return;
    if (e.target.closest?.('#home input')) return; // isim yazarken tuşlar kutuya gitsin
    e.stopImmediatePropagation();
    if (e.key === 'Escape' && api.hasWork()) hideHome();
  }, true);
  // "Yeni proje" sayfayı yeniler; o durumda doğrudan düzenleyici açılır
  if (sessionStorage.getItem('sae-yeni')) sessionStorage.removeItem('sae-yeni');
  else showHome();
}
