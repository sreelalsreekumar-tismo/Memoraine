const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('native', {
  all: (sql, params) => ipcRenderer.invoke('db:all', sql, params),
  run: (sql, params) => ipcRenderer.invoke('db:run', sql, params),
  save: (name, data) => ipcRenderer.invoke('export:save', name, data),
  setTheme: t => ipcRenderer.invoke('app:setTheme', t),
  getAutostart: () => ipcRenderer.invoke('app:getAutostart'),
  setAutostart: on => ipcRenderer.invoke('app:setAutostart', on),
  toast: t => ipcRenderer.invoke('toast:show', t),
  onDataChanged: cb => ipcRenderer.on('data-changed', () => cb()),
  onNavigate: cb => ipcRenderer.on('navigate', (_e, v) => cb(v)),
});
