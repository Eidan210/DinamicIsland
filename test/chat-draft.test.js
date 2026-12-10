'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { conversationExcerpt, createChatDraft } = require('../main/chat-draft');

test('El borrador toma un extracto acotado del chat y omite la IA Rápida y respuestas fallidas', () => {
  const history = [
    { role: 'assistant', status: 'error', text: 'Un error' },
    { role: 'assistant', status: 'done', quick: true, text: 'Pregunta rápida' },
    { role: 'user', status: 'done', text: 'Decidimos entregar el martes.' },
    { role: 'assistant', status: 'done', text: 'Registrar la fecha en el plan.' },
  ];
  assert.deepEqual(conversationExcerpt(history), [
    { role: 'user', text: 'Decidimos entregar el martes.' },
    { role: 'assistant', text: 'Registrar la fecha en el plan.' },
  ]);
  assert.deepEqual(conversationExcerpt(history.slice(0, 3)), []);
  const long = Array.from({ length: 30 }, () => ({ role: 'assistant', status: 'done', text: 'a'.repeat(2500) }));
  assert.ok(conversationExcerpt(long).map(item => item.text).join('').length <= 5600);
});

test('El borrador interpreta texto estructurado del motor local y respeta la cancelación', async () => {
  const controller = new AbortController();
  const excerpt = [{ role: 'assistant', text: 'La reunión será el martes.' }];
  const localAi = {
    async generate(messages, onText, signal) {
      assert.equal(signal, controller.signal);
      assert.deepEqual(JSON.parse(messages[1].content), excerpt);
      onText('\x60\x60\x60json\n' + JSON.stringify({ title: 'Plan: Reunión', text: '- Martes' }) + '\n\x60\x60\x60');
    },
  };
  assert.deepEqual(await createChatDraft(localAi, excerpt, controller.signal), { title: 'Plan Reunión', text: '- Martes' });
  controller.abort();
  await assert.rejects(createChatDraft(localAi, excerpt, controller.signal), { name: 'AbortError' });
});
