'use strict';

// Adaptador del IPC público de NTPods. El servicio y su controlador son externos;
// Notch solo lee su estado y envía cambios de modo solicitados por el usuario.
// https://github.com/arctumn/ntpods/blob/main/windows/ipc/src/lib.rs
const net = require('node:net');
const MODES = { off: 1, cancellation: 2, transparency: 3, adaptive: 4 };

function createAirPodsBridge({ onState, onStatus = () => {}, connect = options => net.createConnection(options), timeoutMs = 4000, retryMs = 2500 }) {
  let events = null, commands = null, snapshot = null, pending = null, ready = false;
  let readerReady = false, writerReady = false, helloSent = false;
  let status = 'idle', errorCode = null;
  let watching = false, retry = null, opening = null, retryDelay = retryMs;
  function report(next, error = null) {
    if (status === next && errorCode === error) return;
    status = next;errorCode = error;onStatus({ status, errorCode });
  }
  function write(command) {
    try { commands.write(JSON.stringify(command) + '\n');return true; }
    catch (error) { disconnect(true, error?.code || 'write-failed');return false; }
  }
  function publish() { onState(snapshot && events && ready ? snapshot : null); }
  function finish(result) {
    if (!pending) return;
    clearTimeout(pending.timer);
    const resolve = pending.resolve;
    pending = null;
    resolve(result);
  }
  function disconnect(reconnect = false, error = null) {
    const oldEvents = events, oldCommands = commands;
    events = commands = null;
    ready = false;
    readerReady = writerReady = helloSent = false;
    snapshot = null;
    clearTimeout(opening);opening = null;
    oldEvents?.destroy();oldCommands?.destroy();
    finish({ ok: false, error: 'disconnected' });
    report(!watching ? 'idle' : error === 'ENOENT' || error === 'ECONNREFUSED' ? 'service-unavailable' : error === 'EACCES' || error === 'EPERM' ? 'permission-denied' : error === 'timeout' ? 'connection-timeout' : 'disconnected', error);
    publish();
    if (reconnect && watching && !retry) {
      retry = setTimeout(() => { retry = null;if (watching) start(); }, retryDelay);
      retry.unref?.();retryDelay = Math.min(30000, retryDelay * 2);
    }
  }
  function stop() {
    watching = false;clearTimeout(retry);retry = null;retryDelay = retryMs;
    disconnect();
  }
  function start() {
    if (!watching) report('connecting');
    watching = true;clearTimeout(retry);retry = null;
    if (events) {
      if (ready) write({ cmd: 'get_state' });
      return;
    }
    let buffer = '';
    const reader = events = connect({ path: '\\\\.\\pipe\\NTPods-events' });
    const writer = commands = connect({ path: '\\\\.\\pipe\\NTPods-cmds' });
    const failed = error => { if (events === reader) disconnect(true, error?.code || null); };
    reader.setEncoding('utf8');
    reader.on('error', failed);writer.on('error', failed);
    reader.on('close', failed);writer.on('close', failed);
    // Ninguna conexión de IPC debe dejar una apertura del panel esperando.
    opening = setTimeout(() => { if (events === reader && (!ready || !snapshot)) disconnect(true, 'timeout'); }, timeoutMs);
    opening.unref?.();
    // Esperar AMBOS pipes: hello puede llegar antes de que el lector esté
    // suscrito y perder la única lectura inicial del servicio.
    function hello() {
      if (events !== reader || commands !== writer || !readerReady || !writerReady || helloSent) return;
      helloSent = true;
      ready = true;
      write({ cmd: 'hello', kind: 'tray' });publish();
    }
    writer.on('connect', () => { if (commands === writer) { writerReady = true;hello(); } });
    reader.on('connect', () => { if (events === reader) { readerReady = true;hello(); } });
    reader.on('data', chunk => {
      if (events !== reader) return;
      readerReady = true;hello();
      buffer += chunk;
      if (Buffer.byteLength(buffer) > 65536) return disconnect(true);
      let end;
      while ((end = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, end);buffer = buffer.slice(end + 1);
        let event;try { event = JSON.parse(line); } catch { continue; }
        if (event?.event !== 'state' || typeof event.connected !== 'boolean') continue;
        snapshot = event;
        clearTimeout(opening);opening = null;
        retryDelay = retryMs;
        report(event.link_stale ? 'stale' : !event.connected ? 'device-disconnected' : [1,2,3,4].includes(event.anc) ? 'ready' : 'syncing');
        if (pending?.repair) {
          if (event.connected && !event.link_stale && [1,2,3,4].includes(event.anc)) finish({ ok: true });
        } else if (pending && (!event.connected || event.link_stale)) finish({ ok: false, error: 'disconnected' });
        else if (pending && event.anc === pending.mode) finish({ ok: true });
        publish();
      }
    });
  }
  async function setMode(mode) {
    const value = Object.hasOwn(MODES, mode) ? MODES[mode] : null;
    if (!value) return { ok: false, error: 'invalid-mode' };
    if (!ready || !snapshot?.connected || snapshot.link_stale || ![1,2,3,4].includes(snapshot.anc)) return { ok: false, error: 'unavailable' };
    if (mode === 'off' && snapshot.allow_off !== true) return { ok: false, error: 'unsupported-mode' };
    if (pending) return { ok: false, error: 'busy' };
    if (snapshot.anc === value) return { ok: true };
    return new Promise(resolve => {
      pending = { mode: value, resolve, timer: setTimeout(() => finish({ ok: false, error: 'timeout' }), timeoutMs) };
      write({ cmd: 'set_anc', mode: value });
    });
  }
  async function repairConnection() {
    if (!ready || !snapshot) return { ok: false, error: 'unavailable' };
    if (pending) return { ok: false, error: 'busy' };
    return new Promise(resolve => {
      pending = { repair: true, resolve, timer: setTimeout(() => finish({ ok: false, error: 'timeout' }), timeoutMs * 3) };
      write({ cmd: 'repair_connection' });
    });
  }
  return { start, stop, setMode, repairConnection, getStatus: () => ({ status, errorCode }) };
}

module.exports = { createAirPodsBridge, MODES };
