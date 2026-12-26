'use strict';

// Michi según el clima (idea 5): qué cae y hasta cuándo, cómo se viste, la ciudad de verdad
// (antes cambiar el nombre no cambiaba el clima) y cada cuánto se mira. Sin tocar internet.

const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const https = require('node:https');
const config = require('../main/config');
const core = require('../main/weather-core');
const weather = require('../main/weather');
const { M, read, pageModule, drawn, fakeCtx } = require('./isla-ayuda');

const hours = (codes, start = 17) => ({ time: codes.map((_, i) => `2026-12-22T${String(start + i).padStart(2, '0')}:00`), weather_code: codes, temperature_2m: codes.map(() => 17) });
const answer = (code, next = [], extra = {}) => ({ current: { time: '2026-12-22T16:15', temperature_2m: 17.2, weather_code: code, is_day: 1, ...extra }, hourly: hours([code, ...next], 16), daily: { temperature_2m_max: [22.4], temperature_2m_min: [14.6] } });

describe('clima: lo que cae', () => {
  it('lluvia, nieve y tormenta según el código', () => {
    const kinds = (list) => [...new Set(list.map(core.fallOf))].join();
    assert.equal(kinds([51, 57, 61, 67, 80, 82]), 'lluvia');
    assert.equal(kinds([71, 77, 85, 86]), 'nieve');
    assert.equal(kinds([95, 96, 99]), 'tormenta');
    assert.equal(kinds([0, 1, 2, 3, 45, 48, undefined, 'x']), '');
  });

  it('hasta qué hora, o desde cuál si todavía no cae', () => {
    assert.deepEqual(core.outlook(answer(61, [61, 3, 61])), { kind: 'lluvia', until: '18' });
    assert.deepEqual(core.outlook(answer(61, [61, 61])), { kind: 'lluvia', until: '' }, 'no para en lo que se ve');
    assert.deepEqual(core.outlook(answer(3, [3, 95])), { kind: 'tormenta', from: '18' });
    assert.equal(core.outlook(answer(0, [0, 1])), null);
    assert.equal(core.outlook({}), null);
  });

  it('el buscador de ciudades: limpio, sin repetidas y con el país para elegir', () => {
    const results = [{ name: 'Cúcuta', admin1: 'Norte de Santander', country: 'Colombia', latitude: 7.89, longitude: -72.5 }, { name: 'Cúcuta', admin1: 'Norte de Santander', country: 'Colombia', latitude: 7.9, longitude: -72.5 }, { name: 'X', latitude: 'a' }, null, { name: 'Lima', admin1: 'Lima', country: 'Perú', latitude: -12, longitude: -77 }];
    assert.deepEqual(core.parsePlaces({ results }).map((p) => [p.name, p.where]), [['Cúcuta', 'Norte de Santander, Colombia'], ['Lima', 'Perú']]);
    assert.deepEqual(core.parsePlaces({}), []);
    assert.deepEqual(core.splitQuery(' Santiago ,  Cuba'), { name: 'Santiago', hints: ['Cuba'] });
    assert.equal(core.rankPlaces([{ where: 'Chile' }, { where: 'Santiago de Cuba, Cuba' }], ['cubá'])[0].where, 'Santiago de Cuba, Cuba');
    assert.equal(core.cleanPlace({ name: 'Marte', lat: 200, lon: 0 }), null);
  });
});

describe('clima: la ciudad y cada cuánto se mira', () => {
  let settings, asked, sent, notices, reply, clock;
  const PLACES = { Floridablanca: { name: 'Floridablanca', admin1: 'Santander', country: 'Colombia', latitude: 7.06, longitude: -73.09 }, Oslo: { name: 'Oslo', country: 'Noruega', latitude: 59.9, longitude: 10.7 } };
  const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
  const settle = async () => { for (let i = 0; i < 4; i++) { await flush(); await new Promise((r) => setImmediate(r)); } };
  const power = new EventEmitter();
  const start = () => weather.startWeather({ send: (channel, data) => sent.push(data), power, ask: (city) => { notices.push(city); return true; } });

  beforeEach((t) => {
    settings = config.validateSettings({ weather: true, weatherCity: 'Bucaramanga', weatherLat: 7.1193, weatherLon: -73.1227 });
    weather.forget();
    asked = []; sent = []; notices = []; reply = () => answer(61, [61, 3]);
    t.mock.method(config, 'loadSettings', () => ({ ...settings }));
    t.mock.method(config, 'saveSettings', (values) => { Object.assign(settings, values); return true; });
    t.mock.method(https, 'get', (url, options, callback) => {
      asked.push(String(url));
      const req = new EventEmitter();
      req.setTimeout = () => req; req.destroy = () => {};
      const city = new URL(url).searchParams.get('name');
      const body = String(url).includes('geocoding-api') ? { results: PLACES[city] ? [PLACES[city]] : [] } : reply();
      queueMicrotask(() => {
        if (!body) return req.emit('error', new Error('sin red'));
        const res = new EventEmitter(); res.statusCode = 200; res.setEncoding = () => {};
        callback(res); res.emit('data', JSON.stringify(body)); res.emit('end');
      });
      return req;
    });
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.UTC(2026, 11, 22, 21, 15) });
    clock = t.mock.timers;
  });
  afterEach(() => { weather.stopWeather(); });

  it('cambiar la ciudad cambia el clima: busca dónde queda, lo guarda y no vuelve a buscar', async () => {
    settings.weatherCity = 'Floridablanca';
    const first = await weather.getWeather();
    assert.equal(first.city, 'Floridablanca');
    assert.match(asked[0], /geocoding-api\.open-meteo\.com\/v1\/search\?name=Floridablanca&/);
    assert.match(asked[1], /latitude=7\.06&longitude=-73\.09/);
    assert.deepEqual([settings.weatherLat, settings.weatherLon, settings.weatherPlace], [7.06, -73.09, 'Floridablanca']);
    await weather.getWeather();
    assert.equal(asked.length, 2, 'lo guardado vale 15 minutos');
    settings.weatherCity = 'Oslo';
    assert.equal((await weather.getWeather()).city, 'Oslo');
    assert.match(asked.at(-1), /latitude=59\.9/);
    assert.ok(asked.every((url) => !/appid|key=|token/i.test(url)));
  });

  it('una ciudad que no existe o sin conexión: sin datos, nunca el clima de otra', async () => {
    settings.weatherCity = 'Xyzzy';
    const unknown = await weather.getWeather();
    assert.deepEqual([unknown.temp, unknown.label], ['--', 'No encuentro esa ciudad']);
    assert.equal(asked.length, 1);
    assert.deepEqual(await weather.setCity('Xyzzy'), { ok: false, reason: 'unknown' });
    assert.equal(settings.weatherPlace, '');
  });

  it('las coordenadas puestas a mano en settings.json se respetan', async () => {
    Object.assign(settings, { weatherCity: 'Mi finca', weatherLat: 6.5, weatherLon: -73.2 });
    await weather.getWeather();
    assert.equal(asked.length, 1);
    assert.match(asked[0], /latitude=6\.5&longitude=-73\.2/);
  });

  it('elegir otra de las que se llaman igual la guarda y avisa a la isla', async () => {
    await start();
    const result = weather.setPlace({ name: 'Floridablanca', where: 'Puerto Rico', lat: 18.36, lon: -66.56 });
    assert.equal(result.ok, true);
    await settle();
    assert.deepEqual([settings.weatherCity, settings.weatherLat, settings.weatherAsked], ['Floridablanca', 18.36, true]);
    assert.match(asked.at(-1), /latitude=18\.36/);
    assert.equal(sent.at(-1).city, 'Floridablanca');
    assert.deepEqual(weather.setPlace({ name: 'x' }), { ok: false });
  });

  it('cada 30 minutos; sin conexión reintenta cada vez más tarde', async () => {
    await start();
    assert.deepEqual([asked.length, sent.length, sent[0].falls], [1, 1, { kind: 'lluvia', until: '18' }]);
    clock.tick(29 * 60_000); await settle();
    assert.equal(asked.length, 1);
    clock.tick(60_000); await settle();
    assert.equal(asked.length, 2);
    reply = () => null;
    clock.tick(30 * 60_000); await settle();
    assert.equal(sent.at(-1).offline, true, 'mientras, lo último que se supo');
    const before = asked.length;
    clock.tick(60_000); await settle();
    assert.ok(asked.length > before, 'al minuto prueba otra vez');
    const again = asked.length;
    clock.tick(60_000); await settle();
    assert.equal(asked.length, again, 'y después espera más');
  });

  it('al despertar el equipo mira si lo que hay es viejo, cuando la red ya volvió', async () => {
    await start();
    power.emit('resume'); clock.tick(6000); await settle();
    assert.equal(asked.length, 1, 'recién mirado');
    clock.setTime(Date.now() + 3 * 3_600_000);
    power.emit('resume'); await settle();
    clock.tick(5000); await settle();
    assert.ok(asked.length >= 2);
    weather.stopWeather();
    assert.equal(power.listenerCount('resume'), 0);
  });

  it('sin ciudad no pide el clima de ningún sitio: la pregunta una sola vez, y nunca si ya la elegiste', async () => {
    Object.assign(settings, config.validateSettings({ weather: true }));
    await start();
    clock.tick(9000); await settle();
    assert.deepEqual([asked, sent[0].temp, sent[0].error], [[], '--', 'no-city']);
    assert.deepEqual([notices, settings.weatherAsked], [[''], true]);
    clock.tick(31 * 60_000); await settle(); clock.tick(9000); await settle();
    assert.equal(notices.length, 1);
    weather.stopWeather();
    Object.assign(settings, { weatherAsked: false, weatherCity: 'Bucaramanga', weatherPlace: 'Bucaramanga', weatherLat: 7.1, weatherLon: -73.1 });
    await start(); clock.tick(9000); await settle();
    assert.equal(notices.length, 1);
  });

  it('apagado no usa internet; con Michi sin vestir solo se mira cuando alguien lo pide', async () => {
    settings.weather = false;
    await start(); clock.tick(3_600_000); await settle();
    assert.deepEqual([asked.length, sent], [0, [{ enabled: false }]]);
    weather.stopWeather();
    Object.assign(settings, { weather: true, weatherMichi: false });
    await start(); clock.tick(3_600_000); await settle();
    assert.equal(asked.length, 0);
    const previous = { ...settings }; settings.weatherMichi = true;
    weather.onSettingsChanged(previous); await settle();
    assert.equal(asked.length, 1, 'al encenderlo, al momento');
  });
});

describe('clima: Michi y la tarjeta', () => {
  const page = () => pageModule('renderer/modules/michi-clima.js', { state: {}, refreshLienzo() {} }, ['skyData', 'fallText', 'hourText']);
  const NOW = Date.UTC(2026, 11, 22, 21, 0);
  const sky = (extra, options) => page().skyData({ enabled: true, city: 'Floridablanca', temp: 17, min: 15, max: 22, code: 3, label: 'Nublado', night: false, falls: null, updatedAt: NOW, ...extra }, { now: NOW, hour12: true, ...options });

  it('cómo se viste', () => {
    const wears = (extra) => { const s = sky(extra); return [s.wear, s.tone, s.moon]; };
    assert.deepEqual(wears({ code: 61, falls: { kind: 'lluvia', until: '18' } }), ['paraguas', 'lluvia', false]);
    assert.deepEqual(wears({ code: 95, falls: { kind: 'tormenta', until: '' } }), ['paraguas', 'tormenta', false]);
    assert.deepEqual(wears({ code: 73, temp: -2, falls: { kind: 'nieve', until: '' } }), ['bufanda', 'nieve', false]);
    assert.deepEqual(wears({ temp: 11 }), ['bufanda', 'frio', false]);
    assert.deepEqual(wears({ temp: 12 }), [undefined, 'nubes', false]);
    assert.deepEqual(wears({ temp: 29, code: 0 }), ['gafas', 'calor', false]);
    assert.deepEqual(wears({ temp: 28, code: 0 }), [undefined, 'sol', false]);
    assert.deepEqual(wears({ temp: 31, code: 3 }), [undefined, 'nubes', false], 'nublado no lleva gafas de sol');
    assert.deepEqual(wears({ temp: 30, code: 0, night: true }), [undefined, 'noche', true]);
    assert.deepEqual(wears({ temp: 8, code: 61, falls: { kind: 'lluvia', until: '' } })[0], 'paraguas', 'frío y lluvia: primero no mojarse');
    assert.equal(sky({ code: 0, falls: { kind: 'lluvia', from: '18' } }).wear, undefined, 'todavía no llueve');
  });

  it('las palabras de la tarjeta', () => {
    const s = sky({ code: 61, label: 'Lluvia', temp: -3, min: -6, falls: { kind: 'lluvia', until: '18' } });
    assert.deepEqual([s.temp, s.title, s.sub], ['−3°', 'Floridablanca · Lluvia', 'Máx 22° · Mín −6° · llueve hasta las 6']);
    const { fallText } = page();
    assert.equal(fallText({ kind: 'nieve', until: '13' }, true), 'nieva hasta la 1');
    assert.equal(fallText({ kind: 'nieve', until: '13' }, false), 'nieva hasta las 13');
    assert.equal(fallText({ kind: 'tormenta', from: '00' }, true), 'tormenta a las 12');
    assert.equal(fallText({ kind: 'lluvia', until: '' }, true), 'llueve para rato');
    assert.equal(fallText(null, true), '');
  });

  it('sin datos, apagado o con datos de hace horas: Michi de siempre', () => {
    for (const s of [sky({ enabled: false }), sky({ temp: '--' }), sky({}, { on: false }), sky({ updatedAt: NOW - 4 * 3_600_000 }), sky({ updatedAt: 0 }), page().skyData(null)]) assert.equal(s, null);
    assert.ok(sky({ updatedAt: NOW - 2 * 3_600_000 }));
  });

  it('en reposo los grados van pegados a Michi; la hora, el cuadrito y la hojita a la izquierda, sin pisar nada', () => {
    const { ctx } = fakeCtx();
    const base = { clock: '10:42', showClock: true };
    const S = sky({ code: 61, falls: { kind: 'lluvia', until: '18' } });
    const plain = M.H.restLayout(ctx, base), rain = M.H.restLayout(ctx, { ...base, sky: S }), all = M.H.restLayout(ctx, { ...base, sky: S, eco: 1, streak: { show: true, today: 1 } });
    assert.deepEqual([plain.temp, plain.moon], [null, null], 'sin clima, sin grados ni luna');
    // a la medida de lo que lleva, sin huecos: y no cambia de ancho cada minuto (los números se miden como «8»)
    assert.ok(plain.w < 176 && plain.w === M.H.restLayout(ctx, { ...base, clock: '11:11' }).w);
    assert.ok(plain.free > plain.left + 6 && plain.free < plain.cat - 17.5 - 6, 'los puntos de micrófono y cámara caben en el hueco del medio');
    assert.ok(rain.temp > 0 && rain.free > rain.left && rain.free < rain.temp, 'con clima la isla queda a la medida, con el hueco del medio para los puntos');
    assert.ok(all.square < all.leaf && all.leaf < all.free && all.free + 9.9 < all.temp && all.temp < all.tempR, 'el hueco queda entre lo de la izquierda y los grados');
    assert.ok(all.cat - all.tempR <= 24 && all.cat - all.tempR >= 14, 'los grados, a unos 6 px de Michi');
    // el mismo margen a los dos lados: de la orilla a la hora y del borde de Michi (con lo que lleva) a la otra orilla
    assert.equal(+(rain.w - rain.cat).toFixed(2), 31, 'con el paraguas: 18,5 de margen + 12,5 de paraguas');
    assert.equal(+(plain.w - plain.cat).toFixed(2), 35.7, 'dormido sin clima: 18,5 de margen + 17,2 de Michi');
    for (const temp of ['7°', '23°', '−12°']) for (const streak of [undefined, { show: true, today: 0 }]) {
      const L = M.H.restLayout(ctx, { ...base, streak, sky: { ...S, temp } });
      assert.ok(L.free > L.left && L.temp > L.left + 20, `${temp} cabe sin pisar la hora`);
    }
    const night = sky({ code: 0, night: true });
    assert.ok(M.H.restLayout(ctx, { ...base, sky: night }).moon > 0);
    const withDots = M.H.restLayout(ctx, { ...base, sky: night, dots: true }), noDots = M.H.restLayout(ctx, { ...base, sky: night });
    assert.deepEqual([withDots.w, withDots.moon], [noDots.w, noDots.moon], 'los puntos de micrófono y cámara van en el hueco: la isla no cambia de tamaño y la luna se queda');
    assert.ok(drawn('reposo', { sky: S }).words.includes('17°'));
  });

  it('la tarjeta abierta dice lo mismo y cabe', () => {
    const S = sky({ code: 61, label: 'Lluvia', falls: { kind: 'lluvia', until: '18' } });
    const card = drawn('climaAbierto', { sky: S });
    assert.equal(card.h, 64);
    assert.ok(card.words.includes('17°') && card.words.includes('Floridablanca · Lluvia') && card.words.includes(S.sub));
    const long = drawn('climaAbierto', { sky: sky({ city: 'San Cristóbal de las Casas de los Altos', label: 'Tormenta con granizo fuerte' }) });
    assert.ok(long.w <= 480 && long.words.some((w) => w.endsWith('…')));
  });

  it('en modo eficiencia la lluvia para a ratos, para que la isla pueda ir despacio', () => {
    const S = { wear: 'paraguas', rain: true };
    let awake = 0; for (let t = 0; t < 24; t += 0.1) if (M.H.skyAwake(t, S)) awake += 0.1;
    assert.ok(awake > 6 && awake < 12, String(awake));
    const lienzo = read('renderer/modules/michi-lienzo.js');
    assert.match(lienzo, /isl\.data\.sky\.wear \|\| isl\.data\.sky\.snow\) \? M\.H\.skyAwake/);
    assert.match(lienzo, /proto === 'reposo' \? restHolds\(\)/);
  });

  it('no es Premium, y la pregunta de la ciudad abre Ajustes en su sitio', () => {
    assert.match(read('renderer/modules/main.js'), /^ {2}initMichiClima\(\);/m);
    assert.doesNotMatch(read('renderer/modules/premium-tools.js'), /clima/i);
    assert.match(read('main.js'), /type: 'weather-city', label: 'Elegir ciudad'/);
    assert.match(read('main/notice-actions.js'), /openCasaClawd\('sec-widgets'\)/);
    const html = read('renderer/casa-clawd.html');
    assert.match(html, /id="setting-weatherMichi" data-key="weatherMichi"/);
    assert.match(html, /Solo se envía su nombre a Open-Meteo/);
    const off = config.validateSettings({});
    assert.deepEqual([off.weather, off.weatherMichi, off.weatherPlace, off.weatherAsked], [false, true, '', false]);
  });
});
