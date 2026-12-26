'use strict';

// «Copiar texto» (Ctrl+Alt+O): el recuadro azul se veía poco, sobre todo con la pantalla al 125-150 %,
// Esc a menudo no cancelaba, un clic sin arrastrar cerraba el selector, arrastrar con dos pantallas
// grandes se trababa y la letra pegada al borde de la zona salía cortada. Lo nativo solo corre en
// Windows: aquí se comprueba que el código lo hace y la parte de Michi (main/ocr.js) se prueba entera.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const cs = fs.readFileSync(path.join(__dirname, '..', 'helpers', 'WinHelper', 'OcrModule.cs'), 'utf8');

describe('selector de «Copiar texto» (WinHelper)', () => {
  it('el borde y los textos se escalan con la pantalla (125 %, 150 %…)', () => {
    assert.match(cs, /GetDpiForWindow\(hwnd\) \/ 96\.0/);
    assert.match(cs, /int S\(double v\)/);
    assert.doesNotMatch(cs, /0x00F6823B/, 'ya no es el borde azul de 2 px fijos');
  });

  it('borde blanco con un hilo oscuro por fuera y esquinas en L', () => {
    assert.match(cs, /FrameRect\(dc, lx1 - bw - 1[^;]*0x00000000\)/);
    assert.match(cs, /FrameRect\(dc, lx1 - bw, ly1 - bw[^;]*0x00FFFFFF\)/);
    assert.match(cs, /esquinas en L/);
  });

  it('Esc cancela aunque Windows no le dé el teclado al selector', () => {
    assert.match(cs, /SetTimer\(focusHwnd, \(IntPtr\)EscTimerId, 40/);
    assert.match(cs, /GetAsyncKeyState\(VkEscape\) & 0x8000/);
  });

  it('un clic sin arrastrar no cierra el selector', () => {
    assert.match(cs, /if \(TryComputeSelectionRect\(out _\)\)\s*\{\s*PostQuitMessage\(0\);\s*\}\s*else/);
  });

  it('al arrastrar solo se repinta lo que cambia', () => {
    assert.match(cs, /_dragCurrent = curPt;\s*InvalidateSelection\(\);/);
    assert.match(cs, /var pr = ps\.rcPaint;/);
  });

  it('la zona lleva un margen del color del fondo antes de leerla', () => {
    assert.match(cs, /PadWithBackground\(pixelBytes, targetW, targetH/);
  });

  it('si aún lee la zona anterior, lo dice en vez de perder la orden', () => {
    assert.match(cs, /@event = "busy"/);
    assert.match(cs, /previousThread\.Join\(2500\)/);
  });

  it('se llama Michi', () => {
    assert.match(cs, /"Michi · Copiar texto"/);
    assert.doesNotMatch(cs, /"Notch Smart OCR"/);
  });
});

function loadOcr() {
  const sent = { helper: [], renderer: [], notices: [] };
  const fakes = {
    electron: { clipboard: { writeText: () => {} }, shell: {} },
    './state': { state: { settings: {}, win: null } },
    './bridge': { sendToRenderer: (channel, data) => sent.renderer.push([channel, data]) },
    './helper': { sendToHelper: line => sent.helper.push(line), onHelperMessage: () => {}, onHelperStatus: () => {}, getHelperStatus: () => 'ok' },
    './notices': { addNotice: n => sent.notices.push(n), clearNotice: () => {} },
    './ai-quick': { openAiQuick: () => {}, closeAiQuick: () => {} },
    './window': { setExpanded: () => {} },
    './voice': { cancelVoice: () => {} },
    './diag-log': { diag: () => {} },
    // estas pruebas son del lector de Windows: el preciso (PaddleOCR) se prueba en copiar-texto-paddle
    './ocr-paddle/client': { isAvailable: () => false },
    './ocr-select': { isOpen: () => false, close: () => {}, initIpc: () => {}, open: async () => false },
  };
  const original = Module._load;
  Module._load = function (request, parent, ...rest) {
    if (Object.prototype.hasOwnProperty.call(fakes, request)) return fakes[request];
    return original.call(this, request, parent, ...rest);
  };
  const file = require.resolve('../main/ocr.js');
  delete require.cache[file];
  try { return { ocr: require(file), sent }; } finally { Module._load = original; }
}

describe('Copiar texto en Michi (main/ocr.js)', () => {
  it('si el selector no se abre, Michi deja de esperarlo y el siguiente atajo vuelve a abrirlo', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { ocr, sent } = loadOcr();
    ocr.startOcrCapture();
    assert.equal(ocr.getOcrStatus().capturing, true);
    t.mock.timers.tick(6100);
    assert.equal(ocr.getOcrStatus().capturing, false);
    ocr.startOcrCapture();
    assert.equal(sent.helper.filter(l => l.startsWith('ocr capture')).length, 2, 'abre, no cancela');
  });

  it('«busy» del ayudante: se avisa y no se queda capturando', () => {
    const { ocr, sent } = loadOcr();
    ocr.startOcrCapture();
    ocr.handleOcrMessage({ type: 'ocr', event: 'busy' });
    assert.equal(ocr.getOcrStatus().capturing, false);
    assert.equal(sent.notices.at(-1).key, 'ocr-busy');
  });

  it('al abrirse el selector ya no corre el reloj de espera', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { ocr } = loadOcr();
    ocr.startOcrCapture();
    ocr.handleOcrMessage({ type: 'ocr', event: 'overlay-open' });
    t.mock.timers.tick(10_000);
    assert.equal(ocr.getOcrStatus().capturing, true, 'sigue abierto mientras eliges la zona');
  });
});
