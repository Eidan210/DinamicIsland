'use strict';

// La IA sigue respondiendo con la isla cerrada: qué se enseña mientras tanto,
// cuándo avisa y cuándo no (renderer/modules/ia-fondo.js).

const { describe, it, mock } = require('node:test');
const assert = require('node:assert/strict');
const { read, pageModule, drawn } = require('./isla-ayuda');

function page({ quick } = {}) {
  mock.timers.reset();
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  const state = { answer: null, isExpanded: true, aiQuickOpen: false, alertKey: '' };
  const notices = []; const removed = []; const calls = []; const hear = {}; let failure = null; let tab = 'ai';
  const window = { notch: { chat: {
    onUpdate: (fn) => { hear.update = fn; }, onClear: (fn) => { hear.clear = fn; },
    cancel: () => calls.push('cancel'), open: () => calls.push('open'), send: async (text) => { calls.push(`send ${text}`); return { ok: true }; },
  } } };
  const mod = pageModule('renderer/modules/ia-fondo.js', {
    state, window, document: { getElementById: () => null },
    endAlert: () => calls.push('endAlert'), onShapeChange: (fn) => { hear.shape = fn; }, updateShape() {},
  }, ['initBackgroundAnswers', 'setQuickAnswers', 'pressAnswer', 'answerData', 'plainAnswer', 'quickRequestFailed']);
  mod.initBackgroundAnswers({ tab: () => tab, onTabChange() {}, failure: () => failure, retry: () => calls.push('retryChat'),
    notify: (n) => { notices.push(n); state.alertKey = n.key; }, unnotify: (key) => removed.push(key), onBell: (fn) => { hear.bell = fn; } });
  if (quick) mod.setQuickAnswers(quick);
  let n = 0;
  return {
    ...mod, state, notices, removed, calls, hear,
    fail: (f) => { failure = f; }, tab: (t) => { tab = t; },
    ask: (text, extra) => { n += 1; hear.update({ message: { id: `p${n}`, role: 'user', text, ...extra }, busy: true }); return `p${n}`; },
    say: (group, text, { busy = true, status = busy ? 'streaming' : 'done', id = `r-${group}`, ...extra } = {}) => hear.update({ message: { id, group, role: 'assistant', provider: 'local', text, status, ...extra }, busy }),
    close: () => { state.isExpanded = false; state.aiQuickOpen = false; hear.shape(); },
    open: () => { state.isExpanded = true; hear.shape(); },
    wait: (ms) => mock.timers.tick(ms),
  };
}

describe('La IA responde con la isla cerrada', () => {
  it('si la estás viendo, no avisa ni deja nada', () => {
    const p = page(); const g = p.ask('hola');
    p.say(g, 'Todo'); p.say(g, 'Todo bien', { busy: false }); p.wait(5000);
    assert.equal(p.notices.length, 0);
    assert.equal(p.state.answer, null);
  });

  it('cerrada: piensa, escribe, avisa con el comienzo y se queda hasta que la abres', () => {
    const p = page(); const g = p.ask('por qué el cielo es azul');
    p.close();
    assert.equal(p.answerData().phase, 'thinking');
    p.say(g, 'El **cielo**');
    assert.equal(p.answerData().phase, 'writing');
    p.wait(3000); p.say(g, 'El **cielo** es azul.', { busy: false }); p.wait(0);
    assert.equal(p.notices.length, 1);
    assert.deepEqual([p.notices[0].title, p.notices[0].text, p.notices[0].alert], ['Local respondió', 'El cielo es azul.', true]);
    assert.equal(p.answerData().phase, 'ready');
    p.wait(60_000); assert.equal(p.answerData().phase, 'ready');
    p.pressAnswer('open'); assert.deepEqual(p.calls, ['open']);
    p.open();
    assert.equal(p.state.answer, null);
    assert.deepEqual(p.removed, [p.notices[0].key], 'también se quita de la campana');
  });

  it('una respuesta muy corta, justo al cerrar, avisa una vez y sin parpadeo', () => {
    const p = page(); const g = p.ask('hola'); p.close();
    p.wait(50); p.say(g, 'Sí.', { busy: false });
    assert.equal(p.notices.length, 0, 'espera a que la isla llegue a su sitio');
    assert.equal(p.answerData().phase, 'writing', 'mientras tanto no cambia lo que se lee');
    p.wait(900); assert.equal(p.notices.length, 1);
  });

  it('si vuelves a abrirla antes de que avise, ya no avisa', () => {
    const p = page(); const g = p.ask('hola'); p.close();
    p.say(g, 'Sí.', { busy: false }); p.wait(200); p.open(); p.wait(5000);
    assert.equal(p.notices.length, 0);
    assert.equal(p.state.answer, null);
  });

  it('detenerla tú no es una noticia', () => {
    const p = page(); const g = p.ask('hola'); p.close(); p.wait(2000);
    p.pressAnswer('stop'); assert.deepEqual(p.calls, ['cancel']);
    p.say(g, '', { busy: false, status: 'cancelled' }); p.wait(5000);
    assert.equal(p.notices.length, 0);
    assert.equal(p.state.answer, null);
  });

  it('si falla lo dice, y Reintentar la repite y quita el aviso', () => {
    const p = page(); p.fail({ retry: true }); const g = p.ask('hola'); p.close(); p.wait(2000);
    p.say(g, '', { busy: false, status: 'error', error: 'Sin conexión.' }); p.wait(0);
    assert.deepEqual([p.notices[0].title, p.notices[0].text, p.notices[0].tone], ['Local no pudo responder', 'Sin conexión.', 'danger']);
    assert.equal(p.answerData().buttons[0].label, 'Reintentar');
    p.pressAnswer('retry');
    assert.deepEqual(p.calls, ['endAlert', 'retryChat']);
    assert.equal(p.answerData().phase, 'thinking', 'vuelve a pensar en el acto, sin pasar por la isla vacía');
    p.wait(9000); assert.equal(p.state.answer, null, 'si no llegó a salir, no se queda pensando');
  });

  it('usando tu PC no se repite sola ni avisa dos veces', () => {
    const p = page(); p.fail({ retry: true }); const g = p.ask('abre la calculadora'); p.close(); p.wait(2000);
    p.say(g, '', { busy: false, status: 'error', error: 'No se pudo.', computer: true }); p.wait(0);
    assert.equal(p.answerData().buttons[0].label, 'Ver');
    assert.equal(p.notices[0].alert, false);
  });

  it('dos seguidas: cada una con su aviso, y la primera se abre desde la campana', () => {
    const opened = [];
    const p = page({ quick: { request: { prompt: 'uno', text: 'uno', options: {} }, open: (run) => opened.push(run.prompt), showing: () => false } });
    p.state.isExpanded = false;
    const a = p.ask('uno', { quick: true }); p.wait(1000); p.say(a, 'Primera', { busy: false }); p.wait(1000);
    p.setQuickAnswers({ request: { prompt: 'dos', text: 'dos', options: {} } });
    const b = p.ask('dos', { quick: true });
    assert.equal(p.answerData().phase, 'thinking');
    p.wait(1000); p.say(b, 'Segunda', { busy: false }); p.wait(1000);
    assert.deepEqual(p.notices.map((n) => n.text), ['Primera', 'Segunda']);
    assert.notEqual(p.notices[0].key, p.notices[1].key);
    p.hear.bell(p.notices[0].key); p.hear.bell(p.notices[1].key);
    assert.deepEqual(opened, ['uno', 'dos']);
  });

  it('varias IA a la vez: un solo aviso, cuando acaban todas', () => {
    const p = page(); const g = p.ask('hola'); p.close(); p.wait(2000);
    p.say(g, 'Hola', { id: 'x', status: 'done' }); p.wait(2000); assert.equal(p.notices.length, 0);
    p.say(g, 'Buenas', { id: 'y', provider: 'gemini', busy: false }); p.wait(0);
    assert.equal(p.notices.length, 1);
    assert.equal(p.notices[0].title, 'Local y Gemini respondieron');
  });

  it('se lee sin las marcas de formato', () => {
    const { plainAnswer } = page();
    assert.equal(plainAnswer('## Título\n- **uno** y `dos`\n1. [tres](https://x.y)\n```js\nx * 2\n```'), 'Título uno y dos tres x * 2');
  });
});

describe('Lo que se ve en la isla cerrada', () => {
  const bg = (o) => ({ bg: { phase: 'thinking', model: 'Local', prompt: '¿Por qué el cielo es azul?', text: '', title: '', secs: 4, buttons: [], ...o } });

  it('cada momento dice lo suyo', () => {
    assert.ok(drawn('pensando', bg()).words.join(' ').includes('Pensando…'));
    assert.ok(drawn('pensando', bg({ phase: 'writing' })).words.join(' ').includes('Escribiendo…'));
    assert.ok(drawn('pensando', bg({ phase: 'ready' })).words.join(' ').includes('Respuesta lista'));
    assert.ok(!/undefined|NaN/.test(drawn('pensando', bg({ phase: 'telling' })).words.join(' ')));
  });

  it('se puede detener desde la isla y el aviso trae su botón', () => {
    assert.ok(drawn('pensandoAbierta', bg()).hits.some((hit) => hit.id === 'stop'));
    const ready = drawn('respuesta', bg({ phase: 'ready', title: 'Local respondió', text: 'Porque el aire reparte más el azul.', buttons: [{ id: 'open', label: 'Ver', main: true }] }));
    assert.ok(ready.words.includes('Local respondió') && ready.words.includes('Ver'));
    assert.ok(ready.hits.some((hit) => hit.id === 'open'));
  });

  it('nunca quita el sitio a la música o al Focus', () => {
    const island = read('renderer/modules/island.js');
    assert.match(island, /splice\(Math\.min\(1, activities\.length\), 0, 'chat'\)/);
  });

  it('tocar su aviso abre la respuesta sin la lista de avisos encima', () => {
    assert.match(read('renderer/modules/notices.js'), /openOnExpand = [^\n]*startsWith\('chat:'\)/);
  });

  it('cerrar la IA rápida ya no corta la respuesta; Detener sí', () => {
    const quick = read('renderer/modules/ai-quick.js');
    assert.match(quick, /detachRun\(\)/);
    assert.match(quick, /chat\.cancel\(\)/);
  });
});
