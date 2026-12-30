// Puente mínimo de la pantalla de «Copiar texto»: solo recibe la captura y los
// renglones de ese monitor y devuelve lo que se eligió.
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('michiOcr', {
  onInit: (cb) => ipcRenderer.on('ocr-select:init', (_e, data) => cb(data)),
  onPartial: (cb) => ipcRenderer.on('ocr-select:partial', (_e, data) => cb(data)),
  onLines: (cb) => ipcRenderer.on('ocr-select:lines', (_e, data) => cb(data)),
  onSelection: (cb) => ipcRenderer.on('ocr-select:selection', (_e, data) => cb(data)),
  onReading: (cb) => ipcRenderer.on('ocr-select:reading', (_e, data) => cb(data)),
  onShown: (cb) => ipcRenderer.on('ocr-select:shown', () => cb()),
  onFailed: (cb) => ipcRenderer.on('ocr-select:failed', () => cb()),
  onClosing: (cb) => ipcRenderer.on('ocr-select:closing', () => cb()),
  painted: () => ipcRenderer.send('ocr-select:painted'),
  select: (words) => ipcRenderer.send('ocr-select:select', Array.isArray(words) ? words.filter(Number.isInteger) : []),
  done: (action, zone) => ipcRenderer.send('ocr-select:done', String(action || 'copy'), zone && typeof zone === 'object'
    ? { x0: Number(zone.x0), y0: Number(zone.y0), x1: Number(zone.x1), y1: Number(zone.y1) } : null),
  cancel: () => ipcRenderer.send('ocr-select:cancel'),
});
