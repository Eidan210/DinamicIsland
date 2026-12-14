// =============================================================================
//  test/ideas-tanda-f.test.js — Fondo del panel y widgets Mes y Tiempo por horas
// =============================================================================

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const plain = (value) => JSON.parse(JSON.stringify(value));
const bg = require('../main/island-background-core');

/** Saca una función exportada de un módulo del renderer y la ejecuta aparte. */
function extract(file, name, prelude = '') {
  const source = read(file);
  const start = source.indexOf(`export function ${name}`);
  assert.ok(start >= 0, `${name} en ${file}`);
  let depth = 0;
  let end = source.indexOf(') {', start) + 2;
  for (; end < source.length; end++) {
    if (source[end] === '{') depth++;
    if (source[end] === '}' && --depth === 0) break;
  }
  const context = {};
  vm.runInNewContext(`${prelude}\n${source.slice(start + 7, end + 1)}\nthis.fn = ${name};`, context);
  return context.fn;
}

test('fondo: modos, color y oscurecido siempre válidos', () => {
  assert.equal(bg.cleanMode('image'), 'image');
  assert.equal(bg.cleanMode('url(evil)'), 'default');
  assert.equal(bg.cleanColor(' #AABBCC '), '#aabbcc');
  assert.equal(bg.cleanColor('red; background:url(x)'), bg.DEFAULT_COLOR);
  assert.equal(bg.cleanDim(43), 45);
  assert.equal(bg.cleanDim(200), 80);
  assert.equal(bg.cleanDim('nada'), 45);
  assert.equal(bg.isImageFile('C:\\fotos\\playa.JPG'), true);
  assert.equal(bg.isImageFile('C:\\fotos\\virus.exe'), false);
  assert.deepEqual(bg.fitWidth(4000, 3000), { width: 1400, height: 1050 });
  assert.deepEqual(bg.fitWidth(800, 600), { width: 800, height: 600 });
  assert.equal(bg.fitWidth(0, 10), null);
  const config = require('../main/config');
  const clean = config.validateSettings({ islandBackground: 'otro', islandColor: 'x', islandImageDim: -9 });
  assert.equal(clean.islandBackground, 'default');
  assert.equal(clean.islandColor, bg.DEFAULT_COLOR);
  assert.equal(clean.islandImageDim, 0);
});

test('fondo: la isla copia los ajustes a CSS solo con valores limpios', () => {
  const vars = extract('renderer/modules/island-style.js', 'islandBackgroundVars', "const HEX = /^#[0-9a-f]{6}$/i; const BG_MODES = ['default', 'color', 'image'];");
  assert.deepEqual(plain(vars({ islandBackground: 'color', islandColor: '#FF0000', islandImageDim: 30 })), { mode: 'color', color: '#ff0000', dim: '0.30' });
  assert.deepEqual(plain(vars({ islandBackground: 'x', islandColor: 'url(a)', islandImageDim: 500 })), { mode: 'default', color: '#1b2a4a', dim: '0.80' });
  const style = read('renderer/modules/island-style.js');
  assert.match(style, /data:image\\\/jpeg;base64,\[A-Za-z0-9\+\/=\]\+\$/, 'solo una data: URL JPEG llega a CSS');
  const css = read('renderer/michi-ideas.css');
  assert.match(css, /:root\[data-island-bg="image"\]\[data-island-bg-ready="true"\] #island\[data-shape="expanded"\]/);
  assert.match(css, /:root\[data-island-bg="color"\] #island\[data-shape="expanded"\]/);
  assert.doesNotMatch(css, /data-island-bg[^{]*#island\[data-shape="(?:pill|mini|activity)"\]/, 'la isla cerrada sigue negra');
});

test('fondo: guarda una copia reducida en JPEG y la puede quitar', async () => {
  const backgrounds = require('../main/island-background');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'michi-bg-'));
  const source = path.join(dir, 'playa.png');
  fs.writeFileSync(source, Buffer.from('png falso'));
  const settings = [];
  const notified = [];
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  let resizedTo = null;
  const image = {
    isEmpty: () => false,
    getSize: () => ({ width: 2800, height: 1400 }),
    resize: (size) => { resizedTo = size; return { toJPEG: () => jpeg }; },
    toJPEG: () => jpeg,
  };
  let pick = { canceled: false, filePaths: [source] };
  backgrounds.configureForTests({
    electron: () => ({ dialog: { showOpenDialog: async () => pick }, nativeImage: { createFromBuffer: () => image } }),
    dataDir: () => path.join(dir, 'datos'),
    owner: () => null,
    setSettings: (values) => { settings.push(values); return true; },
    notify: (value) => notified.push(value),
  });
  try {
    assert.deepEqual(await backgrounds.pickBackground(), { ok: true, width: 1400, height: 700 });
    assert.deepEqual(resizedTo, { width: 1400, height: 700, quality: 'best' });
    const saved = path.join(dir, 'datos', backgrounds.FILE_NAME);
    assert.ok(fs.readFileSync(saved).equals(jpeg));
    assert.deepEqual(settings.at(-1), { islandBackground: 'image' });
    assert.match(notified.at(-1), /^data:image\/jpeg;base64,/);
    assert.equal(await backgrounds.getBackground(), `data:image/jpeg;base64,${jpeg.toString('base64')}`);

    pick = { canceled: false, filePaths: [path.join(dir, 'programa.exe')] };
    assert.deepEqual(await backgrounds.pickBackground(), { ok: false, error: 'format' });
    pick = { canceled: true, filePaths: [] };
    assert.deepEqual(await backgrounds.pickBackground(), { ok: false, canceled: true });

    assert.deepEqual(await backgrounds.clearBackground(), { ok: true });
    assert.equal(fs.existsSync(saved), false);
    assert.deepEqual(settings.at(-1), { islandBackground: 'default' });
    assert.equal(notified.at(-1), null);
    assert.equal(await backgrounds.getBackground(), null);
  } finally {
    backgrounds.configureForTests(null);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Casa: elegir y quitar la foto solo desde la Casa', () => {
  const html = read('renderer/casa-clawd.html');
  for (const id of ['setting-islandBackground', 'setting-islandColor', 'setting-islandImageDim', 'btn-island-bg-pick', 'btn-island-bg-clear']) {
    assert.match(html, new RegExp(`id="${id}"`), id);
  }
  const ipc = read('main/ipc.js');
  assert.match(ipc, /onRendererRequest\('island:background-pick', [^\n]*\{ casa: true \}\)/);
  assert.match(ipc, /onRendererRequest\('island:background-clear', [^\n]*\{ casa: true \}\)/);
  assert.match(ipc, /onRendererRequest\('island:background-get', \(\) => require\('\.\/island-background'\)\.getBackground\(\)\);/);
});

const MONTHS = "const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']; const pad = (value) => String(value).padStart(2, '0'); const dateKey = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;";

test('Mes: días que quedan, huecos con la semana en lunes y marcas de eventos', () => {
  const monthModel = extract('renderer/widgets/month.js', 'monthModel', MONTHS);
  const daysLeftText = extract('renderer/widgets/month.js', 'daysLeftText');
  const now = new Date(2026, 11, 14, 12, 0); // lunes 14 de diciembre de 2026
  const events = [
    { title: 'Cena', date: '2026-12-14', time: '20:00', startMs: new Date(2026, 11, 14, 20).getTime(), endMs: new Date(2026, 11, 14, 22).getTime() },
    { title: 'Ya pasó', date: '2026-12-14', time: '08:00', startMs: new Date(2026, 11, 14, 8).getTime(), endMs: new Date(2026, 11, 14, 9).getTime() },
    { title: 'Navidad', date: '2026-12-25', time: 'Todo el día', allDay: true },
    { title: 'Año nuevo', date: '2027-01-01', time: 'Todo el día', allDay: true },
  ];
  const model = monthModel(now, events);
  assert.equal(model.name, 'diciembre');
  assert.equal(model.daysInMonth, 31);
  assert.equal(model.daysLeft, 17);
  assert.equal(model.leading, 1, 'el 1 de diciembre de 2026 es martes');
  assert.equal(model.days[13].state, 'today');
  assert.equal(model.days[12].state, 'past');
  assert.deepEqual(plain(model.days.filter((day) => day.hasEvent).map((day) => day.day)), [14, 25]);
  assert.deepEqual(plain(model.upcoming), [{ title: 'Cena', when: 'Hoy · 20:00' }, { title: 'Navidad', when: '25 dic' }]);
  assert.equal(daysLeftText(0), 'Último día del mes');
  assert.equal(daysLeftText(1), 'Queda 1 día');
  assert.equal(daysLeftText(17), 'Quedan 17 días');
  assert.equal(monthModel(new Date(2027, 1, 10), null).daysInMonth, 28);
});

test('Tiempo por horas: las horas que vienen, con la luna de noche', () => {
  const { parseHours } = require('../main/weather');
  const data = {
    current: { time: '2026-12-14T18:15' },
    hourly: {
      time: ['2026-12-14T17:00', '2026-12-14T18:00', '2026-12-14T19:00', '2026-12-14T20:00', 'mal'],
      temperature_2m: [24.4, 23.6, 22.5, 'x', 20],
      weather_code: [0, 3, 61, 0, 0],
    },
  };
  assert.deepEqual(plain(parseHours(data)), [{ hour: '19', temp: 23, icon: 'rain' }]);
  assert.deepEqual(parseHours({}), []);
  assert.match(read('main/weather.js'), /hourly=temperature_2m,weather_code&forecast_hours=12/);

  const hourCells = extract('renderer/widgets/weather-hours.js', 'hourCells', "const ICONS = { sun: 'i-w-weather', 'cloud-sun': 'i-w-weather', cloud: 'i-w-cloud', rain: 'i-w-rain', snow: 'i-w-cloud', thunder: 'i-w-storm' };");
  assert.deepEqual(plain(hourCells([{ hour: '14', temp: 25.4, icon: 'sun' }, { hour: '21', temp: 19, icon: 'sun' }, { hour: 'xx', temp: 1 }])),
    [{ label: '14:00', temp: '25°', icon: 'i-w-weather' }, { label: '21:00', temp: '19°', icon: 'i-w-moon' }]);
});

test('los dos widgets nuevos están en el catálogo, en main y en la página', () => {
  const index = read('renderer/widgets/index.js');
  assert.match(index, /monthWidget,\n  weatherHoursWidget,\n\];/);
  const home = read('main/home.js');
  assert.match(home, /month: \['1x1', '2x1'\]/);
  assert.match(home, /'weather-hours': \['2x1'\]/);
  const html = read('renderer/index.html');
  assert.match(html, /data-widget="month" id="home-month" hidden/);
  assert.match(html, /data-widget="weather-hours" id="home-weather-hours" hidden/);
});
