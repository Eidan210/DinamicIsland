'use strict';

// Premium · tanda H: pasos visibles del agente, escribe por ti y formularios.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const stepsCore = require('../main/plus/agent-steps-core');
const writeCore = require('../main/plus/write-core');
const forms = require('../main/plus/forms-core');
const protocol = require('../main/computer-protocol');
const config = require('../main/config');

const ROOT = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');

test('pasos: texto claro, qué pide permiso y qué sale marcado', () => {
  assert.equal(stepsCore.stepText({ action: 'click', reason: 'clic en el campo Correo' }), 'Clic en el campo Correo');
  assert.equal(stepsCore.stepText({ action: 'type', text: 'eidan@ejemplo.com' }), 'Escribir «eidan@ejemplo.com»');
  assert.equal(stepsCore.stepText({ action: 'key', keys: ['CTRL', 'S'] }), 'Pulsar CTRL+S');
  assert.equal(stepsCore.stepText({ action: 'screenshot' }), 'Mirar la pantalla');
  for (const action of ['click', 'double_click', 'right_click', 'drag', 'type', 'key']) assert.equal(stepsCore.needsOk(action), true, action);
  for (const action of ['screenshot', 'wait', 'scroll', 'move']) assert.equal(stepsCore.needsOk(action), false, action);
  assert.equal(stepsCore.isCareful({ action: 'click', reason: 'Clic en Enviar' }), true);
  assert.equal(stepsCore.isCareful({ action: 'key', keys: ['ENTER'] }), true);
  assert.equal(stepsCore.isCareful({ action: 'click', reason: 'Clic en el campo Nombre' }), false);
  let list = [];
  for (let i = 0; i < 12; i += 1) list = stepsCore.pushStep(list, { id: i });
  assert.equal(list.length, stepsCore.MAX_STEPS);
  assert.equal(list[0].id, 4);
});

test('pasos: la herramienta acepta un motivo corto y nada más', () => {
  assert.equal(protocol.validateAction({ action: 'click', snapshot: 'a', x: 1, y: 2, reason: 'Clic en Guardar' }).reason, 'Clic en Guardar');
  assert.throws(() => protocol.validateAction({ action: 'click', snapshot: 'a', x: 1, y: 2, reason: 'x'.repeat(121) }));
  assert.throws(() => protocol.validateAction({ action: 'click', snapshot: 'a', x: 1, y: 2, reason: 3 }));
  assert.match(protocol.TOOL.description, /short reason/);
});

function steps(settings = {}) {
  const mod = require('../main/plus/agent-steps');
  const sent = [];
  const timers = [];
  mod.configureForTests({
    premium: () => true, settings: () => settings, send: (channel, value) => sent.push([channel, value]),
    setTimeout: fn => { timers.push(fn); return timers.length; }, clearTimeout: () => {}, now: () => 1,
  });
  return { mod, sent, timers };
}

test('pasos: un clic espera tu permiso; mirar la pantalla no', async () => {
  const { mod, sent } = steps();
  try {
    assert.equal(await mod.gate({ action: 'screenshot' }), 'allow');
    const pending = mod.gate({ action: 'click', reason: 'Clic en el campo Nombre' });
    const view = sent.at(-1)[1];
    assert.equal(sent.at(-1)[0], 'plus:agent-steps');
    assert.equal(view.steps.at(-1).status, 'waiting');
    assert.equal(view.waiting, view.steps.at(-1).id);
    assert.deepEqual(mod.decide('otro', 'allow'), { ok: false });
    assert.deepEqual(mod.decide(view.waiting, 'allow'), { ok: true });
    assert.equal(await pending, 'allow');
    assert.equal(mod.view().steps.at(-1).status, 'done');
    const skipped = mod.gate({ action: 'type', text: 'hola' });
    mod.decide(mod.view().waiting, 'skip');
    assert.equal(await skipped, 'skip');
    assert.equal(mod.view().steps.at(-1).status, 'skipped');
  } finally { mod.configureForTests(null); }
});

test('pasos: sin respuesta en 2 minutos se detiene; al terminar la tarea también', async () => {
  const { mod, timers } = steps();
  try {
    const pending = mod.gate({ action: 'click' });
    timers.at(-1)();
    assert.equal(await pending, 'stop');
    const second = mod.gate({ action: 'key', keys: ['ENTER'] });
    assert.equal(mod.view().steps.at(-1).careful, true, 'Enter sale marcado');
    mod.end('Lo detuviste');
    assert.equal(await second, 'stop');
    assert.equal(mod.view().active, false);
  } finally { mod.configureForTests(null); }
});

test('pasos: sin pedir permiso solo se anotan; sin Premium no hacen nada', async () => {
  let { mod, sent } = steps({ agentAskBeforeClick: false });
  try {
    assert.equal(await mod.gate({ action: 'click' }), 'allow');
    assert.equal(mod.view().steps.at(-1).status, 'done');
    mod.configureForTests({ premium: () => false, send: (c, v) => sent.push([c, v]) });
    sent = [];
    assert.equal(await mod.gate({ action: 'click' }), 'allow');
    assert.equal(sent.length, 0);
  } finally { mod.configureForTests(null); }
});

test('el control del PC pasa cada acción por los pasos', () => {
  const source = read('main/computer-control.js');
  assert.match(source, /require\('\.\/plus\/agent-steps'\)/);
  assert.match(source, /await steps\.gate\(args\)/);
  assert.match(source, /verdict === 'skip'/);
  assert.match(source, /agentSteps\(\)\?\.end\(/);
  assert.match(read('main/ai-chat.js'), /nunca pulses Enviar/);
});

test('escribe por ti: la petición, el tono y lo que falta por completar', () => {
  const messages = writeCore.buildWriteRequest({ ask: 'un correo al profe pidiendo una semana más', tone: 'formal', name: 'Eidan' });
  assert.match(messages[0].content, /No inventes datos/);
  assert.match(messages[1].content, /Tono formal/);
  assert.match(messages[1].content, /fírmalo como Eidan/);
  assert.match(writeCore.buildWriteRequest({ ask: 'x', variant: 1 })[1].content, /otra versión/);
  assert.match(writeCore.buildWriteRequest({ ask: 'x', tone: 'raro' })[1].content, /Tono natural/);
  assert.match(writeCore.buildRewriteRequest({ text: 'ola k ase', action: 'corregir' })[1].content, /Corrige ortografía/);
  assert.equal(writeCore.cleanOutput('<think>pienso</think>Aquí tienes el correo:\n«Hola profe»'), 'Hola profe');
  assert.equal(writeCore.cleanOutput('```\nHola\n```'), 'Hola');
  assert.deepEqual(writeCore.placeholders('Nos vemos el [fecha] a las [hora]. [fecha]'), ['[fecha]', '[hora]']);
});

test('escribe por ti: solo copia, nunca pega ni envía', async () => {
  const mod = require('../main/plus/write');
  let clipboard = '';
  const asked = [];
  mod.configureForTests({
    premium: () => true, settings: () => ({ formProfile: { name: 'Eidan' } }),
    localAi: () => ({ textReady: () => true, complete: async messages => { asked.push(messages); return 'Hola profe, ¿me da una semana más? Entrego el [fecha].'; } }),
    readClipboard: () => 'texto copiado', writeClipboard: text => { clipboard = text; },
  });
  try {
    const result = await mod.write({ ask: 'correo al profe', tone: 'amable' });
    assert.equal(result.ok, true);
    assert.deepEqual(result.missing, ['[fecha]']);
    assert.match(asked[0][1].content, /Eidan/);
    assert.equal((await mod.write({ ask: '  ' })).ok, false);
    assert.equal(mod.fromClipboard().text, 'texto copiado');
    assert.deepEqual(mod.copy(result.text), { ok: true });
    assert.equal(clipboard, result.text);
    assert.equal(Object.keys(mod).some(name => /paste|send/i.test(name)), false, 'no hay forma de pegar ni enviar');
    mod.configureForTests({ premium: () => true, settings: () => ({}), localAi: () => ({ textReady: () => false }) });
    assert.match((await mod.write({ ask: 'x' })).error, /descarga Qwen3/);
  } finally { mod.configureForTests(null); }
});

test('formularios: tus datos se limpian y la petición pide no enviar', () => {
  const profile = forms.cleanProfile({ name: ' Eidan Cuadros ', email: 'no-es-correo', phone: '300 000 0000', password: 'x', school: 'UIS' });
  assert.equal(profile.name, 'Eidan Cuadros');
  assert.equal(profile.email, '', 'un correo inválido no se guarda');
  assert.equal('password' in profile, false, 'solo los campos conocidos');
  const prompt = forms.buildFillPrompt(profile, 'mi cédula es 123');
  assert.match(prompt, /- Nombre completo: Eidan Cuadros/);
  assert.match(prompt, /No pulses Enviar, Guardar, Siguiente ni Enter/);
  assert.doesNotMatch(prompt, /cédula/, 'nada de documentos en la nota');
  assert.equal(forms.filledFields({}).length, 0);
});

test('ajustes, isla, Casa e IPC de la tanda H', () => {
  const defaults = config.validateSettings({});
  assert.equal(defaults.agentSteps, true);
  assert.equal(defaults.agentAskBeforeClick, true);
  assert.equal(defaults.writeForYou, true);
  assert.deepEqual(defaults.formProfile, { name: '', email: '', phone: '', school: '', program: '', city: '' });
  const html = read('renderer/index.html');
  for (const id of ['agent-steps', 'agent-allow', 'agent-skip', 'agent-stop', 'write-panel', 'write-ask', 'write-output', 'write-copy']) assert.match(html, new RegExp(`id="${id}"`), id);
  const casa = read('renderer/casa-clawd.html');
  for (const id of ['setting-writeForYou', 'setting-agentSteps', 'setting-agentAskBeforeClick', 'form-profile', 'btn-form-profile-save', 'btn-form-profile-clear']) assert.match(casa, new RegExp(`id="${id}"`), id);
  const ipc = read('main/plus/ipc.js');
  for (const channel of ['plus:agent-decide', 'plus:write', 'plus:write-copy', 'plus:form-prompt']) assert.match(ipc, new RegExp(`'${channel}'`), channel);
  assert.doesNotMatch(read('renderer/modules/plus-write.js'), /innerHTML|\.submit\(|chat\.send/, 'la petición del formulario no se manda sola');
  assert.doesNotMatch(read('renderer/modules/plus-agent-steps.js'), /innerHTML/);
});

test('escribe por ti al estilo Apple: versiones, comparar y borde de color', async () => {
  const html = read('renderer/index.html');
  for (const id of ['write-result', 'write-compare', 'write-pager', 'write-glow', 'write-again', 'write-back']) assert.match(html, new RegExp(`id="${id}"`));
  const code = read('renderer/modules/plus-write.js');
  for (const name of ['resultTitle', 'pageOf']) assert.match(code, new RegExp(`export function ${name}`));
  const mod = await import('../renderer/modules/plus-write.js').catch(() => ({}));
  if (!mod.resultTitle) return; // el módulo usa utilidades del navegador
  assert.deepEqual(mod.pageOf(1, 3), { text: '2 de 3', prev: true, next: true });
});
