'use strict';

// Punto 29: Claude Code se conecta con un botón, con permiso y con copia de lo anterior, y sin tocar nada más.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const core = require('../main/claude-connect-core');

const hook = (port, key) => ({ type: 'http', url: `http://127.0.0.1:${port}/claude`, headers: { Authorization: `Bearer ${key}` }, timeout: 5 });
const config = (port = 47823, key = 'a') => ({ hooks: { SessionStart: [{ hooks: [hook(port, key)] }], PreToolUse: [{ matcher: '*', hooks: [hook(port, key)] }] } });
const TUYO = {
  model: 'opus',
  permissions: { allow: ['Bash(npm test)'] },
  hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'mi-script' }] }], Stop: [{ hooks: [{ type: 'http', url: 'http://127.0.0.1:9000/otra' }] }] },
};

test('añade lo de Michi y deja lo tuyo igual; al quitarlo, queda como estaba', () => {
  const next = core.withMichi(TUYO, config());
  assert.deepEqual(next.permissions, TUYO.permissions);
  assert.deepEqual(next.hooks.PreToolUse[0], TUYO.hooks.PreToolUse[0]);
  assert.equal(next.hooks.PreToolUse.length, 2);
  assert.deepEqual(next.hooks.Stop, TUYO.hooks.Stop);
  assert.deepEqual(core.withoutMichi(next), TUYO);
  assert.deepEqual(core.withoutMichi(core.withMichi({}, config())), {});
});

test('volver a conectar no repite nada y cambia el puerto y la clave de antes', () => {
  const once = core.withMichi(TUYO, config());
  assert.deepEqual(core.withMichi(once, config()), once);
  const other = core.withMichi(once, config(50000, 'b'));
  assert.equal(JSON.stringify(other).match(/\/claude"/g).length, 2);
  assert.equal(core.connectionOf(once, config()), 'on');
  assert.equal(core.connectionOf(once, config(50000, 'b')), 'old');
  assert.equal(core.connectionOf(TUYO, config()), 'off');
});

test('avisa si tus ajustes de Claude Code no dejarían llegar nada', () => {
  const url = 'http://127.0.0.1:47823/claude';
  assert.equal(core.blockedBy({ disableAllHooks: true }, url), 'disabled');
  assert.equal(core.blockedBy({ allowedHttpHookUrls: ['https://hooks.ejemplo.com/*'] }, url), 'urls');
  assert.equal(core.blockedBy({ allowedHttpHookUrls: ['http://127.0.0.1:*'] }, url), '');
  assert.equal(core.blockedBy({}, url), '');
});

test('un archivo con un error no se interpreta; uno vacío o con BOM, sí', () => {
  assert.equal(core.parseSettings('{ "a": 1, }'), null);
  assert.equal(core.parseSettings('[1]'), null);
  assert.deepEqual(core.parseSettings('\uFEFF{"a":1}'), { a: 1 });
  assert.deepEqual(core.parseSettings(''), {});
  assert.match(core.serialize({ a: 1 }, '{\n\t"b": 2\n}'), /\n\t"a"/, 'con la sangría que ya tenía');
});

test('en el disco: copia al lado, archivo entero y nada si está roto', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'michi-claude-'));
  const load = Module._load;
  const before = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = dir;
  Module._load = function (id, ...rest) { return id === './ai-server' ? { getClaudeHooksConfig: () => config() } : load.call(this, id, ...rest); };
  t.after(() => {
    Module._load = load;
    if (before === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = before;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const link = require('../main/claude-connect');
  const file = path.join(dir, 'settings.json');
  const list = () => fs.readdirSync(dir).sort();

  assert.equal((await link.getStatus()).state, 'off');
  let result = await link.connect();
  assert.deepEqual([result.ok, result.backup, result.status.state], [true, '', 'on'], 'sin archivo: lo crea, no hay nada que copiar');
  assert.deepEqual(list(), ['settings.json']);

  const mine = JSON.stringify(TUYO, null, 2);
  fs.writeFileSync(file, mine);
  result = await link.connect();
  assert.equal(result.status.state, 'on');
  assert.match(result.backup, /^settings\.copia-\d{4}-\d\d-\d\d-\d{6}\.json$/);
  assert.equal(fs.readFileSync(path.join(dir, result.backup), 'utf8'), mine, 'la copia es idéntica');
  assert.deepEqual(core.withoutMichi(JSON.parse(fs.readFileSync(file, 'utf8'))), TUYO);
  const files = list().length;
  assert.equal((await link.connect()).backup, '', 'si ya está, ni escribe ni copia');
  assert.equal(list().length, files);

  fs.writeFileSync(file, '{ roto');
  result = await link.connect();
  assert.deepEqual([result.ok, result.error, result.status.state], [false, 'broken', 'broken']);
  assert.equal(fs.readFileSync(file, 'utf8'), '{ roto', 'no lo toca');
  assert.equal(list().filter((name) => name.endsWith('.tmp')).length, 0);
});

test('el botón pregunta primero; solo «Permitir» conecta, y si no contestas se retira', async () => {
  const { createClaudeLink } = await import('../renderer/claude-link.js');
  const calls = [];
  let time = 0;
  const api = { claudeStatus: async () => ({ state: 'off', blocked: '' }), claudeConnect: async () => { calls.push('sí'); return { ok: true, backup: 'settings.copia.json', status: { state: 'on', blocked: '' } }; } };
  const link = createClaudeLink(() => api, { now: () => time });
  await link.refresh();
  assert.equal(link.view().button, 'Conectar');
  await link.press();
  assert.deepEqual([calls.length, link.view().button], [0, 'Permitir']);
  assert.match(link.view().text, /Antes guarda una copia/);
  time += 13000;
  assert.equal(link.view().button, 'Conectar', 'sin respuesta, no hace nada');
  await link.press();
  await link.press();
  assert.equal(calls.length, 1);
  assert.equal(link.view().on, true);
  assert.match(link.view().text, /settings\.copia\.json/);
});

test('Michi nunca toca ese archivo por su cuenta', () => {
  const root = path.join(__dirname, '..');
  for (const name of fs.readdirSync(path.join(root, 'main')).filter((f) => f.endsWith('.js') && f !== 'ipc.js')) {
    assert.doesNotMatch(fs.readFileSync(path.join(root, 'main', name), 'utf8'), /require\('\.\/claude-connect'\)/, name);
  }
});
