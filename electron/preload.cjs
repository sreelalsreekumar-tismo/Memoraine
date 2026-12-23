const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('native', {
  all: (sql, params) => ipcRenderer.invoke('db:all', sql, params),
  run: (sql, params) => ipcRenderer.invoke('db:run', sql, params),
  save: (name, data) => ipcRenderer.invoke('export:save', name, data),
  dataFolder: { info: () => ipcRenderer.invoke('data:info'), choose: () => ipcRenderer.invoke('data:choose'), useDefault: () => ipcRenderer.invoke('data:default') },
  backup: { export: () => ipcRenderer.invoke('backup:export'), import: () => ipcRenderer.invoke('backup:import') },
  setTheme: t => ipcRenderer.invoke('app:setTheme', t),
  getAutostart: () => ipcRenderer.invoke('app:getAutostart'),
  setAutostart: on => ipcRenderer.invoke('app:setAutostart', on),
  mcpInfo: () => ipcRenderer.invoke('mcp:info'),
  toast: t => ipcRenderer.invoke('toast:show', t),
  onDataChanged: cb => { const h = (_e, pageId) => cb(pageId); ipcRenderer.on('data-changed', h); return () => ipcRenderer.removeListener('data-changed', h); },
  settings: { get: () => ipcRenderer.invoke('settings:get'), set: patch => ipcRenderer.invoke('settings:set', patch) },
  ics: {
    status: () => ipcRenderer.invoke('ics:status'),
    set: url => ipcRenderer.invoke('ics:set', url),
    sync: () => ipcRenderer.invoke('ics:sync'),
    remove: () => ipcRenderer.invoke('ics:remove'),
    setReminder: min => ipcRenderer.invoke('ics:setReminder', min),
  },
  onNavigate: cb => ipcRenderer.on('navigate', (_e, v) => cb(v)),
});
