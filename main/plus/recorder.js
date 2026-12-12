// =============================================================================
//  main/plus/recorder.js — Grabador de pantalla (Premium)
// -----------------------------------------------------------------------------
//  La isla graba con MediaRecorder (pantalla principal y, si quieres, el sonido
//  del equipo) y manda los trozos aquí; este archivo los escribe en
//  Vídeos › Michi. Nada sale del PC.
//
//  Seguridad: la captura solo se permite a la isla y solo durante unos segundos
//  después de pulsar «Grabar» (setCaptureGate en bridge.js); el selector de
//  pantalla elige siempre la principal, sin preguntar a ninguna página.
// =============================================================================

'use strict';

const core = require('./recorder-core');

let deps = null;
function defaultDeps() {
  const fs = require('node:fs');
  const path = require('node:path');
  const electron = require('electron');
  return {
    now: () => Date.now(),
    premium: () => { try { return require('../edition').isPremiumEdition(); } catch { return false; } },
    folder: () => path.join(electron.app.getPath('videos'), 'Michi'),
    join: path.join,
    basename: path.basename,
    fs,
    sources: () => electron.desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } }),
    primaryId: () => String(electron.screen.getPrimaryDisplay().id),
    showItem: (file) => electron.shell.showItemInFolder(file),
    contentsOf: (frame) => electron.webContents.fromFrame(frame),
    isIsland: (contents) => require('../bridge').isIslandContents(contents),
    addNotice: require('../notices').addNotice,
    send: (channel, value) => { try { require('../bridge').sendToRenderer(channel, value); } catch { } },
  };
}
function d() {
  if (!deps) deps = defaultDeps();
  return deps;
}

let armedUntil = 0;
let wantAudio = true;
let current = null; // { id, file, part, fd, bytes, startedAt }
let lastFile = '';
let nextId = 1;

function armed() {
  return d().now() < armedUntil;
}

function describe() {
  return {
    premium: d().premium(),
    recording: Boolean(current),
    startedAt: current?.startedAt || 0,
    lastFile: lastFile ? d().basename(lastFile) : '',
  };
}

function publish() {
  d().send('plus:recorder', describe());
}

/** La isla pide empezar: abre la puerta de captura y prepara el archivo. */
function start(options = {}) {
  if (!d().premium()) return { ok: false, error: 'El grabador es parte de Michi Premium.' };
  if (current) return { ok: false, error: 'Ya estás grabando.' };
  try {
    const folder = d().folder();
    d().fs.mkdirSync(folder, { recursive: true });
    const file = d().join(folder, core.fileName(new Date(d().now())));
    const part = `${file}.part`;
    const fd = d().fs.openSync(part, 'w');
    current = { id: nextId++, file, part, fd, bytes: 0, startedAt: d().now() };
  } catch (err) {
    return { ok: false, error: `No se pudo crear el archivo: ${err.message}` };
  }
  wantAudio = options.audio !== false;
  armedUntil = d().now() + core.ARM_MS;
  publish();
  return { ok: true, id: current.id };
}

/** El selector de pantalla de Electron: solo con la puerta abierta. */
async function chooseSource(request, callback) {
  try {
    const frame = request?.frame;
    const contents = frame ? d().contentsOf(frame) : null;
    if (!armed() || !current || !contents || frame !== contents.mainFrame || !d().isIsland(contents)) {
      callback({});
      return;
    }
    armedUntil = 0;
    const sources = await d().sources();
    const source = sources.find((s) => s.display_id === d().primaryId()) || sources[0];
    if (!source) { callback({}); return; }
    callback(wantAudio ? { video: source, audio: 'loopback' } : { video: source });
  } catch {
    callback({});
  }
}

function chunk(id, data) {
  if (!current || id !== current.id) return false;
  const buffer = Buffer.isBuffer(data) ? data : data instanceof ArrayBuffer ? Buffer.from(data) : ArrayBuffer.isView(data) ? Buffer.from(data.buffer, data.byteOffset, data.byteLength) : null;
  if (!buffer || !buffer.length) return false;
  if (current.bytes + buffer.length > core.MAX_BYTES) {
    d().send('plus:recorder-limit', current.id);
    return false;
  }
  d().fs.writeSync(current.fd, buffer);
  current.bytes += buffer.length;
  return true;
}

function finish(id, { cancelled = false } = {}) {
  if (!current || id !== current.id) return { ok: false };
  const done = current;
  current = null;
  armedUntil = 0;
  try { d().fs.closeSync(done.fd); } catch { }
  if (cancelled || !done.bytes) {
    try { d().fs.rmSync(done.part, { force: true }); } catch { }
    publish();
    return { ok: true, saved: false };
  }
  try {
    d().fs.renameSync(done.part, done.file);
    lastFile = done.file;
  } catch {
    lastFile = done.part;
  }
  const { title, text } = core.savedMessage(d().basename(lastFile), d().now() - done.startedAt, done.bytes);
  d().addNotice({ key: 'recorder:saved', kind: 'recorder', variant: 'notch-drop', tone: 'success', title, text, alert: true });
  publish();
  return { ok: true, saved: true, name: d().basename(lastFile) };
}

function showLast() {
  if (!lastFile) return false;
  d().showItem(lastFile);
  return true;
}

/** Al cerrar Michi a mitad de una grabación, lo grabado se guarda igual. */
function shutdown() {
  if (current) finish(current.id);
}

function configureForTests(next) {
  deps = next;
  armedUntil = 0;
  current = null;
  lastFile = '';
  nextId = 1;
}

module.exports = { start, chooseSource, chunk, finish, showLast, describe, armed, shutdown, configureForTests };
