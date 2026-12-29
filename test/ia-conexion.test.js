'use strict';

// Los pasos de «Conectar» de Antigravity y Gemini, con un `agy` de mentira, y lo que cambia en el chat.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const { setTimeout: wait } = require('node:timers/promises');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ia-conexion-'));
const electron = {
  app: { isPackaged: true, getPath: () => dir, on: () => {}, whenReady: () => Promise.resolve() },
  shell: { openExternal: async () => {} }, clipboard: { writeText: () => {} }, ipcMain: { on: () => {}, handle: () => {} },
  safeStorage: { isEncryptionAvailable: () => false },
};
process.resourcesPath = dir;
const sent = [];
const notices = [];
const saved = {};
const load = Module._load;
Module._load = function (request, parent, ...rest) {
  if (request === 'electron') return electron;
  if (request === './bridge') return { sendToRenderer: (channel, data) => sent.push([channel, data]), onRendererRequest() {}, onRendererMessage() {} };
  if (request === './notices') return { addNotice: (notice) => notices.push(notice) };
  if (request === './config' && /ia-conexion\.js$/.test(parent?.filename || '')) return { saveSetting: (key, value) => { saved[key] = value; } };
  return load.call(this, request, parent, ...rest);
};

// agy de mentira: «sesion» dice si hay sesión; `agy login` la abre tras un momento (o falla)
const session = path.join(dir, 'sesion');
const agyFile = path.join(dir, 'agy.sh');
fs.writeFileSync(agyFile, `#!/bin/sh
if [ "$1" = login ] && [ "$2" = --status ]; then [ -f "${session}" ]; exit $?; fi
if [ "$1" = login ]; then
  [ -f "${dir}/se-queda" ] && { sleep 0.2; touch "${session}"; exec sleep 60; }
  [ -f "${dir}/lento" ] && exec sleep 60
  [ -f "${dir}/cierra" ] && exit 0
  sleep 0.1; touch "${session}"; exit 0
fi
exit 1
`, { mode: 0o755 });

const { state } = require('../main/state');
const antigravity = require('../main/antigravity');
const chat = require('../main/ai-chat');
const ia = require('../main/ia-conexion');
const flag = (name, on) => (on ? fs.writeFileSync(path.join(dir, name), '') : fs.rmSync(path.join(dir, name), { force: true }));
async function until(check, ms = 8000) {
  for (let i = 0; i < ms / 20; i++) { if (check()) return; await wait(20); }
  assert.fail(`no llegó: ${JSON.stringify(ia.getState())}`);
}
const step = () => ia.getState().agy.step;

beforeEach(async () => {
  ia.cancel('agy');
  for (const name of ['sesion', 'se-queda', 'lento', 'cierra']) flag(name, false);
  process.env.NOTCH_AGY_CMD = agyFile;
  state.settings = { chatProvider: 'gemini', geminiCli: 'auto', geminiModel: '', claudeModel: 'sonnet', antigravityOff: false };
  await ia.disconnect('agy');
  state.settings.antigravityOff = false;
  sent.length = notices.length = 0;
});

test('si ya habías entrado en Antigravity, sale conectado sin tocar nada', async () => {
  flag('sesion', true);
  const now = await ia.refresh();
  assert.deepEqual([now.agy.step, now.gemini.step, now.chatgpt], ['on', 'on', false]);
  assert.equal(notices.length, 0, 'sin aviso: no lo acabas de conectar');
});

test('Conectar desde Gemini conecta los dos y avisa una vez', async () => {
  ia.connect('gemini');
  await until(() => step() === 'web');
  assert.equal(ia.getState().gemini.step, 'wait');
  await until(() => step() === 'on');
  assert.deepEqual(notices.map((notice) => notice.title), ['Antigravity y Gemini conectados']);
  assert.ok(sent.some(([channel, data]) => channel === 'ia:state' && data.agy.step === 'web'));
});

test('aunque `agy login` no se cierre solo, Michi nota que ya entraste', async () => {
  flag('se-queda', true);
  ia.connect('agy');
  await until(() => step() === 'on');
});

test('cancelar vuelve al principio sin error; cerrar la página lo dice en la fila que pulsaste', async () => {
  flag('lento', true);
  ia.connect('agy');
  await until(() => step() === 'web');
  ia.cancel('agy');
  assert.deepEqual(ia.getState().agy, { step: 'off', error: '' });
  flag('lento', false); flag('cierra', true);
  ia.connect('gemini');
  await until(() => step() === 'off' && ia.getState().gemini.error);
  assert.deepEqual([ia.getState().gemini.error, ia.getState().agy.error], ['closed', '']);
});

test('si falta Antigravity pregunta antes de instalar, e instalar suelto no hace nada', async (t) => {
  const install = t.mock.method(antigravity, 'install', async () => { process.env.NOTCH_AGY_CMD = agyFile; return { ok: true }; });
  ia.install();
  assert.equal(install.mock.callCount(), 0);
  const status = t.mock.method(antigravity, 'getStatus', async () => 'missing');
  ia.connect('agy');
  await until(() => step() === 'ask');
  assert.equal(install.mock.callCount(), 0, 'todavía no ha dicho que sí');
  status.mock.restore();
  ia.install();
  await until(() => step() === 'on');
  assert.equal(install.mock.callCount(), 1);
});

test('si la instalación falla, se dice y se puede repetir', async (t) => {
  t.mock.method(antigravity, 'getStatus', async () => 'missing');
  t.mock.method(antigravity, 'install', async () => ({ ok: false, error: 'install' }));
  ia.connect('agy');
  await until(() => step() === 'ask');
  ia.install();
  await until(() => ia.getState().agy.error === 'install');
});

test('Desconectar: Michi deja de usar Antigravity y Gemini, y al conectar vuelven', async () => {
  flag('sesion', true);
  await ia.refresh();
  await ia.disconnect('agy');
  assert.equal(saved.antigravityOff, true);
  assert.deepEqual([step(), (await ia.refresh()).agy.step], ['off', 'off'], 'sigue con sesión en el PC, pero Michi no la usa');
  assert.deepEqual([chat.getChatState().available.agy, chat.getChatState().available.gemini], [false, false]);
  const translate = require('../main/ai-translate');
  const asked = [];
  await translate.askQuickOnce('hola', {}, { runCliOnce: async (kind) => { asked.push(kind); return { rawText: 'ok' }; } });
  assert.ok(!asked.includes('agy') && !asked.includes('gemini'));
  ia.connect('agy');
  await until(() => step() === 'on');
  assert.equal(saved.antigravityOff, false);
});

test('si Google cierra la sesión, se dice', async () => {
  flag('sesion', true);
  await ia.refresh();
  flag('sesion', false);
  assert.deepEqual((await ia.refresh()).agy, { step: 'off', error: 'session' });
});

test('con ChatGPT conectado, el chat y la IA rápida usan tu cuenta y no Codex', async (t) => {
  const account = require('../main/chatgpt-cuenta');
  process.env.NOTCH_CODEX_CMD = '';
  t.after(() => { delete process.env.NOTCH_CODEX_CMD; });
  t.mock.method(account, 'connected', () => true);
  t.mock.method(account, 'ask', async ({ prompt, onDelta, onModel }) => { onModel('GPT X'); onDelta(`eco: ${prompt}`); });
  state.settings.chatProvider = 'chatgpt';
  assert.equal(chat.getChatState().available.codex, true);
  assert.equal(chat.sendChat('hola', { provider: 'chatgpt' }).ok, true);
  await until(() => !chat.getChatState().busy);
  const reply = chat.getChatState().messages.at(-1);
  assert.deepEqual([reply.status, reply.text, reply.cli, reply.model], ['done', 'eco: hola', 'chatgpt', 'GPT X']);

  account.ask.mock.mockImplementation(async () => { throw Object.assign(new Error('Llegaste al límite de tu plan de ChatGPT.'), { problem: 'limit' }); });
  chat.sendChat('otra', { provider: 'chatgpt' });
  await until(() => !chat.getChatState().busy);
  const failed = chat.getChatState().messages.at(-1);
  assert.deepEqual([failed.status, failed.error, failed.errorCode], ['error', 'Llegaste al límite de tu plan de ChatGPT.', 'usage']);
  await chat.stopChat();
});

test('el instalador es el oficial de Google y solo corre en Windows', async () => {
  assert.equal(antigravity.INSTALLER_URL, 'https://antigravity.google/cli/install.ps1');
  assert.deepEqual(await antigravity.install(), { ok: false, error: 'install' });
});
