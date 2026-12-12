'use strict';

// Michi Premium · tanda 5: plugins y avisos para scripts (11) y sincronización
// entre PCs (12).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const pluginsCore = require('../main/plus/plugins-core');
const plugins = require('../main/plus/plugins');
const sdkCore = require('../main/plus/sdk-core');
const sdk = require('../main/plus/sdk');
const syncCore = require('../main/plus/sync-core');
const sync = require('../main/plus/sync');
const { DEFAULT_SETTINGS, validateSettings } = require('../main/config');

const ROOT = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');

test('ajustes de la tanda 5: valores por defecto y limpieza', () => {
  assert.deepEqual(DEFAULT_SETTINGS.plugins, {});
  assert.equal(DEFAULT_SETTINGS.syncEnabled, false);
  assert.equal(DEFAULT_SETTINGS.syncFolder, '');
  assert.deepEqual(DEFAULT_SETTINGS.syncSections, syncCore.SECTION_KEYS);
  const clean = validateSettings({ plugins: { 'Mal ID': 'abc', bueno: '0123456789abcdef', otro: 'xyz' }, syncEnabled: 'sí', syncFolder: 5, syncSections: ['tasks', 'nada', 'note'] });
  assert.deepEqual(clean.plugins, { bueno: '0123456789abcdef' });
  assert.equal(clean.syncEnabled, false);
  assert.equal(clean.syncFolder, '');
  assert.deepEqual(clean.syncSections, ['tasks', 'note']);
});

// ---------------------------------------------------------------------------
// Plugins
// ---------------------------------------------------------------------------

const manifest = (extra = {}) => JSON.stringify({
  id: 'mi-plugin', name: 'Mi plugin', version: '1.0',
  commands: [
    { id: 'web', title: 'Abrir web', open: 'https://example.com/a' },
    { id: 'build', title: 'Compilar', run: ['npm.cmd', 'run', 'build'], cwd: 'C:\\proyectos\\app' },
  ],
  ...extra,
});

test('plugin.json: lo válido pasa y cada error tiene una frase clara', () => {
  const ok = pluginsCore.parseManifest(manifest(), 'C:\\x');
  assert.ok(ok.plugin);
  assert.equal(ok.plugin.commands.length, 2);
  assert.match(ok.plugin.hash, /^[a-f0-9]{16}$/);

  assert.match(pluginsCore.parseManifest('{', 'x').error, /JSON/);
  assert.match(pluginsCore.parseManifest(manifest({ id: 'Con Mayúsculas' }), 'x').error, /id/);
  assert.match(pluginsCore.parseManifest(manifest({ commands: [] }), 'x').error, /ninguna orden/);
  const bad = (command) => pluginsCore.parseManifest(manifest({ commands: [command] }), 'x').error;
  assert.match(bad({ id: 'a', title: 'A', open: 'file:///C:/Windows' }), /http/);
  assert.match(bad({ id: 'a', title: 'A', open: 'https://user:pass@example.com' }), /http/);
  assert.match(bad({ id: 'a', title: 'A', open: 'https://x.com', run: ['a.exe'] }), /solo uno/);
  assert.match(bad({ id: 'a', title: 'A', run: ['tarea.bat', 'x & del *'] }), /run/);
  assert.match(bad({ id: 'a', title: 'A', run: ['a.exe'], cwd: '\\\\servidor\\c' }), /cwd/);
  assert.match(bad({ id: 'a', title: 'A', run: ['a.exe'], cwd: 'relativa' }), /cwd/);
  assert.match(pluginsCore.parseManifest('x'.repeat(pluginsCore.MAX_MANIFEST_BYTES + 1), 'x').error, /64 KB/);
});

test('si cambia una orden, el plugin se apaga hasta volver a activarlo', () => {
  const first = pluginsCore.parseManifest(manifest(), 'x').plugin;
  const enabled = { 'mi-plugin': first.hash };
  assert.equal(pluginsCore.status(first, enabled), 'on');
  const changed = pluginsCore.parseManifest(manifest({ commands: [{ id: 'web', title: 'Abrir web', open: 'https://otra.example.com' }] }), 'x').plugin;
  assert.equal(pluginsCore.status(changed, enabled), 'changed');
  assert.equal(pluginsCore.status(first, {}), 'off');
  // Cambiar solo el texto no apaga nada.
  const renamed = pluginsCore.parseManifest(manifest({ name: 'Otro nombre' }), 'x').plugin;
  assert.equal(pluginsCore.status(renamed, enabled), 'on');
});

test('dos carpetas con el mismo id: gana la primera y la otra sale como error', () => {
  const p = pluginsCore.parseManifest(manifest(), 'x').plugin;
  const { plugins: list, errors } = pluginsCore.collect([{ folder: 'a', plugin: p }, { folder: 'b', plugin: p }, { folder: 'c', error: 'roto' }], {});
  assert.equal(list.length, 1);
  assert.deepEqual(errors.map(e => e.folder), ['b', 'c']);
  const view = pluginsCore.publicView(list[0]);
  assert.equal(view.commands[1].target, 'npm.cmd run build');
  assert.equal(view.folder, undefined);
});

function pluginDeps(files, extra = {}) {
  const saved = [];
  const opened = [];
  const ran = [];
  const notices = [];
  const reports = [];
  let settings = { plugins: {} };
  const deps = {
    platform: 'win32',
    premium: () => true,
    settings: () => settings,
    folder: () => '/plug',
    join: (...parts) => parts.join('/'),
    listDirs: () => Object.keys(files).sort(),
    readText: file => files[file.split('/')[2]] ?? null,
    exists: () => false,
    mkdir: () => {},
    writeText: (file, body) => { files[file.split('/')[2]] = body; },
    watch: () => ({ close() {}, on() {} }),
    openExternal: url => { opened.push(url); },
    openPath: () => {},
    execFile: (file, args, options, done) => { ran.push({ file, args, options }); done(null, 'linea 1\nterminado bien\n', ''); },
    saveSettings: values => { saved.push(values); return true; },
    applySettings: next => { settings = { ...settings, ...next }; },
    report: body => { reports.push(body); return { ok: true }; },
    addNotice: n => notices.push(n),
    sendToRenderer: () => {},
    setTimeout, clearTimeout,
    ...extra,
  };
  plugins.configureForTests(deps);
  return { saved, opened, ran, notices, reports, get settings() { return settings; } };
}

test('plugins: llegan apagados, se activan desde la Casa y Ctrl+K los ejecuta', () => {
  const files = { 'mi-plugin': manifest() };
  const log = pluginDeps(files);
  const listed = plugins.list();
  assert.equal(listed.plugins[0].status, 'off');
  assert.match(plugins.run('mi-plugin', 'web').error, /apagado/);
  assert.equal(log.opened.length, 0);

  assert.equal(plugins.setEnabled('mi-plugin', true).ok, true);
  assert.equal(plugins.list().plugins[0].status, 'on');
  assert.equal(plugins.run('mi-plugin', 'web').ok, true);
  assert.deepEqual(log.opened, ['https://example.com/a']);
  assert.match(plugins.run('mi-plugin', 'nada').error, /ya no está/);

  // Los .cmd van por cmd.exe con cada parte entre comillas.
  assert.equal(plugins.run('mi-plugin', 'build').ok, true);
  assert.equal(log.ran[0].file, 'cmd.exe');
  assert.deepEqual(log.ran[0].args.slice(0, 3), ['/d', '/s', '/c']);
  assert.equal(log.ran[0].args[3], '""npm.cmd" "run" "build""');
  assert.equal(log.ran[0].options.cwd, 'C:\\proyectos\\app');
  assert.equal(log.ran[0].options.windowsHide, true);
  assert.deepEqual(log.reports.map(r => r.state), ['running', 'done']);
  assert.equal(log.reports[1].detail, 'terminado bien');

  // Cambia el archivo: se apaga solo.
  files['mi-plugin'] = manifest({ commands: [{ id: 'build', title: 'Compilar', run: ['otro.exe'] }] });
  assert.equal(plugins.list().plugins[0].status, 'changed');
  assert.match(plugins.run('mi-plugin', 'build').error, /apagado/);
  assert.equal(log.ran.length, 1);
});

test('plugins: sin actividades en vivo, avisa al terminar; sin Premium no hace nada', () => {
  const log = pluginDeps({ 'mi-plugin': manifest() }, {
    report: () => ({ ok: false }),
    execFile: (file, args, options, done) => { done(Object.assign(new Error('x'), { code: 2 }), '', 'falló el paso 3'); },
  });
  plugins.setEnabled('mi-plugin', true);
  plugins.run('mi-plugin', 'build');
  assert.equal(log.notices.length, 1);
  assert.equal(log.notices[0].kind, 'plugin');
  assert.equal(log.notices[0].tone, 'danger');

  pluginDeps({ 'mi-plugin': manifest() }, { premium: () => false });
  assert.match(plugins.setEnabled('mi-plugin', true).error, /Premium/);
  assert.match(plugins.run('mi-plugin', 'web').error, /Premium/);
});

test('el plugin de ejemplo solo abre páginas', () => {
  const parsed = pluginsCore.parseManifest(JSON.stringify(pluginsCore.EXAMPLE), 'x');
  assert.ok(parsed.plugin);
  assert.ok(parsed.plugin.commands.every(c => c.kind === 'open'));
});

// ---------------------------------------------------------------------------
// Avisos desde scripts (POST /notice y michi-aviso)
// ---------------------------------------------------------------------------

test('avisos de scripts: se limpian, nunca son «peligro» y hay un tope por minuto', () => {
  assert.equal(sdkCore.cleanNotice({ text: 'sin título' }), null);
  const clean = sdkCore.cleanNotice({ title: 'Copia\nlista', text: 'x'.repeat(500), tone: 'danger', id: 'copia' });
  assert.equal(clean.title, 'Copia lista');
  assert.equal(clean.text.length, 160);
  assert.equal(clean.tone, 'info');
  assert.equal(clean.key, 'sdk:copia');

  const notices = [];
  let now = 0;
  sdk.configureForTests({ now: () => now, premium: () => true, addNotice: n => notices.push(n) });
  for (let i = 0; i < sdkCore.PER_MINUTE; i++) assert.equal(sdk.notice({ title: `Aviso ${i}` }).ok, true);
  assert.equal(sdk.notice({ title: 'Uno más' }).error, 'too-many');
  now = 61000;
  assert.equal(sdk.notice({ title: 'Ya pasó el minuto' }).ok, true);
  assert.equal(notices.length, sdkCore.PER_MINUTE + 1);
  assert.equal(notices[0].kind, 'plugin');

  sdk.configureForTests({ now: () => 0, premium: () => false, addNotice: () => assert.fail('no debe avisar') });
  assert.equal(sdk.notice({ title: 'x' }).error, 'premium');
});

test('el servidor local acepta /notice y crea el comando michi-aviso', () => {
  const server = read('main/ai-server.js');
  assert.match(server, /'\/notice'/);
  assert.match(server, /michi-aviso/);
  assert.match(server, /require\('\.\/plus\/sdk'\)\.notice/);
});

// ---------------------------------------------------------------------------
// Sincronización entre PCs
// ---------------------------------------------------------------------------

test('sincronización: lo de este PC no viaja', () => {
  const out = syncCore.filterSettings({ theme: 'dark', monitor: 2, plugins: { a: 'b' }, syncFolder: 'C:\\x', calendarIcsUrl: 'https://secreto', aiPort: 1 });
  assert.deepEqual(out, { theme: 'dark' });
});

test('sincronización: un sobre roto o tocado no se usa', () => {
  const device = { id: '0123456789abcdef', name: 'PORTATIL' };
  const env = syncCore.makeEnvelope('tasks', device, { tasks: [{ id: 1 }] }, 1000);
  const raw = JSON.stringify(env);
  assert.ok(syncCore.readEnvelope(raw, 'tasks'));
  assert.equal(syncCore.readEnvelope(raw, 'note'), null);
  assert.equal(syncCore.readEnvelope(JSON.stringify({ ...env, data: { tasks: [] } }), 'tasks'), null);
  assert.equal(syncCore.readEnvelope('{roto', 'tasks'), null);
  assert.equal(syncCore.readEnvelope(JSON.stringify({ ...env, device: { id: 'x' } }), 'tasks'), null);
});

test('sincronización: quién gana en cada caso', () => {
  const me = 'aaaaaaaaaaaaaaaa';
  const other = { id: 'bbbbbbbbbbbbbbbb', name: 'B' };
  const remote = (hash, updatedAt = 100, device = other) => ({ hash, updatedAt, device });
  assert.equal(syncCore.decide({ localHash: 'L', remote: null, known: null, me }), 'push');
  assert.equal(syncCore.decide({ localHash: 'L', remote: remote('L'), known: null, me }), 'none');
  assert.equal(syncCore.decide({ localHash: 'L', remote: remote('R'), known: null, me }), 'pull');
  assert.equal(syncCore.decide({ localHash: 'L', remote: remote('R', 100, { id: me, name: 'yo' }), known: { hash: 'X' }, me }), 'push');
  assert.equal(syncCore.decide({ localHash: 'B', remote: remote('R'), known: { hash: 'B' }, me }), 'pull');
  assert.equal(syncCore.decide({ localHash: 'L', remote: remote('B'), known: { hash: 'B' }, me }), 'push');
  assert.equal(syncCore.decide({ localHash: 'L', remote: remote('R', 200), known: { hash: 'B', changedAt: 100 }, me }), 'pull');
  assert.equal(syncCore.decide({ localHash: 'L', remote: remote('R', 50), known: { hash: 'B', changedAt: 100 }, me }), 'push');
});

/** Dos PCs que comparten una carpeta en memoria. */
function fakePc(shared, name, id, data) {
  const local = {};
  const files = {};
  const notices = [];
  const sent = [];
  let clock = 1000;
  const settings = { syncEnabled: true, syncFolder: '/nube', syncSections: ['tasks', 'note'] };
  for (const key of ['tasks', 'note']) {
    local[key] = {
      value: data[key],
      read: () => local[key].value,
      write: (next) => { local[key].value = next; },
    };
  }
  const deps = {
    now: () => clock,
    premium: () => true,
    settings: () => settings,
    deviceName: () => name,
    randomId: () => id,
    join: (...parts) => parts.join('/'),
    exists: p => p in shared || p in files,
    isDir: () => true,
    readText: p => (p.startsWith('/nube/') ? shared[p] : files[p]) ?? null,
    writeText: (p, body) => { if (p.startsWith('/nube/')) shared[p] = body; else files[p] = body; },
    mkdir: () => {},
    listFiles: dir => Object.keys(files).filter(f => f.startsWith(`${dir}/`)).map(f => f.slice(dir.length + 1)).sort(),
    remove: p => { delete files[p]; },
    watch: () => ({ close() {}, on() {} }),
    statePath: () => '/me/plus-sync.json',
    copiesDir: () => '/me/sync-copias',
    saveSettings: () => true,
    applySettings: next => Object.assign(settings, next),
    pickFolder: async () => '/nube',
    local,
    addNotice: n => notices.push(n),
    sendToRenderer: (channel, value) => sent.push([channel, value]),
    setInterval: () => ({ unref() {} }), clearInterval: () => {}, setTimeout: () => ({ unref() {} }), clearTimeout: () => {},
  };
  return {
    deps, local, files, notices, sent,
    tick: (ms = 60000) => { clock += ms; },
    use() { sync.configureForTests(deps); },
    saveMemory() { return files['/me/plus-sync.json']; },
  };
}

test('sincronización: el primer PC sube, el segundo baja y guarda copia de lo suyo', async () => {
  const shared = {};
  const a = fakePc(shared, 'ESCRITORIO', 'aaaaaaaaaaaaaaaa', { tasks: { tasks: [{ id: 1, text: 'Comprar pan' }] }, note: { text: 'hola' } });
  const b = fakePc(shared, 'PORTATIL', 'bbbbbbbbbbbbbbbb', { tasks: { tasks: [] }, note: { text: 'nota vieja' } });

  a.use();
  await sync.syncNow();
  assert.ok(shared['/nube/Michi Sync/tareas.json']);
  assert.ok(shared['/nube/Michi Sync/nota.json']);

  b.use();
  const view = await sync.syncNow();
  assert.deepEqual(b.local.tasks.value, { tasks: [{ id: 1, text: 'Comprar pan' }] });
  assert.equal(b.local.note.value.text, 'hola');
  assert.equal(b.notices.length, 1);
  assert.match(b.notices[0].title, /ESCRITORIO/);
  const copies = Object.keys(b.files).filter(f => f.startsWith('/me/sync-copias/'));
  assert.equal(copies.length, 2);
  assert.ok(copies.some(f => JSON.parse(b.files[f]).text === 'nota vieja'));
  assert.match(view.status, /Al día/);

  // B cambia la nota: la sube; A la baja en su siguiente vuelta.
  b.local.note.value = { text: 'escrito en el portátil' };
  b.tick();
  await sync.syncNow();
  const memoryB = b.saveMemory();
  a.use();
  // A no recuerda nada aún en memoria compartida del módulo: se vuelve a cargar su estado.
  a.files['/me/plus-sync.json'] = a.files['/me/plus-sync.json'];
  a.tick(120000);
  await sync.syncNow();
  assert.equal(a.local.note.value.text, 'escrito en el portátil');
  assert.deepEqual(a.local.tasks.value, { tasks: [{ id: 1, text: 'Comprar pan' }] });
  assert.ok(memoryB);
});

test('sincronización: solo guarda las 10 últimas copias de cada cosa', () => {
  const shared = {};
  const pc = fakePc(shared, 'PC', 'cccccccccccccccc', { tasks: { tasks: [] }, note: { text: '' } });
  pc.use();
  for (let i = 0; i < 14; i++) { pc.tick(1000); sync._internal.backup('note', { text: String(i) }); }
  const copies = Object.keys(pc.files).filter(f => f.startsWith('/me/sync-copias/note-'));
  assert.equal(copies.length, 10);
});

test('sincronización: apagada o sin Premium no toca la carpeta', async () => {
  const shared = {};
  const pc = fakePc(shared, 'PC', 'dddddddddddddddd', { tasks: { tasks: [{ id: 9 }] }, note: { text: 'x' } });
  pc.deps.premium = () => false;
  pc.use();
  await sync.syncNow();
  assert.deepEqual(shared, {});
  assert.match(sync.describe().status, /Premium/);
  assert.match(sync.configure({ enabled: true }).error, /Premium/);
});

test('la Casa y Ctrl+K tienen lo de la tanda 5', () => {
  const html = read('renderer/casa-clawd.html');
  for (const id of ['plus-plugin-list', 'btn-plus-plugins-folder', 'btn-plus-plugins-example', 'plus-sync-card', 'btn-plus-sync-choose', 'btn-plus-sync-now', 'plus-sync-sections']) {
    assert.match(html, new RegExp(`id="${id}"`), id);
  }
  const preload = read('preload.js');
  for (const name of ['plugins', 'togglePlugin', 'runPlugin', 'sync', 'syncChoose', 'syncNow', 'syncSet', 'onExternal']) assert.match(preload, new RegExp(`\\b${name}:`), name);
  assert.match(read('renderer/modules/premium-tools.js'), /runPlugin/);
  assert.match(read('main/bridge.js'), /'plus:plugins', 'plus:sync'/);
});
