'use strict';
// «Usar mi PC»: el programa de la IA se cierra de verdad, y lo que quedó de antes solo si es el mismo.
const { test, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const processes = require('../main/computer-process');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'michi-cierre-'));
const file = path.join(dir, 'pc-abierto.json');
after(() => fs.rmSync(dir, { recursive: true, force: true }));

let asked, answer, killed;
function setup(options = {}) {
  asked = []; killed = [];
  let reply = () => {};
  processes.configureForTests({
    platform: () => options.platform || 'win32',
    dir: () => dir,
    log: () => {},
    now: () => 1000,
    helper: () => ({
      getHelperStatus: () => options.helper || 'ok',
      onHelperMessage: (_type, fn) => { reply = fn; },
      sendToHelper: (line) => { const request = JSON.parse(line.slice('proc-close '.length)); asked.push(request); queueMicrotask(() => reply({ id: request.id, ...answer })); },
    }),
    execFile: (_name, args, _options, done) => { killed.push(args[1]); options.kill?.(); done(); },
  });
}
beforeEach(() => fs.rmSync(file, { force: true }));
const child = (over = {}) => ({ pid: 77, exitCode: null, signalCode: null, once() {}, ...over });

test('cierra con el ayudante, que comprueba también lo que abrió', async () => {
  setup(); answer = { ok: true, found: true, left: 0 };
  const c = child();
  processes.remember(c, 'C:\\npm\\claude.exe', 'claude');
  assert.equal(await processes.close(c), true);
  assert.deepEqual([asked[0].pid, killed.length, fs.existsSync(file)], [77, 0, false]);
});

test('si al ayudante le queda algo abierto, se intenta a mano; y si tampoco, no dice que cerró', async () => {
  setup(); answer = { ok: false, found: true, left: 1 };
  const c = child();
  processes.remember(c, 'claude.exe', 'claude');
  assert.equal(await processes.close(c), false);
  assert.deepEqual(killed, ['77', '77']);
  assert.equal(fs.existsSync(file), true, 'sigue apuntado: al volver a abrir Michi se intenta otra vez');
  const d = child();
  setup({ kill: () => { d.exitCode = 1; } });
  assert.equal(await processes.close(d), true);
});

test('fuera de Windows cierra de verdad un programa que ignora el primer aviso', async () => {
  setup({ platform: 'linux' });
  const c = spawn(process.execPath, ['-e', "process.on('SIGTERM',()=>{});console.log('ya');setInterval(()=>{},1000)"], { stdio: ['ignore', 'pipe', 'ignore'] });
  await new Promise((resolve) => c.stdout.once('data', resolve));
  assert.equal(await processes.close(c), true);
  assert.equal(c.signalCode, 'SIGKILL');
});

test('al arrancar pide cerrar lo de antes con su nombre y su hora, y solo avisa si era eso', async () => {
  setup(); answer = { ok: true, found: true, left: 0 };
  assert.equal(await processes.closeLeftovers(), '', 'no quedó nada');
  assert.equal(asked.length, 0);
  processes.remember(child(), '/x/claude.exe', 'claude');
  assert.equal(await processes.closeLeftovers(), 'Claude');
  assert.deepEqual([asked[0].name, asked[0].started, fs.existsSync(file)], ['claude.exe', 1000, false]);
  processes.remember(child(), 'agy.exe', 'gemini');
  answer = { ok: true, found: false, left: 0 };
  assert.equal(await processes.closeLeftovers(), '', 'ese número ya es de otro programa: ni se toca ni se avisa');
  assert.equal(killed.length, 0);
});

test('sin ayudante no se puede comprobar de quién es: no se cierra nada', async () => {
  setup({ helper: 'missing' });
  processes.remember(child(), 'claude.exe', 'claude');
  assert.equal(await processes.closeLeftovers(), '');
  assert.deepEqual([killed.length, fs.existsSync(file)], [0, true]);
});
