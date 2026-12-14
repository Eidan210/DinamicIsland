// =============================================================================
//  test/ideas-tanda-b.test.js — Buscar apps y archivos desde la isla
// -----------------------------------------------------------------------------
//  La paleta (Ctrl+K) encuentra apps del menú Inicio, carpetas y archivos, y
//  el widget «Carpetas y apps» de Inicio abre carpetas y las apps fijadas.
// =============================================================================

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const plain = (value) => JSON.parse(JSON.stringify(value));
const core = require('../main/island-search-core');

const APPS = [
  { name: 'Spotify', appId: 'SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify' },
  { name: 'Visual Studio Code', appId: 'Microsoft.VisualStudioCode' },
  { name: 'Uninstall Spotify', appId: 'Spotify.Uninstall' },
  { name: 'Calculadora', appId: 'Microsoft.WindowsCalculator_8wekyb3d8bbwe!App' },
  { name: 'Código raro', appId: '../../evil' },
  { name: 'Studio One', appId: 'PreSonus.StudioOne' },
];

test('apps: todas las palabras, sin desinstaladores ni AppID raros, primero lo que empieza igual', () => {
  assert.deepEqual(core.rankApps('spot', APPS).map((app) => app.name), ['Spotify']);
  assert.deepEqual(core.rankApps('studio', APPS).map((app) => app.name), ['Studio One', 'Visual Studio Code']);
  assert.deepEqual(core.rankApps('calculadora', APPS).map((app) => app.name), ['Calculadora']);
  assert.deepEqual(core.rankApps('codigo', APPS), [], 'un AppID con .. no sale');
  assert.deepEqual(core.rankApps('   ', APPS), []);
  assert.equal(core.rankApps('o', APPS, 2).length, 2);
});

test('carpetas personales por su nombre', () => {
  assert.deepEqual(core.matchFolders('desc'), [{ id: 'downloads', label: 'Descargas' }]);
  assert.deepEqual(core.matchFolders('imagenes'), [{ id: 'pictures', label: 'Imágenes' }]);
  assert.deepEqual(core.matchFolders('zzz'), []);
});

test('apps fijadas: limpias, sin repetir y como mucho 8', () => {
  const many = Array.from({ length: 12 }, (_, i) => ({ name: `App ${i}`, appId: `Vendor.App${i}` }));
  assert.equal(core.cleanPinned(many).length, core.MAX_PINNED);
  assert.deepEqual(core.cleanPinned([{ name: 'A', appId: 'X.A' }, { name: 'A otra vez', appId: 'X.A' }, { name: '', appId: 'X.B' }, { name: 'Mal', appId: '..\\x' }, 'nada']), [{ name: 'A', appId: 'X.A' }]);
  const pinned = core.pin([], { name: 'Spotify', appId: 'Sp.A' });
  assert.deepEqual(core.pin(pinned, { name: 'Spotify', appId: 'Sp.A' }), pinned);
  assert.deepEqual(core.unpin(pinned, 'Sp.A'), []);
  const { DEFAULT_SETTINGS } = require('../main/config');
  assert.deepEqual(DEFAULT_SETTINGS.pinnedApps, []);
});

function searchModule({ premium = true, apps = APPS, files = [] } = {}) {
  const search = require('../main/island-search');
  let n = 0;
  const registry = require('../main/notice-actions-core').createActionRegistry({ randomToken: () => `tok_${String(++n).padStart(6, '0')}` });
  const log = { opened: [], folders: [], saved: [] };
  const settings = { pinnedApps: [] };
  search.configureForTests({
    premium: () => premium,
    settings: () => settings,
    saveSettings: (values) => { log.saved.push(values); Object.assign(settings, values); return true; },
    listApps: async () => apps,
    openApp: (appId) => { log.opened.push(appId); return true; },
    folderPath: (id) => `C:\\Users\\Eidan\\${id}`,
    openPath: async (dir) => { log.folders.push(dir); return ''; },
    findFiles: async () => ({ results: files, complete: true }),
    registerAction: (action) => registry.register(action),
  });
  return { search, log, settings };
}

test('la paleta recibe apps, carpetas y archivos sin rutas', async (t) => {
  const { search } = searchModule({ files: [
    { name: 'informe final.pdf', path: 'C:\\Users\\Eidan\\Documents\\informe final.pdf', folder: 'Documentos' },
    { name: 'informe.exe', path: 'C:\\Users\\Eidan\\Downloads\\informe.exe', folder: 'Descargas' },
  ] });
  t.after(() => search.configureForTests(null));
  const result = await search.search('informe');
  assert.equal(result.ok, true);
  assert.deepEqual(result.files.map((file) => file.actions.map((action) => action.type)), [['open-file', 'show-file'], ['show-file']]);
  assert.ok(!JSON.stringify(result).includes('C:\\\\Users'), 'las rutas no viajan a la página');
  const apps = await search.search('spot');
  assert.deepEqual(apps.apps, [{ name: 'Spotify', appId: APPS[0].appId, pinned: false }]);
  assert.deepEqual((await search.search('d')).apps, [], 'con una letra no busca');
});

test('abrir: solo apps que están en el menú Inicio y solo carpetas personales', async (t) => {
  const { search, log } = searchModule();
  t.after(() => search.configureForTests(null));
  assert.deepEqual(await search.openApp(APPS[0].appId), { ok: true });
  assert.equal((await search.openApp('Otra.App')).ok, false);
  assert.equal((await search.openApp('cmd.exe /c del & x')).ok, false);
  assert.deepEqual(log.opened, [APPS[0].appId]);
  assert.deepEqual(await search.openFolder('downloads'), { ok: true });
  assert.equal((await search.openFolder('C:\\Windows')).ok, false);
  assert.deepEqual(log.folders, ['C:\\Users\\Eidan\\downloads']);
});

test('fijar y quitar apps de Inicio (Premium)', async (t) => {
  const { search, log, settings } = searchModule();
  t.after(() => search.configureForTests(null));
  assert.equal((await search.setPinned(APPS[0].appId, true)).ok, true);
  assert.deepEqual(settings.pinnedApps, [{ name: 'Spotify', appId: APPS[0].appId }]);
  assert.equal((await search.search('spot')).apps[0].pinned, true);
  assert.equal((await search.setPinned('No.Existe', true)).ok, false);
  assert.equal((await search.setPinned(APPS[0].appId, false)).ok, true);
  assert.deepEqual(settings.pinnedApps, []);
  assert.equal(log.saved.length, 2);
  const free = searchModule({ premium: false });
  assert.equal((await free.search.search('spot')).ok, false);
  assert.equal((await free.search.setPinned(APPS[0].appId, true)).ok, false);
  free.search.configureForTests(null);
});

test('conexiones: IPC, preload, paleta y widget', () => {
  const ipc = read('main/ipc.js');
  for (const channel of ['search:query', 'search:open-app', 'search:open-folder', 'search:pin']) assert.match(ipc, new RegExp(`'${channel}'`));
  const preload = read('preload.js');
  assert.match(preload, /search: \{/);
  assert.match(preload, /ipcRenderer\.invoke\('search:query'/);
  const palette = read('renderer/modules/premium-tools.js');
  assert.match(palette, /window\.notch\.search\.query\(value\)/);
  assert.match(read('renderer/index.html'), /placeholder="Busca una acción, app, archivo o nota…"/);
  assert.match(read('main/home.js'), /shortcuts: \['2x1', '1x1'\]/);
  assert.match(read('renderer/widgets/index.js'), /shortcutsWidget,/);
  assert.match(read('renderer/index.html'), /id="home-shortcuts-grid"/);
});

test('la paleta traduce los resultados en filas', () => {
  const source = read('renderer/modules/premium-tools.js');
  const start = source.indexOf('export function systemEntries');
  const fn = source.slice(start, source.indexOf('\n}\n', start) + 2).replace('export function', 'function');
  const calls = [];
  const context = { window: { notch: { search: {
    openApp: (id) => calls.push(['app', id]), pin: (id, on) => calls.push(['pin', id, on]),
    openFolder: (id) => calls.push(['folder', id]), fileAction: (action) => calls.push(['file', action.type]),
  } } } };
  vm.runInNewContext(`${fn}\nthis.systemEntries = systemEntries;`, context);
  const rows = context.systemEntries({ ok: true,
    apps: [{ name: 'Spotify', appId: 'Sp.A', pinned: false }],
    folders: [{ id: 'downloads', label: 'Descargas' }],
    files: [{ name: 'a.exe', folder: 'Descargas', actions: [{ type: 'show-file', token: 'tok_000001' }] }] });
  assert.deepEqual(plain(rows.map((row) => row[0])), ['Spotify', 'Fijar Spotify en Inicio', 'Descargas', 'a.exe']);
  rows.forEach((row) => row[3]());
  assert.deepEqual(calls, [['app', 'Sp.A'], ['pin', 'Sp.A', true], ['folder', 'downloads'], ['file', 'show-file']]);
  assert.deepEqual(plain(context.systemEntries(null)), []);
});

test('widget Carpetas y apps: carpetas primero y las apps fijadas detrás', () => {
  const source = read('renderer/widgets/shortcuts.js');
  const start = source.indexOf('export function shortcutItems');
  const fn = source.slice(start, source.indexOf('\n}\n', start) + 2).replace('export function', 'function');
  const context = {};
  vm.runInNewContext(`const FOLDERS = [['downloads', 'Descargas'], ['documents', 'Documentos'], ['desktop', 'Escritorio']];\nconst SLOTS = { '1x1': 4, '2x1': 8 };\n${fn}\nthis.shortcutItems = shortcutItems;`, context);
  const pinned = Array.from({ length: 7 }, (_, i) => ({ name: `App ${i}`, appId: `V.App${i}` }));
  assert.equal(context.shortcutItems(pinned, '2x1').length, 8);
  assert.deepEqual(plain(context.shortcutItems(pinned, '1x1').map((item) => item.kind)), ['folder', 'folder', 'folder', 'app']);
  assert.deepEqual(plain(context.shortcutItems(null).map((item) => item.label)), ['Descargas', 'Documentos', 'Escritorio']);
  assert.match(source, /const FOLDERS = \[\['downloads', 'Descargas'\], \['documents', 'Documentos'\], \['desktop', 'Escritorio'\]\];/);
});
