'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const { validateAction, mapPoint } = require('../main/computer-protocol');

function setup({ isExpanded = false, aiQuickOpen = false, protectedWindow = false, aiCursor = false, steps = null } = {}) {
  const handlers = {}, events = [], native = [], surface = [], light = [];
  let captures = 0, deferNative = false, awaitCapture = false;
  const suspendedCaptures = [];
  const windowState = { isExpanded, aiQuickOpen };
  windowState.win = {
    isDestroyed: () => false,
    isVisible: () => true,
    isContentProtected: () => protectedWindow,
    setContentProtection: value => { protectedWindow = value; surface.push(['exclusion', value]); },
  };
  const window = {
    setExpanded: (expanded, options) => {
      windowState.isExpanded = expanded;
      surface.push(['expanded', expanded, options.restoreFocus, events.at(-1)?.data.action]);
    },
    setMouseInteractive: value => surface.push(['mouse', value]),
  };
  const display = { id: 7, bounds: { x: -1280, y: 0, width: 1280, height: 720 }, scaleFactor: 1.5 };
  const mock = {
    helper: { getHelperStatus: () => 'ok', supportsAiCursor: () => aiCursor, onHelperStatus: fn => { handlers.helper = fn; }, onHelperMessage: (name, fn) => { handlers[name] = fn; }, sendToHelper: line => {
      const data = JSON.parse(line.slice(9));native.push(data);
      if (!['cancel', 'begin', 'hold'].includes(data.action) && !deferNative) queueMicrotask(() => handlers.computer({ id: data.id, ok: true }));
    } },
    electron: {
      powerMonitor: { on: (name, fn) => { handlers[name] = fn; } },
      screen: { getAllDisplays: () => [display], getPrimaryDisplay: () => display, getCursorScreenPoint: () => ({ x: 12, y: 34 }), dipToScreenPoint: p => ({ x: p.x * 1.5, y: p.y * 1.5 }) },
      desktopCapturer: { getSources: async () => {
        captures++;
        if (awaitCapture) await new Promise(resolve => suspendedCaptures.push(resolve));
        return [{ display_id: '7', thumbnail: { isEmpty: () => false, getSize: () => ({ width: 640, height: 360 }), toJPEG: () => Buffer.from('fixture-image') } }];
      } },
    },
  };
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../main/computer-control.js'), 'utf8'), {
    module, Buffer, console, Date, setTimeout: (...args) => globalThis.setTimeout(...args), clearTimeout: id => globalThis.clearTimeout(id), setInterval, clearInterval, process: { platform: 'win32' },
    require: id => id === 'electron' ? mock.electron : id === './helper' ? mock.helper : id === './bridge' ? { sendToRenderer: (name, data) => events.push({ name, data }) }
      : id === './plus/agent-steps' && steps ? steps
      : id === './computer-overlay' ? { show: (display, options) => light.push(['show', display.id, options.provider]), set: value => light.push(['set', { ...value }]), click: point => light.push(['click', { ...point }]), hide: () => light.push(['hide']), getWindow: () => null }
      : id === './window' ? window : id === './state' ? { state: windowState }
        : id === './ai-quick' ? { closeAiQuick: options => {
          windowState.aiQuickOpen = false;
          surface.push(['quick', options.restoreFocus, events.at(-1)?.data.action]);
        } } : id === './computer-protocol' ? require('../main/computer-protocol') : require(id),
  });
  const api = module.exports;
  async function rpc(session, method, params = {}, authorization = `Bearer ${session.token}`) {
    const response = await fetch(session.url, { method: 'POST', headers: { Authorization: authorization, 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
    return { status: response.status, data: response.status === 200 ? await response.json() : null };
  }
  const call = (session, args) => rpc(session, 'tools/call', { name: 'computer', arguments: args });
  return { api, rpc, call, handlers, events, native, display, surface, light, captures: () => captures, windowState,
    deferNative: () => { deferNative = true; }, deferCapture: () => { awaitCapture = true; }, releaseCapture: () => suspendedCaptures.shift()() };
}

test('validación estricta de acciones, teclas y coordenadas', () => {
  assert.throws(() => validateAction({ action: 'status', constructor: 'unexpected' }));
  for (const value of [{ action: 'shell', command: 'whoami' }, { action: 'click', snapshot: 'a', x: -1, y: 2 }, { action: 'key', keys: ['POWERSHELL'] }, { action: 'type', text: 'a'.repeat(4001) }, { action: 'scroll', snapshot: 'a', x: 1, y: 2, direction: 'down', amount: 99 }, { action: 'wait', ms: Infinity }]) assert.throws(() => validateAction(value));
  assert.equal(validateAction({ action: 'type', text: '¡Mañana, café! 🦀' }).text, '¡Mañana, café! 🦀');
  assert.deepEqual(validateAction({ action: 'key', keys: ['CTRL', 'L'] }).keys, ['CTRL', 'L']);
});

test('reserva el control durante el arranque y rechaza otra sesión simultánea', async t => {
  const env = setup();
  const starting = env.api.createComputerSession({ provider: 'claude' });
  await assert.rejects(() => env.api.createComputerSession({ provider: 'gemini' }), /Ya hay/);
  const session = await starting;
  t.after(() => session.close());
  assert.equal((await env.call(session, { action: 'status' })).data.result.isError, undefined);
});

test('cancelar durante el arranque revoca la sesión y permite una tarea nueva', async t => {
  const env = setup();
  let stopped = 0;
  const starting = env.api.createComputerSession({ provider: 'claude', onStop: () => stopped++ });
  env.api.stopComputer();
  await assert.rejects(() => starting, /Control detenido/);
  assert.equal(stopped, 1);
  assert.equal(env.captures(), 0);
  assert.deepEqual(env.native.map(action => action.action), ['cancel']);
  const next = await env.api.createComputerSession({ provider: 'gemini' });
  t.after(() => next.close());
  assert.equal((await env.call(next, { action: 'status' })).status, 200);
  assert.equal(next.closed, false);
});

test('cancelar una acción pendiente descarta su respuesta tardía sin afectar la tarea siguiente', async t => {
  const env = setup();
  let stopped = 0;
  const session = await env.api.createComputerSession({ provider: 'claude', onStop: () => stopped++ });
  t.after(() => session.close());
  env.deferNative();
  const request = env.call(session, { action: 'status' });
  const cancelled = assert.rejects(() => request);
  while (!env.native.length) await new Promise(resolve => setTimeout(resolve, 5));
  const oldRequest = env.native[0];
  env.api.stopComputer();
  await cancelled;
  const next = await env.api.createComputerSession({ provider: 'gemini' });
  t.after(() => next.close());
  env.handlers.computer({ id: oldRequest.id, ok: false, interrupted: true });
  assert.equal(next.closed, false);
  assert.equal(stopped, 1);
});

test('la conversión de píxeles respeta escala, monitores negativos y capturas caducadas', () => {
  const display = { id: 1, bounds: { x: -1920, y: -100, width: 1920, height: 1080 }, scaleFactor: 1.5 };
  const snapshot = { at: Date.now(), display: '1', bounds: { ...display.bounds }, scaleFactor: 1.5, width: 1280, height: 720 };
  assert.deepEqual(mapPoint(snapshot, 640, 360, display, p => ({ x: p.x * 1.5, y: p.y * 1.5 })), { x: -1440, y: 660 });
  assert.throws(() => mapPoint(snapshot, 1280, 1, display, p => p));
  assert.throws(() => mapPoint({ ...snapshot, at: Date.now() - 61000 }, 1, 1, display, p => p));
  assert.throws(() => mapPoint(snapshot, 1, 1, { ...display, scaleFactor: 2 }, p => p));
});

test('MCP exige autorización, y consultar capacidad no captura ni opera el escritorio', async t => {
  const env = setup();const session = await env.api.createComputerSession({ provider: 'gemini' });t.after(() => session.close());
  assert.equal((await env.rpc(session, 'tools/list', {}, 'Bearer incorrect')).status, 403);
  const initialize = await env.rpc(session, 'initialize');assert.equal(initialize.data.result.serverInfo.name, 'notch-computer');
  assert.equal((await env.rpc(session, 'tools/list')).data.result.tools[0].name, 'computer');
  const status = await env.call(session, { action: 'status' });assert.equal(JSON.parse(status.data.result.content[0].text).ready, true);
  assert.equal(env.captures(), 0);assert.deepEqual(env.native.map(a => a.action), ['status']);
  const response = await fetch(session.url, { method: 'POST', headers: { Authorization: `Bearer ${session.token}`, Origin: 'https://untrusted.example' }, body: '{}' });assert.equal(response.status, 403);
  await assert.rejects(() => env.api.createComputerSession({ provider: 'claude' }), /Ya hay/);
});

test('mantiene Chat durante la espera y la captura, y lo contrae al primer clic válido', async t => {
  const env = setup({ isExpanded: true });
  const session = await env.api.createComputerSession({ provider: 'claude' });
  t.after(() => session.close());
  await env.call(session, { action: 'wait', ms: 100 });
  assert.deepEqual(env.surface, []);
  const shot = await env.call(session, { action: 'screenshot' });const meta = JSON.parse(shot.data.result.content[0].text);
  assert.equal(env.captures(), 1);assert.equal(shot.data.result.content[1].type, 'image');
  assert.deepEqual(env.surface, [['exclusion', true], ['exclusion', false]]);
  assert.equal(env.windowState.isExpanded, true);
  assert.equal(env.events.at(-1).data.detail, 'Viendo tu pantalla');
  const bad = await env.call(session, { action: 'click', snapshot: 'old', x: 320, y: 180 });assert.equal(bad.data.result.isError, true);assert.equal(env.native.length, 0);
  assert.equal(env.windowState.isExpanded, true);
  const moved = await env.call(session, { action: 'click', snapshot: meta.snapshot, x: 320, y: 180 });assert.equal(moved.data.result.isError, undefined);
  assert.equal(env.native[0].x, -960);assert.equal(env.native[0].y, 540);
  assert.deepEqual(env.surface.slice(-2), [['expanded', false, false, 'click'], ['mouse', false]]);
  await env.call(session, { action: 'type', text: 'Café 🦀' });assert.equal(env.native[1].text, 'Café 🦀');
  assert.equal(env.events.at(-1).data.detail, 'Escribiendo');
  session.close();assert.equal(env.events.at(-1).data.active, false);
  assert.equal(env.native.at(-1).action, 'cancel');
});

test('IA Rápida deja su sitio a la tarjeta en cuanto la IA mira la pantalla, y respeta una exclusión previa', async t => {
  const env = setup({ aiQuickOpen: true, protectedWindow: true });
  const session = await env.api.createComputerSession({ provider: 'gemini' });
  t.after(() => session.close());
  await env.call(session, { action: 'screenshot' });
  assert.equal(env.windowState.aiQuickOpen, false);
  assert.deepEqual(env.surface, [['quick', false, undefined], ['mouse', false]]);
  await env.call(session, { action: 'key', keys: ['ENTER'] });
  assert.equal(env.surface.length, 2);
});

test('una captura cancelada no devuelve la isla a la captura de una sesión nueva', async t => {
  const env = setup({ isExpanded: true });
  const first = await env.api.createComputerSession({ provider: 'claude' });
  env.deferCapture();
  const abandoned = assert.rejects(() => env.call(first, { action: 'screenshot' }));
  while (env.captures() < 1) await new Promise(resolve => setTimeout(resolve, 5));
  env.api.stopComputer();
  await abandoned;

  const second = await env.api.createComputerSession({ provider: 'gemini' });
  t.after(() => second.close());
  const current = env.call(second, { action: 'screenshot' });
  while (env.captures() < 2) await new Promise(resolve => setTimeout(resolve, 5));
  env.releaseCapture();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(env.surface, [['exclusion', true]]);
  env.releaseCapture();
  assert.equal((await current).data.result.isError, undefined);
  assert.deepEqual(env.surface, [['exclusion', true], ['exclusion', false]]);
});

test('acciones simultáneas no compiten y cancelar revoca el control', async t => {
  const env = setup();let stopped = 0;
  const session = await env.api.createComputerSession({ provider: 'gemini', onStop: () => stopped++ });t.after(() => session.close());
  env.deferCapture();const first = env.call(session, { action: 'screenshot' });
  while (!env.captures()) await new Promise(resolve => setTimeout(resolve, 5));
  const second = await env.call(session, { action: 'type', text: 'No debe escribirse' });assert.equal(second.data.result.isError, true);assert.equal(env.native.length, 0);
  env.releaseCapture();await first;
  env.handlers['lock-screen']();assert.equal(session.closed, true);assert.equal(stopped, 1);assert.equal(env.native.at(-1).action, 'cancel');
  await assert.rejects(() => env.call(session, { action: 'screenshot' }));
});

// ---------------------------------------------------------------------------
//  Lo que se ve: la luz, de quién es el mouse, cuándo no responde y cómo cierra
// ---------------------------------------------------------------------------

const last = (env) => env.events.at(-1).data;
const shoot = async (env, session) => JSON.parse((await env.call(session, { action: 'screenshot' })).data.result.content[0].text).snapshot;

test('la luz se enciende con el primer paso, y la isla cuenta primero que va y luego que hace clic', async t => {
  const env = setup({ aiCursor: true });
  const session = await env.api.createComputerSession({ provider: 'claude' });
  t.after(() => session.close());
  assert.deepEqual(env.light, [], 'preguntar algo sin tocar el PC no enciende nada');
  const snapshot = await shoot(env, session);
  assert.deepEqual(env.light[0], ['show', 7, 'claude']);
  assert.deepEqual(env.light.filter(([what]) => what === 'set').at(-1), ['set', { own: true, amber: false }]);
  assert.deepEqual(env.native.map(({ action, scale }) => [action, scale]), [['begin', 1.5]]);
  env.deferNative();
  const click = env.call(session, { action: 'click', snapshot, x: 1, y: 1, reason: 'Clic en Notas' });
  while (env.native.length < 2) await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(last(env).detail, 'Moviendo el mouse');
  env.handlers.computer({ session: session.id, event: 'click', x: 1, y: 1 });
  assert.equal(last(env).detail, 'Haciendo clic en Notas');
  assert.deepEqual(env.light.at(-2)[0] === 'click' ? env.light.at(-2) : env.light.at(-1), ['click', { x: 12, y: 34 }]);
  env.handlers.computer({ id: env.native[1].id, ok: true });
  assert.equal((await click).data.result.isError, undefined);
  session.close();
  assert.equal(env.light.at(-1)[0], 'hide');
  assert.equal(last(env).phase, '', 'terminó por su cuenta: no hay tarjeta de cierre');
});

test('si coges el mouse, la tarea no se corta: espera, y al soltarlo tiene que volver a mirar', async t => {
  const env = setup({ aiCursor: true });
  let stopped = 0;
  const session = await env.api.createComputerSession({ provider: 'claude', onStop: () => stopped++ });
  t.after(() => session.close());
  const snapshot = await shoot(env, session);
  env.deferNative();
  const click = env.call(session, { action: 'click', snapshot, x: 1, y: 1 });
  while (env.native.length < 2) await new Promise(resolve => setTimeout(resolve, 5));
  env.handlers.computer({ session: session.id, event: 'user' });
  env.handlers.computer({ id: env.native[1].id, ok: false, user: true });
  assert.match((await click).data.result.content[0].text, /otra captura/);
  assert.equal(stopped, 0);
  assert.deepEqual([last(env).phase, last(env).held, last(env).detail], ['live', true, 'Tienes el mouse: Claude espera']);
  assert.deepEqual(env.light.at(-1), ['set', { own: false, amber: false }]);
  let answered = false;
  const blind = env.call(session, { action: 'type', text: 'hola' }).then(value => { answered = true; return value; });
  await new Promise(resolve => setTimeout(resolve, 60));
  assert.equal(answered, false, 'mientras lo tienes, el paso espera');
  env.handlers.computer({ session: session.id, event: 'back' });
  assert.match((await blind).data.result.content[0].text, /otra captura/);
  assert.equal(env.native.length, 2, 'no escribió nada sin volver a mirar');
  assert.deepEqual(env.light.at(-1), ['set', { own: true, amber: false }]);
  await shoot(env, session);
  const typed = env.call(session, { action: 'type', text: 'hola' });
  while (env.native.length < 3) await new Promise(resolve => setTimeout(resolve, 5));
  env.handlers.computer({ id: env.native[2].id, ok: true });
  assert.equal((await typed).data.result.isError, undefined);
});

test('30 s sin señales: el mouse vuelve a ser tuyo y pregunta; «Esperar» o cualquier señal lo quita', async t => {
  t.mock.timers.enable({ apis: ['Date'] });
  const env = setup({ aiCursor: true });
  const session = await env.api.createComputerSession({ provider: 'claude' });
  t.after(() => session.close());
  await shoot(env, session);
  const stuck = async () => { t.mock.timers.setTime(Date.now() + 31_000); for (let i = 0; i < 60 && last(env).phase !== 'stuck'; i++) await new Promise(resolve => setTimeout(resolve, 25)); };
  await stuck();
  assert.equal(last(env).phase, 'stuck');
  assert.deepEqual(env.light.at(-1), ['set', { own: false, amber: true }]);
  assert.deepEqual([env.native.at(-1).action, env.native.at(-1).on], ['hold', true]);
  env.api.press('wait');
  assert.equal(last(env).phase, 'live');
  assert.deepEqual([env.native.at(-1).action, env.native.at(-1).on], ['hold', false]);
  await stuck();
  session.beat();
  assert.equal(last(env).phase, 'live');
});

test('Terminar: «cerrando», y «cerrado» solo cuando se comprobó; si no se pudo, «Reintentar»', async t => {
  const tick = async (ms) => { t.mock.timers.tick(ms); for (let i = 0; i < 5; i++) await new Promise(resolve => setImmediate(resolve)); };
  const env = setup({ aiCursor: true });
  let session, tries = 0;
  const attempt = async () => ({ ok: ++tries > 1, again: attempt });
  session = await env.api.createComputerSession({ provider: 'claude', onStop: reason => session.close(reason, attempt()) });
  await shoot(env, session);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  env.api.press('stop');
  assert.deepEqual([last(env).active, last(env).phase, last(env).endedReason], [false, 'closing', 'Detenido por ti']);
  await tick(0); await tick(500);
  assert.equal(last(env).phase, 'closing');
  await tick(210);
  assert.equal(last(env).phase, 'failed', 'no dice que cerró si Windows no lo confirmó');
  env.api.press('retry');
  assert.equal(last(env).phase, 'closing');
  await tick(0); await tick(705);
  assert.equal(last(env).phase, 'closed');
  await tick(2800);
  assert.equal(last(env).phase, '');
  assert.equal(tries, 2);
});

test('mover el mouse para pulsar «Permitir» no obliga a mirar otra vez: el paso espera a que lo sueltes y sigue', async t => {
  let allow;
  const steps = { waits: args => args.action === 'type', gate: args => (args.action === 'type' ? new Promise(resolve => { allow = () => resolve('allow'); }) : Promise.resolve('allow')), end() {} };
  const env = setup({ aiCursor: true, steps });
  const session = await env.api.createComputerSession({ provider: 'claude' });
  t.after(() => session.close());
  await shoot(env, session);
  const typed = env.call(session, { action: 'type', text: 'hola' });
  while (!allow) await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(last(env).detail, 'Espera tu permiso');
  env.handlers.computer({ session: session.id, event: 'user' });
  allow();
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(last(env).held, true);
  assert.equal(env.native.some(({ action }) => action === 'type'), false, 'no escribe con tu mano aún en el mouse');
  env.handlers.computer({ session: session.id, event: 'back' });
  assert.equal((await typed).data.result.isError, undefined);
  assert.equal(env.native.at(-1).text, 'hola');
});
