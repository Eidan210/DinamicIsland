'use strict';

// Michi Premium · 12 funciones más, tanda C: traductor por selección,
// dictado con puntuación y calendario en la isla.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const meetingCore = require('../main/plus/meeting-core');
const meeting = require('../main/plus/meeting');
const tselCore = require('../main/plus/translate-sel-core');
const tsel = require('../main/plus/translate-sel');
const dictCore = require('../main/plus/dictation-core');
const dictation = require('../main/plus/dictation');
const syncCore = require('../main/calendar-sync-core');
const { DEFAULT_SETTINGS, validateSettings } = require('../main/config');

const ROOT = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');
const MIN = 60 * 1000;

test('ajustes de la tanda C: valores por defecto y limpieza', () => {
  assert.equal(DEFAULT_SETTINGS.translateShortcut, 'Control+Alt+R');
  assert.equal(DEFAULT_SETTINGS.translateTarget, 'auto');
  assert.equal(DEFAULT_SETTINGS.dictationSmart, true);
  assert.equal(DEFAULT_SETTINGS.dictationCommands, true);
  assert.equal(DEFAULT_SETTINGS.dictationPolish, false, 'el repaso con Qwen3 se enciende a mano');
  assert.equal(DEFAULT_SETTINGS.meetingIsland, true);
  assert.equal(DEFAULT_SETTINGS.meetingLeadMinutes, 10);
  const clean = validateSettings({ translateTarget: 'xx', dictationPolish: 'sí', meetingLeadMinutes: '15', meetingIsland: 0, translateShortcut: '' });
  assert.equal(clean.translateTarget, 'auto');
  assert.equal(clean.dictationPolish, false, 'solo true lo enciende');
  assert.equal(clean.meetingLeadMinutes, 15, 'la Casa lo manda como texto');
  assert.equal(clean.meetingIsland, true, 'solo false lo apaga');
  assert.equal(clean.translateShortcut, '', 'vacío = sin atajo');
  assert.equal(validateSettings({ meetingLeadMinutes: 7 }).meetingLeadMinutes, 10);
});

// ---------------------------------------------------------------------------
// Calendario en la isla
// ---------------------------------------------------------------------------

test('solo se aceptan enlaces https de Meet, Teams, Zoom y Webex', () => {
  assert.deepEqual(meetingCore.findJoinLink('Sala: https://meet.google.com/abc-defg-hij.'), { url: 'https://meet.google.com/abc-defg-hij', provider: 'Meet' });
  assert.equal(meetingCore.findJoinLink('https://teams.microsoft.com/l/meetup-join/19%3a').provider, 'Teams');
  assert.equal(meetingCore.findJoinLink('Únete https://us02web.zoom.us/j/123456?pwd=x').provider, 'Zoom');
  assert.equal(meetingCore.findJoinLink('https://empresa.webex.com/meet/ana').provider, 'Webex');
  for (const bad of [
    'http://meet.google.com/abc-defg-hij',
    'https://meet.google.com.evil.example/abc',
    'https://evilzoom.us/j/1',
    'https://user:pass@meet.google.com/abc',
    'https://meet.google.com/',
    'https://ejemplo.com/https://meet.google.com/abc',
  ]) assert.equal(meetingCore.findJoinLink(bad), null, bad);
  assert.equal(meetingCore.safeJoinUrl('javascript:alert(1)'), '');
  assert.equal(meetingCore.safeJoinUrl('https://meet.google.com/abc-defg-hij'), 'https://meet.google.com/abc-defg-hij');
});

test('el evento de la isla: desde N minutos antes hasta 10 min después', () => {
  const now = Date.UTC(2026, 11, 14, 15, 0);
  const events = [
    { id: 'todo', title: 'Festivo', allDay: true, startMs: now - MIN, endMs: now + 60 * MIN },
    { id: 'clase', title: 'Clase', source: 'schedule', startMs: now + 2 * MIN, endMs: now + 60 * MIN },
    { id: 'tarde', title: 'Más tarde', startMs: now + 40 * MIN, endMs: now + 70 * MIN },
    { id: 'daily', title: 'Daily', startMs: now + 8 * MIN, endMs: now + 23 * MIN, location: 'https://meet.google.com/abc-defg-hij' },
  ];
  assert.equal(meetingCore.pickEvent(events, now, { lead: 10 }).id, 'daily');
  assert.equal(meetingCore.pickEvent(events, now, { lead: 5 }), null, 'con 5 min aún no sale');
  assert.equal(meetingCore.pickEvent(events, now + 17 * MIN, { lead: 10 }).id, 'daily', 'sigue 10 min tras empezar');
  assert.equal(meetingCore.pickEvent(events, now + 18 * MIN, { lead: 10 }), null);
  const short = [{ id: 'corta', startMs: now, endMs: now + 5 * MIN }];
  assert.equal(meetingCore.pickEvent(short, now + 6 * MIN), null, 'si acaba antes, se va al acabar');
  assert.equal(meetingCore.countdownText(now + 9 * MIN + 1, now), 'en 10 min');
  assert.equal(meetingCore.countdownText(now + 45 * 1000, now), 'en 0:45');
  assert.equal(meetingCore.countdownText(now - 20 * 1000, now), 'Ahora');
  assert.equal(meetingCore.countdownText(now - 3 * MIN, now), 'hace 3 min');
  const view = meetingCore.view(events[3]);
  assert.deepEqual(Object.keys(view).sort(), ['canJoin', 'endMs', 'id', 'provider', 'startMs', 'time', 'title']);
  assert.equal(view.canJoin, true);
  assert.equal(view.provider, 'Meet');
});

test('las cuentas conectadas traen el enlace de la videollamada', () => {
  const google = syncCore.fromGoogle({
    id: 'g1', summary: 'Daily', start: { dateTime: '2026-12-14T15:00:00Z' }, end: { dateTime: '2026-12-14T15:15:00Z' },
    hangoutLink: 'https://meet.google.com/abc-defg-hij',
  }, 'acc');
  assert.equal(google.description, 'https://meet.google.com/abc-defg-hij');
  const graph = syncCore.fromGraph({
    id: 'm1', subject: 'Revisión', start: { dateTime: '2026-12-14T15:00:00' }, end: { dateTime: '2026-12-14T15:30:00' },
    onlineMeeting: { joinUrl: 'https://teams.microsoft.com/l/meetup-join/abc' },
  }, 'acc');
  assert.equal(graph.description, 'https://teams.microsoft.com/l/meetup-join/abc');
  const odd = syncCore.fromGoogle({ id: 'g2', summary: 'X', start: { dateTime: '2026-12-14T15:00:00Z' }, end: { dateTime: '2026-12-14T16:00:00Z' }, hangoutLink: 'javascript:x' }, 'acc');
  assert.equal(odd.description, '', 'solo https');
});

test('calendario en la isla con dependencias falsas: avisa una vez y abre solo enlaces válidos', async () => {
  let now = Date.UTC(2026, 11, 14, 15, 0);
  const sent = [];
  const opened = [];
  let premium = true;
  const events = [{ id: 'daily', title: 'Daily', time: '10:00', startMs: now + 5 * MIN, endMs: now + 20 * MIN, description: 'Entra: https://meet.google.com/abc-defg-hij' }];
  meeting.configureForTests({
    now: () => now,
    premium: () => premium,
    settings: () => ({ meetingLeadMinutes: 10 }),
    events: () => events,
    send: (channel, value) => sent.push([channel, value]),
    open: async url => { opened.push(url); },
  });
  meeting.tick();
  meeting.tick();
  assert.equal(sent.length, 1, 'solo cuando cambia');
  assert.equal(sent[0][0], 'plus:meeting');
  assert.equal(sent[0][1].id, 'daily');
  assert.equal(sent[0][1].description, undefined, 'la descripción no va a la isla');
  assert.deepEqual(await meeting.join('otro'), { ok: false, error: 'Ese evento ya no está en la isla.' });
  assert.deepEqual(await meeting.join('daily'), { ok: true, provider: 'Meet' });
  assert.deepEqual(opened, ['https://meet.google.com/abc-defg-hij']);
  events[0].description = 'https://meet.google.com.phish.example/abc';
  assert.equal((await meeting.join('daily')).ok, false);
  assert.equal(opened.length, 1);
  now += 30 * MIN;
  meeting.tick();
  assert.equal(sent.at(-1)[1], null, 'al pasar, se quita');
  premium = false;
  assert.equal((await meeting.join('daily')).ok, false);
  meeting.configureForTests(null);
});

// ---------------------------------------------------------------------------
// Traductor por selección
// ---------------------------------------------------------------------------

test('el idioma de destino: español ↔ inglés en automático', () => {
  assert.equal(tselCore.looksSpanish('¿Dónde está la biblioteca?'), true);
  assert.equal(tselCore.looksSpanish('The meeting is at noon and you are invited'), false);
  assert.equal(tselCore.pickTarget('Hola, ¿qué tal estás?', 'auto'), 'en');
  assert.equal(tselCore.pickTarget('Where is the station?', 'auto'), 'es');
  assert.equal(tselCore.pickTarget('Where is the station?', 'fr'), 'fr');
  assert.equal(tselCore.cleanTarget('<script>'), 'auto');
  const long = tselCore.cleanSelection('palabra '.repeat(200));
  assert.equal(long.cut, true);
  assert.ok(long.text.length <= tselCore.MAX_CHARS);
  assert.deepEqual(tselCore.cleanSelection('  hola\r\nmundo  '), { text: 'hola\nmundo', cut: false });
});

function fakeTranslator(overrides = {}) {
  const log = [];
  let clipboard = 'lo que tenía copiado';
  let selection = 'The deadline moved to Friday.';
  const deps = {
    premium: () => true,
    settings: () => ({ translateTarget: 'auto' }),
    readClipboard: () => clipboard,
    writeClipboard: text => { clipboard = String(text); log.push(['write', clipboard]); },
    copySelection: () => { log.push(['copy']); clipboard = selection; },
    paste: () => log.push(['paste', clipboard]),
    translate: async ({ text, to }) => ({ ok: true, text: `[${to}] ${text}`, detectedLanguage: 'en', detectedLabel: 'Inglés', providerLabel: 'Qwen3' }),
    cancel: () => log.push(['cancel']),
    expand: () => log.push(['expand']),
    collapse: () => log.push(['collapse']),
    addNotice: notice => log.push(['notice', notice.title]),
    send: (channel, value) => log.push(['send', value.phase]),
    wait: async () => { },
    ...overrides,
  };
  tsel.configureForTests(deps);
  return { log, clipboard: () => clipboard, setSelection: value => { selection = value; } };
}

test('traductor por selección: lee, traduce y deja el portapapeles como estaba', async () => {
  const fake = fakeTranslator();
  const view = await tsel.run();
  assert.equal(view.phase, 'done');
  assert.equal(view.translation, '[es] The deadline moved to Friday.');
  assert.equal(view.fromLabel, 'Inglés');
  assert.equal(fake.clipboard(), 'lo que tenía copiado', 'el portapapeles vuelve a como estaba');
  assert.ok(fake.log.some(([kind]) => kind === 'expand'));
  assert.deepEqual(fake.log.filter(([kind]) => kind === 'send').map(([, phase]) => phase), ['translating', 'done']);

  const again = await tsel.retarget('fr');
  assert.equal(again.translation, '[fr] The deadline moved to Friday.');

  assert.deepEqual(tsel.copy(), { ok: true });
  assert.equal(fake.clipboard(), '[fr] The deadline moved to Friday.');
  fake.log.length = 0;
  assert.deepEqual(await tsel.replace(), { ok: true });
  const paste = fake.log.find(([kind]) => kind === 'paste');
  assert.equal(paste[1], '[fr] The deadline moved to Friday.', 'pega la traducción');
  assert.equal(fake.clipboard(), '[fr] The deadline moved to Friday.', 'y luego deja lo que había antes de reemplazar');
  tsel.configureForTests(null);
});

test('traductor por selección: sin selección, sin Premium o con error', async () => {
  let fake = fakeTranslator();
  fake.setSelection('');
  await tsel.run();
  assert.ok(fake.log.some(([kind, title]) => kind === 'notice' && title === 'No vi texto seleccionado'));
  assert.ok(!fake.log.some(([kind]) => kind === 'expand'), 'no abre la isla');
  assert.equal(fake.clipboard(), 'lo que tenía copiado');

  fake = fakeTranslator({ premium: () => false });
  await tsel.run();
  assert.ok(!fake.log.some(([kind]) => kind === 'copy'), 'sin Premium ni siquiera copia');

  fake = fakeTranslator({ translate: async () => ({ ok: false, error: 'No se encontró un CLI.' }) });
  const view = await tsel.run();
  assert.equal(view.phase, 'error');
  assert.equal(view.error, 'No se encontró un CLI.');
  assert.deepEqual(await tsel.replace(), { ok: false, error: 'Aún no hay traducción.' });
  tsel.configureForTests(null);
});

// ---------------------------------------------------------------------------
// Dictado con puntuación
// ---------------------------------------------------------------------------

test('dictado: órdenes habladas, muletillas, mayúsculas y ¿¡', () => {
  const cases = [
    ['hola coma cómo estás signo de interrogación', 'Hola, ¿cómo estás?'],
    ['eh mañana tengo examen punto y aparte no olvides el libro', 'Mañana tengo examen.\nNo olvides el libro'],
    ['vale punto nos vemos mañana punto', 'Vale. Nos vemos mañana.'],
    ['lista dos puntos pan coma leche y huevos punto', 'Lista: pan, leche y huevos.'],
    ['abre exclamación qué bien cierra exclamación', '¡Qué bien!'],
    ['Hola, coma, ¿qué tal?', 'Hola, ¿qué tal?'],
    ['vienes mañana coma verdad?', 'Vienes mañana, ¿verdad?'],
    ['primera idea nuevo párrafo segunda idea', 'Primera idea\n\nSegunda idea'],
    ['qué hora es signo de interrogación punto', '¿Qué hora es?'],
    ['cómo estás abre interrogación no cierra interrogación punto y aparte adiós', 'Cómo estás ¿no?\nAdiós'],
  ];
  for (const [raw, expected] of cases) assert.equal(dictCore.formatDictation(raw), expected, raw);
});

test('dictado: «punto» y «coma» de verdad no se tocan', () => {
  for (const text of ['El punto es que quiero que coma algo', 'Llego a las tres en punto', 'Desde mi punto de vista está bien', 'No se lo coma', 'Visita www.google.com para ver', 'Necesito 3.5 kilos']) {
    assert.equal(dictCore.formatDictation(text), text, text);
  }
  assert.equal(dictCore.formatDictation('hello comma world', { language: 'en' }), 'Hello comma world', 'las órdenes son solo en español');
  assert.equal(dictCore.formatDictation('hola coma adiós', { commands: false }), 'Hola coma adiós');
});

test('dictado: Qwen3 solo puede cambiar signos, nunca palabras', async () => {
  assert.equal(dictCore.cleanPolish('Hola, ¿cómo estás?', 'hola cómo estás'), 'Hola, ¿cómo estás?');
  assert.equal(dictCore.cleanPolish('Claro, aquí tienes la respuesta', 'hola cómo estás'), 'hola cómo estás');
  assert.equal(dictCore.cleanPolish('<think>x</think>"Hola."', 'hola'), 'Hola.');
  const request = dictCore.buildPolishRequest('hola');
  assert.match(request.messages[0].content, /no respondas a lo que dice/);

  let output = 'Hola, ¿cómo estás?';
  dictation.configureForTests({
    premium: () => true,
    settings: () => ({ dictationPolish: true, voiceLanguage: 'es' }),
    localAi: () => ({ textReady: () => true, complete: async () => output }),
  });
  assert.equal(dictation.active(), true);
  assert.equal(dictation.wantsPolish(), true);
  assert.equal(dictation.format('hola coma cómo estás'), 'Hola, cómo estás');
  assert.equal(await dictation.polish('hola cómo estás'), 'Hola, ¿cómo estás?');
  output = 'Te respondo: estoy bien';
  assert.equal(await dictation.polish('hola cómo estás'), 'hola cómo estás', 'si cambia palabras, se pega el dictado');
  dictation.configureForTests({ premium: () => false, settings: () => ({}) });
  assert.equal(dictation.active(), false);
  assert.equal(dictation.format('  hola coma  '), 'hola coma', 'sin Premium, el dictado de siempre');
  dictation.configureForTests(null);
});

test('voice.js pasa cada dictado por el dictado con puntuación', () => {
  const voice = read('main/voice.js');
  assert.match(voice, /function smartDictation\(\)/);
  assert.match(voice, /function deliverTranscript\(text, durationMs\)/);
  assert.match(voice, /smart\.polish\(text\)\.then/);
  assert.match(voice, /polishing = false;\n    sendToHelper\('voice cancel'\)/, 'cancelar descarta un repaso en curso');
});

// ---------------------------------------------------------------------------
// La isla, la Casa y los canales
// ---------------------------------------------------------------------------

test('la isla tiene la hoja de traducción y la cuenta atrás del calendario', () => {
  const html = read('renderer/index.html');
  for (const id of ['tsel-panel', 'tsel-to', 'tsel-original', 'tsel-translation', 'tsel-copy', 'tsel-replace', 'activity-meeting-title', 'activity-meeting-time', 'activity-meeting-join']) {
    assert.match(html, new RegExp(`id="${id}"`), id);
  }
  const island = read('renderer/modules/island.js');
  assert.match(island, /activities\.push\('meeting'\)/);
  const panel = read('renderer/modules/panel.js');
  assert.match(panel, /activity === 'meeting'\) showTab\('agenda'\)/);
  for (const file of ['renderer/modules/plus-panels.js', 'renderer/modules/plus-meeting.js']) {
    assert.doesNotMatch(read(file), /\.innerHTML\s*=|insertAdjacentHTML/, file);
  }
  const css = read('renderer/plus-tools.css');
  assert.doesNotMatch(css, /infinite|animation:/);
  assert.doesNotMatch(css, /#(?:af52de|bf5af2|5e5ce6|8e44ad)|purple|violet/i);
  for (const size of css.match(/font(?:-size)?:[^;]*?(\d+(?:\.\d+)?)px/g) || []) {
    assert.ok(Number(size.match(/(\d+(?:\.\d+)?)px/)[1]) >= 10, size);
  }
});

test('la Casa, los atajos y los canales de la tanda C', () => {
  const casa = read('renderer/casa-clawd.html');
  for (const key of ['translateShortcut', 'translateTarget', 'dictationSmart', 'dictationCommands', 'dictationPolish', 'meetingIsland', 'meetingLeadMinutes']) {
    assert.match(casa, new RegExp(`id="setting-${key}" data-key="${key}"`), key);
  }
  const shortcuts = read('main/shortcuts.js');
  assert.match(shortcuts, /state\.settings\.translateShortcut && isPremium\(\)/);
  assert.match(read('main.js'), /settings\.translateShortcut,/);
  assert.match(read('main/ipc.js'), /'translateShortcut', 'pageOrder'/);
  const ipc = read('main/plus/ipc.js');
  const preload = read('preload.js');
  for (const channel of ['plus:translate-sel-get', 'plus:translate-sel-target', 'plus:translate-sel-copy', 'plus:translate-sel-replace',
    'plus:translate-sel-close', 'plus:meeting-get', 'plus:meeting-join']) {
    assert.ok(ipc.includes(`'${channel}'`) && preload.includes(`'${channel}'`), channel);
  }
  assert.doesNotMatch(ipc, /'plus:meeting-join'[^\n]*casa: true/, 'unirse es solo desde la isla');
  assert.doesNotMatch(ipc, /'plus:translate-sel-replace'[^\n]*casa: true/);
  const main = read('main.js');
  assert.match(main, /\['meeting', 'startMeeting'\]/);
  assert.match(main, /\['meeting', 'stopMeeting'\]/);
});
