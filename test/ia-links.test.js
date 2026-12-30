'use strict';

// Ajustes › Chat e IA › «Tus IAs»: lo que dice cada fila y sus botones.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8').replace(/\r\n/g, '\n');
const load = () => import('../renderer/ia-links.js');
const off = { step: 'off', error: '' };
const base = { chatgpt: { ...off, email: '', intro: false, kept: true }, agy: off, gemini: off };
const labels = (row) => row.buttons.map((button) => button.label);

test('sin conectar: tres filas, un botón cada una', async () => {
  const { rowsOf } = await load();
  const rows = rowsOf(base);
  assert.deepEqual(rows.map((row) => row.name), ['ChatGPT', 'Antigravity', 'Gemini']);
  assert.deepEqual(rows.map(labels), [['Continuar con ChatGPT'], ['Conectar'], ['Conectar']]);
});

test('sin permiso de OpenAI, ChatGPT no se ofrece', async () => {
  const { rowsOf } = await load();
  assert.deepEqual(rowsOf({ ...base, chatgpt: false }).map((row) => row.id), ['agy', 'gemini']);
});

test('instalar se pregunta antes, y Gemini espera a Antigravity', async () => {
  const { rowsOf } = await load();
  const [, agy, gemini] = rowsOf({ ...base, agy: { step: 'ask', error: '' }, gemini: { step: 'wait', error: '' } });
  assert.match(agy.text, /página oficial/);
  assert.deepEqual(labels(agy), ['Ahora no', 'Instalar']);
  assert.deepEqual([gemini.text, labels(gemini)], ['Se conecta junto con Antigravity.', []]);
});

test('mientras mira si ya está, lo dice; y si es antiguo, ofrece actualizarlo', async () => {
  const { rowsOf } = await load();
  const [, agy, gemini] = rowsOf({ ...base, agy: { ...off, checking: true } });
  assert.deepEqual([agy.text, labels(agy), gemini.key], ['Mirando si ya está en tu PC…', [], 'check']);
  const [, old] = rowsOf({ ...base, agy: { step: 'ask', error: '', old: true }, gemini: { step: 'wait', error: '' } });
  assert.match(old.text, /versión antigua/);
  assert.deepEqual(labels(old), ['Ahora no', 'Actualizar']);
});

test('conectado: se ve con qué cuenta y se puede desconectar, preguntando antes', async () => {
  const { rowsOf } = await load();
  const state = { chatgpt: { step: 'on', error: '', email: 'ana@example.com', kept: true }, agy: { step: 'on', error: '' }, gemini: { step: 'on', error: '' } };
  const [chatgpt, agy, gemini] = rowsOf(state);
  assert.deepEqual([chatgpt.text, chatgpt.note, chatgpt.link], ['Conectado con tu plan de ChatGPT', 'ana@example.com', 'Gestionar uso']);
  assert.deepEqual([labels(chatgpt), labels(agy), labels(gemini)], [['Desconectar'], ['Desconectar'], []]);
  const [, asked] = rowsOf(state, 'agy');
  assert.equal(asked.title, '¿Dejar de usarlo en Michi?');
  assert.deepEqual(asked.buttons.map((button) => button.id), ['keep', 'disconnect']);
});

test('cada fallo dice qué pasó y deja un botón para arreglarlo', async () => {
  const { rowsOf } = await load();
  for (const error of ['closed', 'install', 'net', 'failed', 'session']) {
    const [, agy] = rowsOf({ ...base, agy: { step: 'off', error } });
    assert.equal(agy.tone, 'error');
    assert.equal(agy.buttons.at(-1).id, 'connect', error);
  }
  const [limit] = rowsOf({ ...base, chatgpt: { ...base.chatgpt, step: 'on', error: 'limit' } });
  assert.deepEqual(labels(limit), ['Desconectar', 'Ver uso']);
});

test('los tres logos están en la ventana de Ajustes y la conversación guardada sigue ahí', () => {
  const html = read('renderer/casa-clawd.html');
  for (const id of ['i-openai', 'i-antigravity', 'i-gemini']) assert.ok(html.includes(`<symbol id="${id}"`), id);
  for (const id of ['ia-rows', 'ia-sheet', 'ia-sheet-ok', 'ia-sheet-usage', 'chat-memory-list', 'setting-chatProvider', 'setting-claudeModel', 'setting-geminiModel']) assert.equal(html.split(`id="${id}"`).length, 2, id);
});
