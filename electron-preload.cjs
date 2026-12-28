const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  getRcutTracks: () => ipcRenderer.invoke('get-rcut-tracks'),
});
