const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('native', {
  all: (sql, params) => ipcRenderer.invoke('db:all', sql, params),
  run: (sql, params) => ipcRenderer.invoke('db:run', sql, params),
  save: (name, data) => ipcRenderer.invoke('export:save', name, data),
  onNavigate: cb => ipcRenderer.on('navigate', (_e, v) => cb(v)),
});
