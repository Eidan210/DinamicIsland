'use strict';

// Temporizador y alarmas rápidas (idea 3): lo que se entiende al pedirlo y lo que hace
// el motor, con un reloj de mentira (nada espera de verdad).

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const core = require('../main/timers-core');
const voice = require('../main/hey-michi-core');
const { createTimers } = require('../main/timers');

const TUESDAY = new Date(2026, 11, 22, 16, 18).getTime(); // martes 22, 4:18 p. m.
const MIN = 60_000;
const HOUR = 60 * MIN;

/** Lo que entiende Michi, sin el nombre de la acción. */
const ask = (text, now = TUESDAY) => voice.parseCommand(text, { now });
const seconds = (text) => { const r = ask(text); return r?.command === 'start' ? r.seconds : null; };
const alarmAt = (text, now = TUESDAY) => { const r = ask(text, now); return r?.command === 'alarm' ? new Date(core.nextAt(r, now)).toLocaleString('sv') : null; };

describe('temporizador: lo que se entiende', () => {
  it('cuánto dura, con cifras o con palabras', () => {
    const cases = {
      'Hey Michi, 10 minutos': 600, 'diez minutos': 600, 'cuarenta y cinco minutos': 2700, 'ciento veinte segundos': 120,
      'media hora': 1800, 'hora y media': 5400, 'una hora y cuarto': 4500, 'tres cuartos de hora': 2700, 'dos horas y media': 9000,
      '1 hora 20 minutos': 4800, '1h20': 4800, '1.5 horas': 5400, '2,5 minutos': 150, 'un minuto y medio': 90, '1:30 minutos': 90,
      'pon un temporizador de 10 minutos': 600, 'ponme un temporizador de media hora': 1800, 'avísame en 5 minutos': 300,
      'quiero que me avises en 5 minutos': 300, 'en 10 minutos avísame': 600, 'pon una alarma en 10 minutos': 600, 'temporizador de 5': 300,
      'veinte minutos por favor': 1200, 'timer 10 min': 600,
    };
    for (const [text, expected] of Object.entries(cases)) assert.equal(seconds(text), expected, text);
  });

  it('el nombre, con sus tildes, antes o después', () => {
    const cases = {
      '10 minutos para la pasta': 'Pasta', 'pon un temporizador para el té de 3 minutos': 'Té', 'temporizador té verde 3 minutos': 'Té verde',
      'recuérdame en 20 minutos llamar a mamá': 'Llamar a mamá', 'recuérdame sacar la pizza en 15 minutos': 'Sacar la pizza',
      'en 10 minutos recuérdame sacar la basura': 'Sacar la basura', 'un temporizador de dos minutos para los huevos': 'Huevos',
      '10 minutos': '', 'pon veinte minutos porfa': '',
    };
    for (const [text, expected] of Object.entries(cases)) assert.equal(ask(text)?.label, expected, text);
  });

  it('una alarma sin decir mañana o tarde es la próxima que toque', () => {
    assert.equal(alarmAt('pon una alarma a las 7'), '2026-12-22 19:00:00');
    assert.equal(alarmAt('pon una alarma a las 7', TUESDAY + 7 * HOUR), '2026-12-23 07:00:00');
    assert.equal(alarmAt('alarma a las 7 y media de la mañana'), '2026-12-23 07:30:00');
    assert.equal(alarmAt('alarma a las 8 menos cuarto'), '2026-12-22 19:45:00');
    assert.equal(alarmAt('alarma a las 17:30'), '2026-12-22 17:30:00');
    assert.equal(alarmAt('alarma a las 7 a.m.'), '2026-12-23 07:00:00');
    assert.equal(alarmAt('despiértame mañana a las 6 y media'), '2026-12-23 06:30:00');
    assert.equal(alarmAt('pon una alarma mañana por la mañana a las 9'), '2026-12-23 09:00:00');
    assert.equal(alarmAt('mañana a las 7 despiértame'), '2026-12-23 07:00:00');
    assert.equal(alarmAt('alarma el viernes a las 6 de la tarde para el cine'), '2026-12-25 18:00:00');
    assert.equal(alarmAt('alarma al mediodía'), '2026-12-23 12:00:00');
    assert.equal(ask('alarma a las 7 de la tarde para llamar a mamá').label, 'Llamar a mamá');
  });

  it('quitar, pausar, sumar y preguntar', () => {
    const pick = ({ action, ...rest }) => rest;
    assert.deepEqual(pick(ask('cancela el temporizador de la pasta')), { command: 'cancel', label: 'Pasta', kind: 'timer', all: false });
    assert.deepEqual(pick(ask('borra todas las alarmas')), { command: 'cancel', label: '', kind: 'alarm', all: true });
    assert.equal(ask('quita la alarma de las 7').time, '07:00');
    assert.equal(ask('quita el temporizador de 10 minutos').seconds, 600);
    assert.equal(ask('pausa el temporizador').command, 'pause');
    assert.equal(ask('continúa el temporizador').command, 'resume');
    assert.equal(ask('cuánto falta').command, 'left');
    assert.deepEqual(pick(ask('ponle 2 minutos más')), { command: 'add', label: '', seconds: 120 });
  });

  it('si falta un dato, dice cuál', () => {
    assert.match(ask('pon un temporizador').text, /10 minutos/);
    assert.match(ask('pon una alarma').text, /alarma a las 7/);
    assert.match(ask('temporizador de 30 horas').text, /24 horas/);
    assert.match(ask('alarma todos los días a las 7').text, /una sola vez/);
  });

  it('lo que ya hacían la música, Focus y las tareas sigue igual', () => {
    assert.deepEqual(ask('pausa'), { action: 'media', command: 'pause' });
    assert.deepEqual(ask('para'), { action: 'media', command: 'pause' });
    assert.deepEqual(ask('sigue'), { action: 'media', command: 'play' });
    assert.deepEqual(ask('empieza focus'), { action: 'focus', command: 'start' });
    assert.deepEqual(ask('pausa el pomodoro'), { action: 'focus', command: 'stop' });
    assert.equal(ask('pon 10 minutos de focus'), null);
    assert.equal(ask('recuérdame llamar a mamá a las 5').action, 'task');
    assert.equal(ask('busca el archivo de 10 minutos').action, 'find');
    for (const text of ['cuánto falta para navidad', 'cuántos minutos tiene una hora', 'apaga el computador en 10 minutos', 'escríbele a Juan que llego en 10 minutos']) assert.equal(ask(text), null, text);
  });

  it('la IA también puede pedirlo, pero solo con datos que valgan', () => {
    assert.deepEqual(voice.validateAction({ action: 'timer', command: 'start', seconds: 600, text: 'pasta' }), { action: 'timer', command: 'start', label: 'Pasta', seconds: 600 });
    assert.equal(voice.validateAction({ action: 'timer', command: 'start', seconds: 0 }), null);
    assert.equal(voice.validateAction({ action: 'timer', command: 'start', seconds: 90_000 }), null);
    assert.equal(voice.validateAction({ action: 'timer', command: 'alarm', time: '25:00' }), null);
    assert.equal(voice.validateAction({ action: 'timer', command: 'shutdown' }), null);
    assert.ok(voice.aiSchema().required.includes('seconds'));
  });
});

describe('temporizador: lo que se lee', () => {
  it('duraciones, horas y confirmaciones', () => {
    assert.deepEqual([600, 5400, 90, 45, 3600].map(core.durationText), ['10 min', '1 h 30 min', '1 min 30 s', '45 s', '1 h']);
    assert.deepEqual([600, 5400, 60, 61].map(core.durationWords), ['10 minutos', '1 hora y 30 minutos', '1 minuto', '1 minuto y 1 segundo']);
    assert.deepEqual([347_000, 3_907_000, 200].map(core.countText), ['5:47', '1:05:07', '0:01']);
    const timer = { kind: 'timer', label: '', durationMs: 10 * MIN, endsAt: TUESDAY + 10 * MIN };
    assert.deepEqual(core.confirmText(timer, TUESDAY, true), { title: 'Temporizador de 10 min', sub: 'Te aviso a las 4:28' });
    assert.deepEqual(core.confirmText({ ...timer, label: 'Pasta' }, TUESDAY, false), { title: 'Pasta · 10 min', sub: 'Te aviso a las 16:28' });
    const seven = new Date(2026, 11, 22, 19, 0).getTime();
    assert.deepEqual(core.confirmText({ kind: 'alarm', label: '', endsAt: seven }, TUESDAY, true), { title: 'Alarma a las 7:00 p. m.', sub: 'Suena en 2 h 42 min' });
    assert.deepEqual(core.confirmText({ kind: 'alarm', label: 'Gimnasio', endsAt: seven + 12 * HOUR }, TUESDAY, true), { title: 'Gimnasio · 7:00 a. m.', sub: 'Mañana · faltan 14 h 42 min' });
    assert.equal(core.confirmText({ kind: 'alarm', label: '', endsAt: new Date(2026, 11, 23, 1, 5).getTime() }, TUESDAY, true).title, 'Alarma a la 1:05 a. m.');
  });
});

// -----------------------------------------------------------------------------
//  El motor
// -----------------------------------------------------------------------------

/** Un equipo de mentira: el reloj solo avanza cuando la prueba lo dice. */
function bench(options = {}) {
  let clock = TUESDAY;
  let timer = null;
  const log = { sent: [], notes: [], notices: [], banners: [], closed: 0, wakeups: 0 };
  const settings = { hour12: true, ...options.settings };
  const box = { data: options.stored ?? null };
  const deps = {
    now: () => clock,
    setTimeout: (fn, ms) => { timer = { fn, at: clock + ms }; return timer; },
    clearTimeout: () => { timer = null; },
    settings: () => settings,
    send: (channel, payload) => { if (channel === 'timers:note') log.notes.push(payload); else log.sent.push(payload.timers); },
    read: () => box.data,
    write: (data) => { box.data = JSON.parse(JSON.stringify(data)); },
    systemDnd: () => options.dnd ?? Promise.resolve(false),
    hidden: () => options.hidden === true,
    notify: (text, onClick) => { log.banners.push({ ...text, onClick }); return { close: () => { log.closed += 1; } }; },
    notice: (notice) => log.notices.push(notice),
    focusLeft: () => options.focusLeft ?? null,
  };
  const timers = createTimers(deps);
  timers.init();
  return {
    timers, log, settings, box,
    /** Avanza el reloj disparando lo que toque, como haría Node. */
    async pass(ms) {
      const end = clock + ms;
      while (timer && timer.at <= end) {
        const due = timer;
        clock = Math.max(clock, due.at);
        timer = null;
        log.wakeups += 1;
        due.fn();
        await Promise.resolve();
      }
      clock = end;
      await new Promise((resolve) => setImmediate(resolve));
    },
    /** El equipo duerme: el reloj avanza, pero nada se dispara. */
    sleep(ms) { clock += ms; },
    now: () => clock,
    state: () => timers.getState().timers,
    armed: () => timer && timer.at - clock,
  };
}

describe('temporizador: el motor', () => {
  it('«10 minutos para la pasta»: confirma, cuenta y suena', async () => {
    const b = bench();
    const reply = b.timers.command(ask('10 minutos para la pasta'));
    assert.equal(reply, 'Pasta: 10 minutos. Te aviso a las 4:28.');
    assert.deepEqual(b.log.notes, [{ title: 'Pasta · 10 min', sub: 'Te aviso a las 4:28', done: true }]);
    const [timer] = b.state();
    assert.deepEqual([timer.status, timer.name, timer.endsAt - TUESDAY, timer.totalMs], ['running', 'Pasta · 10 min', 10 * MIN, 10 * MIN]);
    await b.pass(10 * MIN - 1000);
    assert.equal(b.state()[0].status, 'running');
    await b.pass(1000);
    const [done] = b.state();
    assert.deepEqual([done.status, done.title, done.again, done.sound, done.quiet], ['ringing', '¡Tiempo!', 'Repetir', true, false]);
    assert.equal(b.timers.isRinging(), true);
    b.timers.act(done.id, 'done');
    assert.deepEqual(b.state(), []);
    assert.equal(b.armed(), null, 'sin cuentas no queda nada despierto');
  });

  it('no manda nada cada segundo: la página cuenta sola', async () => {
    const b = bench();
    b.timers.start({ seconds: 3600 });
    const before = b.log.sent.length;
    await b.pass(50 * MIN);
    assert.equal(b.log.sent.length, before);
    assert.ok(b.log.wakeups <= 51, 'se despierta como mucho una vez por minuto');
  });

  it('«+1», pausar y seguir', async () => {
    const b = bench();
    b.timers.start({ seconds: 300 });
    const { id } = b.state()[0];
    b.timers.act(id, 'add');
    assert.deepEqual([b.state()[0].endsAt - b.now(), b.state()[0].totalMs, b.state()[0].name], [6 * MIN, 6 * MIN, 'Temporizador · 5 min']);
    await b.pass(2 * MIN);
    b.timers.act(id, 'toggle');
    assert.deepEqual([b.state()[0].status, b.state()[0].remainingMs, b.state()[0].endsAt], ['paused', 4 * MIN, null]);
    await b.pass(HOUR);
    assert.equal(b.state()[0].status, 'paused');
    b.timers.act(id, 'toggle');
    assert.equal(b.state()[0].endsAt - b.now(), 4 * MIN);
    await b.pass(4 * MIN);
    assert.equal(b.state()[0].status, 'ringing');
    b.timers.act(id, 'repeat');
    assert.deepEqual([b.state()[0].status, b.state()[0].endsAt - b.now(), b.state()[0].totalMs], ['running', 5 * MIN, 5 * MIN]);
  });

  it('varias a la vez: primero la que antes termina; las pausadas, al final', async () => {
    const b = bench();
    b.timers.start({ seconds: 600, label: 'pasta' });
    b.timers.start({ seconds: 120, label: 'té' });
    b.timers.start({ seconds: 60, label: 'huevo' });
    b.timers.act(b.state()[0].id, 'toggle');
    assert.deepEqual(b.state().map((timer) => timer.label), ['Té', 'Pasta', 'Huevo']);
    assert.equal(b.timers.command(ask('cuánto falta')), 'Quedan 2:00 de Té y 10:00 de Pasta y 1:00 de Huevo.');
    assert.deepEqual(b.log.notes.at(-1), { title: 'Quedan 2:00', sub: 'Té · 2 min', done: false });
    b.timers.command(ask('cancela el temporizador de la pasta'));
    assert.deepEqual(b.state().map((timer) => timer.label), ['Té', 'Huevo']);
    assert.equal(b.timers.command(ask('cancela los temporizadores')), 'Quité 2 temporizadores.');
    assert.deepEqual(b.state(), []);
    assert.equal(b.timers.command(ask('cancela el temporizador')), 'No hay ningún temporizador en marcha.');
  });

  it('una alarma espera y sale en la isla en su última hora; el segundo botón son 5 minutos más', async () => {
    const b = bench();
    assert.equal(b.timers.command(ask('alarma a las 7 para el gimnasio')), 'Gimnasio · 7:00 p. m. Suena en 2 h 42 min.');
    const [alarm] = b.state();
    assert.equal(new Date(alarm.showFrom).getHours(), 18);
    b.timers.command(ask('alarma a las 7'));
    assert.equal(b.state().length, 1, 'la misma alarma dos veces es una sola');
    const before = b.log.sent.length;
    await b.pass(HOUR + 42 * MIN);
    assert.equal(b.log.sent.length, before + 1, 'avisa a la página de que ya toca verla');
    await b.pass(HOUR);
    const [ringing] = b.state();
    assert.deepEqual([ringing.status, ringing.title, ringing.again, ringing.name], ['ringing', '¡Son las 7:00!', '+5 min', 'Gimnasio · 7:00 p. m.']);
    b.timers.act(ringing.id, 'repeat');
    assert.deepEqual([b.state()[0].status, b.state()[0].endsAt - b.now(), b.state()[0].totalMs], ['running', 5 * MIN, 5 * MIN]);
    await b.pass(5 * MIN);
    assert.equal(b.state()[0].title, '¡Son las 7:05!');
  });

  it('se guarda: si Michi se cierra y vuelve, sigue donde iba', async () => {
    const b = bench();
    b.timers.start({ seconds: 600, label: 'pasta' });
    b.timers.start({ seconds: 900 });
    b.timers.act(b.state()[1].id, 'toggle');
    b.timers.shutdown();
    const saved = b.box.data;
    assert.equal(saved.version, 1);
    const again = bench({ stored: saved });
    assert.deepEqual(again.state().map((timer) => [timer.label, timer.status]), [['Pasta', 'running'], ['', 'paused']]);
    assert.equal(again.state()[0].endsAt, TUESDAY + 10 * MIN);
    await again.pass(10 * MIN);
    assert.equal(again.state()[0].status, 'ringing');
  });

  it('un archivo roto o con datos raros no rompe nada', () => {
    for (const stored of [null, 'hola', { timers: 'x' }, { timers: [null, {}, { id: 'a', durationMs: 'x' }, { id: '../x', durationMs: 1000, endsAt: 5 }, { id: 'b', kind: 'alarm', status: 'paused', durationMs: 1000, remainingMs: 5 }] }]) {
      assert.deepEqual(bench({ stored }).state(), []);
    }
  });

  it('el equipo dormía: si acabó hace un momento, suena; si hace rato, solo lo cuenta', async () => {
    const b = bench();
    b.timers.start({ seconds: 600, label: 'pasta' });
    b.sleep(12 * MIN);
    b.timers.tick(); // despierta
    assert.equal(b.state()[0].status, 'ringing');
    b.timers.act(b.state()[0].id, 'done');
    b.timers.start({ seconds: 600, label: 'té' });
    b.sleep(HOUR);
    b.timers.tick();
    assert.deepEqual(b.state(), []);
    assert.equal(b.log.notices.length, 1);
    assert.equal(b.log.notices[0].title, 'Té terminó a las 4:40 p. m.');
  });

  it('con «No molestar» de Michi o de Windows no suena, pero se ve; apagar el sonido lo calla ya', async () => {
    for (const options of [{ settings: { doNotDisturb: true } }, { settings: { timerSound: false } }, { dnd: Promise.resolve(true) }]) {
      const b = bench(options);
      b.timers.start({ seconds: 5 });
      await b.pass(5000);
      assert.deepEqual([b.state()[0].status, b.state()[0].sound], ['ringing', false]);
    }
    const ignored = bench({ dnd: Promise.resolve(true), settings: { respectSystemDnd: false } });
    ignored.timers.start({ seconds: 5 });
    await ignored.pass(5000);
    assert.equal(ignored.state()[0].sound, true);
    ignored.settings.doNotDisturb = true;
    ignored.timers.onSettingsChanged();
    assert.equal(ignored.state()[0].sound, false);
  });

  it('si el ayudante de Windows falla, suena igual', async () => {
    const b = bench({ dnd: Promise.reject(new Error('sin ayudante')) });
    b.timers.start({ seconds: 5 });
    await b.pass(5000);
    assert.equal(b.state()[0].sound, true);
  });

  it('a los 10 minutos deja de sonar, pero la tarjeta se queda', async () => {
    const b = bench();
    b.timers.start({ seconds: 5 });
    await b.pass(5000);
    await b.pass(10 * MIN);
    assert.deepEqual([b.state()[0].status, b.state()[0].quiet], ['ringing', true]);
    assert.equal(b.armed(), null);
  });

  it('con la isla escondida sale una notificación de Windows, suena solo un rato y pulsarla es «Listo»', async () => {
    const b = bench({ hidden: true });
    b.timers.start({ seconds: 5, label: 'pasta' });
    await b.pass(5000);
    assert.deepEqual([b.log.banners[0].title, b.log.banners[0].body], ['¡Tiempo!', 'Pasta · 5 s']);
    assert.equal(b.state()[0].quiet, false);
    await b.pass(20_000);
    assert.equal(b.state()[0].quiet, true);
    b.log.banners[0].onClick();
    assert.deepEqual(b.state(), []);
    assert.equal(b.log.closed, 1);
  });

  it('mientras suena, «para», «repite» y «quita la alarma» van para lo que suena', async () => {
    const b = bench();
    b.timers.start({ seconds: 60, label: 'pasta' });
    b.timers.alarm({ time: '19:00' });
    await b.pass(MIN);
    assert.deepEqual(core.parseRinging('para'), { action: 'timer', command: 'done' });
    assert.equal(b.timers.command(core.parseRinging('repite')), 'Pasta · 1 min: vuelvo a contar.');
    await b.pass(MIN);
    b.timers.command(ask('apaga la alarma'));
    assert.deepEqual(b.state().map((timer) => timer.kind), ['alarm'], 'quita la que suena, no la de las 7');
    b.timers.command(ask('quita la alarma de las 7'));
    assert.deepEqual(b.state(), []);
  });

  it('«cuánto falta» sin temporizador cuenta lo que queda de Focus', () => {
    const b = bench({ focusLeft: 12 * MIN + 5000 });
    assert.equal(b.timers.command(ask('cuánto falta')), 'Quedan 13 minutos de Focus.');
    assert.deepEqual(b.log.notes.at(-1), { title: 'Quedan 12:05', sub: 'Focus', done: false });
  });

  it('hay un tope de cuentas y lo dice', () => {
    const b = bench();
    for (let i = 0; i < core.MAX_TIMERS; i++) assert.equal(b.timers.start({ seconds: 60 + i }).ok, true);
    const extra = b.timers.start({ seconds: 600 });
    assert.equal(extra.ok, false);
    assert.match(extra.error, /20 cuentas/);
    assert.equal(b.state().length, core.MAX_TIMERS);
  });
});

describe('Hey Michi y la paleta con el temporizador', () => {
  const hey = require('../main/hey-michi');
  let calls;
  let ringing;
  beforeEach(() => {
    calls = [];
    ringing = false;
    hey.configureForTests({
      settings: () => ({ heyMichiAi: false }), premium: () => true, now: () => TUESDAY, sendToRenderer() {}, addNotice: (notice) => calls.push(['aviso', notice.text]),
      media: (command) => calls.push(['música', command]), timers: (action) => { calls.push(['timer', action.command, action.seconds ?? null]); return 'Hecho.'; }, timerRinging: () => ringing,
    });
  });

  it('lo pide a los temporizadores y repite lo que contestan', async () => {
    assert.deepEqual(await hey.askMichi('10 minutos para la pasta'), { ok: true, reply: 'Hecho.' });
    assert.deepEqual(calls, [['timer', 'start', 600], ['aviso', 'Hecho.']]);
  });

  it('«para» pausa la música, salvo que algo esté sonando', async () => {
    await hey.askMichi('para');
    ringing = true;
    await hey.askMichi('para');
    assert.deepEqual(calls.filter(([what]) => what !== 'aviso'), [['música', 'pause'], ['timer', 'done', null]]);
    hey.configureForTests(null);
  });
});
