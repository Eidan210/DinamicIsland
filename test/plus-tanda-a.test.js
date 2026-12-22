'use strict';

// Michi Premium · 12 funciones más, tanda A: temas de la isla (packs de
// temporada en la tienda), Michi con personalidad y copia de seguridad.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const items = require('../main/store-items-core');
const moodCore = require('../main/plus/mood-core');
const mood = require('../main/plus/mood');
const backupCore = require('../main/plus/backup-core');
const backup = require('../main/plus/backup');
const syncCore = require('../main/plus/sync-core');
const xpCore = require('../main/plus/xp-core');
const { DEFAULT_SETTINGS, validateSettings } = require('../main/config');

const ROOT = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');

test('ajustes de la tanda A: valores por defecto y limpieza', () => {
  assert.equal(DEFAULT_SETTINGS.michiPersonality, true);
  assert.equal(DEFAULT_SETTINGS.michiLateNight, true);
  assert.deepEqual(DEFAULT_SETTINGS.personalityRepos, []);
  const clean = validateSettings({ michiPersonality: 'no', michiLateNight: false, personalityRepos: ['C:\\a', 'c:\\A', '', 7, 'D:\\b\u0007'] });
  assert.equal(clean.michiPersonality, true, 'solo false lo apaga');
  assert.equal(clean.michiLateNight, false);
  assert.deepEqual(clean.personalityRepos, ['C:\\a', 'D:\\b']);
  assert.ok(syncCore.SETTINGS_SKIP.has('personalityRepos'), 'las rutas de este PC no viajan');
});

// ---------------------------------------------------------------------------
// 1. Temas de la isla: packs de temporada
// ---------------------------------------------------------------------------

const docPacks = () => {
  const doc = read('docs/tienda.md');
  const block = /### Packs de ejemplo[\s\S]*?```json\n([\s\S]*?)```/.exec(doc);
  return JSON.parse(block[1]).map(pack => ({ ...pack, amountInCents: 990000, vatInCents: 158067 }));
};

test('los packs de ejemplo de la documentación pasan la revisión de la tienda', () => {
  const { items: list, errors } = items.validateCatalog(docPacks());
  assert.deepEqual(errors, []);
  assert.deepEqual(list.map(item => item.id), ['navidad-nieve', 'halloween-calabaza', 'amor-y-amistad']);
  for (const pack of list) {
    assert.equal(pack.kind, 'pack');
    assert.ok(items.ISLAND_STYLES.includes(pack.island.style));
    assert.ok(pack.accessory.shapes.length > 0);
    assert.match(pack.season.from, /^\d{2}-\d{2}$/);
  }
});

test('un pack solo admite estilos y temporadas de la lista', () => {
  const [base] = docPacks();
  assert.equal(items.validateItem({ ...base, island: { style: 'neon' } }).ok, false);
  assert.equal(items.validateItem({ ...base, season: { from: '13-01', to: '01-01' } }).ok, false);
  assert.equal(items.validateItem({ ...base, season: { from: '12-01', to: '01-06', css: 'x' } }).ok, false);
  assert.equal(items.validateItem({ ...base, colors: { accent: 'red' } }).ok, false);
  assert.equal(items.validateItem({ ...base, accessory: { slot: 'head', shapes: [{ tag: 'image', href: 'x' }] } }).ok, false);
  const plain = items.validateItem({ ...base, island: undefined, season: undefined, accessory: undefined });
  assert.equal(plain.ok, true);
  assert.deepEqual(plain.item.island, { style: 'clasico' });
  assert.equal(plain.item.accessory, undefined);
});

test('la temporada cruza el año y se calcula por día', () => {
  const navidad = { from: '12-01', to: '01-06' };
  assert.equal(items.inSeason(navidad, new Date(2026, 11, 12)), true);
  assert.equal(items.inSeason(navidad, new Date(2027, 0, 6)), true);
  assert.equal(items.inSeason(navidad, new Date(2027, 0, 7)), false);
  assert.equal(items.inSeason({ from: '09-01', to: '09-30' }, new Date(2026, 8, 15)), true);
  assert.equal(items.inSeason({ from: '09-01', to: '09-30' }, new Date(2026, 9, 1)), false);
  assert.equal(items.inSeason(null), false);
});

test('la isla, la Casa y la tienda dibujan los packs sin HTML en texto', () => {
  const store = read('main/store.js');
  assert.match(store, /item\.kind === 'pack' && item\.id === data\.equipped\.pack/);
  assert.match(store, /\['theme', 'accessory', 'pack'\]\.includes\(kind\)/);
  const shop = read('renderer/modules/shop.js');
  assert.match(shop, /\['contorno', 'brillo'\]\.includes\(look\?\.island\)/);
  const css = read('renderer/shop.css');
  const packs = css.slice(css.indexOf('Packs de temporada'));
  for (const [, value] of packs.matchAll(/box-shadow:\s*([^;]+);/g)) {
    let depth = 0;
    const layers = [''];
    for (const ch of value) {
      if (ch === ',' && depth === 0) { layers.push(''); continue; }
      if (ch === '(') depth += 1;
      if (ch === ')') depth -= 1;
      layers[layers.length - 1] += ch;
    }
    for (const layer of layers) assert.match(layer.trim(), /^inset /, 'el borde va por dentro de la isla');
  }
  assert.match(packs, /inset 0 0 0 1\.5px var\(--store-rim\)/, 'mismo grosor que la luz del dictado');
  assert.match(packs, /clip-path: inset\(12px 0 0 0\)/, 'los lados empiezan donde acaba la unión');
  // El arco de la isla y el de las uniones comparten centro (12 px fuera de la isla) y radio (12 a 13,5 px).
  assert.match(packs, /circle at -12px 12px, transparent 11\.9px, var\(--store-rim\) 12\.1px, var\(--store-rim\) 13\.4px/);
  assert.match(packs, /circle at 14px 12px, transparent 11\.9px/);
  assert.match(packs, /circle at 0 12px, var\(--store-rim\) 12\.1px, var\(--store-rim\) 13\.4px, var\(--notch-shoulder-fill\) 13\.6px/);
  assert.match(read('renderer/index.html'), /<div id="island-store-rim" class="island-store-rim" aria-hidden="true"><\/div>/);
  assert.match(read('renderer/redesign-shell.css'), /clip-path: path\("M0 0H12\.5V12H12C12 5\.373 6\.627 0 0 0Z"\)/, 'la unión sigue siendo un cuarto de círculo de radio 12');
  const html = read('renderer/casa-clawd.html');
  assert.match(html, /id="shop-packs"/);
  const casa = read('renderer/casa-premium.js');
  assert.match(casa, /De temporada/);
  assert.doesNotMatch(casa, /innerHTML/);
});

// ---------------------------------------------------------------------------
// 9. Michi con personalidad
// ---------------------------------------------------------------------------

test('Michi sabe qué tipo de app tienes delante solo por su proceso', () => {
  assert.equal(moodCore.categorize('Code.exe'), 'code');
  assert.equal(moodCore.categorize('WindowsTerminal'), 'code');
  assert.equal(moodCore.categorize('chrome.exe'), 'browse');
  assert.equal(moodCore.categorize('Discord'), 'chat');
  assert.equal(moodCore.categorize('Notion'), 'study');
  assert.equal(moodCore.categorize('figma'), 'design');
  assert.equal(moodCore.categorize('cs2.exe', { isGame: name => name === 'cs2' }), 'game');
  assert.equal(moodCore.categorize('explorer'), '');
  assert.equal(moodCore.categorize(''), '');
});

test('un gesto por tipo de app, como mucho uno cada 20 minutos', () => {
  const state = moodCore.newState();
  const t0 = Date.UTC(2026, 11, 12, 15);
  assert.deepEqual(moodCore.onCategory(state, 'code', t0), { kind: 'code' });
  assert.equal(moodCore.onCategory(state, 'code', t0 + 1000), null, 'seguir en la misma app no repite');
  assert.deepEqual(moodCore.onCategory(state, 'browse', t0 + 2000), { kind: 'browse' });
  assert.equal(moodCore.onCategory(state, 'code', t0 + 3000), null, 'volver antes de 20 min no repite');
  assert.equal(moodCore.onCategory(state, '', t0 + 4000), null);
  assert.deepEqual(moodCore.onCategory(state, 'code', t0 + moodCore.COOLDOWN_MS), { kind: 'code' });
});

test('de noche bosteza una sola vez', () => {
  const state = moodCore.newState();
  assert.equal(moodCore.lateNight(state, new Date(2026, 11, 11, 22, 0).getTime()), null);
  const first = moodCore.lateNight(state, new Date(2026, 11, 11, 23, 45).getTime());
  assert.equal(first.kind, 'late');
  assert.ok(first.text.length > 5);
  assert.equal(moodCore.lateNight(state, new Date(2026, 11, 12, 1, 30).getTime()), null, 'la 1 a. m. es la misma noche');
  assert.equal(moodCore.lateNight(state, new Date(2026, 11, 12, 9, 0).getTime()), null);
  assert.equal(moodCore.lateNight(state, new Date(2026, 11, 12, 23, 40).getTime()).kind, 'late', 'otra noche, otro bostezo');
});

const HASH_A = 'a'.repeat(40);
const HASH_B = 'b'.repeat(40);
const reflog = (hash, action) => `${'0'.repeat(40)} ${hash} Eidan <e@x.test> 1765500000 -0500\t${action}\n`;

test('del registro de git solo cuentan los commits nuevos', () => {
  assert.deepEqual(moodCore.parseReflogLine(reflog(HASH_A, 'commit: feat: isla').trim()), { hash: HASH_A, message: 'feat: isla' });
  assert.deepEqual(moodCore.parseReflogLine(reflog(HASH_A, 'commit (initial): primero').trim()), { hash: HASH_A, message: 'primero' });
  assert.equal(moodCore.parseReflogLine(reflog(HASH_A, 'commit (amend): otra vez').trim()), null);
  assert.equal(moodCore.parseReflogLine(reflog(HASH_A, 'checkout: moving from main to x').trim()), null);
  assert.equal(moodCore.parseReflogLine(reflog(HASH_A, 'pull: Fast-forward').trim()), null);
  assert.equal(moodCore.parseReflogLine('basura'), null);
  const text = reflog(HASH_A, 'checkout: moving') + reflog(HASH_B, 'commit: fix: hora');
  assert.deepEqual(moodCore.newCommits(text, 0).map(c => c.hash), [HASH_B]);
});

function moodDeps(overrides = {}) {
  const files = new Map();
  const sent = [];
  const notices = [];
  const awards = [];
  const watchers = new Map();
  const settings = { michiPersonality: true, michiLateNight: true, personalityRepos: ['/r/michi'] };
  const deps = {
    now: () => Date.UTC(2026, 11, 12, 15),
    settings: () => settings,
    premium: () => true,
    isGame: () => false,
    onForeground: () => {},
    reflogPath: repo => `${repo}/.git/logs/HEAD`,
    isRepo: repo => repo === '/r/michi',
    size: file => (files.has(file) ? Buffer.byteLength(files.get(file)) : -1),
    readTail: (file, from) => Buffer.from(files.get(file) || '').subarray(from).toString('utf8'),
    watch: (file, fn) => { watchers.set(file, fn); return { close() { watchers.delete(file); } }; },
    basename: p => p.split('/').pop(),
    pickFolder: async () => '',
    saveSettings: () => true,
    applySettings: values => Object.assign(settings, values),
    award: (...args) => awards.push(args),
    addNotice: notice => notices.push(notice),
    send: (channel, value) => sent.push([channel, value]),
    setInterval: () => ({ unref() {} }),
    clearInterval: () => {},
    ...overrides,
  };
  return { deps, files, sent, notices, awards, watchers, settings };
}

test('celebra un commit nuevo en tus carpetas, no los de antes', () => {
  const env = moodDeps();
  env.files.set('/r/michi/.git/logs/HEAD', reflog(HASH_A, 'commit: viejo'));
  mood.configureForTests(env.deps);
  mood.startMood();
  assert.ok(env.watchers.has('/r/michi/.git/logs/HEAD'));
  env.watchers.get('/r/michi/.git/logs/HEAD')();
  assert.equal(env.notices.length, 0, 'lo que ya estaba no se celebra');

  env.files.set('/r/michi/.git/logs/HEAD', env.files.get('/r/michi/.git/logs/HEAD') + reflog(HASH_B, 'commit: feat: temas de la isla'));
  env.watchers.get('/r/michi/.git/logs/HEAD')();
  assert.equal(env.notices.length, 1);
  assert.equal(env.notices[0].title, 'feat: temas de la isla');
  assert.match(env.notices[0].text, /^michi · ./, 'el proyecto y lo que dice Michi');
  assert.equal(moodCore.commitNotice('michi', { message: '' }, 0, '+9 −1').text, `michi  +9 −1 · ${moodCore.LINES.commit[0]}`);
  assert.deepEqual(env.sent.at(-1)[1].kind, 'commit');
  assert.deepEqual(env.awards, [['commit', 1, HASH_B.slice(0, 12)]]);

  env.watchers.get('/r/michi/.git/logs/HEAD')();
  assert.equal(env.notices.length, 1, 'no se celebra dos veces');

  // sin personalidad se siguen vigilando para la racha de GitHub, pero ya no celebra
  let told = 0;
  env.deps.streak = { sync() {}, changed: () => { told += 1; } };
  env.settings.michiPersonality = false;
  mood.syncRepos();
  env.files.set('/r/michi/.git/logs/HEAD', env.files.get('/r/michi/.git/logs/HEAD') + reflog(HASH_A, 'commit: otro'));
  env.watchers.get('/r/michi/.git/logs/HEAD')();
  assert.deepEqual([env.notices.length, env.awards.length, told], [1, 1, 1]);
  env.settings.githubStreak = false;
  mood.syncRepos();
  assert.equal(env.watchers.size, 0, 'con las dos apagadas deja de vigilar');
  mood.configureForTests(null);
});

test('la app de delante manda un gesto a la isla sin aviso', () => {
  const env = moodDeps();
  mood.configureForTests(env.deps);
  mood._internal.onForeground({ rawName: 'Code.exe' });
  mood._internal.onForeground({ rawName: 'Code.exe' });
  assert.deepEqual(env.sent, [['plus:mood', { kind: 'code' }]]);
  assert.equal(env.notices.length, 0);
  env.deps.premium = () => false;
  mood._internal.onForeground({ rawName: 'chrome' });
  assert.equal(env.sent.length, 1, 'sin Premium no reacciona');
  mood.configureForTests(null);
});

test('un commit suma 5 puntos al nivel del Michi, una vez por commit', () => {
  const first = xpCore.award({}, { reason: 'commit', key: 'abc', now: Date.UTC(2026, 11, 12, 15) });
  assert.equal(first.gained >= 5, true);
  const again = xpCore.award(first.state, { reason: 'commit', key: 'abc', now: Date.UTC(2026, 11, 12, 16) });
  assert.equal(again.gained, 0);
});

test('la isla reacciona con gestos y la Casa deja elegir carpetas', () => {
  const clawd = read('renderer/modules/clawd.js');
  assert.match(clawd, /export function personalityClawd\(kind\)/);
  assert.match(clawd, /window\.notch\.plus\?\.onMood\?\./);
  const preload = read('preload.js');
  for (const name of ['mood:', 'moodAddRepo:', 'moodRemoveRepo:', 'onMood:']) assert.ok(preload.includes(name), name);
  const ipc = read('main/plus/ipc.js');
  for (const channel of ['plus:mood-get', 'plus:mood-add-repo', 'plus:mood-remove-repo']) assert.ok(ipc.includes(`'${channel}'`), channel);
  const html = read('renderer/casa-clawd.html');
  for (const id of ['setting-michiPersonality', 'setting-michiLateNight', 'plus-mood-repos', 'btn-plus-mood-add']) assert.match(html, new RegExp(`id="${id}"`), id);
  const main = read('main.js');
  assert.match(main, /\['mood', 'startMood'\]/);
  assert.match(main, /\['mood', 'stopMood'\]/);
});

// ---------------------------------------------------------------------------
// 12. Copia de seguridad de ajustes
// ---------------------------------------------------------------------------

const PARTS = {
  settings: { theme: 'dark', monitor: 'DISPLAY2', personalityRepos: ['C:\\x'], plugins: { a: '0123456789abcdef' }, michiLevels: true },
  tasks: { tasks: [{ id: '1', text: 'Subir la tanda A' }] },
  schedule: { events: [] },
  note: { text: 'Hola' },
  links: [{ name: 'GitHub', url: 'https://github.com' }],
  xp: { xp: 120 },
};

test('la copia guarda todo menos lo que es de este PC, y vuelve entera', () => {
  const made = backupCore.makeBackup(PARTS, { device: 'PORTATIL', version: '0.23.0', now: Date.UTC(2026, 11, 12) });
  assert.equal(made.app, 'michi-backup');
  assert.deepEqual(Object.keys(made.sections), syncCore.SECTION_KEYS);
  assert.equal(made.sections.settings.data.monitor, undefined);
  assert.equal(made.sections.settings.data.plugins, undefined);
  assert.equal(made.sections.settings.data.personalityRepos, undefined);
  const back = backupCore.readBackup(JSON.stringify(made));
  assert.equal(back.ok, true);
  assert.deepEqual(back.backup.sections.tasks, PARTS.tasks);
  assert.deepEqual(back.backup.skipped, []);
  assert.equal(backupCore.summary(back.backup).device, 'PORTATIL');
  assert.match(backupCore.fileName(Date.UTC(2026, 11, 12, 15)), /^Michi-ajustes-2026-12-12\.json$/);
});

test('una copia tocada o ajena no se restaura', () => {
  const made = backupCore.makeBackup(PARTS);
  made.sections.note.data.text = 'cambiado a mano';
  const back = backupCore.readBackup(JSON.stringify(made));
  assert.equal(back.ok, true);
  assert.equal(back.backup.sections.note, undefined);
  assert.deepEqual(back.backup.skipped, ['Nota rápida']);
  assert.equal(backupCore.readBackup(JSON.stringify({ ...made, app: 'otra' })).ok, false);
  assert.equal(backupCore.readBackup('{').ok, false);
  assert.equal(backupCore.readBackup('').ok, false);
  // Alguien mete un ajuste de este PC con la huella bien hecha: se descarta igual.
  const sneaky = backupCore.makeBackup({ settings: { theme: 'light' } });
  sneaky.sections.settings.data.plugins = { evil: '0123456789abcdef' };
  sneaky.sections.settings.hash = syncCore.hash(sneaky.sections.settings.data);
  assert.equal(backupCore.readBackup(JSON.stringify(sneaky)).backup.sections.settings.plugins, undefined);
});

test('exportar e importar: nada cambia hasta pulsar Restaurar', async () => {
  const disk = new Map();
  const written = [];
  backup.configureForTests({
    now: () => Date.UTC(2026, 11, 12, 15),
    premium: () => true,
    device: () => 'ESCRITORIO',
    version: () => '0.23.0',
    read: async key => PARTS[key],
    write: async (key, data) => { written.push([key, data]); },
    pickSave: async name => `/docs/${name}`,
    pickOpen: async () => '/docs/Michi-ajustes-2026-12-12.json',
    writeFile: (file, body) => disk.set(file, body),
    readFile: file => disk.get(file),
    basename: p => p.split('/').pop(),
  });
  const exported = await backup.exportBackup();
  assert.equal(exported.ok, true);
  assert.equal(exported.file, 'Michi-ajustes-2026-12-12.json');
  assert.equal(exported.sections.length, 6);

  assert.equal((await backup.restoreBackup()).ok, false, 'sin abrir una copia no se restaura');
  const opened = await backup.openBackup();
  assert.equal(opened.ok, true);
  assert.equal(opened.device, 'ESCRITORIO');
  assert.equal(written.length, 0, 'abrir no cambia nada');
  const restored = await backup.restoreBackup(['tasks', 'note']);
  assert.equal(restored.ok, true);
  assert.deepEqual(written.map(([key]) => key), ['tasks', 'note']);
  assert.equal((await backup.restoreBackup(['tasks'])).ok, false, 'la copia se usa una vez');
  backup.configureForTests(null);
});

test('la copia de seguridad tiene su tarjeta en la Casa y sus canales', () => {
  const html = read('renderer/casa-clawd.html');
  for (const id of ['plus-backup-card', 'btn-plus-backup-export', 'btn-plus-backup-open', 'btn-plus-backup-restore', 'plus-backup-sections']) {
    assert.match(html, new RegExp(`id="${id}"`), id);
  }
  const ipc = read('main/plus/ipc.js');
  for (const channel of ['plus:backup-export', 'plus:backup-open', 'plus:backup-restore', 'plus:backup-cancel']) assert.ok(ipc.includes(`'${channel}'`), channel);
  assert.match(read('main/plus/sync.js'), /async function writeLocal\(section, data\) \{\n {2}backup\(section/);
});
