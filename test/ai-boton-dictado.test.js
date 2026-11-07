// =============================================================================
//  test/ai-boton-dictado.test.js — El botón "IA" de la tarjeta del dictado
//  abre la caja de IA rápida CON el texto dictado (antes se abría en blanco:
//  el texto se escribía en el cuadro y onShow lo vaciaba).
// =============================================================================

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('Botón IA del dictado → caja de IA con el texto', async (t) => {
  await t.test('preload: aiQuick.open acepta el texto y lo manda como { prompt }', () => {
    assert.match(read('preload.js'), /open: \(prompt\) => ipcRenderer\.send\('ai:quick-open',[^)]*\{ prompt \}/);
  });

  await t.test('ipc: ai:quick-open pasa el texto (acotado) a openAiQuick', () => {
    const ipc = read('main/ipc.js');
    assert.match(ipc, /'ai:quick-open', \(data\) =>/);
    assert.match(ipc, /data\.prompt\.slice\(0, 20000\)/);
  });

  await t.test('main: openAiQuick manda el prompt al renderer', () => {
    assert.match(read('main/ai-quick.js'), /prompt: data\.prompt \|\| ''/);
  });

  await t.test('voice.js: abre con el texto y ya no lo escribe a mano en el cuadro', () => {
    const voice = read('renderer/modules/voice.js');
    assert.match(voice, /window\.notch\.aiQuick\?\.open\(content\)/);
    assert.doesNotMatch(voice, /aiInput\.value = content/);
  });

  await t.test('ai-quick.js: con texto el cursor va al final (no select())', () => {
    assert.match(read('renderer/modules/ai-quick.js'), /if \(data\?\.prompt\) inputEl\.setSelectionRange\(/);
  });

  await t.test('panel.js: un clic en la tarjeta del dictado o la caja de IA no abre el panel', () => {
    assert.match(read('renderer/modules/panel.js'), /closest\('\.voice-banner, \.ai-input-view'\)/);
  });

  await t.test('la caja de IA crece con el texto', () => {
    assert.match(read('renderer/styles.css'), /\.ai-quick-input \{[^}]*field-sizing: content/);
  });
});
