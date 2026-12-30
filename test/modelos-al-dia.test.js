'use strict';

// Los nombres de los modelos: los de Gemini salen de `agy models`; los de Claude, de Claude Code.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'modelos-'));
const file = path.join(dir, 'agy-modelos.json');
process.resourcesPath = dir;
const electron = {
  app: { isPackaged: true, getPath: () => dir, on: () => {} }, clipboard: { writeText: () => {} }, ipcMain: { on: () => {}, handle: () => {} },
  shell: {}, safeStorage: { isEncryptionAvailable: () => false },
};
const saved = {};
const sent = [];
const load = Module._load;
Module._load = function (request, parent, ...rest) {
  if (request === 'electron') return electron;
  if (request === './bridge') return { sendToRenderer: (channel, data) => sent.push([channel, data]), onRendererRequest() {}, onRendererMessage() {} };
  if (request === './config' && /claude-modelos\.js$/.test(parent?.filename || '')) return { saveSetting: (key, value) => { saved[key] = value; } };
  return load.call(this, request, parent, ...rest);
};
const { state } = require('../main/state');
const antigravity = require('../main/antigravity');
const agy = require('../main/agy-modelos');
const claude = require('../main/claude-modelos');
const chat = require('../main/ai-chat');
const { quickModel } = require('../main/quick-ai-models');

// Como lo imprime agy 1.6 (documentación oficial y sus propios usuarios)
const OUTPUT = `Available models:
gemini-4-neon-xhigh           Gemini Neon (XHigh)
gemini-4-neon-medium          Gemini Neon (Medium)
gemini-helium-low             Gemini Helium (Low)
gemini-helium-medium          Gemini Helium (Medium)
gemini-helium-high            Gemini Helium (High)
gemini-helium-xhigh           Gemini Helium (XHigh)
gemini-4-hydrogen-low         Gemini Hydrogen (Low)
gemini-4-hydrogen-high        Gemini Hydrogen (High)
gemini-pro-orchestrator       Orchestrator
claude-sonnet-5-5             Claude Sonnet 5.5 (Thinking)
`;

// agy de mentira: con --model desconocido falla como el de verdad; sin nombre, responde
const bin = path.join(dir, 'agy.sh');
fs.writeFileSync(path.join(dir, 'modelos.txt'), OUTPUT);
fs.writeFileSync(bin, `#!/bin/sh
echo "$@" >> "${dir}/llamadas"
case "$1" in
  models) [ -f "${dir}/sesion" ] || { echo "authentication required" >&2; exit 1; }; cat "${dir}/modelos.txt"; exit 0;;
  --version) cat "${dir}/version"; exit 0;;
  login) [ -f "${dir}/antiguo" ] && { echo "Error: stdin is not a terminal" >&2; exit 1; }; [ -f "${dir}/sesion" ]; exit $?;;
esac
m=""; while [ $# -gt 0 ]; do [ "$1" = --model ] && m="$2"; shift; done
if [ -n "$m" ] && ! grep -q "^$m " "${dir}/modelos.txt"; then
  echo '{"type":"result","status":"ERROR","response":"","error":"invalid model selection (--model \\"'$m'\\" --effort \\"\\"): model '$m' is not recognized"}'; exit 1; fi
echo '{"type":"result","status":"SUCCESS","response":"Hola"}'
`, { mode: 0o755 });
const flag = (name, text) => (text === null ? fs.rmSync(path.join(dir, name), { force: true }) : fs.writeFileSync(path.join(dir, name), text));
const calls = () => fs.readFileSync(path.join(dir, 'llamadas'), 'utf8').trim().split('\n');
async function answer(options) {
  assert.equal(chat.sendChat('hola', options).ok, true);
  for (let i = 0; i < 300 && chat.getChatState().busy; i++) await new Promise((done) => setTimeout(done, 20));
  return chat.getChatState().messages.at(-1);
}

beforeEach(() => {
  process.env.NOTCH_AGY_CMD = bin;
  flag('sesion', ''); flag('antiguo', null); flag('version', 'agy 1.6.1'); flag('llamadas', '');
  state.settings = { chatProvider: 'gemini', geminiCli: 'agy', geminiModel: '', claudeModel: 'sonnet' };
  agy.learn(agy.parseModels(OUTPUT));
});

test('lee la lista de `agy models` y no confunde sus títulos con modelos', () => {
  const ids = agy.parseModels(OUTPUT).map((model) => model.id);
  assert.equal(ids.length, 10);
  assert.ok(ids.includes('gemini-helium-xhigh') && !ids.includes('Available'));
  assert.deepEqual(agy.parseModels('Error: authentication required'), []);
});

test('nunca se manda un nombre que tu Antigravity no tenga', () => {
  assert.equal(agy.resolve('gemini-4-helium-xhigh'), 'gemini-helium-xhigh', 'el que Michi se inventó');
  assert.equal(agy.resolve('gemini-helium-max'), 'gemini-helium-xhigh', 'el nivel más parecido');
  assert.equal(agy.resolve('gemini-4-hydrogen-medium'), 'gemini-4-hydrogen-low');
  assert.equal(agy.resolve('gemini-9-krypton-high'), '', 'sin nombre: el que tenga puesto');
  assert.equal(agy.resolve('flash'), '', 'los de Gemini CLI no valen aquí');
  assert.equal(agy.resolve(''), '');
});

test('la IA rápida elige entre los que tienes', () => {
  assert.deepEqual(['fast', 'balanced', 'deep'].map((tier) => quickModel('agy', tier)), ['gemini-helium-low', 'gemini-helium-medium', 'gemini-helium-xhigh']);
  agy.learn(agy.parseModels('gemini-4-hydrogen-low  Gemini Hydrogen (Low)\ngemini-4-hydrogen-high  Gemini Hydrogen (High)'));
  assert.equal(quickModel('agy', 'deep'), 'gemini-4-hydrogen-high');
  agy.learn(agy.parseModels('gemini-7-xenon-low  Gemini Xenon (Low)'));
  assert.equal(quickModel('agy', 'deep'), '');
});

test('un ajuste viejo responde igual, con el nombre bueno', async () => {
  const reply = await answer({ provider: 'gemini', geminiCli: 'agy', geminiModel: 'gemini-4-helium-xhigh' });
  assert.deepEqual([reply.status, reply.text, reply.model], ['done', 'Hola', 'gemini-helium-xhigh']);
  assert.ok(!calls().join().includes('--effort'));
});

test('si Google retira el modelo, responde el que tengas puesto y se dice', async () => {
  agy.learn([{ id: 'gemini-viejo-high', name: 'Viejo' }]); // lista de ayer
  const reply = await answer({ provider: 'gemini', geminiCli: 'agy', geminiModel: 'gemini-viejo-high' });
  assert.deepEqual([reply.status, reply.text], ['done', 'Hola']);
  assert.match(reply.note, /ya no está en tu Antigravity/);
  await agy.refresh({ force: true });
  assert.ok(agy.getModels().some((model) => model.id === 'gemini-helium-xhigh'), 'y la lista queda al día');
  assert.match(fs.readFileSync(file, 'utf8'), /gemini-helium-xhigh/);
});

test('un Antigravity anterior a `agy login` con sesión se detecta por sus modelos', async () => {
  flag('antiguo', ''); flag('version', 'agy 1.5.20');
  assert.equal(await antigravity.getStatus(), 'on');
  flag('sesion', null);
  assert.equal(await antigravity.getStatus(), 'old', 'sin sesión hay que actualizarlo para entrar con un botón');
  flag('antiguo', null); flag('version', 'agy 1.6.1');
  assert.equal(await antigravity.getStatus(), 'off');
});

test('el `agy` del editor Antigravity no se confunde con el que responde', () => {
  const editor = ['C:\\Users\\e\\AppData\\Local\\Programs\\Antigravity\\bin\\agy', 'C:\\Users\\e\\AppData\\Local\\Programs\\Antigravity\\bin\\agy.cmd'];
  assert.match(chat.chooseAgy(editor, () => true), /agy[\\/]bin[\\/]agy\.exe$/, 'gana el de Google, aunque el PATH tenga antes el del editor');
  assert.equal(chat.chooseAgy(editor, () => false), undefined, 'solo el editor: falta el programa');
  assert.equal(chat.chooseAgy(['D:\\cosas\\agy.exe'], () => false), 'D:\\cosas\\agy.exe');
});

test('Claude: nombre corto a Claude Code, y la versión que se enseña es la que respondió', () => {
  assert.deepEqual(claude.getNames(), { sonnet: 'Sonnet 5.6', opus: 'Opus 5.6', haiku: 'Haiku 5.5', fable: 'Fable 5.2' });
  assert.equal(claude.learn('sonnet', 'claude-sonnet-5-7'), true);
  assert.equal(claude.getNames().sonnet, 'Sonnet 5.7');
  assert.deepEqual(saved.claudeSeen, { sonnet: 'claude-sonnet-5-7' });
  assert.equal(claude.learn('fable', 'claude-opus-5-6'), false, 'si respondió otra familia, no se cambia el nombre');
  assert.equal(claude.learn('sonnet', 'claude-sonnet-6-20270101'), true);
  assert.equal(claude.getNames().sonnet, 'Sonnet 6');
  assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '../main/ai-chat.js'), 'utf8'), /claude-(?:sonnet|opus)-\d/);
});

test('en pantalla: nombres que se entienden y sin modelos que no son para el chat', async () => {
  const { geminiName, geminiPicks, CLAUDE_NAMES } = await import('../renderer/modelos.js');
  assert.equal(geminiName('gemini-helium-xhigh'), 'Gemini Helium, a fondo');
  assert.equal(geminiName('gemini-4-neon-medium'), 'Gemini Neon, equilibrado');
  assert.equal(geminiName('gemini-3.8-flash-high'), 'Gemini 3.8 Flash, alto');
  assert.equal(geminiName('gemini-pro-orchestrator'), '');
  assert.deepEqual(geminiPicks(agy.getModels()), ['gemini-helium-low', 'gemini-helium-medium', 'gemini-helium-xhigh']);
  assert.deepEqual(CLAUDE_NAMES, claude.NAMES, 'los mismos de respaldo en los dos lados');
  const html = ['casa-clawd.html', 'index.html'].map((name) => fs.readFileSync(path.join(__dirname, '../renderer', name), 'utf8')).join('');
  assert.doesNotMatch(html, /(?:Sonnet|Opus) 5\.5/);
});
