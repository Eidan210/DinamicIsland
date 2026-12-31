'use strict';

// Punto 28: la bienvenida sale una vez a quien estrena Michi, y nunca a quien ya la usaba.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const { M, read, pageModule, fakeCtx } = require('./isla-ayuda');

/** Arranca `times` veces con ese settings.json y dice si toca la bienvenida. */
function pending(t, saved, { packaged = true, times = 1 } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'michi-hola-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'config'), { recursive: true });
  if (saved !== undefined) fs.writeFileSync(path.join(dir, 'config', 'settings.json'), typeof saved === 'string' ? saved : JSON.stringify(saved));
  let out = '';
  for (let i = 0; i < times; i++) {
    out = execFileSync(process.execPath, ['-e', `
      const Module = require('node:module'); const load = Module._load;
      Module._load = function (id, ...rest) { return id === 'electron' ? { app: { isPackaged: ${packaged}, getPath: () => ${JSON.stringify(dir)}, commandLine: { hasSwitch: () => false } } } : load.call(this, id, ...rest); };
      process.resourcesPath = ${JSON.stringify(path.join(dir, 'recursos'))};
      const config = require(${JSON.stringify(path.join(ROOT, 'main', 'config.js'))});
      console.warn = console.log = () => {};
      config.keepOldDefaultsOnce(); config.applyDraftLookOnce();
      process.stdout.write('=' + config.loadSettings().welcomeDone);`], { encoding: 'utf8' });
  }
  return out.endsWith('=false');
}

test('quien la instala por primera vez la ve, también si la cerró a medias', (t) => {
  assert.equal(pending(t, undefined), true);
  assert.equal(pending(t, undefined, { times: 3 }), true);
});

test('quien ya usaba Michi no la ve', (t) => {
  const now = { michiRedesignLook: 1, michiEmptyDefaults: 1, michiCleanDefaults: 1, greetingName: 'Eidan' };
  assert.equal(pending(t, now), false);
  assert.equal(pending(t, now, { times: 2 }), false);
  assert.equal(pending(t, { volumeStep: 5 }), false, 'instalada, de antes del rediseño');
  assert.equal(pending(t, { ...now, welcomeDone: true }), false);
  assert.equal(pending(t, '{ roto'), false, 'con el archivo mal escrito, no se toca nada');
});

test('las teclas, el nombre y las ciudades repetidas', async () => {
  globalThis.document ||= { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], documentElement: { dataset: {} }, addEventListener() {} };
  const src = read('renderer/modules/bienvenida.js');
  const pure = src.slice(src.indexOf('/** «Control'), src.indexOf('let dialog = null')).replaceAll('export ', '');
  const { keyCaps, cleanName, choices, letterTimes, helloAt, hoursOf } = new Function(`${pure} return { keyCaps, cleanName, choices, letterTimes, helloAt, hoursOf };`)();
  assert.deepEqual(keyCaps('Control+Alt+T'), ['Ctrl', 'Alt', 'T']);
  assert.deepEqual(keyCaps(''), []);
  assert.equal(cleanName('  Eidan\n <b> '), 'Eidan b');
  assert.equal(cleanName('x'.repeat(60)).length, 24);
  const list = choices([{ name: 'Santiago', where: 'Chile' }, { name: 'Santiago', where: 'Chile' }, { name: 'Santiago', where: 'España' }, { name: 'Santiago', where: 'Cuba' }, { name: 'Santiago', where: 'Panamá' }]);
  assert.deepEqual(list.map((p) => p.where), ['Chile', 'España', 'Cuba']);
  // solo saltan las letras nuevas, también si escribes en medio
  assert.deepEqual(letterTimes('Eia', 'Eida', [1, 2, 3], 9), [1, 2, 9, 3]);
  assert.deepEqual(letterTimes('Eidan', 'Eida', [1, 2, 3, 4, 5], 9), [1, 2, 3, 4]);
  assert.deepEqual([3, 9, 15, 21].map(helloAt), ['Buenas noches', 'Buenos días', 'Buenas tardes', 'Buenas noches']);
  const hours = [{ hour: '19', temp: 23, icon: 'sun' }, { hour: '08', temp: 20, icon: 'rain' }];
  assert.deepEqual(hoursOf({ hours }, false).map((o) => [o.hour, o.night]), [['19', true], ['08', false]]);
  assert.deepEqual(hoursOf({ hours }, true).map((o) => o.hour), ['7 p. m.', '8 a. m.']);
});

test('sale en lugar del saludo, se puede saltar y se puede volver a ver', () => {
  assert.match(read('renderer/modules/main.js'), /if \(welcomePending\(\)\) \{ window\.notch\.finishLaunchGreeting\(\); startWelcome\(\{ seen: relayed \}\); \}/);
  assert.match(read('renderer/casa-clawd.html'), /id="btn-welcome">Ver otra vez</);
  const src = read('renderer/modules/bienvenida.js');
  assert.match(src, /addEventListener\('cancel', \(event\) => \{ event\.preventDefault\(\); finish\(\); \}\)/);
  assert.match(src, /save\('weatherAsked', true\)/, 'si no quiere decir la ciudad, no se le vuelve a preguntar');
  assert.match(read('main/weather.js'), /settings\.welcomeDone !== false && !settings\.weatherAsked/);
});

test('la isla se abre ya con la bienvenida: ni Inicio ni un hueco negro', () => {
  const src = read('renderer/modules/bienvenida.js'), stage = read('renderer/modules/michi-tarjeta.js'), draw = read('renderer/modules/michi-lienzo.js');
  assert.match(src, /if \(!state\.isExpanded\) takeStage\(card\);/, 'el escenario se pide antes de abrirla');
  assert.match(src, /if \(!wanted\) leaveStage\(card\);/, 'cerrada a medias, vuelve a abrirse con ella');
  assert.match(draw, /if \(state\.card && !document\.querySelector\('dialog\[open\]:not\(\.michi-tarjeta\)'\)\) return \['lienzo', 'bienvenida'\];/);
  assert.match(stage, /if \(state\.card === owner && owner\.dialog\.open\) mount\(owner, hits\);/, 'mientras se cierra no pone botones');
  assert.ok(M.SHAPES.bienvenida.w === 680 && M.SHAPES.bienvenida.h === 340);
  const seen = [], isl = new M.Island(700, 6);
  M.setContent('bienvenida', () => { seen.push(M.H && isl.t - isl.changedAt); });
  const { ctx } = fakeCtx();
  isl.set('bienvenida'); isl.step(1 / 30); isl.draw(ctx);
  assert.equal(seen.length, 1, 'se ve desde el primer cuadro');
  for (let i = 0; i < 60; i++) isl.step(1 / 30);
  isl.set('reposo'); isl.step(0.2); isl.draw(ctx);
  assert.equal(seen.length, 2, 'sigue ahí mientras la isla encoge');
  isl.step(0.3); isl.draw(ctx);
  assert.equal(seen.length, 2);
});

/** Cada vista dibujada en un lienzo falso, con sus textos y sus botones. */
function stageWith(d) {
  const page = (file, given, out) => pageModule(file, { window: { MichiIsla: M }, ...given }, out);
  const canvas = { width: 1, height: 1, getContext: () => fakeCtx().ctx };
  const document = { createElement: () => canvas, documentElement: { dataset: {} } };
  const world = page('renderer/modules/michi-mundo.js', { document }, ['cl', 'lerp', 'sm', 'eo', 'cameraAt', 'ground', 'drawWorld', 'drawMichi', 'dropWorld']);
  const names = [...read('renderer/modules/tarjeta-piezas.js').matchAll(/^export (?:const|function) (\w+)/gm)].map((m) => m[1]);
  const extra = ['T1', 'T2', 'T3', 'AMBER', 'GREEN', 'W', 'H', 'SX', 'SR', 'SW', 'CAT_X', 'CAT_H'];
  const parts = page('renderer/modules/tarjeta-piezas.js', world, [...new Set([...names, ...extra])]);
  const welcome = page('renderer/modules/bienvenida-dibujo.js', { ...world, ...parts, W: 680 }, ['WELCOME_VIEWS', 'starX', 'holaAt', 'holaWords', 'HOLA_AT']);
  const tour = page('renderer/modules/recorrido-dibujo.js', { ...world, ...parts, document }, ['TOUR_VIEWS', 'dropPictures']);
  const stage = page('renderer/modules/michi-tarjeta.js', { ...world, ...parts, ...welcome, ...tour, document, state: {}, refreshLienzo() {} }, ['setStage', 'drawCard', 'town']);
  const base = { still: true, hover: '', pressed: () => 0, premium: true, who: 'Eidan', hello: 'Buenas tardes', weather: null, shortcuts: [['Dictar', ['Ctrl', 'Alt', 'D'], 'mic']] };
  return (view, more = {}, step) => {
    const { ctx, texts } = fakeCtx();
    stage.setStage(view, { fresh: true, ...(step ? { step } : {}) });
    const hits = stage.drawCard(ctx, { x: 0, y: 0, w: 680, h: 340 }, 1.2, { ...base, ...d, ...more });
    return { words: texts.map((t) => t.s), hits, ids: hits.map((h) => h.id) };
  };
}
const FIELD = { text: '', start: 0, end: 0, focused: true, scroll: 0 };
const WEATHER = { temp: 24, min: 20, max: 28, label: 'Algo de nubes', icon: 'cloud-sun', night: false, hours: [{ hour: '19', temp: 23, icon: 'rain', night: true }] };

test('cada paso dice lo suyo y pone sus botones dentro de la isla', () => {
  const draw = stageWith({});
  const hola = draw('hola');
  assert.ok(hola.words.includes('Hola, soy Michi') && hola.words.includes('IA local'));
  assert.deepEqual(hola.ids, ['go', 'later']);
  assert.ok(!draw('hola', { premium: false }).words.some((w) => /IA local|internet/.test(w)), 'sin Premium no promete la IA local');
  const name = draw('nombre', { name: { ...FIELD, text: 'Ana', at: [], line: 0.5 } });
  assert.ok(name.words.join(' ').includes('A n a') && name.words.includes('Buenas tardes, Ana'));
  const end = draw('fin');
  assert.ok(end.words.includes('Listo, Eidan') && end.words.includes('La repites en Ajustes, General'));
  assert.deepEqual(end.ids, ['go']);
  for (const { hits } of [hola, name, end]) for (const h of hits) assert.ok(h.x >= 0 && h.x + h.w <= 680 && h.y >= 0 && h.y + h.h <= 340, h.id);
});

test('la ciudad: su clima, varias con el mismo nombre, y cuando no aparece', () => {
  const draw = stageWith({}), at = (more) => draw('ciudad', { city: { ...FIELD, state: '', at: 0, places: [], pick: 0, weather: null, ...more } });
  assert.ok(at({}).words.includes('Salida del sol'));
  const found = at({ text: 'Bucaramanga', state: 'found', place: { where: 'Santander, Colombia' }, weather: WEATHER });
  for (const word of ['Bucaramanga', 'Santander, Colombia', '24°', 'Máx. 28°  Mín. 20°', '19']) assert.ok(found.words.includes(word), word);
  const many = at({ text: 'Santiago', state: 'many', weather: WEATHER, places: [{ name: 'Santiago', where: 'Chile' }, { name: 'Santiago', where: 'España' }] });
  assert.deepEqual(many.hits.filter((h) => h.radio).map((h) => [h.label, h.on]), [['Santiago, Chile', true], ['Santiago, España', false]]);
  assert.ok(at({ text: 'zz', state: 'unknown' }).words.join(' ').includes('No encuentro esa ciudad'));
  assert.ok(at({ text: 'zz', state: 'offline' }).words.join(' ').includes('Ahora no hay internet'));
});

test('el recorrido: cada vista se dibuja, habla en el globo y pone sus botones', () => {
  const caps = { copiar: ['Ctrl', 'Alt', 'O'], dictar: ['Ctrl', 'Alt', 'D'], ia: ['Ctrl', 'Mayús', 'Espacio', 'F12'] }, wait = { step: 'ia', name: 'Tu IA', q: 0.64, size: '1,8 de 2,8 GB', line: 'Baja sola.', go: 'Terminar' };
  const rows = [{ id: 'voice', icon: 'mic', name: 'Dictado', sub: 'x', size: '490 MB', on: 1 }, { id: 'local', icon: 'ai', name: 'IA local', sub: 'x', size: '2,8 GB', btn: 'Descargar' }, { id: 'gemini', name: 'Gemini', sub: 'x', btn: 'Conectar' }];
  const missing = { step: 'dictar', icon: 'mic', lines: ['Habla y yo escribo', 'Falta'], title: 'Dictado', sub: 'x', steps: ['a', 'b', 'c'], go: 'Descargar 490 MB' };
  const draw = stageWith({ caps, wait, missing, stars: [1, null, null, null], starsAt: 0, cur: 1, prep: { title: 'Vamos a dejarme listo', sub: 'x', rows, go: 'Descargar 3,3 GB', skip: 'Ahora no' }, hey: { on: 0, text: '33 MB' }, ai: { line: 'nada sale de aquí', local: true }, going: { q: 1, tone: 'warn', alpha: 1, text: 'Descarga en pausa' } });
  const got = { icon: 'mic', head: 'Dictado', text: 'Una frase bastante larga que no cabe en dos renglones de la tarjeta por mucho que se intente', keys: caps.dictar };
  const seen = { prep: ['on:voice', 'btn:local', 'btn:gemini', 'go', 'later', 'going'], copiar: ['later', 'going'], dictar: ['later', 'going'], hey: ['hey', 'later', 'going'], heyDi: ['later', 'going'], ia: ['later', 'going'], micro: ['go', 'later', 'going'], espera: ['go', 'going'], falta: ['go', 'later', 'going'], copiarOk: ['going'], dictarOk: ['going'], heyOk: ['going'], iaOk: ['going'] };
  for (const [view, ids] of Object.entries(seen)) {
    const icon = { copiarOk: 'ocr', heyOk: 'dia', iaOk: 'ai' }[view] || 'mic', out = draw(view, { got: { ...got, icon, day: 1, weekday: 'VIE' } }, ['espera', 'falta'].includes(view) ? { espera: 'ia', falta: 'dictar' }[view] : undefined);
    assert.deepEqual(out.ids, ids, view);
    for (const h of out.hits) assert.ok(h.label && h.x >= 0 && h.x + h.w <= 680 && h.y + h.h <= 340, `${view}: ${h.id}`);
  }
  assert.ok(draw('espera', {}, 'ia').words.join(' ').includes('Tu IA va por el 64 %'));
});

test('un nombre largo cabe entero en su sitio', () => {
  const draw = stageWith({}), text = 'Maximiliano Alejandro Re', { words } = draw('nombre', { name: { ...FIELD, text, at: [], line: 1 } });
  assert.ok(words.includes(`Buenas tardes, ${text}`) || words.some((w) => /^Buenas tardes, .+…$/.test(w)));
});

test('mirar la ciudad no guarda nada: eso pasa al darle a «Seguir»', () => {
  const src = read('renderer/modules/bienvenida.js'), weather = read('main/weather.js');
  const peek = /async function peek\(query\) \{([\s\S]*?)\n\}/.exec(weather)[1];
  assert.ok(!/saveValues|setPlace|forget|tick/.test(peek));
  assert.match(src, /if \(place && !place\.saved\) void window\.notch\.weather\.setPlace\(place\)/, 'la que ya tenías no se cambia por otra con su nombre');
  assert.match(read('main/ipc.js'), /'weather:peek'/);
});

test('con el puntero encima, «Seguir» recibe el clic aunque la isla se estuviera abriendo', () => {
  const code = read('renderer/modules/island.js');
  const body = /function isPointerOnIsland\(\) \{([\s\S]*?)\n\}/.exec(code)[1];
  // un diálogo abierto va en su propia capa: la isla no queda en :hover aunque lo contenga
  const over = new Function('$', 'state', 'timerPill', 'island', 'bubbleEls', 'isBubbleVisible', body);
  const island = (hover, dialog) => ({ matches: () => hover, querySelector: (query) => (query === 'dialog[open]:hover' && dialog ? {} : null) });
  const ask = (hover, dialog) => over(() => null, { shape: 'expanded' }, null, island(hover, dialog), [], () => false);
  assert.equal(ask(false, true), true, 'sobre la bienvenida o el recorrido');
  assert.equal(ask(true, false), true, 'sobre el panel de siempre');
  assert.equal(ask(false, false), false, 'fuera: los clics pasan a tu ventana');
});

test('buscar la ciudad no deja «Seguir» apagado para siempre', () => {
  const code = read('renderer/modules/bienvenida.js');
  assert.match(code, /CITY_WAIT_MS = 5000/);
  assert.match(code, /if \(result === 'late'\) \{ void window\.notch\.weather\.setCity\(text\)\.catch\(\(\) => \{\}\); go\(LAST\); return; \}/, 'la ciudad se guarda sola cuando llegue');
});

test('la isla presta todas las piezas con las que se dibuja la bienvenida', () => {
  for (const file of ['bienvenida-dibujo', 'michi-mundo', 'michi-tarjeta', 'tarjeta-piezas', 'recorrido-dibujo']) {
    const names = /const \{ ([^}]+) \} = M\?\.H/.exec(read(`renderer/modules/${file}.js`))[1].split(',').map((name) => name.trim());
    assert.deepEqual(names.filter((name) => M.H[name] === undefined), [], `${file}: falta en M.H`);
  }
});
