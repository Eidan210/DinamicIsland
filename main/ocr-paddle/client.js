// =============================================================================
//  main/ocr-paddle/client.js — Michi habla con el lector preciso
// -----------------------------------------------------------------------------
//  Abre el proceso del lector (worker.js) solo cuando se usa «Copiar texto», le
//  manda la imagen y espera los renglones. El proceso se cierra solo al rato;
//  así la memoria de PaddleOCR no se queda en Michi. Si algo falla (faltan los
//  modelos, Windows no carga ONNX Runtime, tarda demasiado), quien llama usa el
//  lector de Windows.
// =============================================================================

'use strict';

const fs = require('node:fs');
const path = require('node:path');

const READ_TIMEOUT_MS = 25_000;
const START_TIMEOUT_MS = 8_000;

let child = null;
let ready = null;
let seq = 0;
const pending = new Map();
let lastPeakMB = 0;

/** Dónde están los modelos: en la app instalada, junto a los recursos; al programar, en out/. */
function modelDir() {
  const candidates = [];
  if (process.resourcesPath) candidates.push(path.join(process.resourcesPath, 'ocr'));
  candidates.push(path.join(__dirname, '..', '..', 'out', 'installer-ocr'));
  if (process.env.MICHI_OCR_MODELS) candidates.unshift(process.env.MICHI_OCR_MODELS);
  return candidates.find(dir => fs.existsSync(path.join(dir, 'PP-OCRv6_det_small.onnx')) && fs.existsSync(path.join(dir, 'PP-OCRv6_rec_small.onnx'))) || null;
}

function isAvailable() {
  if (process.env.MICHI_OCR_ENGINE === 'windows') return false;
  return Boolean(modelDir());
}

function fail(err) {
  for (const p of pending.values()) { clearTimeout(p.timer); p.reject(err); }
  pending.clear();
}

function onMessage(msg) {
  if (!msg || typeof msg !== 'object') return;
  if (msg.peakMB) lastPeakMB = Math.max(lastPeakMB, msg.peakMB);
  if (msg.type === 'partial') {
    const p = pending.get(msg.id);
    try { p?.onPartial?.(msg.lines || [], { done: Number.isFinite(msg.done) ? msg.done : null }); } catch {}
    return;
  }
  if (msg.type === 'result' || msg.type === 'error') {
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    clearTimeout(p.timer);
    if (msg.type === 'result') p.resolve({ startMs: p.startMs, lines: msg.lines || [], ms: msg.ms, timing: msg.timing, peakMB: msg.peakMB, rssMB: msg.rssMB });
    else p.reject(new Error(msg.message || 'El lector no pudo leer.'));
  } else if (msg.type === 'bye') {
    try { require('../diag-log').diag('ocr', `lector preciso cerrado, pico ${msg.peakMB} MB`); } catch {}
  }
}

function start() {
  if (child) return ready;
  const { utilityProcess } = require('electron');
  const proc = utilityProcess.fork(path.join(__dirname, 'worker.js'), [], {
    serviceName: 'Michi · Copiar texto',
    stdio: 'ignore',
  });
  child = proc;
  ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('El lector no arrancó a tiempo.')), START_TIMEOUT_MS);
    proc.on('message', (msg) => {
      if (msg && msg.type === 'ready') { clearTimeout(timer); resolve(); }
      onMessage(msg);
    });
    proc.once('exit', (code) => {
      clearTimeout(timer);
      const err = new Error(`El lector se cerró (${code}).`);
      reject(err);
      // solo cuenta si es el proceso de ahora: uno viejo, ya parado, no tumba las lecturas nuevas
      if (child === proc) { child = null; ready = null; fail(err); }
    });
  });
  ready.catch(() => {});
  return ready;
}

/**
 * Lee una imagen en el proceso aparte.
 * image: { data: Buffer|Uint8Array (BGRA o RGBA), width, height, format }.
 */
async function read(image, options = {}) {
  const dir = modelDir();
  if (!dir) throw new Error('Faltan los modelos del lector preciso.');
  const tStart = Date.now();
  await start();
  const startMs = Date.now() - tStart;
  const id = ++seq;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('El lector tardó demasiado.'));
      stop(); // un proceso colgado no se deja vivo
    }, options.timeoutMs || READ_TIMEOUT_MS);
    pending.set(id, { resolve, reject, timer, onPartial: options.onPartial, startMs });
    try {
      child.postMessage({
        type: 'read', id, sentAt: Date.now(), modelDir: dir, partial: typeof options.onPartial === 'function',
        image: { data: image.data, width: image.width, height: image.height, format: image.format || 'bgra' },
        options: { region: options.region, minConf: options.minConf },
      });
    } catch (err) {
      clearTimeout(timer);
      pending.delete(id);
      reject(err);
    }
  });
}

/**
 * Al pulsar el atajo: abre el proceso y los modelos mientras la isla se aparta y se captura la pantalla,
 * así el lector ya está listo cuando llega la imagen. Si algo falla aquí, la lectura lo intenta igual.
 */
function warm() {
  const dir = modelDir();
  if (!dir || process.env.MICHI_OCR_ENGINE === 'windows') return false;
  start().then(() => { try { child?.postMessage({ type: 'warm', modelDir: dir }); } catch {} }, () => {});
  return true;
}

function stop() {
  const proc = child;
  child = null; ready = null;
  if (proc) { try { proc.kill(); } catch {} }
  fail(new Error('Lector detenido.'));
}

module.exports = { read, warm, stop, isAvailable, modelDir, peakMB: () => lastPeakMB, running: () => Boolean(child) };
