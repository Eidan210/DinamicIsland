'use strict';

// Temporizador y alarmas en la isla (idea 3): qué cuenta se ve, la confirmación, «¡Tiempo!»
// con su timbre y su vibración, la pastilla cuando la isla está ocupada y la fila de Focus.
// El motor y lo que se entiende al hablar están en temporizadores.test.js.

const { describe, it, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { M, read, pageModule, drawn } = require('./isla-ayuda');

const MIN = 60_000;
const NOW = new Date(2026, 11, 22, 16, 18).getTime();
const running = (left, extra) => ({ id: 'a', kind: 'timer', status: 'running', name: 'Pasta · 10 min', label: 'Pasta', endsAt: NOW + left, remainingMs: null, totalMs: 10 * MIN, showFrom: 0, ...extra });
const paused = (left, extra) => running(0, { id: 'p', status: 'paused', endsAt: null, remainingMs: left, ...extra });
const alarm = (left, extra) => running(left, { id: 'z', kind: 'alarm', name: 'Alarma · 7:00', label: '', totalMs: 60 * MIN, showFrom: NOW + left - 60 * MIN, ...extra });
const ringing = (extra) => running(0, { status: 'ringing', title: '¡Tiempo!', again: 'Repetir', sound: true, quiet: false, ...extra });

/** Un nodo de mentira con lo que usa timers.js. */
function node(tag = 'div') {
  const el = {
    tag, hidden: true, dataset: {}, style: { setProperty(k, v) { this[k] = v; } }, title: '', textContent: '', children: [], attrs: {}, listeners: {}, offsetHeight: 48,
    classList: { list: new Set(), contains(name) { return this.list.has(name); } },
    setAttribute(k, v) { this.attrs[k] = v; }, append(...kids) { this.children.push(...kids); for (const kid of kids) kid.parent = this; },
    insertBefore(kid, next) { const at = next ? this.children.indexOf(next) : this.children.length; this.children.splice(at, 0, kid); kid.parent = this; },
    remove() { this.parent.children.splice(this.parent.children.indexOf(this), 1); },
    addEventListener(name, fn) { this.listeners[name] = fn; }, dispatchEvent(event) { this.listeners[event.type]?.(event); return true; },
    getBoundingClientRect: () => ({ bottom: 320 }),
    querySelector(what) { return this.children.flatMap((kid) => [kid, ...kid.children]).find((kid) => kid.tag === what); },
    closest(what) { let at = el; while (at) { if (what.startsWith('button') ? at.tag === 'button' && at.dataset.timerAction : at.dataset.timerId) return at; at = at.parent; } return null; },
  };
  return el;
}

/** La página: la isla, la pastilla, la burbuja y la lista, con un reloj que se adelanta a mano. */
function page(extra = {}) {
  const nodes = {};
  const $ = (id) => { nodes[id] ??= node(); return nodes[id]; };
  const state = { shape: 'mini', isExpanded: false, settings: {}, timers: [], timer: null, ringing: null };
  const log = { notes: [], actions: [], shapes: 0, chime: [] };
  let clock = NOW;
  let queue = [];
  const listeners = {};
  const mod = pageModule('renderer/modules/timers.js', {
    $, state, setText: (el, text) => { el.textContent = text; },
    updateShape: () => { log.shapes++; listeners.shape?.(state.shape); }, onShapeChange: (fn) => { listeners.shape = fn; },
    showTimerNote: (note, ms) => log.notes.push([note.title, ms]), getCurrentTab: () => 'focus', onTabChange() {},
    createChime: () => ({ start: () => log.chime.push('suena'), stop: () => log.chime.push('calla'), mute: (on) => { if (on) log.chime.push('en silencio'); } }),
    document: { createElement: node, createElementNS: (_, tag) => node(tag), documentElement: { dataset: {} } }, Element: Object, Event: class { constructor(type) { this.type = type; } },
    window: { innerHeight: 556, addEventListener() {}, notch: { timers: { action: (...call) => log.actions.push(call), onChange: (fn) => { listeners.change = fn; }, onNote: (fn) => { listeners.note = fn; }, get: async () => ({ timers: [] }) }, heyMichi: { onState: (fn) => { listeners.hey = fn; } } } },
    ResizeObserver: undefined, Date: class extends Date { static now() { return clock; } },
    setTimeout: (fn, ms = 0) => { const job = { fn, at: clock + ms }; queue.push(job); return job; }, clearTimeout: (job) => { queue = queue.filter((other) => other !== job); },
    ...extra,
  }, ['initTimers', 'setTimers', 'confirmTimer', 'pickTimer', 'countData', 'countText', 'rowText', 'asksTimer']);
  mod.initTimers();
  const pass = (ms) => {
    const end = clock + ms;
    for (;;) {
      const next = queue.filter((job) => job.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      clock = Math.max(clock, next.at); queue = queue.filter((job) => job !== next); next.fn();
    }
    clock = end;
  };
  return { ...mod, state, nodes, log, listeners, pass, shape: (name) => { state.shape = name; state.isExpanded = name === 'expanded'; listeners.shape(name); } };
}

describe('temporizador: qué cuenta enseña la isla', () => {
  const p = page();

  it('la que antes termina; las pausadas solo si no hay otra; una alarma, en su última hora', () => {
    const soon = running(2 * MIN), later = running(9 * MIN, { id: 'b' }), far = alarm(5 * 60 * MIN), near = alarm(40 * MIN);
    assert.equal(p.pickTimer([soon, later, paused(MIN)], NOW).id, 'a');
    assert.equal(p.pickTimer([far, paused(MIN)], NOW).id, 'p');
    assert.equal(p.pickTimer([far], NOW), null);
    assert.equal(p.pickTimer([near], NOW).id, 'z');
    assert.equal(p.pickTimer([], NOW), null);
  });

  it('la alarma lejana entra sola cuando le queda una hora', () => {
    const own = page();
    own.setTimers({ timers: [alarm(61 * MIN)] });
    assert.equal(own.state.timer, null);
    own.pass(MIN + 100);
    assert.equal(own.state.timer.id, 'z');
  });

  it('lo que falta, en cada sitio', () => {
    assert.deepEqual([p.countText(347), p.countText(3907), p.countText(0)], ['5:47', '1:05:07', '0:00']);
    assert.deepEqual([p.rowText(running(5 * MIN), NOW), p.rowText(paused(252_000), NOW), p.rowText(alarm(125 * MIN), NOW), p.rowText(alarm(120 * MIN), NOW), p.rowText(ringing(), NOW)],
      ['5:00', '4:12 · en pausa', 'en 2 h 5 min', 'en 2 h', '¡Tiempo!']);
    const c = p.countData(running(5 * MIN), NOW);
    assert.deepEqual([c.left, c.frac, c.label, c.paused, c.alarm], [300, 0.5, 'Pasta · 10 min', false, false]);
    assert.equal(p.countData(null), null);
  });

  it('en la paleta, «10 minutos» va lo primero y «10 mensajes» no', () => {
    for (const text of ['10 minutos', '10 min', 'en 5 minutos', 'temporizador de 10 minutos', 'pon una alarma a las 7', 'media hora', '1h20', 'avísame en 10 minutos', 'Despiértame a las 6']) assert.ok(p.asksTimer(text), text);
    for (const text of ['temporizador', 'una mesa', '10', '10 mensajes', 'focus 25', 'abre word', 'música']) assert.ok(!p.asksTimer(text), text);
    assert.match(read('renderer/modules/premium-tools.js'), /if \(asksTimer\(order\)\) actions\.unshift\(/);
  });
});

describe('temporizador: la confirmación y «¡Tiempo!»', () => {
  let p;
  beforeEach(() => { p = page(); });
  const note = { title: 'Temporizador de 10 min', sub: 'Te aviso a las 4:28', done: true };

  it('con la isla libre, en la isla; si está ocupada, en la pastilla tres segundos', () => {
    p.confirmTimer(note);
    assert.deepEqual(p.log.notes, [['Temporizador de 10 min', 3000]]);
    p.shape('expanded');
    p.confirmTimer(note);
    const pill = p.nodes['timer-pill'];
    assert.deepEqual([pill.hidden, pill.dataset.mode, pill.dataset.done, p.nodes['timer-pill-sub'].textContent], [false, 'note', 'true', 'Te aviso a las 4:28']);
    p.pass(3100);
    assert.equal(pill.hidden, true);
    assert.equal(p.log.notes.length, 1);
  });

  it('dicho por voz, espera a que la isla suelte el dictado', () => {
    p.shape('voice');
    p.confirmTimer(note);
    assert.equal(p.log.notes.length, 0);
    p.shape('mini');
    p.pass(1);
    assert.equal(p.log.notes.length, 1);
    p.shape('voice'); // y si el dictado sigue, en la pastilla
    p.confirmTimer(note);
    p.pass(950);
    assert.equal(p.nodes['timer-pill'].hidden, false);
  });

  it('«¡Tiempo!» suena; con la isla ocupada sale la pastilla y sus botones son los de ese temporizador', () => {
    p.shape('expanded');
    p.setTimers({ timers: [ringing(), running(4 * MIN, { id: 'b' })] });
    assert.equal(p.state.ringing.id, 'a');
    assert.equal(p.log.chime.at(-1), 'suena');
    const pill = p.nodes['timer-pill'];
    assert.deepEqual([pill.hidden, pill.dataset.mode, p.nodes['timer-pill-title'].textContent, p.nodes['timer-pill-sub'].textContent, p.nodes['timer-pill-again'].textContent], [false, 'ring', '¡Tiempo!', 'Pasta · 10 min', 'Repetir']);
    const button = node('button'); button.dataset.timerAction = 'repeat';
    pill.listeners.click({ target: button });
    assert.deepEqual(p.log.actions, [['a', 'repeat']]);
    p.shape('timer');
    assert.equal(pill.hidden, true, 'cuando la isla ya lo dice, la pastilla sobra');
    p.setTimers({ timers: [] });
    assert.equal(p.log.chime.at(-1), 'calla');
  });

  it('calla con «No molestar» o a los diez minutos, y mientras Hey Michi te oye', () => {
    p.setTimers({ timers: [ringing({ sound: false })] });
    assert.deepEqual(p.log.chime, []);
    p.setTimers({ timers: [ringing()] });
    p.listeners.hey({ state: 'hearing' });
    assert.ok(p.log.chime.includes('en silencio'));
    p.setTimers({ timers: [ringing({ quiet: true })] });
    assert.equal(p.log.chime.at(-1), 'calla');
  });

  it('la pastilla va debajo o, si no cabe en la ventana, sobre el borde del panel', () => {
    p.shape('expanded');
    p.setTimers({ timers: [ringing()] });
    assert.equal(p.nodes['timer-pill'].dataset.inside, 'false');
    p.nodes.island.getBoundingClientRect = () => ({ bottom: 510 });
    p.shape('expanded');
    assert.equal(p.nodes['timer-pill'].dataset.inside, 'true');
  });

  it('la burbuja lleva su anillo y la lista de Focus, todas', () => {
    p.setTimers({ timers: [running(5 * MIN), paused(MIN, { name: 'Té · 3 min' }), alarm(5 * 60 * MIN)] });
    assert.equal(p.nodes['bubble-timer'].style['--bubble-fill'], '0.5000');
    assert.equal(p.nodes['bubble-timer'].title, 'Pasta · 10 min');
    const items = p.nodes['focus-timers-list'].children;
    assert.deepEqual(items.map((item) => item.children[0].children.map((part) => part.textContent)), [['Pasta · 10 min', '5:00'], ['Té · 3 min', '1:00 · en pausa'], ['Alarma · 7:00', 'en 5 h']]);
    assert.deepEqual(items.map((item) => item.children.slice(1, 3).map((button) => button.hidden)), [[false, false], [false, false], [true, true]], 'una alarma no se pausa ni se alarga');
    p.nodes['focus-timers'].listeners.click({ target: items[1].children[2] });
    assert.deepEqual(p.log.actions, [['p', 'toggle']]);
    p.setTimers({ timers: [] });
    assert.equal(p.nodes['focus-timers-list'].children.length, 0);
    assert.equal(p.nodes['focus-timers'].hidden, true);
  });
});

describe('temporizador: el timbre', () => {
  function chimeWith() {
    const made = { oscillators: [], gains: [], closed: 0 };
    const param = () => ({ value: 1, peaks: [], setValueAtTime() {}, exponentialRampToValueAtTime(v) { this.peaks.push(v); }, setTargetAtTime(v) { this.value = v; } });
    class Audio {
      constructor() { this.currentTime = 0; this.destination = {}; }
      createGain() { const g = { gain: param(), connect: (to) => to }; made.gains.push(g); return g; }
      createOscillator() { const o = { frequency: {}, connect: (to) => to, start(at) { this.at = at; }, stop() {} }; made.oscillators.push(o); return o; }
      resume() { return Promise.resolve(); }
      close() { made.closed++; return Promise.resolve(); }
    }
    const { createChime, BEAT } = pageModule('renderer/modules/timbre.js', { window: {}, setTimeout: (fn) => fn() }, ['createChime', 'BEAT']);
    return { chime: createChime(Audio), made, BEAT };
  }

  it('tres notas por compás, cada vez más fuerte, y sigue sin setTimeout', () => {
    const { chime, made, BEAT } = chimeWith();
    chime.start();
    const starts = () => [...new Set(made.oscillators.map((o) => o.at.toFixed(2)))];
    assert.equal(starts().length, 12, 'cuatro compases programados');
    assert.ok(Math.abs(made.oscillators[9].at - made.oscillators[0].at - BEAT) < 1e-9);
    const peaks = made.gains.map((g) => g.gain.peaks[0]).filter(Boolean);
    assert.ok(peaks.at(-1) > peaks[0] && peaks[0] <= 0.12);
    made.oscillators.at(-1).onended(); // al acabar la tanda programa la siguiente
    assert.equal(starts().length, 24);
    chime.start(); // ya suena: no se dobla
    assert.equal(starts().length, 24);
    chime.stop();
    assert.equal(made.closed, 1);
    assert.equal(chime.playing, false);
    made.oscillators.at(-1).onended?.();
    assert.equal(starts().length, 24, 'callado, no programa más');
  });

  it('en silencio mientras hablas y sin audio en el equipo no rompe nada', () => {
    const { chime, made } = chimeWith();
    chime.mute(true);
    chime.start();
    assert.equal(made.gains[0].gain.value, 0);
    chime.mute(false);
    assert.equal(made.gains[0].gain.value, 1);
    const { createChime } = pageModule('renderer/modules/timbre.js', { window: {} }, ['createChime']);
    const none = createChime(undefined);
    none.start(); none.mute(true); none.stop();
    assert.equal(none.playing, false);
  });
});

describe('temporizador: formas, vibración y botones', () => {
  let state, actions, mod, ritmo;
  before(async () => { ritmo = await import('../renderer/modules/lienzo-ritmo.js'); });
  beforeEach(() => {
    actions = [];
    state = { shape: 'activity', settings: {}, timer: running(5 * MIN), ringing: null, meetingOpenUntil: 0, mouseInteractive: false };
    const { countData } = page();
    mod = pageModule('renderer/modules/michi-actividades.js', {
      state, meetingData: () => null, drawData: () => null, finishData: () => null, window: {}, countData, BEAT: 1.6, timerAction: (...call) => actions.push(call),
      document: { getElementById: (id) => ({ 'alert-title': { textContent: 'Temporizador de 10 min' }, 'alert-body': { textContent: 'Te aviso a las 4:28' }, alert: { dataset: { tone: 'success' } } })[id] || null, querySelectorAll: () => [] },
    }, ['canOpen', 'enters', 'pickActivity', 'pickAlert', 'feedActivity', 'pressActivity', 'isLively', 'shake']);
  });

  it('cerrada, abierta con el puntero, la confirmación y el aviso normal', () => {
    assert.equal(mod.pickActivity('timer', false), 'cuenta');
    assert.equal(mod.pickActivity('timer', true), 'cuentaAbierta');
    assert.equal(mod.canOpen('cuenta'), true);
    assert.equal(mod.pickAlert({ dataset: { kind: 'timer', mode: 'note' } }), 'cuentaAviso');
    assert.equal(mod.pickAlert({ dataset: { kind: 'timer', mode: '' } }), '', '«el equipo estaba dormido» es un aviso normal');
    for (const proto of ['cuentaAbierta', 'cuentaFin', 'cuentaAviso']) assert.ok(mod.enters(proto), proto);
    assert.equal(mod.enters('cuenta'), false);
  });

  it('cada botón hace lo suyo, sobre la cuenta que se ve', () => {
    for (const id of ['more', 'pause', 'stop']) assert.equal(mod.pressActivity('cuentaAbierta', id), true);
    assert.deepEqual(actions.splice(0), [['a', 'add'], ['a', 'toggle'], ['a', 'stop']]);
    state.ringing = ringing({ id: 'r' });
    mod.pressActivity('cuentaFin', 'repeat'); mod.pressActivity('cuentaFin', 'done');
    assert.deepEqual(actions, [['r', 'repeat'], ['r', 'done']]);
    assert.equal(mod.pressActivity('cuenta', ''), false);
    assert.match(read('renderer/modules/michi-lienzo.js'), /act\?\.id \|\| \(proto === 'cuentaFin' \? 'done' : ''\)/, 'tocar la isla en cualquier sitio la calla');
  });

  it('vibra a ráfagas, y se está quieta con el puntero encima o sin animaciones', () => {
    state.ringing = ringing();
    const path = (d = {}) => Array.from({ length: 320 }, (_, i) => mod.shake('cuentaFin', i / 100, d));
    const on = path();
    assert.ok(Math.max(...on) > 1.5 && Math.max(...on.map(Math.abs)) <= 2.4);
    assert.ok(on.slice(60, 155).every((x) => x === 0), 'entre ráfaga y ráfaga descansa');
    assert.ok(on.slice(161, 210).some((x) => x !== 0), 'y vuelve en el compás siguiente');
    assert.ok(path({ still: true }).every((x) => x === 0));
    state.mouseInteractive = true;
    assert.ok(path().every((x) => x === 0));
    state.mouseInteractive = false; state.ringing.quiet = true;
    assert.ok(path().every((x) => x === 0));
    assert.equal(mod.shake('cuenta', 0.1, {}), 0);
  });

  it('en calma se pinta despacio; los últimos diez segundos y «¡Tiempo!», fluido', () => {
    assert.equal(mod.isLively('cuenta', { count: { left: 200 } }), false);
    assert.equal(mod.isLively('cuenta', { count: { left: 9 } }), true);
    assert.equal(mod.isLively('cuenta', { count: { left: 9, paused: true } }), false);
    state.ringing = ringing();
    assert.equal(mod.isLively('cuentaFin', {}), true);
    state.ringing.quiet = true;
    assert.equal(mod.isLively('cuentaFin', {}), false);
    assert.equal(ritmo.calmFps('cuenta', { resting: true, lively: false }), 15);
    assert.equal(ritmo.calmFps('cuenta', { resting: true, lively: true }), 45);
    assert.equal(ritmo.untilTick('cuenta', 1_000_250), 765, 'sin animaciones, los segundos siguen');
  });

  it('cada momento cabe y dice lo del borrador', () => {
    const look = (proto, timer, extra) => { const d = {}; if (proto === 'cuentaFin') state.ringing = timer; else state.timer = timer; mod.feedActivity(proto, d, NOW); return drawn(proto, { ...d, ...extra }); };
    const said = (seen, ...parts) => { for (const part of parts) assert.ok(seen.words.join('').includes(part), `${part} en ${seen.words.join('|')}`); };
    const closed = look('cuenta', running(347_000));
    said(closed, '10:42', '5:47');
    assert.deepEqual(closed.hits, []);
    const open = look('cuentaAbierta', running(347_000));
    said(open, 'Pasta · 10 min', '5:47', '+1');
    assert.deepEqual(open.hits.map((b) => b.id), ['more', 'pause', 'stop']);
    assert.deepEqual(look('cuentaAbierta', alarm(40 * MIN)).hits.map((b) => b.id), ['stop'], 'una alarma solo se quita');
    const end = look('cuentaFin', ringing());
    said(end, '¡Tiempo!', 'Pasta · 10 min', 'Repetir', 'Listo');
    said(look('cuentaFin', ringing({ kind: 'alarm', title: '¡Son las 7:00!', name: 'Alarma · 7:00', again: '+5 min' })), '¡Son las 7:00!', '+5 min');
    const note = {}; mod.feedActivity('cuentaAviso', note, NOW);
    said(drawn('cuentaAviso', note), 'Temporizador de 10 min', 'Te aviso a las 4:28');
    for (const [proto, timer] of [['cuentaAbierta', running(5 * 3600_000, { name: 'Sacar la ropa de la lavadora del patio · 5 h' })], ['cuentaFin', ringing({ name: 'Sacar la ropa de la lavadora del patio · 5 h' })], ['cuentaAbierta', running(MIN)], ['cuentaFin', ringing()]]) {
      const seen = look(proto, timer);
      assert.ok(seen.w <= 460, `${proto}: ${seen.w}`);
      for (const b of seen.hits) assert.ok(b.x > 90 && b.y >= 0 && b.x + b.w <= seen.w && b.y + b.h <= seen.h, `${proto} ${b.id}`);
    }
  });
});

describe('temporizador: el panel, la burbuja y los ajustes', () => {
  it('la fila de Focus cabe con una, dos o tres tarjetitas', () => {
    const { h, w } = M.SHAPES.panelFocus;
    for (const n of [1, 2, 3]) {
      const row = M.H.timerChips(w, n);
      assert.equal(row.length, n);
      for (const r of row) assert.ok(r.x >= 20 && r.x + r.w <= w - 20 && r.y >= h - 14 && r.y + r.h <= h + M.H.CHIPS_H - 8);
      row.slice(1).forEach((r, i) => assert.ok(r.x >= row[i].x + row[i].w + 4));
    }
    const panel = read('renderer/modules/michi-panel.js');
    assert.match(panel, /key: `fo:pause:\$\{q\.id\}`.*timerAction\(q\.id, 'toggle'\)/);
    assert.match(panel, /key: 'fo:timers'.*fullView = 'focus'/, '«+2 más» abre la lista entera');
  });

  it('la página tiene la burbuja, la pastilla fuera de la isla y la lista', () => {
    const html = read('renderer/index.html');
    const bubbles = html.slice(html.indexOf('id="bubble-pomodoro"'));
    assert.ok(bubbles.indexOf('id="bubble-timer"') > 0 && bubbles.indexOf('id="bubble-timer"') < bubbles.indexOf('id="bubble-terminal"'), 'en el orden en que entran');
    assert.ok(html.indexOf('id="timer-pill"') > html.indexOf('id="bubble-terminal"'), 'en el lienzo no se ve nada de dentro de #island');
    for (const id of ['timer-pill-title', 'timer-pill-sub', 'timer-pill-again', 'focus-timers', 'focus-timers-list']) assert.ok(html.includes(`id="${id}"`), id);
    const css = read('renderer/michi-ideas.css');
    assert.match(css, /\.timer-pill\[hidden\] \{ display: none; \}/);
    assert.match(css, /data-reduce-motion="true"\] \.timer-pill[^{]*\{ animation: none; \}/);
    assert.match(read('renderer/styles.css'), /\.bubble\[data-kind="timer"\] \{ --bubble-tint: #40c8e0; \}/);
  });

  it('«¡Tiempo!» manda en la isla menos en una llamada que entra, al soltar archivos o si la IA espera respuesta', () => {
    const island = read('renderer/modules/island.js');
    const body = island.slice(island.indexOf('function computeShape'));
    const at = (text) => { const i = body.indexOf(text); assert.ok(i > 0, text); return i; };
    const ring = at("if (state.ringing && !(state.ringing.quiet && state.ai.pending.length)) return 'timer'");
    assert.ok(at("return 'call'") < ring && at("return 'drop'") < ring);
    assert.ok(ring < at("return 'decision'") && ring < at("return 'alert'"));
    assert.match(island, /\['mini', 'bar', 'game-prompt', 'timer', 'pc'\]\.includes\(state\.shape\)/, 'al acercar el puntero no se abre el panel: son sus botones');
  });

  it('el sonido se puede quitar en la Casa', () => {
    assert.match(read('renderer/casa-clawd.html'), /id="setting-timerSound" data-key="timerSound" class="toggle-cb"/);
    assert.equal(require('../main/config').cleanConfig?.({})?.timerSound ?? /timerSound: true/.test(read('main/config.js')), true);
  });
});
