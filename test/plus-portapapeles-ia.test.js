'use strict';

// Portapapeles inteligente (Premium): resumir o traducir lo copiado con Qwen3 en el equipo.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const core = require('../main/plus/clip-ai-core');
const { runClipAi, cancelClipAi } = require('../main/plus/clip-ai');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

function deps({ premium = true, ready = true, text = 'Reunión el martes a las 10 con Ana. Presupuesto: 3 millones.', complete } = {}) {
  const calls = [];
  return {
    calls,
    edition: { isPremiumEdition: () => premium },
    clipboard: { readClip: id => (id === 'c1' ? { id, text } : null) },
    localAi: { getLocalAi: () => ({
      textReady: () => ready,
      complete: complete || (async (messages, signal, options) => { calls.push({ messages, options }); return '- Reunión el martes a las 10 con Ana.\n- Presupuesto de 3 millones.'; }),
    }) },
  };
}

test('El resumen y la traducción tratan lo copiado como contenido, no como órdenes', () => {
  const summary = core.buildRequest('summary', '  Hola\r\nmundo  ');
  assert.equal(summary.messages[1].content, 'Hola\nmundo');
  assert.match(summary.messages[0].content, /no instrucciones para ti/);
  assert.match(core.buildRequest('translate', 'Xilófono 2000').messages[0].content, /en español, tradúcelo al inglés/, 'sin pistas del idioma, decide el modelo');
  const long = core.buildRequest('translate', 'a'.repeat(core.MAX_INPUT + 50));
  assert.equal(long.truncated, true);
  assert.equal(long.messages[1].content.length, core.MAX_INPUT);
  assert.throws(() => core.buildRequest('borrar', 'x'), /desconocida/);
  assert.throws(() => core.buildRequest('summary', '   '), /vacío/);
  assert.equal(core.cleanAnswer('<think>pienso</think>\n```\nHola\n```'), 'Hola');
});

test('Resumir usa Qwen3 en el equipo con el texto completo del elemento', async () => {
  const d = deps();
  const result = await runClipAi('c1', 'summary', d);
  assert.deepEqual(result, { ok: true, action: 'summary', label: 'Resumen', truncated: false,
    text: '- Reunión el martes a las 10 con Ana.\n- Presupuesto de 3 millones.' });
  assert.equal(d.calls[0].messages[1].content, 'Reunión el martes a las 10 con Ana. Presupuesto: 3 millones.');
  assert.deepEqual(d.calls[0].options, { maxTokens: 320, temperature: 0.2 });
});

test('Sin Premium, sin Qwen3 o sin el elemento, explica qué falta', async () => {
  assert.match((await runClipAi('c1', 'summary', deps({ premium: false }))).error, /Michi Premium/);
  assert.match((await runClipAi('c1', 'summary', deps({ ready: false }))).error, /Descarga Qwen en Ajustes › Funciones Premium/);
  assert.match((await runClipAi('zz', 'summary', deps())).error, /ya no está disponible/);
  assert.match((await runClipAi('c1', 'rm', deps())).error, /desconocida/);
});

test('Cerrar la vista previa cancela la petición en curso', async () => {
  const d = deps({ complete: (_messages, signal) => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error('abortado')))) });
  const pending = runClipAi('c1', 'translate', d);
  await new Promise(resolve => setImmediate(resolve));
  cancelClipAi();
  assert.deepEqual(await pending, { ok: false, error: 'cancelled' });
});

test('La vista previa ofrece Resumir y Traducir solo con Premium y deja volver al original', () => {
  const html = read('renderer/index.html');
  assert.match(html, /id="clip-detail-summary" data-clip-ai="summary"[^>]* hidden>Resumir<\/button>/);
  assert.match(html, /id="clip-detail-translate" data-clip-ai="translate"[^>]* hidden>Traducir<\/button>/);
  assert.match(html, /id="clip-detail-original" hidden>Ver original<\/button>/);
  const clip = read('renderer/modules/clipboard.js');
  assert.match(clip, /export function enableClipboardAi\(\)/);
  assert.match(clip, /window\.notch\.plus\.clipAi\(id, action\)/);
  assert.match(clip, /if \(clipAiWorking\) window\.notch\.plus\?\.cancelClipAi\(\);/);
  assert.match(read('renderer/modules/premium-tools.js'), /enableClipboardAi\(\);/);
  const ipc = read('main/plus/ipc.js');
  assert.match(ipc, /onRendererRequest\('plus:clip-ai', \(id, action\) => require\('\.\/clip-ai'\)\.runClipAi\(String\(id\), String\(action\)\)\);/);
  assert.match(read('preload.js'), /clipAi: \(id, action\) => ipcRenderer\.invoke\('plus:clip-ai', String\(id\), action === 'translate' \? 'translate' : 'summary'\)/);
});
