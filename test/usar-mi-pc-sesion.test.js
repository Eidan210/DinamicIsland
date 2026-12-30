'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { spawn } = require('node:child_process');
const logic = require('../main/ai-logic');

const CHAT = 'C:\\Users\\e\\AppData\\Roaming\\Michi\\chat';
const TURN = `${CHAT}\\computer-Ab12Cd`;

function manager() {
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
  sandbox.module.exports.setIgnoredDirs([CHAT]);
  return sandbox.module.exports;
}

test('«Usar mi PC» con Claude no deja una sesión fantasma al detenerla', async () => {
  const m = manager();
  for (const hook_event_name of ['SessionStart', 'UserPromptSubmit', 'PreToolUse']) {
    await m.handleClaudeEvent({ session_id: 'pc', cwd: TURN, hook_event_name, prompt: 'mueve el mouse', tool_name: 'mcp__notch-computer__computer', tool_input: { action: 'move' } });
  }
  assert.equal(m.getAiState().sessions.length, 0); // taskkill la cierra sin Stop ni SessionEnd
});

test('con Antigravity tampoco, y la herramienta del equipo no se bloquea', async () => {
  const m = manager();
  const ask = (name) => m.handleAgyEvent('PreToolUse', { conversationId: 'a', workspacePaths: [TURN], toolCall: { name, args: {} } });
  assert.equal((await ask('computer')).decision, 'ask');
  assert.equal((await ask('view_file')).decision, 'ask'); // las capturas se leen como archivo
  assert.equal((await ask('run_command')).decision, 'deny');
  assert.equal((await ask('write_file')).decision, 'deny');
  assert.equal(m.getAiState().sessions.length, 0);
  assert.equal(m.getAiState().pending.length, 0);
});

test('tus sesiones de verdad se siguen viendo, también con una carpeta de nombre parecido', async () => {
  const m = manager();
  await m.handleClaudeEvent({ session_id: 'mia', cwd: 'C:\\proyectos\\portafolio', hook_event_name: 'UserPromptSubmit', prompt: 'hola' });
  await m.handleClaudeEvent({ session_id: 'otra', cwd: `${CHAT}-app`, hook_event_name: 'UserPromptSubmit', prompt: 'hola' });
  assert.equal(m.getAiState().sessions.length, 2);
});

test('cerrar el programa se comprueba: si ignora el primer aviso, se cierra a la fuerza', { skip: process.platform === 'win32', timeout: 10_000 }, async () => {
  const source = fs.readFileSync(require.resolve('../main/ai-chat'), 'utf8');
  const body = source.slice(source.indexOf('const KILL_CHECK_MS'), source.indexOf('// ----', source.indexOf('const KILL_CHECK_MS')));
  const killTree = new Function('process', 'execFile', 'setTimeout', 'require', `${body.replace('1500', '150')}\nreturn killTree;`)(process, null, setTimeout, require);
  const child = spawn(process.execPath, ['-e', "process.on('SIGTERM',()=>{});setInterval(()=>{},1000);console.log('listo')"], { stdio: ['ignore', 'pipe', 'ignore'] });
  await new Promise((resolve) => child.stdout.once('data', resolve));
  killTree(child);
  const signal = await new Promise((resolve) => child.once('exit', (_code, name) => resolve(name)));
  assert.equal(signal, 'SIGKILL');
});
