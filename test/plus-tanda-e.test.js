'use strict';

// Premium · tanda E: prueba gratis de 7 días, perfiles (Clase, Gaming, Noche)
// e isla por pantalla.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const trial = require('../main/trial-core');
const profilesCore = require('../main/plus/profiles-core');
const profiles = require('../main/plus/profiles');
const screens = require('../main/plus/screens-core');
const config = require('../main/config');

const ROOT = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');
const DAY = trial.DAY_MS;

test('prueba gratis: 7 días, una vez por equipo y sin trucos de reloj ni de archivo', () => {
  const now = Date.UTC(2026, 11, 12, 10);
  assert.equal(trial.trialStatus(null, 'pc1', now).state, 'available');
  const record = trial.createRecord('pc1', now);
  const active = trial.trialStatus(record, 'pc1', now + DAY / 2);
  assert.equal(active.state, 'active');
  assert.equal(active.daysLeft, 7);
  assert.equal(trial.trialStatus(record, 'pc1', now + 6.5 * DAY).daysLeft, 1);
  assert.equal(trial.trialStatus(record, 'pc1', now + 7 * DAY).state, 'used', 'a los 7 días vuelve a la versión básica');
  assert.equal(trial.trialStatus(record, 'pc2', now).state, 'used', 'copiar el archivo a otro PC no da otra prueba');
  assert.equal(trial.trialStatus({ ...record, endsAt: record.endsAt + 30 * DAY }, 'pc1', now).state, 'used', 'alargar la fecha invalida la prueba');
  assert.equal(trial.trialStatus({ ...record, lastSeen: now + 3 * DAY }, 'pc1', now + DAY).state, 'used', 'atrasar el reloj termina la prueba');
  assert.equal(trial.trialLabel({ state: 'active', daysLeft: 1 }), 'Te queda 1 día de prueba');
  assert.equal(trial.trialLabel({ state: 'active', daysLeft: 4 }), 'Te quedan 4 días de prueba');
});

test('prueba gratis: license.js la guarda aparte, la empieza una sola vez y cuenta como Premium', async () => {
  const license = require('../main/license');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'michi-trial-'));
  license.configureForTests({ device: 'f'.repeat(64), dir });
  try {
    assert.equal(license.describe().trial.state, 'available');
    assert.equal(license.isPremiumActive(), false);
    const first = await license.startTrial();
    assert.equal(first.ok, true);
    assert.equal(first.status.trial.state, 'active');
    assert.equal(first.status.trial.daysLeft, 7);
    assert.equal(license.isPremiumActive(), true, 'la prueba activa Premium');
    assert.ok(fs.existsSync(path.join(dir, 'trial.json')), 'se guarda en trial.json, aparte de la licencia');
    const again = await license.startTrial();
    assert.equal(again.ok, false);
    await license.deactivate();
    license.configureForTests({ dir });
    assert.equal(license.describe().trial.state, 'active', 'quitar la licencia no reinicia la prueba');
    assert.equal(license.isTrialActive(Date.now() + 8 * DAY), false, 'a los 8 días ya no cuenta');
  } finally {
    license.configureForTests({ dir: null });
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('perfiles: aplicar guarda cómo estaba todo y volver lo deja igual', () => {
  const before = { doNotDisturb: false, phoneNotices: true, lyrics: true, glow: true, gamerMode: false, theme: 'auto', animations: 'always', wellbeingEyes: true, wellbeingPosture: true };
  const clase = profilesCore.planApply(before, 'clase', {});
  assert.equal(clase.startFocus, true);
  assert.equal(clase.changes.activeProfile, 'clase');
  assert.deepEqual(clase.changes.profileRestore, { doNotDisturb: false, phoneNotices: true, lyrics: true, glow: true });
  const during = { ...before, ...clase.changes };
  // Pasar de Clase a Noche: lo que solo tocaba Clase vuelve; lo guardado sigue siendo lo de antes de Clase.
  const noche = profilesCore.planApply(during, 'noche', during.profileRestore);
  assert.equal(noche.changes.phoneNotices, true);
  assert.equal(noche.changes.lyrics, true);
  assert.equal(noche.changes.theme, 'dark');
  assert.equal(noche.changes.profileRestore.doNotDisturb, false, 'no se pierde el valor original');
  const after = { ...during, ...noche.changes };
  const back = profilesCore.planRestore(after.profileRestore);
  const final = { ...after, ...back.changes };
  for (const key of Object.keys(before)) assert.equal(final[key], before[key], `${key} vuelve a como estaba`);
  assert.equal(final.activeProfile, 'none');
  assert.deepEqual(profilesCore.cleanRestore({ doNotDisturb: true, shortcut: 'x', glow: { a: 1 } }), { doNotDisturb: true });
});

test('perfiles: el módulo guarda, avisa a las ventanas y solo es Premium', () => {
  let settings = config.validateSettings({});
  const saved = [];
  let focus = 0;
  let premium = true;
  profiles.configureForTests({
    premium: () => premium,
    settings: () => settings,
    save: values => { saved.push(values); return true; },
    setSettings: next => { settings = next; },
    broadcast: () => {},
    startFocus: () => { focus++; },
  });
  try {
    const result = profiles.apply('gaming');
    assert.equal(result.ok, true);
    assert.equal(result.active, 'gaming');
    assert.equal(settings.doNotDisturb, true);
    assert.equal(focus, 0);
    assert.equal(profiles.apply('clase').active, 'clase');
    assert.equal(focus, 1, 'Clase empieza un Focus');
    assert.equal(profiles.restore().active, 'none');
    assert.equal(settings.doNotDisturb, config.DEFAULT_SETTINGS.doNotDisturb);
    assert.equal(settings.gamerMode, config.DEFAULT_SETTINGS.gamerMode);
    premium = false;
    assert.equal(profiles.apply('noche').ok, false);
  } finally {
    profiles.configureForTests(null);
  }
});

test('ajustes de la tanda E: valores por defecto y limpieza', () => {
  const clean = config.validateSettings({ activeProfile: 'fiesta', profileRestore: 'x', screenMode: 'todas' });
  assert.equal(clean.activeProfile, 'none');
  assert.deepEqual(clean.profileRestore, {});
  assert.equal(clean.screenMode, 'fixed');
  assert.equal(config.validateSettings({ screenMode: 'all' }).screenMode, 'all');
});

test('isla por pantalla: sigue al ratón sin saltar al cruzar y mini isla con hora, canción y Focus', () => {
  const displays = [
    { id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1040 } },
    { id: 2, bounds: { x: 1920, y: 0, width: 2560, height: 1440 }, workArea: { x: 1920, y: 0, width: 2560, height: 1400 } },
  ];
  let step = screens.followStep(null, { displays, point: { x: 2000, y: 10 }, currentId: '1', expanded: false });
  assert.equal(step.moveTo, null, 'una lectura no basta');
  step = screens.followStep(step.memo, { displays, point: { x: 2100, y: 10 }, currentId: '1', expanded: false });
  assert.equal(step.moveTo, '2');
  assert.equal(screens.followStep(step.memo, { displays, point: { x: 2100, y: 10 }, currentId: '1', expanded: true }).moveTo, null, 'abierta no se mueve');
  assert.deepEqual(screens.miniBounds(displays[1]), { x: 1920 + (2560 - 236) / 2, y: 6, width: 236, height: 46 });
  assert.deepEqual(screens.miniDisplays(displays, '1').map(d => d.id), [2]);
  const mini = screens.miniState({ now: new Date(2026, 11, 12, 21, 5), music: { status: 'playing', title: 'Blinding Lights', artist: 'The Weeknd' }, pomodoro: { status: 'running', remainingMs: 754_000 } });
  assert.deepEqual(mini, { time: '21:05', track: { title: 'Blinding Lights', artist: 'The Weeknd', playing: true }, focus: '12:34', paused: false });
  assert.equal(screens.miniState({ now: new Date(2026, 11, 12, 21, 5), hour12: true }).time, '9:05 p. m.');
});

test('Casa, IPC y ventanas de la tanda E', () => {
  const html = read('renderer/casa-clawd.html');
  for (const id of ['trial-card', 'btn-trial-start', 'plus-profiles', 'btn-profile-restore', 'setting-screenMode']) assert.match(html, new RegExp(`id="${id}"`));
  const ipc = read('main/plus/ipc.js');
  for (const channel of ['plus:profiles-get', 'plus:profile-apply', 'plus:profile-restore', 'plus:screens-get']) assert.ok(ipc.includes(`'${channel}'`), channel);
  assert.match(read('main/ipc.js'), /'license:start-trial'/);
  assert.match(read('preload.js'), /startTrial: \(\) => ipcRenderer\.invoke\('license:start-trial'\)/);
  const mini = read('renderer/mini-island.html');
  assert.match(mini, /default-src 'none'/, 'la mini isla no carga nada de fuera');
  assert.doesNotMatch(read('main/plus/screens.js'), /preload\s*:/, 'la mini isla no tiene preload');
  assert.doesNotMatch(read('renderer/mini-island.js'), /innerHTML/);
  assert.match(read('main/edition.js'), /isPremiumActive/);
  for (const file of ['renderer/mini-island.css', 'renderer/casa-clawd.css']) {
    const css = read(file);
    for (const [, size] of css.matchAll(/font-size:\s*([\d.]+)px/g)) assert.ok(Number(size) >= 10, `${file}: ${size}px`);
    assert.doesNotMatch(css, /#(?:af52de|bf5af2|8b5cf6|a855f7|7c3aed)/i, 'sin morado');
  }
});
