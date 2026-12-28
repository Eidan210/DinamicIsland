'use strict';
// «Leer pantalla» (borrador del 21 de diciembre) unido a «Copiar texto» con «Una luz»:
// la captura de verdad viaja a la isla, la tarjeta ofrece lo que sigue (agendar, copiar, abrir)
// y agendar siempre pide confirmar antes de guardar.

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const acciones = require('../main/ocr-acciones');
const core = require('../main/ocr-select-core');

// lunes 28 de diciembre de 2026, 10:00 a. m.
const NOW = new Date(2026, 11, 28, 10, 0, 0).getTime();
const detect = (text) => acciones.detect(text, { now: NOW });

describe('lo que Michi reconoce en el texto', () => {
  test('el cartel del borrador: fecha con hora, teléfono y enlace', () => {
    const out = detect('Taller de\ncerámica\nSábado 16 de enero · 10:00 a. m. 12 cupos · $ 85.000 por persona\nReservas: 555 0142\ntallerbarro.co');
    assert.deepEqual(out.map((a) => a.kind), ['date', 'phone', 'link']);
    const [d, p, l] = out;
    assert.equal(d.date, '2027-01-16');
    assert.equal(d.time, '10:00');
    assert.equal(d.title, 'Taller de cerámica');
    assert.equal(d.label, 'Agendar sáb 16, 10:00');
    assert.equal(d.past, false);
    assert.equal(d.unsure, false);
    assert.equal(p.value, '555 0142');
    assert.equal(p.label, 'Copiar 555 0142');
    assert.equal(l.url, 'https://tallerbarro.co/');
    assert.equal(l.label, 'Abrir enlace');
  });

  test('sin fecha no ofrece agendar, y los precios no son teléfonos', () => {
    const out = detect('Hay 12 cupos y cada uno vale $ 85.000. El total es 1.250.000 pesos.');
    assert.equal(out.length, 0);
  });

  test('varias fechas: cada una con su hora y su título (como mucho tres)', () => {
    const out = detect('Reunión 03/04/2027 a las 9:30\nEntrega 15/01/2027\nCierre 20 de enero 18:00\nFiesta 30 de enero');
    const dates = out.filter((a) => a.kind === 'date');
    assert.equal(dates.length, 3);
    assert.deepEqual(dates.map((d) => [d.date, d.time, d.title]), [
      ['2027-04-03', '09:30', 'Reunión'],
      ['2027-01-15', null, 'Entrega'],
      ['2027-01-20', '18:00', 'Cierre'],
    ]);
  });

  test('una fecha que se puede leer de dos formas lo avisa', () => {
    const [d] = detect('Reunión 03/04/2027 a las 9:30');
    assert.equal(d.unsure, true);
    assert.match(d.note, /3 de abril o el 4 de marzo/);
    // si el segundo número pasa de 12, no hay duda: es día/mes al revés
    const [e] = detect('Pago 04/25/2027');
    assert.equal(e.date, '2027-04-25');
    assert.equal(e.unsure, false);
  });

  test('el día de la semana que no cuadra con la fecha lo avisa', () => {
    const [d] = detect('El viernes 16 de enero de 2027 abrimos');
    assert.equal(d.date, '2027-01-16');
    assert.equal(d.unsure, true);
    assert.match(d.note, /es sábado, no viernes/);
  });

  test('una fecha que ya pasó lo dice (y sin año, se toma la que viene)', () => {
    const [d] = detect('Factura vencida el 2 de marzo de 2025');
    assert.equal(d.past, true);
    assert.equal(d.title, 'Factura vencida');
    const [e] = detect('Cumpleaños de Ana el 5 de enero');
    assert.equal(e.date, '2027-01-05');
    assert.equal(e.past, false);
    const [h] = detect('Hoy a las 9 de la mañana');
    assert.equal(h.date, '2026-12-28');
    assert.equal(h.time, '09:00');
    assert.equal(h.past, true);
  });

  test('palabras: mañana, el viernes, «de la noche» (no es el día de mañana)', () => {
    const out = detect('Recordatorio: mañana a las 7 de la noche cumpleaños de Ana');
    assert.equal(out.length, 1);
    assert.deepEqual([out[0].date, out[0].time, out[0].title], ['2026-12-29', '19:00', 'Recordatorio cumpleaños de Ana']);
    const [v] = detect('La demo es el viernes a las 4 p. m. en la sala 2.');
    assert.deepEqual([v.date, v.time, v.title, v.label], ['2027-01-01', '16:00', 'La demo es en la sala 2', 'Agendar vie 1, 16:00']);
  });

  test('en inglés también', () => {
    const out = detect('Meeting on January 20, 2027 at 3pm. Join at https://meet.example.co/abc?x=1 or call +1 (415) 555-0199');
    assert.deepEqual(out.map((a) => a.kind), ['date', 'link', 'phone']);
    assert.equal(out[0].date, '2027-01-20');
    assert.equal(out[0].time, '15:00');
    assert.equal(out[1].url, 'https://meet.example.co/abc?x=1');
    assert.equal(out[2].value, '+1 (415) 555-0199');
  });

  test('correos: se copian solos, y su dominio no cuenta como enlace', () => {
    const out = detect('Si algo cambia, escríbanme a eidan.dev@example.com o llamen al 300 555 1234.');
    assert.deepEqual(out.map((a) => [a.kind, a.value || a.url]), [['email', 'eidan.dev@example.com'], ['phone', '300 555 1234']]);
    assert.equal(out[0].label, 'Copiar correo');
  });

  test('los archivos no son enlaces, y solo se abren direcciones http o https', () => {
    assert.equal(detect('Ver informe.pdf y foto.png').length, 0);
    const out = detect('Más en www.campuslands.com/curso y ftp://algo.com');
    assert.deepEqual(out.map((a) => a.url), ['https://www.campuslands.com/curso', 'https://algo.com/']);
    for (const a of out) assert.match(a.url, /^https?:\/\//);
  });

  test('la hora de 12 horas cuando la usas', () => {
    const [d] = acciones.detect('Sábado 16 de enero · 4:30 p. m.', { now: NOW, hour12: true });
    assert.equal(d.label, 'Agendar sáb 16, 4:30 p. m.');
  });
});

describe('la captura que viaja a la isla', () => {
  const prepared = core.prepare([
    { text: 'Taller de cerámica', x0: 100, y0: 100, x1: 300, y1: 130, words: [{ text: 'Taller', x0: 100, x1: 160 }, { text: 'de', x0: 165, x1: 185 }, { text: 'cerámica', x0: 190, x1: 300 }] },
    { text: 'Reservas: 555 0142', x0: 100, y0: 200, x1: 260, y1: 220 },
    { text: 'Otra cosa', x0: 800, y0: 600, x1: 900, y1: 620 },
  ], 1);

  test('recorta lo elegido con margen y deja cada renglón con su caja de 0 a 1', () => {
    const ids = prepared.words.filter((w) => w.line < 2).map((w) => w.id);
    const cap = core.captureFor(prepared, ids, null, { width: 1920, height: 1080 });
    assert.deepEqual(cap.rect, { x: 86, y: 86, width: 228, height: 148 });
    assert.equal(cap.lines.length, 2);
    assert.equal(cap.lines[0].t, 'Taller de cerámica');
    assert.ok(cap.lines.every((l) => l.x >= 0 && l.y >= 0 && l.x + l.w <= 1 && l.y + l.h <= 1));
  });

  test('una zona sin texto viaja entera (para explicar la imagen)', () => {
    const cap = core.captureFor(prepared, [], { x0: 500, y0: 300, x1: 700, y1: 500 }, { width: 1920, height: 1080 });
    assert.deepEqual(cap.rect, { x: 500, y: 300, width: 200, height: 200 });
    assert.equal(cap.lines.length, 0);
  });

  test('no se sale de la pantalla y no recorta nada muy chico', () => {
    const edge = core.prepare([{ text: 'Hola', x0: 2, y0: 2, x1: 40, y1: 20 }], 1);
    const cap = core.captureFor(edge, [0], null, { width: 1920, height: 1080 });
    assert.equal(cap.rect.x, 0);
    assert.equal(cap.rect.y, 0);
    assert.equal(core.captureFor(prepared, [], { x0: 0, y0: 0, x1: 4, y1: 4 }, { width: 1920, height: 1080 }), null);
  });

  test('la pantalla de selección manda la captura con lo elegido y la zona sin texto', () => {
    const sel = read('main/ocr-select.js');
    assert.match(sel, /const capture = reason === 'done' \? selectedCapture\(\) : null;/);
    assert.match(sel, /me\.hooks\.onDone\?\.\(text, action, capture\)/);
    assert.match(sel, /\['copy', 'translate', 'ask', 'explain'\]\.includes\(action\)/);
    assert.match(sel, /toJPEG\(84\)/);
    const pre = read('main/ocr-select-preload.js');
    assert.match(pre, /done: \(action, zone\) =>/);
  });

  test('Una luz se mantiene: una zona sin texto viaja como una gota, y Enter sin nada elegido copia todo', () => {
    const js = read('renderer/ocr-select.js');
    assert.match(js, /if \(z && z\.x1 - z\.x0 >= ZONE_MIN\.w && z\.y1 - z\.y0 >= ZONE_MIN\.h\) finish\('explain', z\);/);
    assert.match(js, /else flashLabel\('No hay texto en esa zona'\);/);
    assert.match(js, /if \(!selected\.size && data && !otherTotal\) setSelection\(order\);/);
    // Esc, Ctrl+C, Ctrl+A y la Zona siguen igual
    assert.match(js, /e\.key === 'Escape'/);
    assert.match(js, /e\.key\.toLowerCase\(\) === 'c'\) \{\s*e\.preventDefault\(\); finish\('copy'\);/);
    assert.match(js, /e\.key\.toLowerCase\(\) === 'a'\) \{\s*e\.preventDefault\(\); if \(data\) setSelection\(order\);/);
    assert.match(js, /\$\('b-zone'\)\.addEventListener\('click'/);
  });
});

describe('main: la tarjeta recibe la captura y lo que sigue', () => {
  const load = (run) => {
    const sent = [];
    const opened = [];
    const quick = [];
    const Module = require('node:module');
    const original = Module._load;
    Module._load = function patched(request, parent, isMain) {
      if (request === 'electron') return { clipboard: { writeText() {} }, shell: { openExternal: async (u) => { opened.push(u); } } };
      if (request === './bridge') return { sendToRenderer: (ch, p) => sent.push([ch, p]) };
      if (request === './helper') return { sendToHelper() {}, onHelperMessage() {}, onHelperStatus() {}, getHelperStatus: () => 'ok' };
      if (request === './notices') return { addNotice() {}, clearNotice() {} };
      if (request === './ai-quick') return { openAiQuick: (o) => quick.push(o) };
      if (request === './ocr-select') return { isOpen: () => false };
      if (request === './ocr-paddle/client') return { isAvailable: () => false };
      if (request === './state') return { state: { settings: { hour12: false } } };
      return original.apply(this, arguments);
    };
    const file = require.resolve('../main/ocr.js');
    delete require.cache[file];
    try { return run({ ocr: require('../main/ocr.js'), sent, opened, quick }); } finally { Module._load = original; delete require.cache[file]; }
  };

  test('el resultado lleva la captura revisada y los botones; solo se abren enlaces de lo que leyó', () => load(({ ocr, opened, quick }) => {
    const src = `data:image/jpeg;base64,${Buffer.from('x').toString('base64')}`;
    ocr.handleOcrMessage({ event: 'result', text: 'Taller\nSábado 16 de enero · 10:00 a. m.\ntallerbarro.co', then: 'copy', capture: { src, width: 300, height: 120, lines: [{ t: 'Taller', x: 0.1, y: 2, w: 0.5, h: -1 }] } });
    const payload = quick.at(-1).ocr;
    assert.equal(payload.capture.src, src);
    assert.deepEqual(payload.capture.lines[0], { t: 'Taller', x: 0.1, y: 1, w: 0.5, h: 0 });
    assert.deepEqual(payload.actions.map((a) => a.kind), ['date', 'link']);
    assert.equal(ocr.openOcrLink(0).ok, true);
    assert.deepEqual(opened, ['https://tallerbarro.co/']);
    assert.equal(ocr.openOcrLink(1).ok, false);
    assert.equal(ocr.openOcrLink('https://otra.com').ok, false);
  }));

  test('una captura que no es una imagen no llega a la isla', () => load(({ ocr, quick }) => {
    ocr.handleOcrMessage({ event: 'result', text: 'Hola', capture: { src: 'javascript:alert(1)', width: 1, height: 1 } });
    assert.equal(quick.at(-1).ocr.capture, null);
    ocr.handleOcrMessage({ event: 'result', text: 'Hola', capture: { src: 'data:text/html;base64,PGI+', width: 1, height: 1 } });
    assert.equal(quick.at(-1).ocr.capture, null);
  }));

  test('una zona sin texto: la tarjeta sin texto, con «explicar» como paso que sigue', () => load(({ ocr, quick }) => {
    ocr.handleOcrMessage({ event: 'result', text: '', then: 'explain', capture: null });
    const p = quick.at(-1).ocr;
    assert.equal(p.empty, true);
    assert.equal(p.then, 'explain');
    assert.deepEqual(p.actions, []);
  }));
});

describe('la tarjeta de la isla (como el borrador)', () => {
  const html = read('renderer/index.html');
  const card = read('renderer/modules/ocr-tarjeta.js');
  const css = read('renderer/ocr-tarjeta.css');

  test('tiene la captura de verdad, el check, ver completo y cerrar con su aro', () => {
    const pane = html.slice(html.indexOf('id="ai-ocr-pane"'), html.indexOf('id="ai-input-status"'));
    for (const id of ['ai-ocr-shot', 'ai-ocr-size', 'ai-ocr-close', 'ai-ocr-chips', 'ai-ocr-agenda', 'ai-ocr-big-img', 'ai-ocr-boxes', 'ai-ocr-lines', 'ai-ocr-ans', 'ai-ocr-sugg', 'ai-ocr-ask-input', 'ai-ocr-copy', 'ai-ocr-warning']) {
      assert.ok(pane.includes(`id="${id}"`), id);
    }
    assert.match(pane, /class="ocr-ok"/);
    assert.match(pane, /class="ocr-ring"/);
  });

  test('las tres vistas con el ancho del borrador', () => {
    assert.match(css, /\[data-ocr-view\] \{\s*width: 474px !important;/);
    assert.match(css, /\[data-ocr-view="full"\] \{ width: 592px !important; \}/);
    assert.match(css, /\[data-ocr-view="none"\] \{ width: 420px !important; \}/);
    assert.match(css, /height: var\(--ocr-h, 132px\) !important;/);
  });

  test('se va sola a los 8 s, se espera con el ratón encima y no se va con «reducir movimiento»', () => {
    assert.match(card, /const AUTO_CLOSE_MS = 8000;/);
    assert.match(card, /if \(reduce\(\) \|\| view === 'full'\)/);
    assert.match(card, /island\?\.addEventListener\?\.\('pointerenter', \(\) => \{ paused = true; syncTimer\(\); \}\);/);
    assert.match(css, /\[data-auto-paused\] \.ocr-ring circle \{ animation-play-state: paused; \}/);
  });

  test('agendar usa la Agenda de Michi y solo guarda al confirmar título, día y hora', () => {
    assert.match(card, /function openAgenda\(a\)/);
    assert.match(card, /type="date"/);
    assert.match(card, /type="time"/);
    assert.match(card, /Esa fecha ya pasó\. Revísala antes de guardar\./);
    assert.match(card, /window\.notch\?\.tasks\?\.add\?\.\(\{ text: title, date, dueTime:/);
    // nada se guarda al tocar el botón de la fecha: se abre la confirmación
    assert.match(card, /if \(a\.kind === 'date'\) \{ openAgenda\(a\); return; \}/);
  });

  test('los enlaces los abre main (la página solo dice cuál), y la traducción y la respuesta salen en la tarjeta', () => {
    assert.match(card, /window\.notch\?\.ocr\?\.openLink\?\.\(i\)/);
    assert.doesNotMatch(card, /openExternal|window\.open\(/);
    assert.match(card, /window\.notch\?\.aiQuick\?\.translate\?\.\(/);
    assert.match(card, /\[L y el número\]/);
    assert.match(card, /quickTask: 'ask', image: cap\.src/);
    assert.match(read('preload.js'), /openLink: \(index\) => ipcRenderer\.invoke\('ocr:open-link', Number\(index\)\)/);
  });

  test('sin estilos escritos en el HTML (la página no los admite): las cajas se colocan desde el código', () => {
    assert.doesNotMatch(card, /style="/);
    assert.match(card, /box\.style\.left = /);
  });

  test('el traductor de siempre sigue con Tab y el atajo Ctrl+Alt+O no cambia', () => {
    const quick = read('renderer/modules/ai-quick.js');
    assert.match(quick, /if \(currentOcrText\) sendOcrToTranslator\(\);/);
    assert.match(read('renderer/modules/michi-panel.js'), /\['ocr', 'Leer pantalla', prettyKeys\(s\.ocrShortcut \|\| 'Control\+Alt\+O'\)\]/);
  });

  test('la luz pasa al llegar y vuelve solo mientras Michi piensa (la isla queda quieta)', () => {
    const lienzo = read('renderer/modules/michi-lienzo.js');
    assert.match(lienzo, /if \(pane\?\.hasAttribute\('data-busy'\)\) return 1;/);
    assert.match(lienzo, /return since && performance\.now\(\) - since < 1100 \? 1 : 0;/);
  });
});
