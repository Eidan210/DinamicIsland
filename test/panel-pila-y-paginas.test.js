'use strict';

// La pila del Inicio, las páginas que ocultas u ordenas y el fondo del panel (puntos 5, 6 y 7).
const test = require('node:test');
const assert = require('node:assert/strict');
const { read } = require('./isla-ayuda');

/** Un trozo de un módulo de la página, con lo que necesita en `given`. */
function cut(file, names, given = {}) {
  const source = read(file).replace(/^import .*$/gm, '').replace(/^export /gm, '');
  return new Function(...Object.keys(given), `${source}\nreturn { ${names.join(', ')} };`)(...Object.values(given));
}

const pila = cut('renderer/modules/michi-pila.js', ['worldRows', 'daysLeft', 'pileKeys', 'skyTone', 'pileWheel'], {
  state: { settings: {} }, isMotionReduced: () => false, getLinks: () => [{}], onLinksChange() {}, askRepaint() {}, drawSymbol() {}, hourCells: () => [], localStorage: { getItem: () => null, setItem() {} },
});

test('otras ciudades: hora, diferencia y si allí ya es mañana', () => {
  const now = new Date(2026, 11, 26, 19, 30);
  const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [mine] = pila.worldRows([here], now);
  assert.equal(mine.time, '19:30');
  assert.equal(mine.note, 'Tu hora');
  const [tokyo] = pila.worldRows(['Asia/Tokyo'], now);
  const minutes = -now.getTimezoneOffset();
  assert.equal(tokyo.diff, 540 - minutes);
  assert.equal(tokyo.city, 'Tokio');
  assert.deepEqual(pila.worldRows(['No/Existe'], now), [], 'una zona mal escrita no se enseña');
  assert.match(pila.worldRows(['Asia/Tokyo'], now, true)[0].time, /^\d{1,2}:30$/);
});

test('la cuenta atrás cuenta días del calendario, no de 24 horas', () => {
  assert.equal(pila.daysLeft('2026-12-27', new Date(2026, 11, 26, 23, 59)), 1);
  assert.equal(pila.daysLeft('2026-12-26', new Date(2026, 11, 26, 0, 1)), 0);
  assert.equal(pila.daysLeft('2026-12-20', new Date(2026, 11, 26)), -6);
  assert.equal(pila.daysLeft(''), null);
});

test('en la pila solo salen las tarjetas que tienen algo que decir', () => {
  assert.deepEqual(pila.pileKeys({}), ['reloj']);
  const all = { settings: { weather: true, worldClockCities: ['Asia/Tokyo', 'Europe/Madrid'], countdownDate: '2027-01-01' }, weather: { temp: 20 }, links: [{}], hasWater: true };
  assert.deepEqual(pila.pileKeys(all), ['reloj', 'clima', 'mundo', 'cuenta', 'agua', 'enlaces']);
  assert.ok(!pila.pileKeys({ ...all, weather: { temp: '--' } }).includes('clima'), 'sin datos del clima no hay tarjeta');
  assert.ok(!pila.pileKeys({ ...all, settings: { ...all.settings, weather: false } }).includes('clima'));
  assert.equal(pila.skyTone({ code: 61, temp: 24 }), 'lluvia');
  assert.equal(pila.skyTone({ code: 0, temp: 24, night: true }), 'noche');
});

test('la barra y «Más» siguen tu orden y no enseñan las páginas ocultas', () => {
  const source = read('renderer/modules/michi-panel.js');
  const from = source.indexOf('export const PANEL_OF'), part = (a, b) => source.slice(source.indexOf(a), source.indexOf(b, source.indexOf(a)));
  assert.ok(from > 0);
  const code = `${part('export const PANEL_OF', '// La IA falló').replace('export ', '')}${part('const PAGE_LABEL', "const MODELS = ")}${part('/** Las opciones de «Más»', '\n}\n')}\n}\nreturn { readPages, moreItems };`;
  let shown = ['home', 'music', 'focus', 'ai', 'gaming', 'note', 'clipboard', 'agenda'], tabs = null;
  const { readPages, moreItems } = new Function('getVisibleTabs', 'M', code)(() => shown, { H: { setTabs: (list) => { tabs = list.map((p) => p.label); }, tabIndex: () => 0 } });
  readPages();
  assert.deepEqual(tabs, ['Inicio', 'Música', 'Focus', 'IA'], 'de fábrica, la barra del borrador');
  assert.deepEqual(moreItems().map(([key]) => key), ['gaming', 'note', 'clipboard', 'tray', 'agenda', 'airpods', 'sessions', 'full']);
  shown = ['home', 'agenda', 'focus', 'clipboard', 'gaming'];
  readPages();
  assert.deepEqual(tabs, ['Inicio', 'Agenda', 'Focus', 'Portapapeles']);
  assert.deepEqual(moreItems().map(([key]) => key), ['gaming', 'tray', 'airpods', 'full'], 'sin IA tampoco hay sesiones; la Bandeja no se pierde');
});

test('con cualquier color de fondo las letras blancas se leen', () => {
  const { panelColors } = cut('renderer/modules/michi-fondo.js', ['panelColors'], { state: {}, backgroundPhoto() {}, islandBackgroundVars() {}, askRepaint() {} });
  const lum = (css) => { const [r, g, b] = css.match(/\d+/g).map((v) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  for (const hex of ['#ffffff', '#ffd400', '#00ff88', '#1b2a4a', '#000000']) {
    const { base, card } = panelColors(hex);
    for (const c of [base, card]) assert.ok(1.05 / (lum(c) + 0.05) >= 4.5, `${hex} → ${c}`);
  }
  assert.equal(panelColors('#1b2a4a').base, 'rgb(27,42,74)', 'un color que ya se lee no se toca');
});

test('los avisos tienen su campana y su lista, y los botones hacen lo de siempre', () => {
  const lists = read('renderer/modules/michi-listas.js'), notices = read('renderer/modules/notices.js');
  for (const action of ['dismissNotice', 'clearNotices', 'seeNotices']) assert.match(lists, new RegExp(`\\b${action}\\(`), action);
  assert.match(notices, /label: 'Ya tomé', run: \(\) => window\.notch\?\.water\?\.drink/);
  assert.match(notices, /label: 'Responder', run: inPage\('\.notice-reply-btn'\)/);
  assert.match(read('renderer/modules/michi-panel.js'), /return hasNotices\(\) \? \['avisos', \.\.\.tools\] : tools;/);
});

test('con la lista de avisos desplazada, cada botón sigue debajo del puntero', () => {
  const groups = [1, 2, 3, 4, 5].map((i) => ({ key: `g${i}`, title: `Aviso ${i}`, text: 'algo', time: 0, count: 1, unread: false, actions: [{ label: 'Ya', run: () => pressed.push(i) }], open: () => pressed.push(`abrir ${i}`) }));
  const pressed = [];
  const lists = cut('renderer/modules/michi-listas.js', ['openList', 'feedList', 'listHits', 'listWheel'], {
    window: { MichiIsla: { H: { wrap: (_, text) => [text], fit: (_, text) => text, FONT: 'x' }, C: {} } }, state: {}, isMotionReduced: () => true, askRepaint() {},
    describeOutput() {}, chooseOutput() {}, onAudioChange() {}, noticeGroups: () => groups, onNoticesChange() {}, seeNotices() {}, clearNotices() {}, dismissNotice: (key) => pressed.push(`quitar ${key}`), setDrawnList() {}, timeAgo() {},
  });
  const ctx = { save() {}, restore() {}, measureText: (text) => ({ width: text.length * 6 }) }, box = { x: 0, y: 0, w: 640, h: 300 };
  lists.openList('avisos'); lists.feedList(0.1); lists.listHits(ctx, box);
  for (const dy of [0, 90, 300]) {
    lists.listWheel(dy); lists.feedList(0.1);
    const hits = lists.listHits(ctx, box), at = (x, y) => hits.find((h) => x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h);
    for (const button of hits.filter((h) => /:Ya$/.test(h.key || '') && h.y > 104 && h.y + h.h < 280)) assert.equal(at(button.x + button.w / 2, button.y + button.h / 2).key, button.key);
  }
});
