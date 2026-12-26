// IA rápida: el campo toma el teclado al abrir, no lo pierde cuando la tarjeta cambia (cálculo, respuesta)
// y ninguna tecla se pierde mientras tanto.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const load = () => import('../renderer/modules/quick-focus.js');

/** Un documento mínimo: un campo que puede estar oculto (entonces no recibe el foco). */
function scene() {
  const listeners = {};
  const el = {
    value: '', selectionStart: 0, selectionEnd: 0, readOnly: false, hidden: true, inputs: 0, on: {},
    addEventListener(type, fn) { this.on[type] = fn; },
    dispatchEvent() { this.inputs++; },
    focus() { if (!this.hidden) doc.activeElement = this; },
    setRangeText(text, from, to) {
      this.value = this.value.slice(0, from) + text + this.value.slice(to);
      this.selectionStart = this.selectionEnd = from + text.length;
    },
  };
  const body = {};
  const doc = {
    body, activeElement: body, hasFocus: () => true,
    defaultView: { getComputedStyle: (node) => ({ visibility: node.hidden ? 'hidden' : 'visible' }) },
    addEventListener(type, fn) { listeners[type] = fn; },
  };
  let time = 0;
  let queue = [];
  const run = (ms = 0) => { time += ms; const now = queue; queue = []; now.forEach((fn) => fn()); };
  const press = (key, extra = {}) => {
    const event = { key, stopped: false, preventDefault() { this.stopped = true; }, stopPropagation() {}, ...extra };
    listeners.keydown(event);
    return event;
  };
  return { el, doc, body, run, press, listeners, options: { doc, now: () => time, schedule: (fn) => queue.push(fn) } };
}

test('al abrir insiste hasta que el campo puede recibir el teclado', async () => {
  const { createFocusKeeper } = await load();
  const s = scene();
  let ready = 0;
  createFocusKeeper(s.el, { wanted: () => true, ...s.options }).hold({ takeover: true, onReady: () => ready++ });
  s.run(16);
  assert.equal(s.doc.activeElement, s.body, 'oculto todavía no puede');
  s.el.hidden = false;
  s.run(16);
  assert.equal(s.doc.activeElement, s.el);
  s.run(16);
  assert.equal(ready, 1, 'avisa una sola vez');
});

test('si pierde el foco solo (la tarjeta cambia), lo recupera; si tocaste otra cosa, no', async () => {
  const { createFocusKeeper } = await load();
  const s = scene();
  s.el.hidden = false;
  createFocusKeeper(s.el, { wanted: () => true, ...s.options });
  s.run(1000);
  s.doc.activeElement = s.body;
  s.el.on.blur({ relatedTarget: null });
  s.run(16);
  assert.equal(s.doc.activeElement, s.el);

  s.listeners.pointerdown();
  s.doc.activeElement = s.body;
  s.el.on.blur({ relatedTarget: null });
  s.run(16);
  assert.equal(s.doc.activeElement, s.body, 'fue un clic tuyo');
});

test('las teclas que llegan con el campo oculto se escriben, y Esc cierra', async () => {
  const { createFocusKeeper } = await load();
  const s = scene();
  let closed = 0;
  createFocusKeeper(s.el, { wanted: () => true, onEscape: () => closed++, ...s.options });
  for (const key of ['2', '+', '3', 'Backspace', '5']) assert.equal(s.press(key).stopped, true);
  assert.equal(s.el.value, '2+5');
  s.press('v', { ctrlKey: true });
  s.press('Enter');
  assert.equal(s.el.value, '2+5', 'los atajos y Enter no se tocan');
  s.press('Escape');
  assert.equal(closed, 1);
});

test('con el foco en el campo no estorba, y con la IA rápida cerrada tampoco', async () => {
  const { createFocusKeeper } = await load();
  const s = scene();
  let open = true;
  s.el.hidden = false;
  createFocusKeeper(s.el, { wanted: () => open, onEscape: () => assert.fail('ya la cierra el campo'), ...s.options });
  s.doc.activeElement = s.el;
  assert.equal(s.press('a').stopped, false);
  assert.equal(s.press('Escape').stopped, false);
  open = false;
  s.doc.activeElement = s.body;
  assert.equal(s.press('a').stopped, false);
  assert.equal(s.el.value, '');
});

test('la isla dibujada deja el campo listo desde el primer cuadro', () => {
  const lienzo = fs.readFileSync(path.join(__dirname, '../renderer/modules/michi-lienzo.js'), 'utf8');
  assert.match(lienzo, /syncOverlays\(proto, island\.getBoundingClientRect\(\), true\)/);
  const css = fs.readFileSync(path.join(__dirname, '../renderer/michi-luces.css'), 'utf8');
  assert.match(css, /#ai-quick-input \{ visibility: visible; \}/);
});
