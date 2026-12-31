'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ridge9Desktop', {
  isElectron: true,
  toggleFullscreen: () => ipcRenderer.invoke('ridge9:toggle-fullscreen'),
  isFullscreen: () => ipcRenderer.invoke('ridge9:is-fullscreen'),
  quit: () => ipcRenderer.send('ridge9:quit'),
});
