// Preload del reproductor flotante: solo puede pedir estas órdenes y recibir
// el estado ya limpio. Nada más del sistema llega a esa ventana.
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const COMMANDS = ['toggle', 'next', 'previous', 'lyrics', 'close'];

contextBridge.exposeInMainWorld('player', {
  command: (name) => {
    if (COMMANDS.includes(name)) ipcRenderer.send('player:command', name);
  },
  onState: (callback) => {
    if (typeof callback !== 'function') return;
    ipcRenderer.on('player:state', (_event, view) => callback(view));
    ipcRenderer.send('player:ready');
  },
});
