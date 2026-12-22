'use strict';

// Actividades en vivo dibujadas en la isla: descargas, copias y comandos (idea 1).
// La lógica del proceso principal, lo que pide al ayudante de Windows, el script de
// «michi-actividad», y lo que dibuja la isla con cada dato y con cada botón.

const { describe, it, before, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const core = require('../main/plus/live-core');
const live = require('../main/plus/live');
const tasks = require('../main/plus/live-tasks');
const actionsCore = require('../main/notice-actions-core');
const M = require('../renderer/vendor/michi-isla.js');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const MB = 1024 * 1024;

/** Un módulo de la página sin sus imports: lo que necesita llega en `given`. */
function pageModule(file, given, out) {
  const source = read(file).replace(/^import [^;]*;\n/gm, '').replace(/^export (?=async function|function|const)/gm, '');
  return new Function(...Object.keys(given), `${source}\nreturn { ${out.join(', ')} };`)(...Object.values(given));
}

describe('actividades: lo que se sabe de una descarga', () => {
  it('Firefox mete letras al azar en el nombre; un nombre normal no se toca', () => {
    assert.equal(core.finalName('informe.wqkIFa4X.pdf.part'), 'informe.pdf');
    assert.equal(core.finalName('informe.pdf.part'), 'informe.pdf');
    assert.equal(core.finalName('mi.proyecto.zip.crdownload'), 'mi.proyecto.zip');
  });

  it('un archivo a medias que no crece deja de contar: está en pausa o se quedó de otro día', () => {
    assert.equal(core.isDownloading({ startedAt: 0 }, 1000), true);
    assert.equal(core.isDownloading({ startedAt: 0 }, 6000), false);
    assert.equal(core.isDownloading({ startedAt: 0, movedAt: 60_000 }, 70_000), true);
    assert.equal(core.isDownloading({ startedAt: 0, movedAt: 60_000 }, 81_000), false);
  });

  it('un programa que Chrome baja sin nombre es el archivo nuevo que pesa lo que llevaba', () => {
    const fresh = [{ name: 'otro.txt', size: 200 }, { name: 'enorme.iso', size: 900 * MB }, { name: 'instalador.exe', size: 50 * MB }];
    assert.equal(core.finishedFile(48 * MB, fresh).name, 'instalador.exe');
    assert.equal(core.finishedFile(48 * MB, [{ name: 'otro.txt', size: 200 }]), null);
  });

  it('no enseña lo que nunca ha crecido desde que se mira', () => {
    const view = core.downloadView({ id: 'x', title: 'a.zip', state: 'running', size: MB, speed: 0, startedAt: 0 });
    assert.equal(view.hidden, true);
    assert.equal(core.downloadView({ id: 'x', title: 'a.zip', state: 'running', size: MB, speed: 0, startedAt: 0, movedAt: 5 }).hidden, undefined);
  });
});

describe('actividades: copias y comandos', () => {
  it('reconoce una copia por el programa o por el nombre que le pusiste', () => {
    assert.equal(core.isCopy('robocopy C:\\a D:\\b /E'), true);
    assert.equal(core.isCopy('"C:\\Windows\\System32\\Robocopy.exe" C:\\a D:\\b'), true);
    assert.equal(core.isCopy('node copia.js', 'Copiar fotos'), true);
    assert.equal(core.isCopy('npm run build', 'Compilar'), false);
    assert.equal(core.isCopy('npm run copilot', 'Copiloto'), false);
  });

  it('una copia sin nombre se llama como su carpeta', () => {
    assert.equal(core.copyTitle('robocopy "C:\\Mis fotos" D:\\b'), 'Copiar Mis fotos');
    assert.equal(core.copyTitle('robocopy C:\\ D:\\'), 'Copiar archivos');
    assert.equal(core.cleanReport({ id: 'a', title: 'robocopy "C:\\Mis fotos" D:\\b', command: 'robocopy "C:\\Mis fotos" D:\\b' }).title, 'Copiar Mis fotos');
  });

  it('el avance de una copia sale del tamaño y no del porcentaje de cada archivo', () => {
    const view = core.cleanReport({ id: 'a', title: 'Copiar', command: 'robocopy C:\\a D:\\b', files: 12, filesTotal: 34, bytes: 10, bytesTotal: 40, line: '100%' });
    assert.equal(view.progress, 0.25);
    assert.equal(view.amount, '12 de 34 archivos');
    assert.equal(view.copy, true);
    assert.equal(core.copyProgress({ files: 1, filesTotal: 4 }), 0.25);
    assert.equal(core.copyProgress({}), null);
    assert.equal(core.copyCount({ files: 1, filesTotal: 1 }), '1 de 1 archivo');
  });

  it('dice lo que queda cuando ya lo sabe', () => {
    let track = core.trackProgress(null, 0.1, 0);
    assert.equal(core.remainingMs(track, 1000), null); // muy pronto
    track = core.trackProgress(track, 0.3, 10_000);
    assert.equal(Math.round(core.remainingMs(track, 10_000)), 35_000);
    assert.equal(core.trackProgress(track, 0.05, 20_000).from, 0.05); // otra etapa: se mide de nuevo
    assert.equal(core.remainingText(35_000), 'quedan 35 s');
    assert.equal(core.remainingText(60_000), 'queda 1 min');
    assert.equal(core.remainingText(65 * 60_000), 'queda 1 h 5 min');
    assert.equal(core.remainingText(3000), 'casi listo');
    assert.equal(core.remainingText(null), '');
  });
});

// ---------------------------------------------------------------------------
//  live.js con una carpeta de mentira
// ---------------------------------------------------------------------------

function world() {
  const w = { now: 0, files: new Map(), sent: [], notices: [], timers: [], ticks: [], actions: [], stopped: [], alive: true, info: null, canStop: true };
  live.configureForTests({
    now: () => w.now, settings: () => ({}), premium: () => true,
    downloadsDir: () => '/dl', watch: (dir, listener) => { w.change = listener; return { on() {}, close() {} }; },
    list: () => [...w.files.keys()], size: (file) => w.files.get(file.slice(4)) ?? null, exists: (file) => w.files.has(file.slice(4)), join: (a, b) => `${a}/${b}`,
    sendToRenderer: (_channel, value) => w.sent.push(value), addNotice: (notice) => w.notices.push(notice),
    registerAction: (action) => { w.actions.push(action); return { type: action.type, label: action.label, token: `t${w.actions.length}` }; },
    taskInfo: () => Promise.resolve(w.info), stopTask: async (source) => { w.stopped.push(source); return w.canStop; }, alive: () => w.alive,
    setInterval: (fn, ms) => { const t = { fn, ms, unref() {} }; w.ticks.push(t); return t; },
    clearInterval: (t) => { w.ticks = w.ticks.filter((x) => x !== t); },
    setTimeout: (fn, ms) => { const t = { fn, ms, unref() {} }; w.timers.push(t); return t; },
  });
  w.look = (at) => { w.now = at; live._internal.scanDownloads(); };
  w.running = () => live.list().filter((item) => item.state === 'running' && !item.hidden).map((item) => item.title);
  return w;
}

describe('actividades: la carpeta de Descargas', () => {
  let w;
  beforeEach(() => { w = world(); });
  afterEach(() => { live.configureForTests(null); });

  it('la sobra de una descarga de otro día no sale en la isla hasta que vuelve a crecer', () => {
    w.files.set('viejo.zip.crdownload', MB);
    live.startLive();
    assert.deepEqual(w.running(), []);
    w.files.set('viejo.zip.crdownload', 2 * MB);
    w.look(1000);
    assert.deepEqual(w.running(), ['viejo.zip']);
  });

  it('una descarga en pausa se quita y vuelve sola al seguir', () => {
    live.startLive();
    w.files.set('a.zip.crdownload', MB);
    w.look(1000);
    w.files.set('a.zip.crdownload', 3 * MB);
    w.look(2000);
    assert.deepEqual(w.running(), ['a.zip']);
    assert.equal(w.ticks.length, 1);
    w.look(23_000);
    assert.deepEqual(w.running(), []);
    assert.equal(w.ticks.length, 0, 'en pausa no se mira la carpeta cada segundo');
    w.files.set('a.zip.crdownload', 4 * MB);
    w.look(60_000);
    assert.deepEqual(w.running(), ['a.zip']);
  });

  it('un programa de Chrome termina con su nombre de verdad, con «Abrir» y «Mostrar»', () => {
    w.files.set('de-antes.exe', 90 * MB);
    live.startLive();
    w.files.set('Unconfirmed 81234.crdownload', MB);
    w.look(1000);
    w.files.set('Unconfirmed 81234.crdownload', 40 * MB);
    w.look(2000);
    w.files.delete('Unconfirmed 81234.crdownload');
    w.files.set('instalador.exe', 41 * MB);
    w.look(3000);
    assert.equal(w.notices[0].title, 'Descarga lista');
    assert.match(w.notices[0].text, /^instalador\.exe · 41 MB$/);
    assert.deepEqual(w.actions.map((a) => [a.type, a.file]), [['open-file', '/dl/instalador.exe'], ['show-file', '/dl/instalador.exe']]);
  });

  it('cancelar en Firefox no anuncia una descarga lista', () => {
    live.startLive();
    w.files.set('cancion.wqkIFa4X.mp3.part', MB);
    w.files.set('cancion.mp3', 0);
    w.look(1000);
    w.files.set('cancion.wqkIFa4X.mp3.part', 5 * MB);
    w.look(2000);
    assert.deepEqual(w.running(), ['cancion.mp3']);
    w.files.delete('cancion.wqkIFa4X.mp3.part');
    w.look(3000);
    assert.equal(w.notices.length, 0);
    assert.deepEqual(live.list(), []);
  });

  it('la ✕ la quita de la isla, pero avisa igual al terminar', async () => {
    live.startLive();
    w.files.set('peli.mkv.crdownload', MB);
    w.look(1000);
    assert.deepEqual(await live.cancel('download:peli.mkv.crdownload'), { ok: true, stopped: false });
    w.files.set('peli.mkv.crdownload', 5 * MB);
    w.look(2000);
    assert.deepEqual(w.running(), []);
    w.files.delete('peli.mkv.crdownload');
    w.files.set('peli.mkv', 6 * MB);
    w.look(3000);
    assert.equal(w.notices[0].title, 'Descarga lista');
  });

  it('mientras baja, los cambios de la carpeta no la hacen mirar más de una vez por segundo', () => {
    live.startLive();
    w.files.set('a.zip.crdownload', MB);
    w.change('rename');
    w.change('rename');
    assert.equal(w.timers.length, 1, 'varios cambios seguidos se juntan en una mirada');
    w.timers.shift().fn();
    assert.equal(w.ticks.length, 1);
    for (let i = 0; i < 50; i++) w.change('change');
    assert.equal(w.timers.length, 0);
    w.change('rename'); // un archivo que aparece o se va sí se mira ya
    assert.equal(w.timers.length, 1);
  });
});

describe('actividades: cancelar un comando y volver a su terminal', () => {
  let w;
  const start = (extra) => live.report({ id: 'c1', title: 'Compilar', state: 'running', command: 'npm run build', pid: 77, ...extra });
  beforeEach(() => { w = world(); });
  afterEach(() => { live.configureForTests(null); });

  it('la ✕ lo para de verdad y lo que alcance a mandar no lo resucita', async () => {
    w.info = { started: 123, hwnd: 9, window: 50 };
    start();
    w.now = 65_000;
    assert.deepEqual(await live.cancel('task:c1'), { ok: true, stopped: true });
    assert.equal(w.stopped[0].pid, 77);
    assert.equal(w.stopped[0].started, 123);
    assert.deepEqual(w.notices.at(-1), { key: 'live:task:c1', kind: 'live', tone: 'info', title: 'Cancelado', text: 'Compilar · 1 min 05 s' });
    assert.deepEqual(live.report({ id: 'c1', title: 'Compilar', state: 'error', code: 1 }), { ok: true });
    assert.deepEqual(live.list(), []);
    assert.equal(w.notices.length, 2);
  });

  it('si Windows no deja, vuelve a la isla y lo dice', async () => {
    w.info = { started: 123, hwnd: 0, window: 0 };
    w.canStop = false;
    start();
    assert.deepEqual(await live.cancel('task:c1'), { ok: false, stopped: false });
    assert.deepEqual(w.running(), ['Compilar']);
    assert.equal(w.notices.at(-1).title, 'No se pudo cancelar');
  });

  it('un script que no dice su proceso solo se quita de la isla', async () => {
    live.report({ id: 'c1', title: 'Compilar', state: 'running' });
    assert.deepEqual(await live.cancel('task:c1'), { ok: true, stopped: false });
    assert.equal(w.stopped.length, 0);
    assert.deepEqual(w.running(), []);
  });

  it('al fallar, «Ver» trae su terminal; los números de ventana no salen a la página', async () => {
    w.info = { started: 123, hwnd: 9, window: 50 };
    start();
    await Promise.resolve(); await Promise.resolve();
    w.now = 125_000;
    live.report({ id: 'c1', title: 'Compilar', state: 'error', code: 2, line: 'error TS2322' });
    assert.deepEqual(w.actions.at(-1), { type: 'show-window', label: 'Ver', window: { hwnd: 9, pid: 50 } });
    const view = live.list()[0];
    assert.equal(view.elapsedMs, 125_000);
    assert.equal(view.command, 'npm run build');
    assert.doesNotMatch(JSON.stringify(w.sent), /hwnd|"pid"|started"/);
  });

  it('si cierras la terminal a medias, la actividad se va sola', () => {
    start();
    assert.deepEqual(w.running(), ['Compilar']);
    w.alive = false;
    live._internal.checkAlive();
    assert.deepEqual(live.list(), []);
  });
});

describe('actividades: lo que se le pide al ayudante de Windows', () => {
  let sent, reply, timers;
  beforeEach(() => {
    sent = []; timers = [];
    tasks.configureForTests({
      helperReady: () => true, sendToHelper: (line) => sent.push(line), onHelperMessage: (type, fn) => { assert.equal(type, 'task'); reply = fn; },
      setTimeout: (fn) => { timers.push(fn); return { unref() {} }; }, clearTimeout() {},
    });
  });
  afterEach(() => tasks.configureForTests(null));

  it('pregunta, cancela y enseña la ventana por su número', async () => {
    const info = tasks.info(77);
    assert.equal(sent[0], 'task-info 77');
    reply({ type: 'task', command: 'task-info', id: 77, ok: true, started: 123, hwnd: 9, window: 50 });
    assert.deepEqual(await info, { started: 123, hwnd: 9, window: 50 });
    const stop = tasks.stop({ pid: 77, started: 123 });
    assert.equal(sent[1], 'task-stop 77 123');
    reply({ type: 'task', command: 'task-stop', id: 77, ok: true });
    assert.equal(await stop, true);
    const show = tasks.show({ hwnd: 9, pid: 50 });
    assert.equal(sent[2], 'task-show 9 50');
    reply({ type: 'task', command: 'task-show', id: 9, ok: false });
    assert.equal(await show, false);
  });

  it('sin respuesta, sin ayudante o con números raros no se queda esperando ni manda nada', async () => {
    const info = tasks.info(77);
    timers[0]();
    assert.equal(await info, null);
    assert.equal(await tasks.info('77; calc'), null);
    assert.equal(await tasks.stop({ pid: 77 }), false);
    assert.equal(sent.length, 1);
    tasks.configureForTests({ helperReady: () => false, sendToHelper: (line) => sent.push(line), onHelperMessage() {}, setTimeout, clearTimeout });
    assert.equal(await tasks.info(77), null);
    assert.equal(sent.length, 1);
  });

  it('el ayudante entiende las tres órdenes y comprueba que sea el mismo proceso', () => {
    const cs = read('helpers/WinHelper/TaskModule.cs');
    for (const order of ['task-info', 'task-stop', 'task-show']) assert.ok(cs.includes(`"${order}"`), order);
    assert.match(read('helpers/WinHelper/Program.cs'), /TaskModule\.TryRunCommand/);
    assert.match(cs, /StartedAt\(/);
  });

  it('«Ver» de un aviso solo abre la ventana que se guardó', async () => {
    const registry = actionsCore.createActionRegistry({ randomToken: () => 'abcdefgh1234' });
    const action = registry.register({ type: 'show-window', label: 'Ver', window: { hwnd: 9, pid: 50 } });
    assert.deepEqual(action, { type: 'show-window', label: 'Ver', token: 'abcdefgh1234' }); // a la página no viaja la ventana
    assert.deepEqual(actionsCore.cleanActions([action]), [action]);
    assert.equal(registry.register({ type: 'show-window', label: 'Ver', window: { hwnd: 0, pid: 50 } }), null);
    const opened = [];
    const handlers = { showWindow: async (window) => { opened.push(window); return { ok: true }; } };
    assert.deepEqual(await registry.run(action, handlers), { ok: true });
    assert.deepEqual(opened, [{ hwnd: 9, pid: 50 }]);
    assert.equal((await registry.run({ type: 'show-window', token: 'otro-token-9' }, handlers)).ok, false);
    assert.match(read('main/notice-actions.js'), /showWindow/);
  });
});

describe('actividades: el comando «michi-actividad»', () => {
  const script = read('main/ai-server.js');

  it('robocopy termina bien con los códigos 1 a 7 (antes salía «Falló» al copiar bien)', () => {
    assert.match(script, /\$copia -and \$codigo -gt 0 -and \$codigo -lt 8/);
  });

  it('la mirada previa de robocopy solo lista: ni copia ni borra', () => {
    assert.match(script, /\$orden \+ ' \/L \/BYTES \/NJH \/NFL \/NDL \/NC \/NS \/NP"'/);
    assert.match(script, /WaitForExit\(8000\)/);
  });

  it('manda su proceso y el comando, y respeta el código de salida', () => {
    assert.match(script, /command = \$orden; pid = \$PID/);
    assert.match(script, /'exit \$codigo'/);
  });
});

// ---------------------------------------------------------------------------
//  Lo que enseña la isla
// ---------------------------------------------------------------------------

const terminal = pageModule('renderer/modules/plus-terminal.js', { $: () => null, state: {}, updateShape() {}, window: {} }, ['elapsedText', 'durationText', 'lineOf', 'pickTerminal']);
const plusLive = pageModule('renderer/modules/plus-live.js', { $: () => null, state: {}, updateShape() {}, window: {}, ...terminal }, ['pickDownload', 'drawData', 'finishData', 'bubbleFill']);

describe('actividades: qué se enseña de cada cosa', () => {
  const NOW = 100_000;
  const down = (extra) => ({ id: 'd', kind: 'download', title: 'a.zip', state: 'running', amount: '42 MB', detail: '42 MB · 5,0 MB/s', startedAt: NOW - 5000, ...extra });

  it('la última descarga manda; las demás se cuentan', () => {
    assert.equal(plusLive.pickDownload([down({ startedAt: NOW - 200 })], null, NOW), null, 'lo que baja en un parpadeo no salta');
    assert.equal(plusLive.pickDownload([down({ hidden: true })], null, NOW), null);
    const two = plusLive.pickDownload([down(), down({ id: 'e', title: 'b.zip', startedAt: NOW - 2000 }), { id: 't', kind: 'task', state: 'running', startedAt: 0 }], null, NOW);
    assert.equal(two.title, 'b.zip');
    assert.equal(two.others, 1);
    assert.equal(plusLive.drawData(two, NOW).name, 'b.zip +1');
  });

  it('entre «bajando» y «Descarga lista» la isla no se cierra y se vuelve a abrir', () => {
    const before_ = plusLive.pickDownload([down()], null, NOW);
    const after = plusLive.pickDownload([down({ state: 'done' })], before_, NOW + 10);
    assert.equal(after.title, 'a.zip');
    assert.equal(plusLive.pickDownload([down({ state: 'done' })], after, NOW + 400), null);
    assert.equal(plusLive.pickDownload([], before_, NOW), null, 'si se canceló, se va ya');
  });

  it('una descarga no inventa su porcentaje', () => {
    assert.deepEqual(plusLive.drawData(down(), NOW), { kind: 'download', name: 'a.zip', frac: null, value: '42 MB', sub: '42 MB · 5,0 MB/s', canStop: true });
  });

  it('un comando sin porcentaje enseña su tiempo; con él, el porcentaje y lo que queda', () => {
    const task = { id: 't', kind: 'task', title: 'Compilar', state: 'running', startedAt: NOW - 65_000, line: 'compilando 12 de 48', progress: null };
    assert.deepEqual(plusLive.drawData(task, NOW), { kind: 'task', name: 'Compilar', frac: null, value: '1:05', sub: '1:05 · compilando 12 de 48', canStop: true });
    const known = plusLive.drawData({ ...task, progress: 0.62, left: 'queda 1 min' }, NOW);
    assert.equal(known.value, '62 %');
    assert.equal(known.sub, '62 % · queda 1 min');
    const copy = plusLive.drawData({ ...task, copy: true, progress: 0.35, amount: '12 de 34 archivos' }, NOW);
    assert.equal(copy.kind, 'copy');
    assert.equal(copy.sub, '12 de 34 archivos · compilando 12 de 48');
    assert.equal(plusLive.drawData({ ...task, state: 'error', elapsedMs: 5000 }, NOW).value, 'Falló');
    assert.equal(plusLive.drawData({ ...task, state: 'done', elapsedMs: 5000 }, NOW).end, 'ok');
  });

  it('al fallar dice qué falló, el comando y cuánto tardó', () => {
    const item = { title: 'Compilar', command: 'npm run build', elapsedMs: 125_000, line: 'error TS2322' };
    assert.deepEqual(plusLive.finishData(item, { ok: false, title: 'Falló', text: 'x' }), { ok: false, title: 'Compilar falló', sub: 'npm run build · 2 min 05 s', buttons: [] });
    assert.equal(plusLive.finishData({ ...item, title: 'npm run build' }, { ok: false }).sub, '2 min 05 s · error TS2322');
    assert.equal(plusLive.finishData(item, { ok: true, title: 'Terminó', text: 'Compilar · 9 s' }).sub, 'Compilar · 9 s');
  });

  it('la burbuja se llena con el porcentaje o hace de segundero', () => {
    assert.equal(plusLive.bubbleFill({ state: 'running', progress: 0.35 }, NOW), 0.35);
    assert.equal(plusLive.bubbleFill({ state: 'running', startedAt: NOW - 75_000 }, NOW), 0.25);
    assert.equal(plusLive.bubbleFill({ state: 'done' }, NOW), 1);
    assert.equal(plusLive.bubbleFill(null, NOW), 0);
  });
});

describe('actividades: la forma que toca y lo que hace cada botón', () => {
  let state, elements, cancelled, clicked, mod;
  beforeEach(() => {
    cancelled = []; clicked = [];
    state = { shape: 'activity', liveItems: [], alertKey: '', terminal: null, download: null };
    const button = (action, textContent) => ({ dataset: { action }, textContent, click: () => clicked.push(textContent) });
    elements = { island: { dataset: { activity: 'terminal' } }, alert: { dataset: { kind: 'live', tone: 'success' } }, 'alert-title': { textContent: 'Descarga lista' }, 'alert-body': { textContent: 'a.pdf · 2 MB' }, buttons: [button('open-file', 'Abrir'), button('show-file', 'Mostrar')] };
    mod = pageModule('renderer/modules/michi-actividades.js', {
      state, ...plusLive,
      document: { getElementById: (id) => elements[id] || null, querySelectorAll: () => elements.buttons },
      window: { notch: { plus: { liveCancel: async (id) => cancelled.push(id) } } },
    }, ['canOpen', 'pickActivity', 'pickAlert', 'alertLook', 'feedActivity', 'pressActivity', 'isLively', 'OPEN_SHAPES']);
  });

  it('cerrada, y abierta con el puntero encima', () => {
    assert.equal(mod.pickActivity('download', false), 'actividad');
    assert.equal(mod.pickActivity('terminal', true), 'actividadAbierta');
    assert.equal(mod.pickActivity('pomodoro', false), 'temporizador');
    assert.equal(mod.pickActivity('pomodoro', true), 'focoVivo');
    assert.equal(mod.pickActivity('algo', true), '');
    for (const proto of ['actividad', 'temporizador']) assert.equal(mod.canOpen(proto), true);
    assert.equal(mod.canOpen('musica'), false);
    for (const proto of ['focoVivo', 'actividadAbierta']) { assert.ok(mod.OPEN_SHAPES.has(proto)); assert.ok(M.SHAPES[proto], proto); }
  });

  it('cada aviso, con su tarjeta', () => {
    assert.equal(mod.pickAlert(elements.alert), 'actividadLista');
    elements.alert.dataset.tone = 'info';
    assert.equal(mod.pickAlert(elements.alert), 'actividadAbierta');
    elements.alert.dataset.tone = 'warning'; // «No se pudo cancelar»: el aviso de siempre
    assert.equal(mod.pickAlert(elements.alert), '');
    assert.equal(mod.pickAlert({ dataset: { kind: 'battery', tone: 'success' } }), '');
  });

  it('«Abrir» en blanco y «Mostrar» como carpeta; al fallar sin terminal, «Ver» abre los avisos', () => {
    const d = {};
    state.shape = 'alert';
    mod.feedActivity('actividadLista', d, 0);
    assert.deepEqual(d.fin.buttons, [{ id: 'aviso:0', label: 'Abrir', main: true, icon: false }, { id: 'aviso:1', label: 'Mostrar', main: false, icon: true }]);
    assert.equal(mod.pressActivity('actividadLista', 'aviso:1'), true);
    assert.deepEqual(clicked, ['Mostrar']);
    elements.buttons = [];
    elements.alert.dataset.tone = 'danger';
    mod.feedActivity('actividadLista', d, 0);
    assert.deepEqual(d.fin.buttons, [{ id: 'panel', label: 'Ver' }]);
    assert.equal(mod.pressActivity('actividadLista', 'panel'), false);
  });

  it('la ✕ cancela la que se está viendo', () => {
    state.terminal = { id: 'task:c1' };
    state.download = { id: 'download:x' };
    assert.equal(mod.pressActivity('actividadAbierta', 'cancel'), true);
    elements.island.dataset.activity = 'download';
    mod.pressActivity('actividadAbierta', 'cancel');
    state.shape = 'alert';
    state.liveItems = [{ id: 'task:c2' }];
    state.alertKey = 'live:task:c2';
    mod.pressActivity('actividadAbierta', 'cancel');
    assert.deepEqual(cancelled, ['task:c1', 'download:x', 'task:c2']);
    assert.equal(mod.pressActivity('musica', 'cancel'), false);
  });

  it('en reposo solo se pinta deprisa lo que se mueve', () => {
    assert.equal(mod.isLively('actividad', { act: { kind: 'copy', frac: 0.4 } }), false);
    assert.equal(mod.isLively('actividad', { act: { kind: 'download', frac: null } }), true);
    assert.equal(mod.isLively('actividad', { act: { kind: 'task', frac: 0.4 } }), true);
    assert.equal(mod.isLively('actividad', { act: { kind: 'task', frac: 1, end: 'ok' } }), false);
  });
});

/** Un lienzo falso: apunta cada texto con su transparencia. */
function fakeCtx() {
  const st = { globalAlpha: 1, font: '10px x' };
  const texts = [];
  const stack = [];
  const ctx = new Proxy({}, {
    get: (_, k) => {
      if (k === 'getTransform') return undefined;
      if (k === 'measureText') return (s) => ({ width: String(s).length * (parseFloat(String(st.font).match(/([\d.]+)px/)?.[1]) || 12) * 0.55 });
      if (/^create(Linear|Radial|Conic)Gradient$/.test(String(k))) return () => ({ addColorStop() {} });
      if (k === 'save') return () => { stack.push({ ...st }); };
      if (k === 'restore') return () => { Object.assign(st, stack.pop()); };
      if (k === 'fillText') return (s) => { texts.push({ s: String(s), alpha: st.globalAlpha }); };
      return k in st ? st[k] : () => {};
    },
    set: (_, k, v) => { st[k] = v; return true; },
    has: () => true,
  });
  return { ctx, texts };
}

/** Dibuja un estado ya asentado y devuelve los textos que se leen. */
function drawn(proto, data) {
  const { ctx, texts } = fakeCtx();
  const isl = new M.Island(700, 6);
  Object.assign(isl.data, { clock: '10:42', showClock: true, liveFor: proto, liveT: 9, ...data });
  const S = M.SHAPES[proto];
  const w = M.H.fitWidth(ctx, proto, isl.data) || S.w;
  S.w = w;
  isl.set(proto);
  isl.snap(w, S.h, S.r);
  isl.prev = null;
  for (let i = 0; i < 90; i++) isl.step(1 / 30);
  texts.length = 0;
  isl.draw(ctx);
  return { w, h: S.h, words: texts.filter((t) => t.alpha > 0.5).map((t) => t.s), hits: M.H.actButtons(proto, w, S.h, isl.data) };
}

describe('actividades: el dibujo', () => {
  const act = { kind: 'copy', name: 'Copiar fotos', frac: 0.35, value: '35 %', sub: '12 de 34 archivos · quedan 20 s', canStop: true };

  it('cerrada: la hora y el valor, a la medida de lo que dicen', () => {
    const closed = drawn('actividad', { act });
    assert.ok(closed.words.includes('10:42') && closed.words.join('').includes('35 %'), closed.words.join('|')); // el valor cambia dígito a dígito
    assert.equal(closed.h, 36);
    assert.ok(closed.w < drawn('actividad', { act: { ...act, value: '1,25 GB' } }).w);
    assert.deepEqual(closed.hits, []);
  });

  it('abierta: nombre, detalles y la ✕ dentro de la isla', () => {
    const open = drawn('actividadAbierta', { act });
    assert.ok(open.words.includes('Copiar fotos') && open.words.includes(act.sub), open.words.join('|'));
    assert.deepEqual(open.hits.map((b) => b.id), ['cancel']);
    for (const b of open.hits) assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= open.w && b.y + b.h <= open.h);
    assert.deepEqual(drawn('actividadAbierta', { act: { ...act, canStop: false } }).hits, []);
  });

  it('el final: sus botones caben y no se pisan', () => {
    const fin = { ok: true, title: 'Descarga lista', sub: 'informe final.pdf · 8,0 MB', buttons: [{ id: 'aviso:0', label: 'Abrir', main: true }, { id: 'aviso:1', label: 'Mostrar', icon: true }] };
    const end = drawn('actividadLista', { fin });
    assert.ok(end.words.includes('Descarga lista') && end.words.includes('Abrir'), end.words.join('|'));
    const [open, show] = end.hits;
    assert.equal(open.id, 'aviso:0');
    assert.ok(show.x + show.w <= open.x, 'la carpeta va a la izquierda de «Abrir»');
    for (const b of end.hits) assert.ok(b.x >= 0 && b.x + b.w <= end.w && b.y + b.h <= end.h);
    const long = drawn('actividadLista', { fin: { ...fin, sub: `${'un nombre larguísimo '.repeat(6)}.pdf` } });
    assert.ok(long.w <= 470, `no crece sin fin (${long.w})`);
  });
});

describe('actividades: el ritmo del dibujo', () => {
  let ritmo;
  before(async () => { ritmo = await import('../renderer/modules/lienzo-ritmo.js'); });

  it('en reposo, una copia quieta se pinta menos que un comando en marcha', () => {
    assert.equal(ritmo.calmFps('actividad', { resting: true, lively: false }), 15);
    assert.equal(ritmo.calmFps('actividad', { resting: true, lively: true }), 45);
    assert.equal(ritmo.calmFps('actividad', { resting: false, lively: false }), 90);
    assert.equal(ritmo.canShrink('actividad'), true);
  });

  it('sin animaciones, los tiempos siguen corriendo: un cuadro por segundo, o por minuto si solo hay hora', () => {
    assert.equal(ritmo.untilTick('actividad', 1_000_250), 765);
    assert.equal(ritmo.untilTick('temporizador', 1_000_250), 765);
    assert.equal(ritmo.untilTick('reposo', 60_000 * 5 + 45_000), 15_015);
    const lienzo = read('renderer/modules/michi-lienzo.js');
    assert.match(lienzo, /ticked = true; wake\(\); \}, untilTick\(proto, now\)\)/);
    assert.match(lienzo, /dt = ticked \? 0 :/, 'solo cambia lo que se lee: Michi no se mueve');
    assert.match(lienzo, /hoverBusy\(reduced\)/, 'el puntero encima no lo pone a moverse');
  });
});
