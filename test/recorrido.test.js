'use strict';

// El recorrido de Michi Premium: qué enseña cada tarjeta, en qué orden van las pruebas y qué avisa main.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { createTour, isNetError, spoken } = require('../main/recorrido');
const { createActionRegistry } = require('../main/notice-actions-core');
const speech = require('../main/speech-models');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const SOURCE = read('renderer/modules/recorrido.js');

/** Las funciones que no tocan la pantalla: van entre estos dos títulos. */
const NAMES = ['sizeText', 'keyCaps', 'progressOf', 'firstChoice', 'prepCard', 'geminiRow', 'pickAi', 'viewFor', 'nextStep', 'goingOn', 'heyResult', 'plainText', 'VOICE_BYTES'];
const pure = new Function(`${SOURCE.slice(SOURCE.indexOf('const ORDER ='), SOURCE.indexOf('//  Lo que pasa en la isla')).replace(/^export /gm, '')}\nreturn { ${NAMES.join(', ')} };`)();

const GB = 2_834_975_040;
const fresh = (over = {}) => ({ voice: { ready: false, ...over.voice }, local: { ready: false, total: GB, received: 0, ...over.local }, card: over.card === undefined ? true : over.card });
const BOTH = { voice: true, local: true };

// --- La tarjeta «Vamos a dejarme listo» ----------------------------------------
test('dice lo que pesa de verdad cada descarga', () => {
  assert.equal(pure.VOICE_BYTES, speech.MODELS.parakeet.bytes);
  assert.equal(pure.sizeText(pure.VOICE_BYTES), '490 MB');
  assert.equal(pure.sizeText(GB), '2,8 GB');
});

test('primera vez: las dos marcadas y un botón con la suma', () => {
  const info = fresh(), card = pure.prepCard(info, pure.firstChoice(info));
  assert.deepEqual(card.rows.map((row) => row.on), [true, true, undefined]);
  assert.equal(card.go, 'Descargar 3,3 GB');
  assert.equal(card.skip, 'Ahora no');
  assert.deepEqual(card.want, BOTH);
  assert.deepEqual(card.rows.map((row) => row.size), ['490 MB', '2,8 GB', undefined]);
  assert.match(card.sub, /Bajo dos cosas/);
  assert.match(pure.prepCard(info, { voice: true, local: false }).sub, /Bajo una cosa/);
  const none = pure.prepCard(info, { voice: false, local: false });
  assert.equal(none.go, 'Seguir');
  assert.equal(none.action, 'next');
});

test('sin tarjeta gráfica: la IA local va apagada, avisa de que irá más lenta y sugiere Gemini', () => {
  const info = fresh({ card: false }), choice = pure.firstChoice(info), card = pure.prepCard(info, choice);
  assert.deepEqual(choice, { voice: true, local: false });
  assert.match(card.rows[1].sub, /En este PC responderá más lento/);
  assert.equal(card.rows[2].name, 'Gemini, te conviene');
  assert.equal(card.go, 'Descargar 490 MB');
  assert.equal(pure.firstChoice(fresh({ card: null })).local, true, 'mientras no se sabe, como siempre');
});

test('mientras baja se puede seguir, y lo que no elegiste se puede pedir luego', () => {
  const card = pure.prepCard(fresh({ voice: { phase: 'download', percent: 40 } }), BOTH);
  assert.equal(card.rows[0].q, 0.4);
  assert.equal(card.rows[1].btn, 'Descargar');
  assert.equal(card.go, 'Seguir');
  assert.equal(pure.prepCard(fresh({ voice: { phase: 'extract', percent: 100 } }), BOTH).rows[0].wait, 'Preparando');
  assert.equal(pure.prepCard(fresh({ local: { phase: 'verify', received: GB } }), BOTH).rows[1].wait, 'Comprobando');
});

test('sin internet lo dice, cuenta por dónde iba y deja seguir', () => {
  const info = fresh({ voice: { error: 'x', net: true }, local: { error: 'x', net: true, received: GB * 0.345 } });
  const card = pure.prepCard(info, BOTH);
  assert.equal(card.title, 'No hay internet');
  assert.match(card.rows[1].sub, /Sigue desde el 34 %/);
  assert.match(card.rows[0].sub, /Empieza de nuevo/);
  assert.deepEqual([card.go, card.skip, card.action], ['Reintentar', 'Seguir así', 'download']);
  assert.equal(pure.prepCard(fresh({ local: { error: 'No hay espacio en el disco.' } }), BOTH).title, 'La descarga se detuvo');
});

test('con todo en el PC no ofrece bajar nada', () => {
  const card = pure.prepCard(fresh({ voice: { ready: true }, local: { ready: true } }), BOTH);
  assert.equal(card.title, 'Ya me tienes listo');
  assert.equal(card.go, 'Seguir');
  assert.ok(!card.skip);
});

test('Gemini: cada paso de la conexión dice qué hacer', () => {
  const at = (step, error = '') => pure.geminiRow({ agy: { step, error } });
  assert.equal(at('off').btn, 'Conectar');
  assert.equal(at('ask').btn, 'Instalar');
  assert.equal(at('install').btn, 'Cancelar');
  assert.match(at('web').sub, /página que se abrió/);
  assert.equal(at('on').done, true);
  assert.match(at('off', 'closed').sub, /Cerraste la página/);
  assert.equal(at('off', 'net').sub, 'Necesita internet');
});

// --- Las pruebas -----------------------------------------------------------------
const SHORTCUTS = { ocrShortcut: 'Control+Alt+O', voiceShortcut: 'Control+Alt+D', aiShortcut: 'Control+Alt+I' };

test('cada paso enseña la prueba, la espera de su descarga o lo que falta', () => {
  const at = (step, over, extra = {}) => pure.viewFor(step, fresh(over), { settings: SHORTCUTS, ...extra });
  assert.equal(at('copiar'), 'copiar', 'no necesita descargar nada');
  assert.equal(at('dictar'), 'falta');
  assert.equal(at('dictar', { voice: { phase: 'download' } }), 'espera');
  assert.equal(at('dictar', { voice: { ready: true } }), 'dictar');
  assert.equal(at('hey'), null, 'sin el dictado no puede entenderte');
  assert.equal(at('hey', { voice: { ready: true } }), 'hey');
  assert.equal(at('hey', { voice: { ready: true } }, { hey: { enabled: true, modelReady: true } }), 'heyDi');
  assert.equal(at('ia'), 'falta');
  assert.equal(at('ia', { local: { phase: 'download' } }), 'espera');
  assert.equal(at('ia', {}, { ai: { provider: 'claude' } }), 'ia');
  assert.equal(pure.viewFor('copiar', fresh(), { settings: { ...SHORTCUTS, ocrShortcut: '' } }), null, 'sin atajo se salta');
});

test('lo que esperaba una descarga vuelve al final, si ya terminó', () => {
  assert.equal(pure.nextStep({}), 'copiar');
  assert.equal(pure.nextStep({ copiar: 'done', dictar: 'waiting' }), 'hey');
  const all = { copiar: 'done', dictar: 'waiting', hey: 'skipped', ia: 'done' };
  assert.equal(pure.nextStep(all), 'fin');
  assert.equal(pure.nextStep(all, (step) => step === 'dictar'), 'dictar');
});

test('la IA de la prueba es la que elegiste, y siempre dice a dónde va lo que escribes', () => {
  const ready = fresh({ local: { ready: true } });
  assert.equal(pure.pickAi(ready, { chatProvider: 'claude' }, { claude: true }, true).provider, 'local', 'la acabas de bajar aquí');
  assert.equal(pure.pickAi(ready, { chatProvider: 'claude' }, { claude: true }).provider, 'claude', 'la que ya usabas se respeta');
  assert.match(pure.pickAi(ready, { chatProvider: 'local' }).line, /nada sale de aquí/);
  assert.match(pure.pickAi(fresh(), { chatProvider: 'chatgpt' }, { codex: true }).line, /OpenAI/);
  assert.match(pure.pickAi(fresh(), {}, { agy: true }).line, /Google/);
  assert.equal(pure.pickAi(fresh({ local: { phase: 'download' } }), { chatProvider: 'claude' }, { claude: true }, true), null, 'viene en camino');
  assert.equal(pure.pickAi(fresh(), {}, {}), null);
});

test('al volver enseña lo que de verdad conseguiste', () => {
  const today = new Date(2026, 11, 30), task = (when, day) => pure.heyResult({ kind: 'task', title: 'Comprar boletas', sub: [`Tarea para ${when}`], day }, today);
  assert.deepEqual(task('el viernes 1 a las 5:00 p. m.', 1), { icon: 'dia', head: 'Tarea del viernes', lines: ['Comprar boletas', '5:00 p. m.'], day: 1, weekday: 'VIE' });
  assert.deepEqual([task('mañana', 31).head, task('mañana', 31).weekday, task('mañana', 31).lines[1]], ['Tarea de mañana', 'JUE', 'Todo el día']);
  assert.deepEqual([task('el 5 de enero a la 1:00', 5).head, task('el 5 de enero a la 1:00', 5).weekday], ['Tarea del 5 de enero', 'MAR']);
  assert.equal(task('el sábado 2', 2).weekday, 'SAB');
  assert.deepEqual(pure.heyResult({ kind: 'timer', title: 'Pasta', sub: ['10 minutos'] }).lines, ['Pasta', '10 minutos']);
  assert.equal(pure.plainText('**Hola**\n\n- `uno`  dos'), 'Hola - uno dos');
});

test('la línea de abajo cuenta lo que sigue bajando', () => {
  assert.equal(pure.goingOn(fresh(), false), null);
  assert.equal(pure.goingOn(fresh({ local: { phase: 'download', received: GB / 2 } }), true).text, 'IA local 50 %');
  assert.equal(pure.goingOn(fresh({ local: { ready: true } }), true).text, 'IA local lista');
  assert.equal(pure.goingOn(fresh({ local: { error: 'x' } }), true).tone, 'warn');
});

test('los atajos se leen igual en la tarjeta y en el aviso', () => {
  assert.deepEqual(pure.keyCaps('Control+Shift+Space'), ['Ctrl', 'Mayús', 'Espacio']);
  assert.equal(spoken('Control+Shift+Space'), 'Ctrl Mayús Espacio');
});

// --- Lo que lleva main ------------------------------------------------------------
function harness(over = {}) {
  const log = { notices: [], saved: [], sent: [], cleared: [], hold: null, card: 0, expanded: 0 };
  const settings = { welcomeDone: true, aiShortcut: 'Control+Alt+I', ...over.settings };
  let local = { phase: 'missing', total: GB }, voice = { modelAvailable: false, micAllowed: true };
  let finish;
  const tour = createTour({
    settings: () => settings, save: (key, value) => { settings[key] = value; log.saved.push([key, value]); },
    premium: () => over.premium !== false, busy: () => over.busy?.() === true,
    voice: () => ({ getVoiceStatus: () => voice, downloadModel: over.voiceDownload || (async () => ({ ok: true })), cancelVoice() {} }),
    localAi: () => ({
      getState: () => local, hasCard: async () => { log.card++; return over.card !== false; },
      download: () => { local = { phase: 'downloading', total: GB, received: 100 }; return new Promise((resolve) => { finish = (next, result) => { local = next; resolve(result); }; }); },
    }),
    send: (channel, data) => log.sent.push([channel, data]), notice: (notice) => log.notices.push(notice), clearNotice: (key) => log.cleared.push(key),
    expand: () => { log.expanded++; }, hold: (value) => { log.hold = value; }, closeQuick() {},
  });
  return { tour, log, settings, end: (next, result) => { finish(next, result); return new Promise((resolve) => setTimeout(resolve, 5)); } };
}

test('no baja nada sin que lo pidas, y al terminar fuera del recorrido te avisa', async () => {
  const { tour, log, end } = harness();
  tour.show('prep', false);
  assert.equal(tour.getState().local.phase, undefined);
  tour.download({ local: true });
  assert.equal(tour.getState().local.phase, 'download');
  tour.show('', false);
  await end({ phase: 'ready', total: GB }, { ok: true });
  assert.deepEqual(log.notices.map((n) => [n.title, n.text]), [['Tu IA ya está lista', 'Pruébala con Ctrl Alt I']]);
});

test('si estás en el recorrido no hace falta el aviso', async () => {
  const { tour, log, end } = harness();
  tour.show('copiar', true);
  tour.download({ local: true });
  await end({ phase: 'ready', total: GB }, { ok: true });
  assert.equal(log.notices.length, 0);
});

test('si se corta, recuerda por dónde iba y sabe si fue la conexión', async () => {
  const { tour, end } = harness();
  tour.download({ local: true });
  tour.getState();
  await end({ phase: 'error', total: GB, error: 'Revisa tu conexión y reanuda la descarga.' }, { ok: false });
  const { local } = tour.getState();
  assert.equal(local.net, true);
  assert.equal(local.received, 100);
  assert.equal(isNetError('getaddrinfo ENOTFOUND github.com'), true);
  assert.equal(isNetError('No hay espacio en el disco.'), false);
});

test('el panel solo aguanta un clic fuera mientras pruebas algo', () => {
  const { tour, log } = harness();
  tour.show('copiar', true);
  assert.equal(log.hold, true);
  tour.show('prep', false);
  assert.equal(log.hold, false);
  tour.show('', true);
  assert.equal(log.hold, false);
});

test('al empezar la bienvenida solo mira la tarjeta gráfica: no cuenta como visto', () => {
  const { tour, log, settings } = harness();
  tour.show('bienvenida', false);
  assert.equal(log.card, 1);
  assert.notEqual(settings.premiumTourDone, true);
  tour.show('prep', false);
  assert.equal(settings.premiumTourDone, true);
  assert.equal(log.card, 1, 'se pregunta una sola vez');
});

test('«Ya eres Premium» sale una vez, y nunca sin Premium, a medias de la bienvenida o si estás ocupado', () => {
  const { tour, log } = harness();
  assert.equal(tour.offer(), true);
  assert.equal(tour.offer(), false);
  assert.equal(log.notices.length, 1);
  assert.deepEqual(log.notices[0].actions.map((a) => a.label), ['Luego', 'Empezar']);
  assert.equal(harness({ premium: false }).tour.offer(), false);
  assert.equal(harness({ settings: { welcomeDone: false } }).tour.offer(), false);
  const busy = harness({ busy: () => true });
  assert.equal(busy.tour.offer(), false);
  assert.notEqual(busy.settings.premiumTourDone, true, 'queda pendiente');
});

test('los botones del aviso llegan a la isla y hacen lo suyo', async () => {
  const registry = createActionRegistry({ randomToken: () => 'x' });
  const isle = read('renderer/modules/notices.js').match(/const ACTION_TYPES = \[[^\]]*\]/)[0];
  for (const type of ['tour-later', 'tour-start']) {
    assert.ok(registry.register({ type, label: 'Empezar' }));
    assert.ok(isle.includes(`'${type}'`), 'la isla descarta los botones que no conoce');
  }
  assert.match(read('renderer/modules/notices.js'), /if \(state\.isExpanded && !\$\('tour'\)\?\.open\) openList\(\);/, 'la lista no asoma detrás del recorrido');
  assert.equal(await registry.run({ type: 'tour-start' }, { tourStart: () => 'recorrido' }), 'recorrido');
});

// --- Las piezas -------------------------------------------------------------------
test('la bienvenida de Premium sigue con el recorrido y Esc no insiste', () => {
  const welcome = read('renderer/modules/bienvenida.js');
  assert.match(welcome, /startTour\(\{ closeWelcome: close \}\)/);
  assert.match(SOURCE, /if \(walking\) setStage\('prep', \{ carry \}\);/, 'Michi camina de una a la otra');
  assert.match(SOURCE, /addEventListener\('cancel', \(event\) => \{ event\.preventDefault\(\); finish\(\); \}\)/);
  assert.match(read('main/window.js'), /tourHold/);
});

test('el dibujo no usa el realce de los botones de la isla: ya tiene el suyo', () => {
  assert.match(read('renderer/michi-luces.css'), /:root #stage #island \.michi-tarjeta \.tarjeta-buttons button \{ filter: none; scale: none; box-shadow: none; \}/);
});

test('sin micrófono habla el recorrido: la tarjeta de error del dictado no sale por delante', () => {
  const voice = read('renderer/modules/voice.js');
  assert.match(voice, /if \(state\.tourMic && \['mic_permission_denied', 'no_microphone'\]\.includes\(payload\?\.error\)\) return;\s*handleVoiceStatus\(payload\);/);
  assert.match(SOURCE, /state\.tourMic = step === 'dictar';/);
  assert.match(SOURCE, /comeBack\('micro'\); return;/);
  // fuera del recorrido, el aviso de siempre: se apaga al volver, al cerrar y al terminar
  assert.ok((SOURCE.match(/state\.tourMic = false;/g) || []).length >= 5);
});

/** Un lienzo de mentira para pintar la isla: apunta qué contenido se dibujó y con cuánta opacidad. */
function paintIsland(isl) {
  const alphas = {}, real = isl.drawContent;
  isl.drawContent = function (ctx, name, alpha) { alphas[name] = Math.max(alphas[name] || 0, alpha); };
  const ctx = new Proxy({}, { get: (o, key) => o[key] ?? (key === 'measureText' ? () => ({ width: 10 }) : /Gradient$/.test(String(key)) ? () => ({ addColorStop() {} }) : () => {}), set: (o, key, value) => { o[key] = value; return true; } });
  isl.draw(ctx);
  isl.drawContent = real;
  return alphas;
}

test('la IA rápida abierta desde el panel no se queda en negro cuando la respuesta la hace crecer', () => {
  const M = require('../renderer/vendor/michi-isla.js');
  const isl = new M.Island({ cx: 500, top: 14 });
  isl.set('panelInicio'); for (let i = 0; i < 90; i++) isl.step(1 / 60);
  isl.set('reposo'); for (let i = 0; i < 3; i++) isl.step(1 / 60);
  isl.set('iaRapida'); for (let i = 0; i < 90; i++) isl.step(1 / 60);
  assert.ok(isl.fromW - isl.w.target > 40, 'viene de una isla más ancha');
  for (const tall of [248, 269, 321]) {
    isl.h.target = tall;
    for (let i = 0; i < 60; i++) {
      isl.step(1 / 60);
      assert.equal(paintIsland(isl).iaRapida, 1, `a ${isl.h.x.toFixed(1)} de ${tall}`);
    }
  }
});

test('al volver de una tarjeta de HTML la isla crece desde lo que medía, no desde el panel ya abierto', () => {
  const lienzo = read('renderer/modules/michi-lienzo.js');
  assert.match(lienzo, /const rect = seenBox \|\| island\.getBoundingClientRect\(\);/);
  assert.match(lienzo, /new ResizeObserver\(\(\) => \{\s*if \(mode !== 'lienzo'\) \{[^}]*\} = island\.getBoundingClientRect\(\); seenBox = /);
});
