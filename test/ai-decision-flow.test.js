const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const logic = require('../main/ai-logic');

function sessionManager() {
  const sandbox = {
    module: { exports: {} },
    require(name) {
      if (name === './ai-logic') return logic;
      if (name === './bridge') return { sendToRenderer() {} };
      if (name === './notices') return { addNotice() {} };
      throw new Error(`Unexpected dependency: ${name}`);
    },
    setTimeout(fn, ms) { const timer = setTimeout(fn, ms); timer.unref(); return timer; },
    clearTimeout,
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('../main/ai-sessions'), 'utf8'), sandbox);
  return sandbox.module.exports;
}

const question = {
  session_id: 'permissions-regression', cwd: 'C:/Notch', hook_event_name: 'PreToolUse', tool_name: 'AskUserQuestion',
  tool_input: { questions: [{ question: '¿Ejecutar java --version?', options: [{ label: 'Sí, ejecútalo' }, { label: 'No' }] }] },
};

test('una respuesta desde Notch resuelve el hook y el siguiente permiso conserva su propia decisión', async () => {
  const manager = sessionManager();
  const response = manager.handleClaudeEvent(question);
  const [pending] = manager.getAiState().pending;
  assert.equal(manager.getAiState().sessions[0].status, 'waiting');
  assert.equal(manager.decide(pending.id, 'answer', { answers: {} }), false);
  assert.equal(manager.getAiState().pending.length, 1);
  assert.equal(manager.decide(pending.id, 'answer', { answers: { 0: 'Sí, ejecútalo' } }), true);
  const output = await response;
  assert.equal(output.hookSpecificOutput.permissionDecision, 'allow');
  assert.equal(output.hookSpecificOutput.updatedInput.answers['¿Ejecutar java --version?'], 'Sí, ejecútalo');
  assert.equal(manager.getAiState().pending.length, 0);
  assert.equal(manager.getAiState().sessions[0].status, 'working');
  assert.equal(manager.decide(pending.id, 'answer', { answers: { 0: 'Sí' } }), false);

  const command = manager.handleClaudeEvent({ ...question, hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'java --version' } });
  const [permission] = manager.getAiState().pending;
  assert.equal(permission.kind, 'permission');
  assert.equal(manager.getAiState().sessions[0].status, 'waiting');
  assert.equal(manager.decide(permission.id, 'deny'), true);
  assert.equal((await command).hookSpecificOutput.decision.behavior, 'deny');
  await manager.handleClaudeEvent({ ...question, hook_event_name: 'SessionEnd' });
});

test('cancelar la conexión elimina la pregunta sin bloquear la sesión ni autorizar comandos', async () => {
  const manager = sessionManager();
  const controller = new AbortController();
  const response = manager.handleClaudeEvent(question, controller.signal);
  const [pending] = manager.getAiState().pending;
  controller.abort();
  assert.equal(await response, null);
  assert.equal(manager.getAiState().pending.length, 0);
  assert.equal(manager.getAiState().sessions[0].status, 'working');
  assert.equal(manager.decide(pending.id, 'allow'), false);
  await manager.handleClaudeEvent({ ...question, hook_event_name: 'SessionEnd' });
});

test('dos preguntas pendientes mantienen la espera hasta resolver ambas', async () => {
  const manager = sessionManager();
  const first = manager.handleClaudeEvent(question);
  const second = manager.handleClaudeEvent(question);
  const [one, two] = manager.getAiState().pending;
  manager.decide(one.id, 'answer', { answers: { 0: 'No' } });
  assert.equal((await first).hookSpecificOutput.updatedInput.answers['¿Ejecutar java --version?'], 'No');
  assert.equal(manager.getAiState().sessions[0].status, 'waiting');
  manager.decide(two.id, 'terminal');
  assert.equal(await second, null);
  assert.equal(manager.getAiState().sessions[0].status, 'working');
  await manager.handleClaudeEvent({ ...question, hook_event_name: 'SessionEnd' });
});
