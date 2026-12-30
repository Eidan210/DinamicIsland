// Puente mínimo de la luz de «Usar mi PC»: recibe qué mostrar y avisa cuando ya se apagó.
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('michiPc', {
  onState: (cb) => ipcRenderer.on('pc-luz:state', (_e, value) => cb(value || {})),
  onPointer: (cb) => ipcRenderer.on('pc-luz:pointer', (_e, x, y) => cb(x, y)),
  onClick: (cb) => ipcRenderer.on('pc-luz:click', (_e, x, y) => cb(x, y)),
  ready: () => ipcRenderer.send('pc-luz:ready'),
  gone: () => ipcRenderer.send('pc-luz:gone'),
});
