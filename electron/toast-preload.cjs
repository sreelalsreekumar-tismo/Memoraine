const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('toast', { click: () => ipcRenderer.send('toast:click'), snooze: choice => ipcRenderer.send('toast:snooze', choice) });
