// Gives the page two safe calls for the updater; nothing else from Node is exposed.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('desktopApp', {
  installUpdate: (url) => ipcRenderer.invoke('install-update', url),
  onUpdateProgress: (cb) => { ipcRenderer.removeAllListeners('update-progress'); ipcRenderer.on('update-progress', (_e, p) => cb(p)); },
});
