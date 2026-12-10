'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const childProcess = require('node:child_process');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { setImmediate: nextTurn } = require('node:timers/promises');
const { loadFreshAiChat } = require('./e2e/harness');
const { CHAT_STEPS } = require('../main/ai-chat-parse');
const { quickBackendOrder } = require('../main/quick-ai-models');

const executable = 'codex-test.exe';
const simulatedPrivateText = 'private fixture for assertions only';

function mockCodex(t) {
  const previous = process.env.NOTCH_CODEX_CMD;
  process.env.NOTCH_CODEX_CMD = executable;
  t.after(() => {
    if (previous === undefined) delete process.env.NOTCH_CODEX_CMD;
    else process.env.NOTCH_CODEX_CMD = previous;
  });

  t.mock.method(childProcess, 'execFile', (_command, _args, _options, callback) => {
    queueMicrotask(() => callback(null, ''));
  });
  const executions = [];
  t.mock.method(childProcess, 'spawn', (command, args, options) => {
    assert.equal(command, executable);
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.stdin = new PassThrough();
    child.exitCode = null;
    child.stdin.setEncoding('utf8');

    const run = {
      args,
      options,
      input: '',
      emit(event) { child.stdout.write(JSON.stringify(event) + '\n'); },
      close(code = 0) {
        child.exitCode = code;
        child.emit('close', code);
      },
    };
    child.stdin.on('data', part => { run.input += part; });
    child.kill = () => {
      child.killed = true;
      run.close(1);
    };
    executions.push(run);
    return child;
  });
  return executions;
}

function confirmInvocation(run, prompt) {
  assert.ok(run.input.includes(prompt));
  assert.equal(run.args.at(-1), '-');
  assert.ok(!run.args.some(arg => arg.includes(prompt)));
  for (const arg of ['--json', '--ephemeral', '--ignore-user-config', 'read-only', 'approval_policy=never', 'features.shell_tool=false']) {
    assert.ok(run.args.includes(arg), arg);
  }
  assert.deepEqual(run.options.stdio, ['pipe', 'pipe', 'pipe']);
}

test('ChatGPT encamina por Codex, publica solo pasos de actividad y cancela el proceso', async (t) => {
  const executions = mockCodex(t);
  const { aiChat, state } = loadFreshAiChat();
  t.after(() => aiChat.cancelChat());
  state.settings = { chatProvider: 'gemini', geminiCli: 'auto', geminiModel: 'configured-model', claudeModel: 'sonnet' };
  const prompt = 'Explica el resultado de & 2+2';
  const reply = () => aiChat.getChatState().messages.at(-1);

  assert.equal(aiChat.getChatState().available.codex, true);
  assert.equal(quickBackendOrder('fast', state.settings).at(-1), 'codex');
  assert.equal(quickBackendOrder('fast', { chatProvider: 'chatgpt' })[0], 'codex');
  assert.deepEqual(aiChat.sendChat(prompt, { provider: 'chatgpt', quickTask: 'ask' }), { ok: true });
  await nextTurn();
  assert.equal(state.settings.chatProvider, 'gemini');
  assert.equal(reply().provider, 'chatgpt');
  assert.equal(reply().cli, 'codex');
  assert.equal(reply().quick, true);
  const quick = executions[0];
  confirmInvocation(quick, prompt);
  quick.emit({ type: 'thread.started' });
  quick.emit({ type: 'turn.started' });
  quick.emit({ type: 'item.completed', item: { type: 'reasoning', text: simulatedPrivateText } });
  quick.emit({ type: 'item.started', item: { type: 'command_execution', command: simulatedPrivateText } });
  quick.emit({ type: 'item.completed', item: { type: 'agent_message', text: 'El resultado es **4**.' } });
  quick.emit({ type: 'turn.completed' });
  quick.close();
  await nextTurn();
  assert.equal(reply().text, 'El resultado es **4**.');
  assert.deepEqual(reply().steps, [CHAT_STEPS.prepare, CHAT_STEPS.connect, CHAT_STEPS.receive,
    CHAT_STEPS.tool, CHAT_STEPS.write, CHAT_STEPS.done]);
  assert.ok(!JSON.stringify(reply()).includes(simulatedPrivateText));

  assert.deepEqual(aiChat.sendChat(prompt, { provider: 'chatgpt', computer: true }), { ok: true });
  await nextTurn();
  assert.equal(state.settings.chatProvider, 'chatgpt');
  assert.equal(reply().computer, false);
  aiChat.cancelChat();
  executions[1].emit({ type: 'item.completed', item: { type: 'agent_message', text: 'Respuesta tardía.' } });
  await nextTurn();
  assert.equal(aiChat.getChatState().busy, false);
  assert.equal(reply().status, 'cancelled');
  assert.equal(reply().text, '');
  assert.equal(reply().steps.at(-1), CHAT_STEPS.cancelled);
});

test('Traductor usa Codex cuando se elige ChatGPT y localiza diagnósticos privados', async (t) => {
  const executions = mockCodex(t);
  const { translateText, cancelTranslation } = require('../main/ai-translate');
  t.after(cancelTranslation);
  const query = { text: 'Hola amigo', provider: 'chatgpt', from: 'auto', to: 'en' };

  const translating = translateText(query);
  await nextTurn();
  const run = executions[0];
  confirmInvocation(run, query.text);
  run.emit({ type: 'item.completed', item: { type: 'reasoning', text: simulatedPrivateText } });
  run.emit({ type: 'item.completed', item: { type: 'agent_message', text: 'LANG:es\nTRANSLATION:\nHello friend' } });
  run.close();
  const translation = await translating;
  assert.equal(translation.ok, true);
  assert.equal(translation.text, 'Hello friend');
  assert.equal(translation.detectedLanguage, 'es');
  assert.equal(translation.provider, 'codex');
  assert.equal(translation.providerLabel, 'ChatGPT');

  const failing = translateText(query);
  await nextTurn();
  executions[1].emit({ type: 'turn.failed', error: { message: `429 quota: ${simulatedPrivateText}` } });
  executions[1].close(1);
  const failure = await failing;
  assert.equal(failure.ok, false);
  assert.match(failure.error, /límite de uso/);
  assert.ok(!JSON.stringify(failure).includes(simulatedPrivateText));
});

test('Una consulta de Memoria usa solo sus extractos y no los añade al historial del chat', async t => {
  const executions = mockCodex(t);
  const { aiChat, state } = loadFreshAiChat();
  t.after(() => { aiChat.cancelChat(); aiChat.cancelMemoryChat(); });
  state.settings = { chatProvider: 'gemini', geminiCli: 'auto', geminiModel: 'configured-model', claudeModel: 'sonnet' };

  const request = 'f4a53474-8c21-4e5b-b8cc-35d5a13f7905';
  const source = { id: 'Reunión.md', title: 'Reunión', text: 'Dato de una nota personal que solo se usa en este turno.' };
  assert.deepEqual(aiChat.sendMemoryChat('¿Qué dice la nota?', [source], 'chatgpt', request), { ok: true });
  await nextTurn();
  confirmInvocation(executions[0], source.text);
  aiChat.cancelChat(); // El chat general no cancela el turno de Memoria.
  executions[0].emit({ type: 'item.completed', item: { type: 'agent_message', text: 'Consulta [[Reunión]].' } });
  executions[0].close();
  await nextTurn();
  assert.deepEqual(aiChat.getChatState().messages, []);
  assert.equal(state.settings.chatProvider, 'gemini');

  assert.deepEqual(aiChat.sendChat('Una pregunta nueva', { provider: 'chatgpt' }), { ok: true });
  await nextTurn();
  assert.ok(!executions[1].input.includes(source.text));
  executions[1].close(1);
});

test('Elegir Local mantiene las consultas y su historial dentro de ese proveedor', async t => {
  const executions = mockCodex(t);
  let ready = false;
  const prompts = [];
  t.mock.method(require('../main/local-ai'), 'getLocalAi', () => ({
    getState: () => ({ phase: ready ? 'ready' : 'missing' }),
    async generate(messages, onText) { prompts.push(messages); onText('Respuesta privada de Qwen3.'); },
  }));
  const { aiChat, state } = loadFreshAiChat();
  t.after(() => aiChat.cancelChat());
  state.settings = { chatProvider: 'local', geminiCli: 'auto', geminiModel: 'configured-model', claudeModel: 'sonnet' };

  assert.equal(aiChat.sendChat('Consulta breve', { provider: 'auto', quickTask: 'ask' }).ok, false);
  await nextTurn();
  assert.equal(executions.length, 0);
  ready = true;
  assert.equal(aiChat.sendChat('Un mensaje privado', { provider: 'local' }).ok, true);
  await nextTurn();
  assert.equal(prompts[0].at(-1).content, 'Un mensaje privado');
  assert.equal(aiChat.getChatState().messages.at(-1).status, 'done');

  assert.equal(aiChat.sendChat('Nueva consulta en ChatGPT', { provider: 'chatgpt' }).ok, true);
  await nextTurn();
  assert.match(executions[0].input, /Nueva consulta en ChatGPT/);
  assert.doesNotMatch(executions[0].input, /privad[oa]/);
  executions[0].close(1);
});
