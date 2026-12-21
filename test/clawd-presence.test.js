'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function setup() {
  let now = Date.parse('2026-11-08T14:00:00Z');
  const events = {}, callbacks = {}, jobs = new Map(), timers = new Map(), animations = [];
  let nextTimer = 0, motionObserver;
  const element = () => ({ dataset: {}, parentElement: null, title: '', attributes: {}, children: [],
    style: { values: {}, setProperty(key, value) { this.values[key] = value; }, getPropertyValue(key) { return this.values[key] ?? ''; }, removeProperty(key) { delete this.values[key]; } },
    classList: { toggle() {}, add() {}, remove() {} },
    appendChild(child) { child.parentElement = this; this.children.push(child); },
    setAttribute(key, value) { this.attributes[key] = value; },
    addEventListener(name, fn) { this[name] = fn; },
  });
  const root = element(), face = element(), clawd = element(), stage = element(), button = element(), gamingStage = element();
  const body = element(), arm = element(), eye = element();
  clawd.dataset.mode = 'idle';
  clawd.querySelector = selector => selector === '.clawd-all' ? body : arm;
  clawd.querySelectorAll = () => [eye, arm];
  face.appendChild(clawd);
  const elements = { clawd, 'panel-clawd': button, 'panel-clawd-stage': stage, 'gaming-clawd-stage': gamingStage };
  const state = { initialized: true, isExpanded: false, shape: 'mini', settings: { clawd: true, clawdByeTime: '', clawdCostume: 'none' },
    ai: { sessions: [], pending: [] }, chat: { busy: false }, pomodoro: { status: 'idle' }, media: { status: 'none', title: '', artist: '' }, battery: { level: 1, charging: false }, celebrateUntil: 0, clawdSleeping: false };
  const document = { documentElement: root, hidden: false, addEventListener: (name, fn) => { events[name] = fn; } };
  class ReviewDate extends Date { constructor(...args) { super(...(args.length ? args : [now])); } static now() { return now; } }
  const context = vm.createContext({ state, document, Date: ReviewDate, console,
    initGamingScene() {}, // The sprite's SVG is verified in real Electron; this mock owns mode/lifecycle tests.
    onChatBusyChange(fn) { callbacks.chat = fn; },
    $: id => elements[id], isMotionReduced: () => root.dataset.reduceMotion === 'true', getMotionScale: () => 1, SPRING_POP: 'ease-out',
    cssEasing: () => 'ease-out',
    animate: (node, frames, options) => { const effect = { node, frames, options, cancelled: false, cancel() { this.cancelled = true; }, finished: new Promise(() => {}) }; animations.push(effect); return effect; },
    runOnBeat: (name, fn, options) => jobs.set(name, { fn, options }), stopOnBeat: name => { const job = jobs.get(name); jobs.delete(name); job?.options.onStop?.(); },
    setTimeout: (fn, ms) => { timers.set(++nextTimer, { fn, ms }); return nextTimer; }, clearTimeout: id => timers.delete(id),
    islandOnCanvas: () => false, onIslandCanvasChange: () => {},
    MutationObserver: class { constructor(fn) { motionObserver = fn; } observe() {} },
    window: { notch: { clawd: { onSleepChange() {} }, onFullscreenChange: fn => { callbacks.fullscreen = fn; }, onPausedChange: fn => { callbacks.paused = fn; } } },
  });
  const source = fs.readFileSync(path.join(__dirname, '../renderer/modules/clawd.js'), 'utf8').replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, '');
  vm.runInContext(source + '\ninitClawd({ onChatBusyChange });', context);
  return { state, clawd, body, eye, face, stage, gamingStage, button, root, document, events, callbacks, jobs, timers, animations,
    run: code => vm.runInContext(code, context), advance: ms => { now += ms; }, tick: beat => jobs.get('clawd')?.fn(beat), motionChange: () => motionObserver() };
}

test('un único Clawd acompaña al panel y vuelve a la cara al cerrarlo', () => {
  const env = setup();
  env.state.isExpanded = true; env.state.shape = 'expanded'; env.run('updateClawd()');
  assert.equal(env.clawd.parentElement, env.stage);
  env.state.isExpanded = false; env.state.shape = 'mini'; env.run('updateClawd()');
  assert.equal(env.clawd.parentElement, env.face);
  env.state.isExpanded = true; env.state.shape = 'expanded'; env.run('updateClawd()');
  env.state.settings.clawd = false; env.run('updateClawd()');
  assert.equal(env.clawd.parentElement, env.face);
  assert.equal(env.root.dataset.face, 'eyes');
  assert.equal(env.jobs.size, 0);
  assert.equal(env.timers.size, 0);
});

test('Gaming monta una sola mascota, permite cambiar de juego y pausa su reloj', () => {
  const env = setup();
  env.state.isExpanded = true; env.state.shape = 'expanded'; env.run("reactClawd('gaming')");
  assert.equal(env.clawd.parentElement, env.gamingStage);
  assert.equal(env.clawd.dataset.mode, 'gaming');
  assert.equal(env.clawd.dataset.gamingScene, 'controller');
  env.state.ai.sessions = [{ id: 'background', status: 'waiting' }];
  env.run('updateClawd()');
  assert.equal(env.clawd.dataset.mode, 'gaming', 'una sesión en espera conserva el escenario de Gaming');
  env.state.ai.pending = [{ id: 'decision' }];
  env.run('updateClawd()');
  assert.equal(env.clawd.dataset.mode, 'waiting', 'una decisión que pide atención sí tiene prioridad');
  env.state.ai.pending = [];
  env.run('updateClawd()');
  env.run('cycleGamingScene()'); assert.equal(env.clawd.dataset.gamingScene, 'arcade');
  env.run('cycleGamingScene()'); assert.equal(env.clawd.dataset.gamingScene, 'victory');
  env.callbacks.paused(true); assert.equal(env.jobs.size, 0);
  env.callbacks.paused(false); assert.ok(env.jobs.has('clawd'));
  env.root.dataset.reduceMotion = 'true'; env.motionChange(); assert.equal(env.jobs.size, 0);
});

test('una sesión Gaming sigue en la isla compacta y cede lugar a la IA y las llamadas', () => {
  const env = setup();
  env.state.gaming = { phase: 'active' }; env.run('updateClawd()');
  assert.equal(env.clawd.dataset.mode, 'gaming'); assert.equal(env.clawd.parentElement, env.face);
  env.state.ai.sessions = [{ id: 'ai', status: 'working' }]; env.run('updateClawd()');
  assert.equal(env.clawd.dataset.mode, 'working');
  env.state.call = { status: 'active' }; env.run('updateClawd()');
  assert.equal(env.clawd.dataset.mode, 'calling');
});

test('la música recorre ocho bailes y mueve el moonwalk sin cambiar la isla', () => {
  const env = setup();
  env.state.media = { status: 'playing', title: 'Canción de prueba', artist: 'Artista' };
  env.state.shape = 'activity'; env.run('updateClawd()');
  const seen = new Set();
  for (let i = 0; i < 8; i++) {
    env.tick(i); seen.add(env.clawd.dataset.dance); env.advance(12000);
  }
  assert.equal(seen.size, 8);
  assert.ok(seen.has('5'), 'moonwalk incluido');
  assert.equal(env.state.shape, 'activity');
  // La deriva vive en .clawd-all y no en #clawd: así el paso no recalcula todo el SVG heredando la variable.
  assert.ok(env.body.style.values['--clawd-drift']);
  assert.equal(env.clawd.style.values['--clawd-drift'], undefined);
});

test('una llamada interrumpe música e IA, conserva el disfraz y después retoma la escena', () => {
  const env = setup();env.state.settings.clawdCostume = 'christmas';
  env.state.media = { status: 'playing', title: 'Música', artist: 'Clawd' };env.run('updateClawd()');
  env.state.ai.sessions = [{ id: 'work', status: 'working' }];
  env.state.call = { status: 'ringing' };env.state.shape = 'call';env.run('updateClawd()');
  assert.equal(env.clawd.dataset.mode, 'calling');assert.equal(env.clawd.dataset.callStatus, 'ringing');assert.equal(env.clawd.dataset.musicScene, '');assert.equal(env.clawd.dataset.costume, 'christmas');
  env.tick(3);assert.equal(env.clawd.dataset.f8, '3');
  env.state.call.status = 'active';env.run('updateClawd()');assert.equal(env.clawd.dataset.callStatus, 'active');
  env.state.call.dismissed = true;env.run('updateClawd()');assert.equal(env.clawd.dataset.mode, 'working', 'ocultar la llamada devuelve a Clawd a su actividad');
  env.state.call.dismissed = false;
  env.state.call.status = 'idle';env.state.shape = 'activity';env.run('updateClawd()');assert.equal(env.clawd.dataset.mode, 'working');assert.equal(env.clawd.dataset.callStatus, '');
  env.state.ai.sessions = [];env.run('updateClawd()');assert.equal(env.clawd.dataset.mode, 'dancing');assert.equal(env.clawd.dataset.musicScene, 'dj');
});

test('Focus alterna miradas y parpadea con el mismo reloj, sin seguir animando al ocultarse', () => {
  const env = setup();env.state.pomodoro.status = 'running';env.state.shape = 'activity';env.run('updateClawd()');env.tick(0);
  assert.equal(env.clawd.dataset.workLook, 'screen');assert.equal(env.jobs.size, 1);
  env.advance(1600);env.tick(1);assert.equal(env.clawd.dataset.workLook, 'keys');
  env.advance(2150);env.tick(2);assert.equal(env.clawd.dataset.workBlink, 'true');
  env.advance(125);env.tick(3);assert.equal(env.clawd.dataset.workBlink, 'false');
  env.document.hidden = true;env.events.visibilitychange();
  assert.equal(env.jobs.size, 0);assert.equal(env.clawd.dataset.workLook, undefined);assert.equal(env.clawd.dataset.workBlink, undefined);
  env.document.hidden = false;env.events.visibilitychange();env.tick(4);
  assert.equal(env.jobs.size, 1);assert.ok(env.clawd.dataset.workLook);
  env.root.dataset.reduceMotion = 'true';env.motionChange();
  assert.equal(env.jobs.size, 0);assert.equal(env.clawd.dataset.workBeat, undefined);assert.equal(env.clawd.dataset.workLook, undefined);
});

test('los gestos de ojos se adaptan a leer y pensar y se retiran al volver a la música', () => {
  const env = setup();env.state.ai.sessions = [{ id: 'work', status: 'working', step: 'read' }];env.run('updateClawd()');env.tick(0);
  assert.equal(env.clawd.dataset.workLook, 'read-left');
  env.advance(800);env.tick(1);assert.equal(env.clawd.dataset.workLook, 'read-center');
  env.state.ai.sessions[0].step = 'plan';env.run('updateClawd()');env.tick(2);assert.equal(env.clawd.dataset.workLook, 'up');
  env.state.ai.sessions = [];env.state.media = { status: 'playing', title: 'Guitarra', artist: 'Clawd' };env.run('updateClawd()');env.tick(3);
  assert.equal(env.clawd.dataset.workLook, undefined);assert.equal(env.clawd.dataset.workBlink, undefined);assert.equal(env.clawd.dataset.mode, 'dancing');assert.equal(env.jobs.size, 1);
});

test('Home alterna planta y café al tocarlo, sin iniciar una escena musical', () => {
  const env = setup();
  env.state.isExpanded = true; env.state.shape = 'expanded'; env.run('updateClawd()');
  env.button.click({ stopPropagation() {} });
  assert.equal(env.clawd.dataset.mode, 'browsing');
  assert.equal(env.clawd.dataset.sectionAct, '1');
  assert.match(env.button.title, /café/);
  env.advance(1000);env.button.click({ stopPropagation() {} });
  assert.equal(env.clawd.dataset.sectionAct, '0');
  assert.match(env.button.title, /planta/);
  assert.equal(env.clawd.dataset.musicScene, '');
});

test('IA acompaña el trabajo y Home conserva su escena con música de fondo', () => {
  const env = setup();
  env.state.isExpanded = true; env.state.shape = 'expanded'; env.run('updateClawd()');
  env.run("reactClawd('ai')");
  env.state.chat.busy = true; env.callbacks.chat();
  assert.equal(env.clawd.dataset.mode, 'working');
  env.state.chat.busy = false; env.callbacks.chat();
  assert.equal(env.clawd.dataset.mode, 'browsing');
  env.state.media = { status: 'playing', title: 'Una canción', artist: 'Artista' };
  env.run("reactClawd('home')");
  assert.equal(env.clawd.dataset.mode, 'browsing');
  assert.equal(env.clawd.dataset.section, 'home');
  env.run("reactClawd('music')");
  assert.equal(env.clawd.dataset.mode, 'dancing');
});

test('el trabajo cambia de escena según la tarea y tiene prioridad sobre la música', () => {
  const env = setup();
  env.state.media = { status: 'playing', title: 'Canción', artist: 'Artista' };
  for (const [step, verb, expected] of [['read', 'Leyendo', 'reading'], ['edit', 'Editando', 'typing'], ['test', 'Probando', 'testing'], ['plan', 'Pensando', 'thinking']]) {
    env.state.ai.sessions = [{ id: 'task', status: 'working', step, tool: { verb } }];
    env.run('updateClawd()');
    assert.equal(env.clawd.dataset.mode, 'working');
    assert.equal(env.clawd.dataset.work, expected);
  }
  env.state.ai.sessions = []; env.state.chat.busy = true; env.callbacks.chat();
  assert.equal(env.clawd.dataset.mode, 'working', 'también acompaña al chat');
  env.state.chat.busy = false; env.run('updateClawd()');
  assert.equal(env.clawd.dataset.mode, 'dancing');
});

test('se detienen los gestos y el metrónomo al ocultar, pausar o reducir movimiento', () => {
  const env = setup();
  env.state.media = { status: 'playing', title: 'Canción', artist: 'Artista' };
  env.run('updateClawd(); blinkClawd()');
  assert.ok(env.jobs.size > 0 && env.animations.length > 0);
  env.document.hidden = true; env.events.visibilitychange();
  assert.equal(env.jobs.size, 0);
  assert.ok(env.animations.every(effect => effect.cancelled));
  env.document.hidden = false; env.events.visibilitychange(); assert.equal(env.jobs.size, 1);
  env.callbacks.fullscreen(true); assert.equal(env.jobs.size, 0);
  env.callbacks.fullscreen(false); assert.equal(env.jobs.size, 1);
  env.callbacks.paused(true); assert.equal(env.jobs.size, 0);
  env.callbacks.paused(false); assert.equal(env.jobs.size, 1);
  env.root.dataset.reduceMotion = 'true'; env.motionChange(); assert.equal(env.jobs.size, 0);
  env.run('popClawd()'); assert.ok(env.animations.every(effect => effect.cancelled));
  env.root.dataset.reduceMotion = 'false'; env.motionChange(); assert.equal(env.jobs.size, 1);
  env.state.shape = 'voice'; env.run('updateClawd()'); assert.equal(env.jobs.size, 0);
});

test('Focus empieza en el PC y recorre monitor grande, dos pantallas y apuntes', () => {
  const env = setup();
  env.state.pomodoro.status = 'running'; env.run('updateClawd()');
  assert.equal(env.clawd.dataset.focusScene, 'pc');
  for (const [elapsed, scene] of [[7000, 'wide'], [9000, 'dual'], [9000, 'notes'], [6000, 'pc']]) {
    env.advance(elapsed); env.tick(4);
    assert.equal(env.clawd.dataset.mode, 'focused');
    assert.equal(env.clawd.dataset.focusScene, scene);
  }
  assert.equal(env.jobs.size, 1, 'comparte el metrónomo existente');
});

test('tocar a Clawd adelanta la escena de Focus y abrir el panel no la reinicia', () => {
  const env = setup();
  env.state.pomodoro.status = 'running'; env.run('updateClawd()');
  env.run("reactClawd('focus')");
  env.state.isExpanded = true; env.state.shape = 'expanded'; env.run('updateClawd()');
  env.button.click({ stopPropagation() {} });
  assert.equal(env.clawd.dataset.focusScene, 'wide');
  assert.match(env.button.title, /pantalla grande/);
  env.advance(1000); env.button.click({ stopPropagation() {} });
  assert.equal(env.clawd.dataset.focusScene, 'dual');
  env.state.isExpanded = false; env.state.shape = 'activity'; env.run('updateClawd()');
  env.state.isExpanded = true; env.state.shape = 'expanded'; env.run('updateClawd()');
  assert.equal(env.clawd.dataset.focusScene, 'dual');
});

test('Focus conserva su escena al pausar, ocultarse o ceder el lugar a una tarea de IA', () => {
  const env = setup();
  env.state.pomodoro.status = 'running'; env.run('updateClawd()'); env.advance(8000); env.tick(2);
  assert.equal(env.clawd.dataset.focusScene, 'wide');
  env.document.hidden = true; env.events.visibilitychange(); env.advance(60000);
  env.document.hidden = false; env.events.visibilitychange();
  assert.equal(env.clawd.dataset.focusScene, 'wide');
  env.state.pomodoro.status = 'paused'; env.run('updateClawd()'); env.advance(60000);
  env.state.pomodoro.status = 'running'; env.run('updateClawd()');
  assert.equal(env.clawd.dataset.focusScene, 'wide');
  env.state.ai.sessions = [{ id: 'work', status: 'working', step: 'edit' }]; env.run('updateClawd()'); env.advance(60000);
  assert.equal(env.clawd.dataset.mode, 'working');
  env.state.ai.sessions = []; env.run('updateClawd()');
  assert.equal(env.clawd.dataset.focusScene, 'wide');
  env.advance(8000); env.tick(4);
  assert.equal(env.clawd.dataset.focusScene, 'dual');
});

test('terminar Focus limpia la secuencia y un bloque nuevo vuelve a su PC', () => {
  const env = setup();
  env.state.pomodoro.status = 'running'; env.run('updateClawd()'); env.advance(18000); env.tick(1);
  assert.equal(env.clawd.dataset.focusScene, 'dual');
  env.state.pomodoro.status = 'idle'; env.run('updateClawd()');
  assert.equal(env.clawd.dataset.focusScene, '');
  env.state.pomodoro.status = 'running'; env.run('updateClawd()');
  assert.equal(env.clawd.dataset.focusScene, 'pc');
});

test('cada canción cambia de escena musical y conserva los cuatro diseños de DJ entre actuaciones', () => {
  const env = setup();
  const scenes = [];
  const decks = [];
  for (let song = 1; song <= 25; song++) {
    env.state.media = { status: 'playing', title: `Canción ${song}`, artist: 'Artista' };
    env.run('updateClawd()');scenes.push(env.clawd.dataset.musicScene);
    if (env.clawd.dataset.dj) decks.push(env.clawd.dataset.dj);
  }
  assert.deepEqual(scenes.slice(0, 7), ['dj', 'floor', 'guitar', 'drums', 'karaoke', 'synth', 'dj']);
  assert.deepEqual(decks, ['vinyl', 'neon', 'club', 'radio', 'vinyl']);
  assert.match(env.button.title, /DJ · Vinilos retro/);
  assert.match(env.button.title, /cambiar de escena/);
});

test('pausar, actualizar la posición o abrir el panel no adelanta la cabina de la misma canción', () => {
  const env = setup();
  env.run("reactClawd('music')");
  env.state.media = { status: 'playing', title: 'Una canción', artist: 'Artista' };env.run('updateClawd()');
  const scene = env.clawd.dataset.dj;
  env.advance(60000);env.state.media.position = 60;env.run('updateClawd()');env.tick(2);
  assert.equal(env.clawd.dataset.dj, scene, 'el temporizador de bailes no cambia la cabina');
  env.state.media.status = 'paused';env.run('updateClawd()');assert.equal(env.clawd.dataset.dj, '');
  env.state.media = { status: 'none', title: '', artist: '' };env.run('updateClawd()');
  env.state.media = { status: 'playing', title: 'Una canción', artist: 'Artista' };env.run('updateClawd()');
  env.state.isExpanded = true;env.state.shape = 'expanded';env.run('updateClawd()');
  assert.equal(env.clawd.dataset.dj, scene);
  env.button.click({ stopPropagation() {} });assert.equal(env.clawd.dataset.musicScene, 'floor', 'se puede probar otra escena al tocarlo');
  env.run('updateClawd()');assert.equal(env.clawd.dataset.musicScene, 'floor');
});

test('los platos y luces usan el metrónomo compartido y se detienen con movimiento reducido', () => {
  const env = setup();
  env.state.media = { status: 'playing', title: 'Mezcla', artist: 'Clawd' };env.run('updateClawd()');
  // El giro se escribe en cada plato (aquí, el primero que devuelve querySelectorAll) y no en #clawd.
  env.tick(7);const first = parseFloat(env.eye.style.values['--dj-turn']);
  assert.equal(env.clawd.style.values['--dj-turn'], undefined);
  env.advance(125);env.tick(0);const second = parseFloat(env.eye.style.values['--dj-turn']);
  assert.ok(first > 0 && second > first, 'los platos siguen girando hacia delante al reiniciarse el ciclo del metrónomo');
  env.advance(10000);env.tick(1);
  assert.ok(parseFloat(env.eye.style.values['--dj-turn']) - second <= 45, 'un salto de tiempo no provoca un giro brusco');
  assert.equal(env.jobs.size, 1);
  env.root.dataset.reduceMotion = 'true';env.motionChange();
  assert.equal(env.jobs.size, 0);assert.equal(env.eye.style.values['--dj-turn'], undefined);
  assert.equal(env.clawd.dataset.dj, 'vinyl', 'sin movimiento conserva la estación visible');
});

test('la cabina cede el lugar al trabajo de IA y retoma el diseño de la canción actual', () => {
  const env = setup();
  env.state.media = { status: 'playing', title: 'Primera', artist: 'Artista' };env.run('updateClawd()');
  env.state.ai.sessions = [{ id: 'work', status: 'working', step: 'edit' }];env.run('updateClawd()');
  assert.equal(env.clawd.dataset.dj, '');assert.equal(env.clawd.dataset.work, 'typing');
  env.state.media.title = 'Segunda';env.run('updateClawd()');
  env.state.ai.sessions = [];env.run('updateClawd()');
  assert.equal(env.clawd.dataset.musicScene, 'floor');
});

test('los descansos rotan entre café, estiramientos, sillón y respiración sin perder la pausa', () => {
  const env = setup();
  env.state.pomodoro = { status: 'running', phase: 'break' };env.run('updateClawd()');
  assert.equal(env.clawd.dataset.mode, 'resting');assert.equal(env.clawd.dataset.restScene, 'coffee');
  for (const [time, scene] of [[14000, 'stretch'], [10000, 'lounge'], [20000, 'breathe'], [16000, 'coffee']]) {
    env.advance(time);env.tick(4);assert.equal(env.clawd.dataset.restScene, scene);
  }
  env.advance(5000);env.tick(1);env.state.pomodoro.status = 'paused';env.run('updateClawd()');
  assert.equal(env.jobs.size, 0);
  env.advance(60000);env.state.pomodoro.status = 'running';env.run('updateClawd()');
  assert.equal(env.clawd.dataset.restScene, 'coffee');
  env.advance(9000);env.tick(2);assert.equal(env.clawd.dataset.restScene, 'stretch');
  env.state.pomodoro.phase = 'focus';env.run('updateClawd()');
  assert.equal(env.clawd.dataset.restScene, '');assert.equal(env.clawd.dataset.mode, 'focused');
});
