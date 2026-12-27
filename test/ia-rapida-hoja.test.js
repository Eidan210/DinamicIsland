'use strict';

// IA rápida crece sin cambiar de aspecto (punto 16): la tarjeta de siempre y una hoja debajo.
const test = require('node:test');
const assert = require('node:assert/strict');
const { read } = require('./isla-ayuda');

function page() {
  const els = new Map();
  const make = (id, extra = {}) => { const el = { id, hidden: true, dataset: {}, children: [], textContent: '', offsetHeight: 40, clicks: 0, click() { this.clicks++; }, focus() {}, dispatchEvent() { this.changed = (this.changed || 0) + 1; }, ...extra }; els.set(id, el); return el; };
  const props = new Map();
  make('island', { hidden: false, getBoundingClientRect: () => ({ left: 214, top: 22, width: 452 }) });
  const view = make('ai-input-view', { hidden: false, isConnected: true, open: false, matches() { return this.open; }, showPopover() { this.open = true; }, hidePopover() { this.open = false; }, style: { setProperty: (k, v) => props.set(k, v) } });
  for (const id of ['ai-screen-preview-wrap', 'ai-calc-card', 'ai-input-status', 'ai-input-app-chip', 'quick-explain', 'ai-chip-remove', 'ai-status-text', 'ai-chip-label', 'ai-quick-input']) make(id);
  const body = make('ai-input-response', { hidden: false, scrollHeight: 100 });
  make('ai-input-response-wrap', { children: [body, { hidden: false, offsetHeight: 34 }] });
  make('ai-quick-provider', { value: 'auto', options: ['auto', 'gemini', 'claude'].map((value) => ({ value, textContent: value })) });
  const code = read('renderer/modules/michi-rapida.js').replace(/^export /gm, '');
  const api = new Function('document', 'getComputedStyle', 'Event', `${code}\nreturn { quickSheet, hideSheet, quickRow, quickRowHit, quickRowWheel, QUICK_BASE, QUICK_MAX };`)(
    { getElementById: (id) => els.get(id) || null }, () => ({ marginTop: '0', marginBottom: '0', paddingTop: '10px', paddingBottom: '10px', display: 'block' }), class {});
  return { ...api, view, props, body, $: (id) => els.get(id) };
}

test('sin nada que enseñar la tarjeta mide lo de siempre; con la respuesta crece, con tope', () => {
  const p = page();
  assert.equal(p.quickSheet(150), 150);
  assert.equal(p.view.dataset.michiHoja, undefined);
  p.$('ai-input-response-wrap').hidden = false;
  const tall = p.quickSheet(150);
  assert.equal(tall, 130 + 6 + 20 + 100 + 34 + 18);
  assert.ok(p.view.open, 'la hoja va encima del dibujo');
  assert.ok(parseFloat(p.props.get('--hoja-h')) < 20, 'al empezar a crecer se recorta con la tarjeta');
  p.quickSheet(tall);
  assert.equal(parseFloat(p.props.get('--hoja-h')), tall - 130 - 18 + 6);
  p.body.scrollHeight = 4000;
  assert.equal(p.quickSheet(tall), p.QUICK_MAX);
  p.$('ai-input-response-wrap').hidden = true;
  assert.equal(p.quickSheet(tall), 150);
  assert.ok(!p.view.open && p.view.popover === null, 'al vaciarse no queda nada encima');
});

test('mientras responde, el avance va en el campo; el fallo sí baja a la hoja', () => {
  const p = page();
  p.$('ai-input-status').hidden = false;
  p.$('island').dataset.quickPhase = 'working';
  assert.equal(p.quickSheet(150), 150);
  p.$('ai-status-text').textContent = 'Conectando con Gemini…';
  assert.equal(p.quickRow([]).note, 'Michi está pensando…');
  p.$('ai-status-text').textContent = 'Mirando tu pantalla…';
  assert.equal(p.quickRow([]).note, 'Mirando tu pantalla…');
  p.$('island').dataset.quickPhase = 'error';
  assert.equal(p.quickSheet(150), 130 + 6 + 40 + 18);
});

test('el nombre de la IA es el que elegiste y se cambia en la misma fila', () => {
  const p = page();
  assert.equal(p.quickRow(['Resumir']).model, 'Automático');
  assert.deepEqual(p.quickRow(['Resumir']).row.map((o) => o.label), ['Resumir']);
  assert.ok(p.quickRowHit('modelo'));
  assert.deepEqual(p.quickRow(['Resumir']).row.map((o) => [o.label, o.on]), [['Automático', true], ['Gemini', false], ['Claude', false]]);
  assert.ok(p.quickRowHit('ia:claude'));
  assert.equal(p.$('ai-quick-provider').changed, 1);
  assert.equal(p.quickRow(['Resumir']).model, 'Claude');
  assert.equal(p.quickRowHit('idea:Resumir'), false, 'las ideas las sigue llevando michi-lienzo.js');
});

test('la app que Michi está viendo y «¿Qué es esto?» van en la fila; la rueda corre lo que no cabe', () => {
  const p = page();
  p.$('ai-input-app-chip').hidden = p.$('quick-explain').hidden = false;
  p.$('ai-chip-label').textContent = 'Viendo Word';
  assert.deepEqual(p.quickRow(['Resumir'], 60).row.map((o) => o.label), ['Viendo Word', '¿Qué es esto?', 'Resumir']);
  p.quickRowHit('app');
  assert.equal(p.$('ai-chip-remove').clicks, 1);
  assert.equal(p.quickRowWheel({ clientY: 22 + 300, deltaY: 100 }, 22), false, 'fuera de la fila, la rueda es de la respuesta');
  assert.ok(p.quickRowWheel({ clientY: 22 + 112, deltaY: 100 }, 22));
  for (let i = 0; i < 40; i++) p.quickRow(['Resumir'], 60);
  assert.ok(Math.abs(p.quickRow(['Resumir'], 60).rowX - 60) < 0.1, 'no se pasa del final');
});
