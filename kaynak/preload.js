// SarıAiEdit — düzenleyici sayfasına masaüstü özelliklerini açar.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

// Dışa aktarma kareleri için doğrudan kanal: sayfaya olduğu gibi iletilir
ipcRenderer.on('sae:xPort', (e) => window.postMessage('sae:xPort', window.location.origin === 'null' ? '*' : window.location.origin, e.ports));

contextBridge.exposeInMainWorld('sae', {
  desktop: true,
  save: (name, data) => ipcRenderer.invoke('sae:save', { name, data }),
  reveal: (p) => ipcRenderer.invoke('sae:reveal', p),
  ai: (req, onProgress) => {
    const h = (_e, p) => onProgress?.(p.progress);
    ipcRenderer.on('sae:aiprogress', h);
    return ipcRenderer.invoke('sae:ai', req).finally(() => ipcRenderer.removeListener('sae:aiprogress', h));
  },
  encoders: () => ipcRenderer.invoke('sae:encoders'),
  peaks: (path) => ipcRenderer.invoke('sae:peaks', { path }),
  ffjob: (o, onProgress) => {
    const h = (_e, p) => onProgress?.(p);
    ipcRenderer.on('sae:progress', h);
    return ipcRenderer.invoke('sae:ffjob', o).finally(() => ipcRenderer.removeListener('sae:progress', h));
  },
  proxy(o, onProgress) {
    const h = (_e, p) => onProgress?.(p);
    ipcRenderer.on('sae:proxyprogress', h);
    return ipcRenderer.invoke('sae:ffjob', { ...o, kind: 'proxy' }).finally(() => ipcRenderer.removeListener('sae:proxyprogress', h));
  },
  aijob: (o, onProgress) => {
    const h = (_e, p) => onProgress?.(p);
    ipcRenderer.on('sae:progress', h);
    return ipcRenderer.invoke('sae:aijob', o).finally(() => ipcRenderer.removeListener('sae:progress', h));
  },
  cancelJob: () => ipcRenderer.invoke('sae:cancelJob'),
  pathOf: (file) => { try { return webUtils.getPathForFile(file) || ''; } catch { return ''; } },
  fileUrl: (p) => 'app://editor/__file/' + encodeURIComponent(p),
  exists: (p) => ipcRenderer.invoke('sae:exists', p),
  projSave: (o) => ipcRenderer.invoke('sae:projSave', o),
  projOpen: (p) => ipcRenderer.invoke('sae:projOpen', p),
  recentList: () => ipcRenderer.invoke('sae:recentList'),
  recentAdd: (o) => ipcRenderer.invoke('sae:recentAdd', o),
  projRename: (o) => ipcRenderer.invoke('sae:projRename', o),
  projCopy: (p) => ipcRenderer.invoke('sae:projCopy', p),
  recentRemove: (p) => ipcRenderer.invoke('sae:recentRemove', p),
  autosave: (o) => ipcRenderer.invoke('sae:autosave', o),
  autosaveList: () => ipcRenderer.invoke('sae:autosaveList'),
  autosaveRead: (p) => ipcRenderer.invoke('sae:autosaveRead', p),
  autosaveClear: (k) => ipcRenderer.invoke('sae:autosaveClear', k),
  xBegin: () => ipcRenderer.invoke('sae:xBegin'),
  xProbe: (o) => ipcRenderer.invoke('sae:xProbe', o),
  xAudio: (o) => ipcRenderer.invoke('sae:xAudio', o),
  xRead: (id, off, len) => ipcRenderer.invoke('sae:xRead', { id, off, len }),
  xAudioWrite: (d) => ipcRenderer.invoke('sae:xAudioWrite', d),
  xStart: (o) => ipcRenderer.invoke('sae:xStart', o),
  xFinish: () => ipcRenderer.invoke('sae:xFinish'),
  xEnd: () => ipcRenderer.invoke('sae:xEnd'),
  xSave: (name) => ipcRenderer.invoke('sae:xSave', name),
  xAudioOut: (o) => ipcRenderer.invoke('sae:xAudioOut', o),
  xGif: (o, onProgress) => {
    const h = (_e, p) => onProgress?.(p);
    ipcRenderer.on('sae:progress', h);
    return ipcRenderer.invoke('sae:xGif', o).finally(() => ipcRenderer.removeListener('sae:progress', h));
  },
  xUpscale: (o, onProgress) => {
    const h = (_e, p) => onProgress?.(p);
    ipcRenderer.on('sae:progress', h);
    return ipcRenderer.invoke('sae:xUpscale', o).finally(() => ipcRenderer.removeListener('sae:progress', h));
  },
  xSaveAll: (o) => ipcRenderer.invoke('sae:xSaveAll', o),
  xFile: (k) => ipcRenderer.invoke('sae:xFile', k),
  defaultDir: () => ipcRenderer.invoke('sae:defaultDir'),
  pickDir: (cur) => ipcRenderer.invoke('sae:pickDir', cur),
  readText: (p) => ipcRenderer.invoke('sae:readText', p),
  transcode: (opts, onProgress) => {
    const h = (_e, p) => onProgress?.(p);
    ipcRenderer.on('sae:progress', h);
    return ipcRenderer.invoke('sae:transcode', opts).finally(() => ipcRenderer.removeListener('sae:progress', h));
  },
});
