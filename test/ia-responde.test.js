'use strict';

// Lo que Eidan vio en su Windows usando la IA con «Local» (26 dic): la isla en negro con la luz por fuera, como si
// se cerrara mientras respondía, y muy lenta.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { setTimeout: wait } = require('node:timers/promises');
const { loadFreshAiChat } = require('./e2e/harness');
const localAi = require('../main/local-ai');
const { M, read, drawn, fakeCtx } = require('./isla-ayuda');

const ia = data => ({ ia: { model: 'Local', usePc: true, user: 'que tal', answer: '', busy: true, glowK: 1, grow: 0, scroll: 0, scrollMax: 0, revealAt: null, ...data } });

test('El panel de IA se dibuja entero mientras Michi piensa, responde y falla', () => {
  const thinking = drawn('panelIA', ia());
  for (const word of ['que tal', 'Michi está pensando…', 'Local', 'Dictar', 'Inicio']) assert.ok(thinking.words.includes(word), word);
  assert.ok(drawn('panelIA', ia({ answer: 'Todo bien.' })).words.includes('Michi está pensando…'));
  assert.ok(drawn('panelIA', ia({ answer: 'Todo bien.', busy: false, glowK: 0 })).words.includes('Dictar'));
  assert.ok(drawn('panelIA', ia({ answer: 'No se pudo responder.', failed: true, busy: false, glowK: 0 })).words.includes('Dictar'));
});

test('Al crecer renglón a renglón, lo de arriba no salta y la caja sigue el alto de la isla', () => {
  const tops = [];
  const real = fakeCtx().ctx;
  const ctx = new Proxy(real, { get: (target, key) => (key === 'translate' ? (x, y) => tops.push(y) : target[key]), set: (target, key, value) => { target[key] = value; return true; }, has: () => true });
  const isl = new M.Island(700, 6);
  Object.assign(isl.data, ia({ answer: 'Todo bien.' }));
  const S = M.SHAPES.panelIA;
  const before = S.h;
  try {
    isl.set('panelIA'); isl.snap(S.w, S.h, S.r); isl.prev = null;
    for (let i = 0; i < 90; i++) isl.step(1 / 30);
    S.h = before + 22; isl.h.target = S.h; isl.data.ia.grow = 22; // llega un renglón más y la isla aún no ha crecido
    isl.drawContent(ctx, 'panelIA', 1, 1, 0);
    // centrar y descentrar se anulan: el contenido queda pegado al borde de arriba
    assert.equal(tops[0] + tops[1], 0);
  } finally { S.h = before; }
});

test('Un modelo rápido se ve escribir: los trozos salen cada 50 ms aunque no paren de llegar', async t => {
  const original = localAi.getLocalAi;
  let sent = 0;
  localAi.getLocalAi = () => ({ getState: () => ({ phase: 'ready' }), async generate(_messages, onText) { for (let i = 0; i < 40; i += 1) { onText('hola '); sent += 1; await wait(10); } } });
  const { aiChat, state } = loadFreshAiChat();
  const seen = [];
  state.settings = { chatProvider: 'local', geminiCli: 'auto', geminiModel: 'x', claudeModel: 'sonnet' };
  state.win = { isDestroyed: () => false, webContents: { isDestroyed: () => false, send: (channel, payload) => { if (channel === 'chat:update' && payload.message.role === 'assistant') seen.push(payload.message); } } };
  t.after(() => { localAi.getLocalAi = original; aiChat.cancelChat(); state.win = null; });
  assert.deepEqual(aiChat.sendChat('hola', { provider: 'local' }), { ok: true });
  assert.equal(aiChat.isAnswering(), true);
  await wait(200);
  assert.ok(sent < 40, 'todavía está escribiendo');
  assert.ok(seen.some(message => message.text.length > 0 && message.status === 'streaming'), 'ya se ve lo que lleva escrito');
  while (aiChat.isAnswering()) await wait(20);
  await wait(80);
  assert.equal(seen.at(-1).status, 'done');
  assert.equal(seen.at(-1).text.length, 200);
  assert.ok(seen.length < 20, `sin mandar cada trozo por separado (${seen.length})`);
});

test('La isla no se cierra sola mientras la IA responde, y un clic fuera sí la cierra', () => {
  assert.match(read('renderer/modules/auto-collapse.js'), /isBusy: \(\) => Boolean\([^;]*state\.chat\?\.busy/);
  assert.equal(read('renderer/modules/island.js').match(/!isPointerOnIsland\(\) && !state\.dialogOpen && !state\.chat\?\.busy\)/g).length, 2);
  const blur = read('main/window.js').split("win.on('blur'")[1].split('});')[0];
  assert.match(blur, /if \(mouseInteractive && [^\n]*isAnswering\(\)\) return;/); // solo con el puntero encima
  assert.match(blur, /setExpanded\(false\)/);
});

test('Si algo falla al dibujar, la isla sigue animándose y suelta los recortes que quedaron puestos', () => {
  const source = read('renderer/modules/michi-lienzo.js');
  const body = source.slice(source.indexOf('function frame(ms) {'), source.indexOf('function drawFrame(ms) {'));
  const run = new Function('steps', `let raf = 0, rest = 0, suspended = false, prevBox = {}, proto = 'panelIA', drawFails = 0, lastFail = ''; const FAILS_AT_FULL = 90;
    const ctx = { reset: () => steps.push('limpia') }, nextFrame = fps => steps.push('sigue ' + fps), console = { error: () => steps.push('anota') };
    let broken = true; const drawFrame = () => { if (broken) throw new Error('x'); steps.push('dibuja'); };
    ${body}; return { frame, fix: () => { broken = false; } };`);
  const steps = [];
  const { frame, fix } = run(steps);
  frame(1); frame(2); fix(); frame(3); frame(4);
  assert.deepEqual(steps, ['anota', 'sigue 0', 'limpia', 'sigue 0', 'limpia', 'dibuja', 'dibuja']);
});

test('El registro dice dónde se fue el tiempo, sin nada de lo que se escribió', () => {
  assert.equal(localAi.timingLine({ asked: 0, ready: 3200, first: 4100, end: 6100, pieces: 81, warm: false, gpu: 'auto', context: 2048 }),
    '[ia local] abrir el motor 3,2 s · leer la pregunta 0,9 s · escribir 2,0 s (40 trozos por segundo) · tarjeta gráfica · contexto 2048');
  assert.match(localAi.timingLine({ asked: 0, ready: 1, first: 2, end: 2, pieces: 1, warm: true, gpu: 'off', context: 4096 }), /motor ya abierto.*procesador/);
});
