'use strict';

// Los avisos vivos de la isla: qué escena toca para cada uno, con qué datos, qué hace
// «Ya tomé» y que el dibujo quepa con textos cortos, largos y sin movimiento.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { M, read, pageModule, drawn, fakeCtx } = require('./isla-ayuda.js');

function scenes(over = {}) {
  const calls = [];
  const given = {
    state: { shape: 'alert', alertNotice: null, battery: { level: 0.18, charging: false }, settings: { greetingName: 'Eidan', hour12: true }, ...over.state },
    showAlert: (ms) => calls.push(['alert', ms]),
    updateShape() {},
    drawSymbol() {},
    document: { querySelectorAll: () => over.buttons || [] },
    window: { notch: { water: { drink: over.drink || (async () => ({ consumedMl: 1000 })) } } },
  };
  return { ...pageModule('renderer/modules/michi-avisos.js', given, ['noticeScene', 'dayColumns', 'hourText', 'feedScene', 'pickScene', 'pressScene', 'pourLeft', 'isScene']), state: given.state, calls };
}

const water = { key: 'water:reminder', kind: 'water', tone: 'info', title: 'Hora de tomar agua', text: '750/2000 ml', detail: { ml: 750, target: 2000, cup: 250 } };

describe('qué escena toca', () => {
  const { noticeScene, dayColumns, hourText } = scenes();
  const at = (notice, ctx) => noticeScene({ tone: 'info', title: 'T', text: '', key: '', ...notice }, { name: 'Eidan', hour12: true, level: 0.18, ...ctx });

  it('cada aviso va a la suya', () => {
    assert.deepEqual(at(water), ['avisoAgua', { title: water.title, title2: '¡Bien ahí!', from: 750, to: 1000, target: 2000, button: 'Ya tomé' }]);
    assert.equal(at({ ...water, key: 'water:goal', text: '', detail: { target: 2000 } })[1].done, true);
    assert.deepEqual(at({ kind: 'battery', tone: 'warning', title: 'Batería baja', text: 'Queda un 18 %. Conecta el cargador.' })[1], { title: 'Batería baja', sub: 'Queda un 18 %', level: 0.18, charging: false });
    assert.deepEqual(at({ kind: 'calendar', key: 'calendar:1', title: 'Agenda · Clase', text: 'Empieza en 10 min · 17:30', detail: { title: 'Clase', time: '17:30' } }), ['avisoAgenda', { title: 'Clase', sub: 'Empieza en 10 min', time: '5:30' }]);
    assert.deepEqual(at({ kind: 'schedule', title: 'Horario · Gimnasio', text: 'Son las 13:00', detail: { title: 'Gimnasio', time: '13:00' } })[1], { title: 'Gimnasio', sub: 'Es la 1:00', time: '1:00' });
    assert.equal(at({ kind: 'task', tone: 'danger' })[1].urgent, true);
    assert.equal(at({ kind: 'wellbeing', key: 'wellbeing:eyes' })[0], 'avisoVista');
    assert.equal(at({ kind: 'wellbeing', key: 'wellbeing:posture' })[0], 'avisoPostura');
    assert.deepEqual(at({ kind: 'mood', key: 'mood:late', text: 'Ya es tarde. ¿Lo dejamos por hoy?' }), ['avisoTarde', { title: 'Ya es tarde, Eidan', sub: '¿Lo dejamos por hoy?' }]);
    assert.equal(at({ kind: 'mood', key: 'mood:late', text: 'x' }, { name: '' })[1].title, 'Ya es tarde');
    for (const [tone, want] of [['success', 'ok'], ['warning', 'ojo'], ['danger', 'error'], ['info', 'info']]) assert.equal(at({ kind: 'plugin', tone })[1].tone, want);
  });

  it('los que ya tienen su dibujo no cambian', () => {
    for (const kind of ['windows-notification', 'airpods', 'headphones', 'live', 'chat', 'call']) assert.equal(at({ kind }), null, kind);
    assert.equal(at({ kind: 'otro', variant: 'notification' }), null);
    assert.equal(noticeScene(null), null);
  });

  it('las horas siguen tu formato', () => {
    assert.equal(hourText('08:00', false), '8:00');
    assert.equal(hourText('17:30', false), '17:30');
    assert.equal(hourText('17:30', true), '5:30');
    assert.equal(hourText('00:15', true), '12:15');
  });

  it('«Tu día» en columnas, solo con lo que hay', () => {
    const cols = dayColumns({ weather: { temp: 19, label: 'Despejado', icon: 'sun', night: true }, event: { title: 'Clase de Java con el grupo', time: '08:00', count: 3 }, tasks: { open: 1, urgent: 1 } }, true);
    assert.deepEqual(cols.map((c) => [c.icon, c.big, c.small]), [['moon', '19°', 'Despejado'], [undefined, '8:00', 'Clase de Java… +2'], [undefined, '1', 'tarea · 1 urgente']]);
    assert.equal(dayColumns({ event: { title: 'Festivo', allDay: true, count: 1 } })[0].big, 'Hoy');
    assert.deepEqual(dayColumns({ total: '6 h', apps: [{ label: 'VS Code', time: '3 h' }] }).map((c) => c.big), ['6 h', '3 h']);
    assert.equal(at({ kind: 'summary', title: 'Buenos días', text: 'Agenda libre hoy', detail: {} })[0], 'avisoSimple', 'un solo dato se lee como una frase');
  });
});

describe('«Ya tomé»', () => {
  const open = (over) => { const s = scenes(over); s.state.alertNotice = { ...water }; assert.equal(s.pickScene(), 'avisoAgua'); const d = {}; s.feedScene('avisoAgua', d); return { ...s, d, cup: d.av.avisoAgua }; };

  it('suma el vaso una sola vez, sube el nivel y deja tiempo para verlo', async () => {
    let drinks = 0;
    const s = open({ drink: async () => { drinks += 1; return { consumedMl: 1050 }; } });
    assert.equal(s.pressScene('avisoAgua', 'drink', s.d, 5), true);
    assert.equal(s.pressScene('avisoAgua', 'drink', s.d, 5.1), true);
    await new Promise(setImmediate);
    assert.equal(drinks, 1);
    assert.equal(s.cup.to, 1050, 'el nivel es el que guardó la app');
    assert.ok(s.cup.drankAt > 5 && s.pourLeft() > 0);
    assert.deepEqual(s.calls, [['alert', 2600]]);
  });

  it('si no se pudo guardar, el botón vuelve', async () => {
    const s = open({ drink: async () => { throw new Error('no'); } });
    s.pressScene('avisoAgua', 'drink', s.d, 5);
    await new Promise(setImmediate);
    assert.equal(s.cup.pressAt, null);
    assert.equal(s.pourLeft(), 0);
  });

  it('la meta espera a que se vea subir el agua', () => {
    assert.match(read('renderer/modules/notices.js'), /notice\.key === 'water:goal' \? pourLeft\(\) : 0/);
    assert.match(read('main/water.js'), /detail: \{ ml: waterData\.consumedMl, target: waterData\.targetMl, cup: waterData\.cupMl \}/);
  });
});

describe('los datos que pasan al dibujo', () => {
  it('otro aviso de la misma clase devuelve los de antes, para apagarlos con lo suyo', () => {
    const s = scenes(); const d = {};
    s.state.alertNotice = { kind: 'plugin', tone: 'success', title: 'Uno', text: '', key: 'a' };
    assert.equal(s.feedScene('avisoSimple', d), null);
    assert.equal(s.feedScene('avisoSimple', d), null, 'el mismo, en el cuadro siguiente');
    s.state.alertNotice = { kind: 'plugin', tone: 'danger', title: 'Dos', text: '', key: 'b' };
    assert.equal(s.feedScene('avisoSimple', d).title, 'Uno');
    assert.equal(d.av.avisoSimple.title, 'Dos');
    s.state.shape = 'pill';
    assert.equal(s.feedScene('avisoSimple', d), null);
    assert.equal(d.av.avisoSimple.title, 'Dos', 'mientras se va conserva los suyos');
  });

  it('los botones son los de verdad y dicen lo mismo que ellos', () => {
    let pressed = 0;
    const s = scenes({ buttons: [{ textContent: 'Ahorro de energía', click: () => { pressed += 1; } }] }); const d = {};
    s.state.alertNotice = { kind: 'battery', tone: 'danger', title: 'Batería muy baja', text: 'Queda un 8 %.', key: 'battery' };
    s.feedScene('bateria', d);
    assert.equal(d.av.bateria.button, 'Ahorro de energía');
    s.pressScene('bateria', 'aviso:0', d, 1);
    assert.equal(pressed, 1);
  });

  it('al enchufar, la carga de verdad', () => {
    const s = scenes({ state: { shape: 'charging', battery: { level: 0.82, charging: true } } }); const d = {};
    s.feedScene('bateria', d);
    assert.deepEqual([d.av.bateria.title, d.av.bateria.level, d.av.bateria.charging], ['Cargando', 0.82, true]);
  });
});

describe('el dibujo', () => {
  const LONG = 'Entregar el informe final de bases de datos avanzadas con los diagramas corregidos y la presentación del grupo';
  const DATA = {
    avisoTarde: { title: 'Ya es tarde', sub: '¿Lo dejamos por hoy?' }, avisoAgua: { title: 'Hora de tomar agua', from: 750, to: 1000, target: 2000, button: 'Ya tomé' },
    bateria: { title: 'Batería baja', sub: 'Queda un 18 %', level: 0.18, button: 'Ahorro de energía' }, avisoVista: { title: 'Descansa la vista', sub: 'Mira lejos' }, avisoPostura: { title: 'Revisa tu postura', sub: 'Espalda recta' },
    avisoTarea: { title: 'Es la hora de tu tarea', sub: 'Repasar' }, avisoAgenda: { title: 'Clase', sub: 'Empieza en 10 min', time: '8:00' }, avisoSimple: { title: 'Listo', sub: 'Todo guardado', tone: 'ok' },
  };

  it('cabe con textos cortos y larguísimos, con y sin movimiento', () => {
    for (const [proto, data] of Object.entries(DATA)) for (const long of [false, true]) for (const still of [false, true]) {
      const { w, words } = drawn(proto, { still, av: { [proto]: { ...data, ...(long && proto !== 'avisoAgua' ? { title: LONG, sub: LONG } : {}) } } });
      assert.ok(w >= 240 && w <= 456, `${proto} mide ${w}`);
      assert.ok(words.some((s) => s.startsWith(long && proto !== 'avisoAgua' ? 'Entregar' : data.title.slice(0, 6))), `${proto}: ${words}`);
    }
  });

  it('un error largo se lee en dos renglones y con botones no se pisan', () => {
    const { h, hits, w } = drawn('avisoSimple', { av: { avisoSimple: { title: 'No se pudo', sub: LONG, tone: 'error', buttons: ['Abrir', 'Mostrar'] } } });
    assert.equal(h, 80);
    assert.deepEqual(hits.map((r) => r.label), ['Abrir', 'Mostrar']);
    assert.ok(hits[0].x + hits[0].w <= hits[1].x && hits[1].x + hits[1].w <= w - 13);
  });

  it('los botones solo están cuando hacen algo', () => {
    const cup = (over) => M.H.actButtons('avisoAgua', 372, 76, { av: { avisoAgua: { ...DATA.avisoAgua, ...over } } }).map((r) => r.id);
    assert.deepEqual(cup({}), ['drink']);
    assert.deepEqual(cup({ pressAt: 3 }), []);
    assert.deepEqual(cup({ button: undefined, done: true }), []);
    assert.equal(M.H.actButtons('bateria', 372, 76, { av: { bateria: { level: 0.8, charging: true } } }).length, 0);
  });

  it('Michi viaja de su sitio a la escena y otro aviso igual entra sin cerrar la isla', () => {
    const { ctx } = fakeCtx();
    const isl = new M.Island(700, 6);
    const run = (n) => { for (let i = 0; i < n; i++) { isl.step(1 / 60); isl.draw(ctx); } };
    globalThis.document ||= { createElement: () => ({ getContext: () => fakeCtx().ctx }) };
    isl.data.av = { avisoSimple: { ...DATA.avisoSimple } };
    run(5); isl.set('avisoSimple'); run(60);
    const old = isl.data.av.avisoSimple;
    isl.data.av.avisoSimple = { title: 'Otro', sub: '', tone: 'error' };
    isl.again(old); run(5);
    assert.equal(isl.state, 'avisoSimple');
    assert.equal(isl.data.avPrev.avisoSimple, old);
    isl.set('reposo'); assert.equal(isl.data.avPrev, null); run(60);
  });
});

describe('el saludo', () => {
  const src = read('renderer/modules/island.js');
  const start = src.indexOf('export function greetingLine');
  const greetingLine = new Function(`${src.slice(start, src.indexOf('\n}\n', start) + 2).replace('export ', '')}\nreturn greetingLine;`)();
  const day = (d, h, m = 0) => new Date(2026, 11, d, h, m).getTime();
  const events = [{ title: 'Java', startMs: day(27, 8) }, { title: 'Gimnasio', startMs: day(27, 17, 30) }, { title: 'Festivo', startMs: day(28, 0), allDay: true }, { title: 'Clase', startMs: day(28, 8) }, { title: 'Lejos', startMs: day(29, 7) }];

  it('de noche dice lo primero de mañana', () => {
    assert.equal(greetingLine(events, day(27, 22), 'night'), 'Mañana: Clase a las 8:00');
    assert.equal(greetingLine(events, day(28, 22), 'night'), 'Mañana: Lejos a las 7:00');
    assert.equal(greetingLine(events, day(29, 22), 'night'), 'Nada más por hoy. Descansa');
    assert.equal(greetingLine([...events, { title: 'Cena', startMs: day(27, 23) }], day(27, 22), 'night'), 'Aún hoy: Cena a las 23:00');
    assert.equal(greetingLine(events, day(27, 1), 'night'), 'Hoy: Java a las 8:00');
  });

  it('de día, lo que queda, en tu formato de hora', () => {
    assert.equal(greetingLine(events, day(27, 7), 'morning', true), 'Primero: Java a las 8:00');
    assert.equal(greetingLine(events, day(27, 9), 'morning', true), 'Primero: Gimnasio a las 5:30 p. m.');
    assert.equal(greetingLine(events, day(27, 15), 'afternoon', true), 'Te queda: Gimnasio a las 5:30');
    assert.equal(greetingLine(events, day(27, 15), 'afternoon'), 'Te queda: Gimnasio a las 17:30');
    assert.equal(greetingLine(events, day(27, 19), 'afternoon'), 'Nada pendiente por hoy');
  });
});

describe('entrar y salir', () => {
  it('con el lienzo, la isla crece en su sitio: no sube ni se esconde para volver a bajar', () => {
    const css = read('renderer/michi-luces.css');
    assert.match(css, /#island\[data-michi-canvas="on"\]:is\(\[data-alert-variant="notch-drop"\], \[data-closing-variant="notch-drop"\]\) \{\s*animation: none;/);
  });
});
