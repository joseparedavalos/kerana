'use strict';
// Lo único que el juego ve de Electron: `window.keranaDesktop`. En la web no existe, así que el juego
// muestra «Salir» y el cambio de pantalla completa solo si lo encuentra.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('keranaDesktop', {
  platform: process.platform,
  quit: () => ipcRenderer.send('kerana:quit'),
  toggleFullscreen: () => ipcRenderer.send('kerana:toggle-fullscreen'),
});
