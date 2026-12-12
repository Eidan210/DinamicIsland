'use strict';

// Michi Premium · tanda 4: modo gamer (8), panel de GitHub (9), grabador (17),
// niveles del Michi (18) y automatizaciones (19).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const xpCore = require('../main/plus/xp-core');
const xp = require('../main/plus/xp');
const gamerCore = require('../main/plus/gamer-core');
const gamer = require('../main/plus/gamer');
const autoCore = require('../main/plus/automations-core');
const automations = require('../main/plus/automations');
const ghCore = require('../main/plus/github-core');
const github = require('../main/plus/github');
const recCore = require('../main/plus/recorder-core');
const recorder = require('../main/plus/recorder');
const { DEFAULT_SETTINGS, validateSettings } = require('../main/config');

const MIN = 60 * 1000;
const ROOT = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');

test('ajustes de la tanda 4: valores por defecto y limpieza', () => {
  for (const key of ['michiLevels', 'gamerMode', 'githubAlerts', 'recorderAudio']) assert.equal(DEFAULT_SETTINGS[key], true, key);
  assert.equal(DEFAULT_SETTINGS.gamerLimitMinutes, 0);
  assert.deepEqual(DEFAULT_SETTINGS.automations, []);
  const clean = validateSettings({ ...DEFAULT_SETTINGS, gamerMode: 0, gamerLimitMinutes: 33, automations: 'nada' });
  assert.equal(clean.gamerMode, true);
  assert.equal(clean.gamerLimitMinutes, 0);
  assert.deepEqual(clean.automations, []);
  assert.equal(validateSettings({ gamerLimitMinutes: '120' }).gamerLimitMinutes, 120);
  assert.equal(validateSettings({ githubAlerts: false }).githubAlerts, false);
});

// ---------------------------------------------------------------------------
// Niveles del Michi
// ---------------------------------------------------------------------------

test('niveles: umbrales, títulos y progreso', () => {
  assert.equal(xpCore.threshold(1), 0);
  assert.equal(xpCore.threshold(2), 50);
  assert.equal(xpCore.threshold(5), 500);
  const view = xpCore.levelFor(160);
  assert.equal(view.level, 3);
  assert.equal(view.into, 10);
  assert.equal(view.needed, 150);
  assert.equal(view.title, 'Michi aprendiz');
  assert.equal(xpCore.titleFor(20), 'Michi leyenda');
});

test('niveles: suma por enfoque, tareas y agua con tope diario y racha', () => {
  const day1 = new Date(2026, 11, 10, 9).getTime();
  let r = xpCore.award(null, { reason: 'focus', amount: 25, now: day1 });
  assert.equal(r.gained, 25);
  r = xpCore.award(r.state, { reason: 'task', key: 'task:1', now: day1 });
  assert.equal(r.gained, 10);
  assert.equal(r.state.xp, 35);
  // la misma tarea no cuenta dos veces el mismo día
  assert.equal(xpCore.award(r.state, { reason: 'task', key: 'task:1', now: day1 }).gained, 0);
  // algo desconocido no suma
  assert.equal(xpCore.award(r.state, { reason: 'hack', amount: 999, now: day1 }).gained, 0);
  r = xpCore.award(r.state, { reason: 'focus', amount: 30, now: day1 });
  assert.equal(r.leveledUp, true, '65 puntos pasan del nivel 1 al 2');
  assert.equal(r.level, 2);
  // tope diario
  let s = r.state;
  for (let i = 0; i < 10; i += 1) s = xpCore.award(s, { reason: 'focus', amount: 60, now: day1 }).state;
  assert.equal(s.today, xpCore.DAILY_CAP);
  // al día siguiente: racha de 2 días, bonus de 10
  const next = xpCore.award(s, { reason: 'water', now: new Date(2026, 11, 11, 9).getTime() });
  assert.equal(next.state.streak, 2);
  assert.equal(next.gained, 3 + 10);
  // saltarse un día reinicia la racha
  assert.equal(xpCore.award(next.state, { reason: 'water', now: new Date(2026, 11, 13, 9).getTime() }).state.streak, 1);
});

test('niveles: guarda, avisa al subir y respeta Premium y el ajuste', () => {
  let stored = null;
  const notices = [];
  const sent = [];
  const settings = {};
  let premium = false;
  xp.configureForTests({
    now: () => new Date(2026, 11, 12, 10).getTime(), settings: () => settings, premium: () => premium,
    read: () => stored, write: data => { stored = JSON.parse(JSON.stringify(data)); },
    addNotice: n => notices.push(n), send: (channel, value) => sent.push([channel, value]),
  });
  assert.equal(xp.award('focus', 60), null, 'sin Premium no suma');
  premium = true;
  const result = xp.award('focus', 60);
  assert.equal(result.gained, 60);
  assert.equal(stored.xp, 60);
  assert.equal(notices.length, 1);
  assert.match(notices[0].title, /nivel 2/);
  assert.equal(notices[0].variant, 'notch-drop');
  assert.equal(sent.at(-1)[0], 'plus:xp');
  settings.michiLevels = false;
  assert.equal(xp.award('focus', 10), null);
  assert.equal(xp.getXp().enabled, false);
});

test('niveles: enfoque, tareas y agua llaman a xp.award', () => {
  assert.match(read('main/focus-stats.js'), /require\('\.\/plus\/xp'\)\.award\('focus', added\)/);
  assert.match(read('main/tasks.js'), /award\('task', 1, `task:\$\{task\.id\}`\)/);
  assert.match(read('main/water.js'), /award\('water', 1,/);
});

// ---------------------------------------------------------------------------
// Modo gamer
// ---------------------------------------------------------------------------

test('modo gamer: reconoce juegos y guarda los avisos mientras juegas', () => {
  assert.equal(gamerCore.isGame('VALORANT-Win64-Shipping.exe'), true);
  assert.equal(gamerCore.isGame('Code'), false);
  assert.equal(gamerCore.isGame('mygame', ['mygame']), true);
  const s = gamerCore.newSession();
  const t0 = 1_000_000;
  assert.equal(gamerCore.step(s, { now: t0, enabled: true, game: 'Valorant' }).started, true);
  assert.equal(gamerCore.shouldHold({ alert: true, kind: 'wellbeing', tone: 'info' }, s), true);
  assert.equal(gamerCore.shouldHold({ alert: true, kind: 'call', tone: 'info' }, s), false, 'las llamadas pasan');
  assert.equal(gamerCore.shouldHold({ alert: true, kind: 'battery', tone: 'danger' }, s), false, 'el peligro pasa');
  assert.equal(gamerCore.shouldHold({ alert: false, kind: 'x' }, s), false);
  gamerCore.hold(s, { title: 'Descansa la vista' });
  gamerCore.hold(s, { title: 'Te piden una revisión' });
  // un vistazo de medio minuto a Discord no termina la sesión
  gamerCore.step(s, { now: t0 + 20 * MIN, enabled: true, game: 'Valorant' });
  assert.equal(gamerCore.step(s, { now: t0 + 20 * MIN + 30_000, enabled: true }).ended, false);
  assert.equal(gamerCore.step(s, { now: t0 + 40 * MIN, enabled: true, game: 'Valorant' }).ended, false);
  const end = gamerCore.step(s, { now: t0 + 42 * MIN, enabled: true });
  assert.equal(end.ended, true);
  assert.equal(end.summary.title, 'Jugaste 40 min de Valorant');
  assert.equal(end.summary.text, 'Llegaron 2 avisos: «Descansa la vista», «Te piden una revisión»');
  assert.equal(s.active, false);
});

test('modo gamer: duración, límite diario y pantalla completa sin juego', () => {
  assert.equal(gamerCore.formatDuration(45), '45 min');
  assert.equal(gamerCore.formatDuration(80), '1 h 20 min');
  assert.equal(gamerCore.formatDuration(120), '2 h');
  let totals = gamerCore.addPlaytime(null, '2026-12-12', 100);
  assert.equal(gamerCore.limitReached(totals, 120), false);
  totals = gamerCore.addPlaytime(totals, '2026-12-12', 25);
  assert.equal(gamerCore.limitReached(totals, 120), true);
  assert.equal(gamerCore.limitReached(totals, 0), false);
  assert.equal(gamerCore.addPlaytime(totals, '2026-12-13', 1).minutes, 1, 'cada día empieza de cero');
  const s = gamerCore.newSession();
  gamerCore.step(s, { now: 0, enabled: true, fullscreen: true });
  assert.equal(gamerCore.step(s, { now: 10 * MIN, enabled: true }).summary, null, 'una película sin avisos no dice nada');
});

test('modo gamer: filtra los avisos de la isla y avisa al terminar', () => {
  let filter = null;
  let fg = null;
  const notices = [];
  const settings = { gamerLimitMinutes: 0 };
  let now = 0;
  let fullscreen = false;
  gamer.configureForTests({
    now: () => now, day: () => '2026-12-12', settings: () => settings, fullscreen: () => fullscreen, premium: () => true,
    extraGames: () => [], onForeground: fn => { fg = fn; }, setNoticeFilter: fn => { filter = fn; },
    addNotice: n => notices.push(n), setInterval: () => ({}), clearInterval: () => {},
  });
  let started = '';
  gamer.onGameStart(name => { started = name; });
  gamer.startGamer();
  assert.equal(filter({ alert: true, kind: 'summary', tone: 'info', title: 'Hola' }), '', 'sin juego no guarda nada');
  fg({ rawName: 'cs2', appName: 'Counter-Strike 2' });
  assert.equal(started, 'Counter-Strike 2');
  assert.equal(gamer.isPlaying(), true);
  assert.equal(filter({ alert: true, kind: 'summary', tone: 'info', title: 'Buenos días' }), 'hold');
  now = 30 * MIN;
  fg({ rawName: 'explorer', appName: 'Explorador' });
  now = 32 * MIN;
  gamer._internal.tick();
  assert.equal(gamer.isPlaying(), false);
  assert.equal(notices.at(-1).kind, 'gamer');
  assert.match(notices.at(-1).text, /Llegó 1 aviso: «Buenos días»/);
  settings.gamerMode = false;
  fg({ rawName: 'cs2' });
  assert.equal(gamer.isPlaying(), false, 'apagado no hace nada');
  gamer.stopGamer();
  assert.equal(filter, null);
});

test('modo gamer: notices.js deja filtrar y gaming.js comparte su lista', () => {
  const notices = read('main/notices.js');
  assert.match(notices, /function setNoticeFilter\(fn\)/);
  assert.match(notices, /noticeFilter\(notice\) === 'hold'\) notice\.alert = false/);
  assert.match(read('main/gaming.js'), /getGameNames: \(\) => getController\(\)\.gameNames\(\)/);
});

// ---------------------------------------------------------------------------
// Automatizaciones
// ---------------------------------------------------------------------------

test('automatizaciones: solo reglas válidas y con su texto', () => {
  const rules = autoCore.normalizeRules([
    { when: { type: 'app', value: 'Code.exe' }, do: { type: 'focus' } },
    { when: { type: 'time', value: '22:30' }, do: { type: 'notice', value: 'Prepara la mochila' } },
    { when: { type: 'time', value: '25:00' }, do: { type: 'focus' } },
    { when: { type: 'charger', value: 'off' }, do: { type: 'volume', value: 30 } },
    { when: { type: 'startup' }, do: { type: 'open', value: 'javascript:alert(1)' } },
    { when: { type: 'startup' }, do: { type: 'open', value: 'github.com/Eidan210' } },
    { when: { type: 'game' }, do: { type: 'run', value: 'cmd.exe' } },
    { when: { type: 'game' }, do: { type: 'volume', value: 300 } },
  ]);
  assert.deepEqual(rules.map(autoCore.describeRule), [
    'Al abrir Code, empezar Focus',
    'A las 22:30, recordarte «Prepara la mochila»',
    'Al quitar el cargador, poner el volumen al 30 %',
    'Al abrir Michi, abrir github.com/Eidan210',
  ]);
  assert.equal(new Set(rules.map(r => r.id)).size, rules.length, 'cada regla tiene su id');
  assert.equal(autoCore.cleanUrl('https://user:pw@evil.com'), '');
  assert.equal(autoCore.normalizeRules(new Array(40).fill({ when: { type: 'startup' }, do: { type: 'focus' } })).length, 20);
});

test('automatizaciones: se disparan una vez por minuto y con la app correcta', () => {
  const fired = new Map();
  const rules = autoCore.normalizeRules([
    { when: { type: 'app', value: 'Code' }, do: { type: 'focus' } },
    { when: { type: 'app', value: 'Steam' }, do: { type: 'mute' }, on: false },
  ]);
  assert.equal(autoCore.match(rules, { type: 'app', value: 'code' }, { now: 0, fired }).length, 1);
  assert.equal(autoCore.match(rules, { type: 'app', value: 'Code' }, { now: 30_000, fired }).length, 0, 'enfriamiento');
  assert.equal(autoCore.match(rules, { type: 'app', value: 'Code' }, { now: 61_000, fired }).length, 1);
  assert.equal(autoCore.match(rules, { type: 'app', value: 'Steam' }, { now: 0, fired }).length, 0, 'pausada');
});

test('automatizaciones: ejecutan la acción y guardan desde la Casa', () => {
  const done = [];
  let fg = null;
  let power = null;
  let saved = null;
  const settings = {
    automations: [
      { when: { type: 'app', value: 'Code' }, do: { type: 'focus' } },
      { when: { type: 'time', value: '07:00' }, do: { type: 'notice', value: 'Agua' } },
      { when: { type: 'charger', value: 'off' }, do: { type: 'music', value: 'pause' } },
      { when: { type: 'startup' }, do: { type: 'volume', value: 20 } },
    ],
  };
  let clock = '06:59';
  automations.configureForTests({
    now: () => Date.now(), clock: () => clock, settings: () => settings, premium: () => true,
    onForeground: fn => { fg = fn; }, onPower: fn => { power = fn; }, onGameStart: () => {},
    actions: {
      focus: () => done.push('focus'), volume: v => done.push(`volume ${v}`), mute: () => done.push('mute'),
      music: v => done.push(`music ${v}`), notice: v => done.push(`notice ${v}`), open: v => done.push(`open ${v}`),
    },
    saveSettings: values => { saved = values; return true; }, setInterval: () => ({}), clearInterval: () => {},
  });
  automations.startAutomations();
  assert.deepEqual(done, ['volume 20']);
  fg({ rawName: 'Code.exe', appName: 'Visual Studio Code' });
  fg({ rawName: 'Code.exe', appName: 'Visual Studio Code' });
  automations._internal.everyMinute();
  clock = '07:00';
  automations._internal.everyMinute();
  power('off');
  assert.deepEqual(done, ['volume 20', 'focus', 'notice Agua', 'music pause']);
  const result = automations.save([{ when: { type: 'game' }, do: { type: 'mute' } }, { when: { type: 'nope' } }]);
  assert.equal(result.ok, true);
  assert.equal(saved.automations.length, 1);
  assert.equal(result.rules[0].text, 'Al empezar a jugar, silenciar el sonido');
});

// ---------------------------------------------------------------------------
// GitHub
// ---------------------------------------------------------------------------

const pr = (repo, number, extra = {}) => ({
  repository_url: `https://api.github.com/repos/${repo}`, number, title: `PR ${number}`,
  html_url: `https://github.com/${repo}/pull/${number}`, user: { login: 'sergio' }, updated_at: '2026-12-11T10:00:00Z', ...extra,
});

test('github: limpia los PR, resume las pruebas y solo abre github.com', () => {
  const pulls = ghCore.cleanPulls({ items: [pr('Eidan210/dinamicisland', 4), pr('a/b', 0), { ...pr('x/y', 3), html_url: 'https://evil.com/x' }] });
  assert.equal(pulls.length, 1);
  assert.equal(pulls[0].id, 'Eidan210/dinamicisland#4');
  assert.equal(ghCore.summarizeChecks({ check_runs: [] }), 'none');
  assert.equal(ghCore.summarizeChecks({ check_runs: [{ status: 'completed', conclusion: 'success' }, { status: 'in_progress' }] }), 'pending');
  assert.equal(ghCore.summarizeChecks({ check_runs: [{ status: 'completed', conclusion: 'failure' }, { status: 'queued' }] }), 'failure');
  assert.equal(ghCore.summarizeChecks({ check_runs: [{ status: 'completed', conclusion: 'success' }] }), 'success');
  assert.equal(ghCore.githubUrl('https://github.com/a/b'), 'https://github.com/a/b');
  assert.equal(ghCore.githubUrl('https://github.com.evil.io/a'), '');
  assert.equal(ghCore.githubUrl('javascript:alert(1)'), '');
  assert.equal(ghCore.looksLikeToken('github_pat_' + 'a'.repeat(40)), true);
  assert.equal(ghCore.looksLikeToken('ghp_' + 'B'.repeat(36)), true);
  assert.equal(ghCore.looksLikeToken('hola mundo'), false);
});

test('github: avisa solo de lo nuevo', () => {
  const a = { id: 'r/x#1', repo: 'r/x', number: 1, title: 'Arreglar login', author: 'ana' };
  const b = { id: 'r/x#2', repo: 'r/x', number: 2, title: 'Nuevo panel' };
  assert.deepEqual(ghCore.diff(null, { reviews: [a] }), [], 'la primera lectura no avisa');
  const events = ghCore.diff(
    { reviews: [], mine: [{ ...b, checks: 'pending' }] },
    { reviews: [a], mine: [{ ...b, checks: 'failure' }] },
  );
  assert.deepEqual(events.map(e => e.type), ['review', 'failed']);
  assert.equal(ghCore.eventMessage(events[0]).text, 'ana · Arreglar login (r/x #1)');
  assert.deepEqual(ghCore.diff({ mine: [{ ...b, checks: 'failure' }] }, { mine: [{ ...b, checks: 'success' }] }).map(e => e.type), ['fixed']);
});

function fakeGithub(routes) {
  const calls = [];
  return {
    calls,
    fetch: async (url, options) => {
      calls.push([url, options.headers.Authorization]);
      const route = routes.find(([pattern]) => url.includes(pattern));
      if (!route) return { ok: false, status: 404, json: async () => ({}) };
      const body = typeof route[1] === 'function' ? route[1]() : route[1];
      return { ok: true, status: 200, json: async () => body };
    },
  };
}

test('github: lee con el token, avisa de revisiones nuevas y valida el token', async () => {
  const sha = 'a'.repeat(40);
  let reviews = [];
  const api = fakeGithub([
    ['/user', { login: 'Eidan210', name: 'Eidan' }],
    ['review-requested', () => ({ items: reviews })],
    ['author%3AEidan210', { items: [pr('Eidan210/dinamicisland', 7)] }],
    ['/notifications', [{}, {}, {}]],
    ['/pulls/7', { head: { sha } }],
    [`/commits/${sha}/check-runs`, { check_runs: [{ status: 'completed', conclusion: 'success' }] }],
  ]);
  let stored = '';
  const notices = [];
  const sent = [];
  github.configureForTests({
    now: () => 1000, settings: () => ({}), premium: () => true, fetch: api.fetch, canEncrypt: () => true,
    readToken: () => stored, writeToken: t => { stored = t; return true; }, openExternal: () => {},
    addNotice: n => notices.push(n), send: (c, v) => sent.push([c, v]), setInterval: () => ({}), clearInterval: () => {},
  });
  assert.equal((await github.setToken('no es un token')).ok, false);
  const token = 'github_pat_' + 'x'.repeat(40);
  const result = await github.setToken(token);
  assert.equal(result.ok, true);
  assert.equal(stored, token);
  assert.equal(result.user.login, 'Eidan210');
  assert.equal(result.mine[0].checks, 'success');
  assert.equal(result.unread, 3);
  assert.ok(api.calls.every(([, auth]) => auth === `Bearer ${token}`));
  assert.equal(notices.length, 0, 'la primera lectura no avisa');
  reviews = [pr('Lean/app', 12, { user: { login: 'ana' } })];
  await github.refresh();
  assert.equal(notices.length, 1);
  assert.equal(notices[0].title, 'Te piden una revisión');
  assert.equal(notices[0].kind, 'github');
  assert.equal(github.open('https://evil.com'), false);
  assert.equal((await github.setToken('')).hasToken, false);
  assert.equal(stored, '');
});

test('github: un token que GitHub no acepta no se guarda', async () => {
  let stored = '';
  github.configureForTests({
    now: () => 0, settings: () => ({}), premium: () => true, canEncrypt: () => true,
    fetch: async () => ({ ok: false, status: 401, json: async () => ({}) }),
    readToken: () => stored, writeToken: t => { stored = t; return true; }, openExternal: () => {},
    addNotice: () => {}, send: () => {}, setInterval: () => ({}), clearInterval: () => {},
  });
  const result = await github.setToken('ghp_' + 'z'.repeat(36));
  assert.equal(result.ok, false);
  assert.match(result.error, /no aceptó el token/);
  assert.equal(stored, '');
});

// ---------------------------------------------------------------------------
// Grabador
// ---------------------------------------------------------------------------

test('grabador: nombres de archivo, tiempo y tamaño', () => {
  assert.equal(recCore.fileName(new Date(2026, 11, 12, 0, 30, 5)), 'Grabación 2026-12-12 00-30-05.webm');
  assert.equal(recCore.formatElapsed(75_000), '1:15');
  assert.equal(recCore.formatElapsed(3_725_000), '1:02:05');
  assert.equal(recCore.pickMime(type => type === 'video/webm;codecs=vp8,opus'), 'video/webm;codecs=vp8,opus');
  assert.equal(recCore.sizeText(1.5e9), '1,5 GB');
  assert.equal(recCore.sizeText(20e6), '20 MB');
});

test('grabador: escribe los trozos, guarda el video y solo deja capturar a la isla', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'michi-rec-'));
  let now = new Date(2026, 11, 12, 10, 0, 0).getTime();
  const notices = [];
  const island = { mainFrame: {} };
  const other = { mainFrame: {} };
  recorder.configureForTests({
    now: () => now, premium: () => true, folder: () => folder, join: path.join, basename: path.basename, fs,
    sources: async () => [{ id: 'screen:1', display_id: '2' }, { id: 'screen:0', display_id: '1' }],
    primaryId: () => '1', showItem: () => {}, contentsOf: frame => frame.owner, isIsland: c => c === island,
    addNotice: n => notices.push(n), send: () => {},
  });
  assert.equal(recorder.armed(), false);
  const started = recorder.start({ audio: true });
  assert.equal(started.ok, true);
  assert.equal(recorder.start().ok, false, 'una grabación a la vez');
  assert.equal(recorder.armed(), true);
  // otra página no puede capturar
  let answer = null;
  await recorder.chooseSource({ frame: { owner: other } }, v => { answer = v; });
  assert.deepEqual(answer, {});
  // la isla sí: pantalla principal y sonido del equipo
  const frame = { owner: island };
  island.mainFrame = frame;
  await recorder.chooseSource({ frame }, v => { answer = v; });
  assert.equal(answer.video.id, 'screen:0');
  assert.equal(answer.audio, 'loopback');
  assert.equal(recorder.armed(), false, 'la puerta se cierra al usarla');
  assert.equal(recorder.chunk(started.id, new Uint8Array([1, 2, 3]).buffer), true);
  assert.equal(recorder.chunk(999, new Uint8Array([4]).buffer), false);
  now += 75_000;
  const done = recorder.finish(started.id);
  assert.equal(done.saved, true);
  const file = path.join(folder, 'Grabación 2026-12-12 10-00-00.webm');
  assert.deepEqual([...fs.readFileSync(file)], [1, 2, 3]);
  assert.equal(notices[0].title, 'Grabación guardada');
  assert.match(notices[0].text, /1:15/);
  // cancelar no deja archivos sueltos
  const again = recorder.start({ audio: false });
  recorder.finish(again.id, { cancelled: true });
  assert.deepEqual(fs.readdirSync(folder), ['Grabación 2026-12-12 10-00-00.webm']);
  fs.rmSync(folder, { recursive: true, force: true });
});

test('grabador: el permiso de captura pasa por la puerta del grabador', () => {
  const bridge = read('main/bridge.js');
  assert.match(bridge, /permission === 'display-capture' \|\| permission === 'media'/);
  assert.match(bridge, /captureGate\(\) === true/);
  const main = read('main.js');
  assert.match(main, /setCaptureGate\(\(\) => recorder\.armed\(\)\)/);
  assert.match(main, /setDisplayMediaRequestHandler/);
});

// ---------------------------------------------------------------------------
// La isla, la Casa y el arranque
// ---------------------------------------------------------------------------

test('la isla y la Casa: GitHub, grabador, niveles, gamer y reglas', () => {
  const html = read('renderer/index.html');
  for (const id of ['github-open', 'github-panel', 'gh-reviews', 'gh-mine', 'recorder-pill', 'qc-record', 'i-pull', 'i-record', 'i-star']) {
    assert.ok(html.includes(`id="${id}"`), id);
  }
  const casa = read('renderer/casa-clawd.html');
  for (const id of ['plus-xp-card', 'setting-michiLevels', 'setting-gamerMode', 'setting-gamerLimitMinutes', 'plus-github-token', 'setting-githubAlerts', 'plus-auto-list', 'btn-plus-auto-add', 'setting-recorderAudio']) {
    assert.ok(casa.includes(`id="${id}"`), id);
  }
  assert.match(read('renderer/casa-clawd.html'), /id="plus-github-token" class="input-text"[^>]*/);
  assert.match(casa, /<input type="password" id="plus-github-token"/, 'el token no se ve en pantalla');
  const tools = read('renderer/modules/premium-tools.js');
  assert.match(tools, /initGithubPanel\(bindPanelDialog\)/);
  assert.match(tools, /initRecorder\(\)/);
  const preload = read('preload.js');
  for (const method of ['xp', 'github', 'setGithubToken', 'openGithub', 'automations', 'saveAutomations', 'recorderStart', 'recorderChunk', 'recorderStop']) {
    assert.match(preload, new RegExp(`\\b${method}: `), method);
  }
  const main = read('main.js');
  for (const name of ['gamer', 'automations', 'github']) assert.ok(main.includes(`['${name}', 'start`), name);
  assert.match(read('renderer/modules/notices.js'), /github: 'i-pull', recorder: 'i-record'/);
});
