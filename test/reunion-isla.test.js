'use strict';

// La próxima reunión dibujada en la isla (idea 2): qué dice en cada momento, cuándo se
// abre sola, el botón «Unirse» y que el evento de la Agenda llegue como es.

const { describe, it, before, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const core = require('../main/plus/meeting-core');
const meeting = require('../main/plus/meeting');
const { M, read, pageModule, drawn } = require('./isla-ayuda');

const MIN = 60_000;
const START = new Date(2026, 11, 22, 16, 30).getTime();
const EVENT = { id: 'daily', title: 'Daily del equipo', time: '16:30', startMs: START, endMs: START + 15 * MIN, provider: 'Meet', canJoin: true };

describe('reunión: lo que llega de la Agenda', () => {
  afterEach(() => meeting.configureForTests(null));

  it('un evento sin hora de fin no la inventa', () => {
    const now = START - 5 * MIN;
    const open = core.view(core.pickEvent([{ id: 'a', title: 'Cita', startMs: START, endMs: 0 }], now));
    assert.equal(open.openEnd, true);
    assert.equal(open.canJoin, false);
    assert.equal('openEnd' in core.view(core.pickEvent([{ ...EVENT, location: 'https://meet.google.com/abc-defg-hij' }], now)), false);
  });

  it('si cambias la hora de fin o el enlace, la isla se entera', () => {
    const sent = [];
    let event = { ...EVENT, location: 'https://meet.google.com/abc-defg-hij' };
    meeting.configureForTests({ now: () => START - 5 * MIN, premium: () => true, settings: () => ({}), events: () => [event], send: (_, value) => sent.push(value) });
    meeting.tick();
    meeting.tick();
    assert.equal(sent.length, 1);
    event = { ...event, endMs: START + 45 * MIN };
    meeting.tick();
    event = { ...event, location: 'https://zoom.us/j/1234567890' };
    meeting.tick();
    assert.deepEqual(sent.map((view) => [view.endMs - START, view.provider]), [[15 * MIN, 'Meet'], [45 * MIN, 'Meet'], [45 * MIN, 'Zoom']]);
  });
});

describe('reunión: qué dice la isla en cada momento', () => {
  const plus = pageModule('renderer/modules/plus-meeting.js', { $: () => null, state: {}, updateShape() {}, window: {} }, ['meetingData', 'rangeText', 'countdownText']);
  const at = (ms, extra, options = { hour12: true }) => plus.meetingData({ ...EVENT, ...extra }, START + ms, options);

  it('la hora, con a. m. y p. m. solo donde hacen falta', () => {
    assert.equal(plus.rangeText(START, START + 15 * MIN, true), '4:30 – 4:45 p. m.');
    assert.equal(plus.rangeText(START - 5 * 60 * MIN, START - 4.25 * 60 * MIN, true), '11:30 a. m. – 12:15 p. m.');
    assert.equal(plus.rangeText(START, START + 15 * MIN, false), '16:30 – 16:45');
    assert.equal(plus.rangeText(START, 0, true), '4:30 p. m.');
    assert.equal(plus.rangeText(new Date(2026, 11, 22, 0, 5).getTime(), 0, true), '12:05 a. m.');
  });

  it('desde 10 minutos antes: cuánto falta, del color de la app', () => {
    const soon = at(-7.5 * MIN);
    assert.equal(soon.phase, 'soon');
    assert.equal(soon.value, 'en 8 min');
    assert.equal(soon.status, 'Empieza en 8 min');
    assert.equal(soon.sub, '4:30 – 4:45 p. m. · Google Meet');
    assert.equal(soon.join, true);
    assert.equal(soon.now, false);
    assert.notDeepEqual(at(-MIN * 5, { provider: 'Teams' }).c, soon.c);
    assert.equal(at(-5 * MIN, { provider: 'Zoom' }).sub, '4:30 – 4:45 p. m. · Zoom');
  });

  it('el último minuto cuenta los segundos y nunca dice 0:60', () => {
    assert.equal(at(-60_000).value, 'en 1 min');
    assert.equal(at(-59_400).value, 'en 1 min');
    assert.deepEqual([at(-48_000).phase, at(-48_000).value, at(-48_000).status], ['last', '0:48', 'Empieza en 0:48']);
    assert.equal(at(-200).value, '0:01');
  });

  it('a la hora: «Empieza ahora» con su brillo; después, hace cuánto empezó', () => {
    const now = at(500, { provider: 'Teams' });
    assert.deepEqual([now.phase, now.status, now.now, now.sub], ['on', 'Empieza ahora', true, '4:30 p. m. · Microsoft Teams']);
    const late = at(3.2 * MIN);
    assert.deepEqual([late.phase, late.status, late.value, late.now], ['on', 'Empezó hace 3 min', 'hace 3 min', false]);
  });

  it('sin videollamada: un calendario y sin botón', () => {
    const plain = at(-4 * MIN, { provider: '', canJoin: false, openEnd: true });
    assert.equal(plain.icon, 'cal');
    assert.equal(plain.join, false);
    assert.equal(plain.sub, '4:30 p. m.');
    assert.equal(plus.meetingData(null, START), null);
  });

  it('el botón dice cómo va', () => {
    assert.equal(at(0).label, 'Unirse');
    assert.equal(at(0, {}, { label: 'Abriendo…' }).label, 'Abriendo…');
  });
});

describe('reunión: se abre sola a la hora', () => {
  let clock, timers, page, elements, shapes, joined;
  /** Una página de mentira con su reloj: los avisos de tiempo se cumplen al adelantarlo. */
  beforeEach(() => {
    clock = START - 2 * MIN; timers = []; shapes = []; joined = [];
    const element = () => ({ textContent: '', dataset: {}, hidden: true, disabled: false, listeners: {}, setAttribute() {}, addEventListener(name, fn) { this.listeners[name] = fn; } });
    elements = { 'activity-meeting-title': element(), 'activity-meeting-time': element(), 'activity-meeting-join': element() };
    const state = { settings: {}, meeting: null, meetingOpenUntil: 0 };
    const later = (fn, ms, every) => { const timer = { fn, at: clock + ms, every }; timers.push(timer); return timer; };
    page = pageModule('renderer/modules/plus-meeting.js', {
      $: (id) => elements[id], state, updateShape: () => shapes.push(clock < state.meetingOpenUntil),
      window: { notch: { plus: { meeting: async () => ({ event: null }), meetingJoin: async (id) => { joined.push(id); return { ok: id === 'daily' }; }, onMeeting() {} } } },
      Date: class extends Date { static now() { return clock; } },
      setTimeout: (fn, ms) => later(fn, ms), setInterval: (fn, ms) => later(fn, ms, ms),
      clearTimeout: (timer) => { timers = timers.filter((other) => other !== timer); }, clearInterval: (timer) => { timers = timers.filter((other) => other !== timer); },
    }, ['initPlusMeeting']);
    page.state = state;
    page.ui = page.initPlusMeeting();
  });
  const pass = (ms) => {
    const end = clock + ms;
    for (;;) {
      const next = timers.filter((timer) => timer.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      clock = next.at;
      if (next.every) next.at += next.every; else timers = timers.filter((other) => other !== next);
      next.fn();
    }
    clock = end;
  };

  it('cinco segundos y una sola vez', () => {
    page.ui.set(EVENT);
    pass(2 * MIN - 100);
    assert.equal(page.state.meetingOpenUntil, 0, 'antes de la hora no');
    pass(200);
    assert.ok(page.state.meetingOpenUntil - clock > 4500 && page.state.meetingOpenUntil - clock <= 5000);
    assert.equal(shapes.at(-1), true);
    pass(5100);
    assert.equal(shapes.at(-1), false, 'y se vuelve a cerrar');
    const before_ = page.state.meetingOpenUntil;
    page.ui.set({ ...EVENT, endMs: EVENT.endMs + MIN }); // la Agenda la vuelve a mandar
    pass(1000);
    assert.equal(page.state.meetingOpenUntil, before_);
  });

  it('con «No molestar» no, y si Michi se abre tarde, tampoco', () => {
    page.state.settings.doNotDisturb = true;
    page.ui.set(EVENT);
    pass(2 * MIN + 1000);
    assert.equal(page.state.meetingOpenUntil, 0);
    page.state.settings.doNotDisturb = false;
    clock = START + 4 * MIN;
    page.ui.set({ ...EVENT, id: 'otra' });
    pass(1000);
    assert.equal(page.state.meetingOpenUntil, 0);
  });

  it('se va 10 minutos después de empezar', () => {
    page.ui.set({ ...EVENT, endMs: START + 60 * MIN });
    pass(2 * MIN + 9.9 * MIN);
    assert.equal(page.state.meeting.title, 'Daily del equipo');
    pass(0.2 * MIN);
    assert.equal(page.state.meeting, null);
    assert.equal(timers.filter((timer) => timer.every).length, 0, 'y ya no queda ningún contador andando');
  });

  it('«Unirse» abre una vez y cuenta cómo va', async () => {
    const join = elements['activity-meeting-join'];
    page.ui.set(EVENT);
    assert.equal(join.hidden, false);
    const event = { stopPropagation() {} };
    const first = join.listeners.click(event);
    assert.equal(join.textContent, 'Abriendo…');
    await join.listeners.click(event); // otro clic mientras abre no hace nada
    await first;
    assert.deepEqual(joined, ['daily']);
    pass(2300);
    assert.equal(join.textContent, 'Unirse');
    page.ui.set({ ...EVENT, id: 'rota' });
    await join.listeners.click(event);
    assert.equal(join.textContent, 'No se pudo');
  });
});

describe('reunión: la forma, los botones y el dibujo', () => {
  let state, clicked, mod, ritmo;
  before(async () => { ritmo = await import('../renderer/modules/lienzo-ritmo.js'); });
  beforeEach(() => {
    clicked = [];
    state = { shape: 'activity', settings: { hour12: true }, meeting: EVENT, meetingOpenUntil: 0 };
    const { meetingData } = pageModule('renderer/modules/plus-meeting.js', { $: () => null, state, updateShape() {}, window: {} }, ['meetingData']);
    mod = pageModule('renderer/modules/michi-actividades.js', {
      state, meetingData, drawData: () => null, finishData: () => null, window: {},
      document: { getElementById: (id) => (id === 'activity-meeting-join' ? { textContent: 'Unirse', click: () => clicked.push(id) } : null), querySelectorAll: () => [] },
    }, ['canOpen', 'pickActivity', 'feedActivity', 'pressActivity', 'isLively', 'OPEN_SHAPES']);
  });

  it('cerrada; abierta con el puntero o mientras se abre sola', () => {
    assert.equal(mod.pickActivity('meeting', false, 1000), 'reunion');
    assert.equal(mod.pickActivity('meeting', true, 1000), 'reunionAbierta');
    state.meetingOpenUntil = 6000;
    assert.equal(mod.pickActivity('meeting', false, 5999), 'reunionAbierta');
    assert.equal(mod.pickActivity('meeting', false, 6000), 'reunion');
    assert.equal(mod.pickActivity('pomodoro', false, 5999), 'temporizador', 'solo la reunión se abre sola');
    assert.equal(mod.canOpen('reunion'), true);
    assert.equal(mod.canOpen('reunionAbierta'), true, 'con el puntero encima se queda abierta');
    assert.ok(mod.OPEN_SHAPES.has('reunionAbierta'));
  });

  it('«Unirse» pulsa el botón de verdad', () => {
    const d = {};
    mod.feedActivity('reunionAbierta', d, START - 5 * MIN);
    assert.equal(d.meet.title, 'Daily del equipo');
    assert.equal(mod.pressActivity('reunionAbierta', 'join'), true);
    assert.equal(mod.pressActivity('reunion', 'join'), true);
    assert.deepEqual(clicked, ['activity-meeting-join', 'activity-meeting-join']);
    state.meeting = null;
    mod.feedActivity('reunion', d, START);
    assert.equal(d.meet.title, 'Daily del equipo', 'al irse se desvanece con lo último que decía');
  });

  it('el último minuto y al empezar se pinta fluido; antes, despacio', () => {
    assert.equal(mod.isLively('reunion', { meet: { phase: 'soon' } }), false);
    assert.equal(mod.isLively('reunion', { meet: { phase: 'last' } }), true);
    assert.equal(ritmo.calmFps('reunion', { resting: true, lively: false }), 15);
    assert.equal(ritmo.calmFps('reunion', { resting: true, lively: true }), 45);
    assert.equal(ritmo.canShrink('reunion'), true);
    assert.equal(ritmo.untilTick('reunion', 1_000_250), 765, 'sin animaciones, los segundos siguen');
  });

  it('cada momento cabe en la isla y «Unirse» sale solo cuando toca', () => {
    const { meetingData } = pageModule('renderer/modules/plus-meeting.js', { $: () => null, state: {}, updateShape() {}, window: {} }, ['meetingData']);
    const look = (proto, ms, extra, options) => drawn(proto, { meet: meetingData({ ...EVENT, ...extra }, START + ms, { hour12: true, ...options }) });
    assert.deepEqual(look('reunion', -8 * MIN).hits, []);
    assert.deepEqual(look('reunion', -30_000).hits, []);
    const on = look('reunion', 3 * MIN);
    assert.deepEqual(on.hits.map((b) => b.id), ['join']);
    assert.ok(on.words.includes('Unirse') && on.words.includes('10:42'), on.words.join('|'));
    const open = look('reunionAbierta', -8 * MIN);
    assert.ok(open.words.includes('Daily del equipo') && open.words.includes('Empieza en 8 min') && open.words.includes('4:30 – 4:45 p. m. · Google Meet'), open.words.join('|'));
    for (const label of ['Unirse', 'Abriendo…', 'No se pudo']) {
      for (const [proto, ms] of [['reunion', 3 * MIN], ['reunionAbierta', -8 * MIN]]) {
        const it_ = look(proto, ms, {}, { label });
        assert.ok(it_.words.includes(label), it_.words.join('|'));
        for (const b of it_.hits) assert.ok(b.x > 60 && b.y >= 0 && b.x + b.w <= it_.w && b.y + b.h <= it_.h);
      }
    }
    assert.deepEqual(look('reunionAbierta', 0, { provider: '', canJoin: false }).hits, []);
    assert.ok(look('reunionAbierta', 0, { title: 'Un título larguísimo '.repeat(6) }).w <= 420);
  });

  it('con el puntero en «Unirse» la isla cerrada no se abre: el botón se escaparía', () => {
    const lienzo = read('renderer/modules/michi-lienzo.js');
    assert.match(lienzo, /if \(onButton\(\)\) \{ liveOpen = setTimeout\(openLive, 160\); return; \}/);
    assert.match(lienzo, /addEventListener\('pointermove', armOpen\)/, 'si la isla cambió con el puntero encima, se abre al moverlo');
    assert.ok(M.SHAPES.reunion && M.SHAPES.reunionAbierta);
  });
});
