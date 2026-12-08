const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('capture', {
  save: p => ipcRenderer.invoke('capture:save', p),
  close: () => ipcRenderer.send('capture:close'),
});
