'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { createChatMemory } = require('../main/chat-memory');

const id = () => `${Date.now()}-${randomUUID()}`;
const user = { id: 'm1', role: 'user', text: 'Primera conversación', status: 'done' };
const reply = { id: 'm2', role: 'assistant', text: 'Respuesta guardada', status: 'done', provider: 'gemini', group: 'm1' };

test('la memoria recupera el chat activo y permite abrir o eliminar uno archivado', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'notch-chat-memory-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const firstId = id(), secondId = id();
  const original = createChatMemory(directory);
  const latest = { ...user, id: 'm3', text: 'Segundo chat' };
  await Promise.all([
    original.save(firstId, user.text, [user, reply]),
    original.activate(null),
    original.save(secondId, latest.text, [latest]),
  ]);

  const reopened = createChatMemory(directory);
  assert.equal((await reopened.loadActive()).id, secondId);
  assert.deepEqual((await reopened.read(firstId)).messages, [user, reply]);
  const records = await reopened.list();
  assert.equal(records.length, 2);
  assert.equal(records.find(record => record.id === secondId).active, true);
  assert.equal('messages' in records[0], false);

  assert.equal(await reopened.activate(firstId), true);
  assert.equal((await createChatMemory(directory).loadActive()).id, firstId);
  assert.equal(await reopened.forget(firstId), false);
  assert.equal(await reopened.forget(secondId), true);
  assert.equal(await reopened.read(secondId), null);
});

test('guarda mensajes completos y omite IA rápida y respuestas todavía en curso', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'notch-chat-memory-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const chatId = id();
  const memory = createChatMemory(directory);
  await memory.save(chatId, user.text, [user, { ...reply, status: 'streaming' }, { ...user, id: 'm3', quick: true }]);
  assert.deepEqual((await memory.read(chatId)).messages, [user]);
  assert.equal(await memory.read('../active'), null);
  await memory.activate(null);
  assert.equal(await createChatMemory(directory).loadActive(), null);
  assert.equal((await memory.list())[0].active, false);
});
