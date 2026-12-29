const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('toast', { click: () => ipcRenderer.send('toast:click'), snooze: choice => ipcRenderer.send('toast:snooze', choice),
  done: () => ipcRenderer.invoke('toast:done'), undo: () => ipcRenderer.invoke('toast:undo'), close: () => ipcRenderer.send('toast:close') });
