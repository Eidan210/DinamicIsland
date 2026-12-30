// =============================================================================
//  main/ocr-paddle/worker.js — Proceso aparte del lector preciso
// -----------------------------------------------------------------------------
//  Corre fuera de la app (utilityProcess de Electron) para que la memoria de
//  PaddleOCR no se quede en Michi: abre los modelos al primer uso, lee lo que
//  le mandan y se cierra solo tras unos segundos sin trabajo. La imagen llega
//  por mensaje, nunca se guarda en disco.
// =============================================================================

'use strict';

const port = process.parentPort || null;
const send = (msg) => { if (port) port.postMessage(msg); else if (process.send) process.send(msg); };
const IDLE_MS = Number(process.env.MICHI_OCR_IDLE_MS || 20_000);

let engine = null;
let opening = null;
let idleTimer = null;

/** Abre los modelos una vez (al pulsar el atajo, mientras se captura la pantalla). */
function openEngine(msg) {
  if (engine) return Promise.resolve(engine);
  if (!opening) {
    const { createEngine } = require('./engine');
    opening = createEngine({ modelDir: msg.modelDir, keysFile: msg.keysFile, threads: msg.threads })
      .then((e) => { engine = e; return e; }, (err) => { opening = null; throw err; });
  }
  return opening;
}
let busy = Promise.resolve();

function armIdle() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    send({ type: 'bye', peakMB: peakMB() });
    setTimeout(() => process.exit(0), 50);
  }, IDLE_MS);
}

function peakMB() {
  return Math.round(process.resourceUsage().maxRSS / 1024);
}

async function handle(msg) {
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'quit') { process.exit(0); return; }
  if (msg.type === 'warm') { clearTimeout(idleTimer); try { await openEngine(msg); } catch {} armIdle(); return; }
  if (msg.type !== 'read') return;
  clearTimeout(idleTimer);
  try {
    const t0 = Date.now();
    await openEngine(msg);
    const engineMs = Date.now() - t0;
    const data = msg.image.data instanceof Uint8Array ? msg.image.data : new Uint8Array(msg.image.data);
    const onPartial = msg.partial ? (lines, info) => send({ type: 'partial', id: msg.id, lines, done: info?.done }) : null;
    const result = await engine.read({ data, width: msg.image.width, height: msg.image.height, format: msg.image.format }, { ...(msg.options || {}), onPartial });
    send({ type: 'result', id: msg.id, lines: result.lines, ms: result.ms, timing: { ...result.timing, engine: engineMs, waited: t0 - (msg.sentAt || t0) }, peakMB: peakMB(), rssMB: Math.round(process.memoryUsage().rss / 1e6) });
  } catch (err) {
    send({ type: 'error', id: msg.id, message: String(err && err.message || err) });
  } finally {
    armIdle();
  }
}

const onMessage = (e) => { const msg = e && e.data !== undefined ? e.data : e; busy = busy.then(() => handle(msg)); };
if (port) port.on('message', onMessage);
else process.on('message', onMessage);
send({ type: 'ready' });
armIdle();
