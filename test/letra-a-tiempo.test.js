// La letra va a tiempo con la canción: el reloj (main/media-clock.js), la
// corrección suave (renderer/modules/song-clock.js), lo que viaja a la página
// (main/music.js) y la versión de la letra (main/lrc.js y main/lyrics.js).
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const { pathToFileURL } = require('node:url');
const { createMediaClock } = require('../main/media-clock');
const lrc = require('../main/lrc');
const { APPS, simular, antes, ahora } = require('./support/reloj-musica.cjs');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const songClock = import(pathToFileURL(path.join(root, 'renderer/modules/song-clock.js')).href);

const sonando = (extra = {}) => [{ at: 1000, type: 'track', track: 1, ...extra }, { at: 1000, type: 'sound' }];
const CASOS = {
  'arranca 0,8 s tarde': [{ at: 1000, type: 'track', track: 1 }, { at: 1800, type: 'sound' }],
  'pausa de 1,2 s': [...sonando(), { at: 20000, type: 'pause' }, { at: 21200, type: 'play' }],
  'pausa de 8 s': [...sonando(), { at: 20000, type: 'pause' }, { at: 28000, type: 'play' }],
  'se traba 0,9 s': [...sonando(), { at: 20000, type: 'stall' }, { at: 20900, type: 'sound' }],
  'salto': [...sonando(), { at: 20000, type: 'seek', position: 60.4 }],
  'velocidad 1,25': [...sonando(), { at: 20000, type: 'rate', rate: 1.25 }],
  'acaba y sigue otra': [...sonando({ duration: 20 }), { at: 21000, type: 'track', track: 2, silent: true }, { at: 21000, type: 'sound' }],
};
const peor = (errors) => Math.max(...errors.map(({ error }) => Math.abs(error)));
const final = (errors) => Math.abs(errors.at(-1).error);

// Lo que ninguna cuenta puede saber: la app dice que suena, no suena, y no vuelve a avisar.
const INVISIBLE = new Set(['arranca 0,8 s tarde', 'se traba 0,9 s']);
const CALLADAS = new Set(['solo al pausar o saltar', 'casi nunca avisa']);

for (const [caso, events] of Object.entries(CASOS)) {
  test(`reloj · ${caso}: acaba a tiempo con todas las apps que lo cuentan`, async () => {
    const page = await songClock;
    for (const [nombre, app] of Object.entries(APPS)) {
      const from = events.at(-1).at;
      const corre = (vista) => simular({ events, app, vista, until: 60000 }).filter(({ time }) => time > from);
      const nuevo = corre(ahora(page));
      const viejo = corre(antes());
      assert.ok(peor(nuevo) <= peor(viejo) + 0.3, `${nombre}: ${peor(nuevo)} peor que antes (${peor(viejo)})`);
      if (INVISIBLE.has(caso) && CALLADAS.has(nombre)) continue;
      const margen = nombre.includes('sin decimales') ? 0.3 : 0.07;
      assert.ok(final(nuevo) <= margen, `${nombre}: se queda a ${final(nuevo)} s`);
    }
  });
}

test('reloj · los fallos de antes están medidos: pausa contada como canción y desfase que se quedaba', () => {
  const corre = (caso, app) => final(simular({ events: CASOS[caso], app: APPS[app], vista: antes(), until: 60000 }));
  assert.ok(Math.abs(corre('pausa de 8 s', 'solo al pausar o saltar') - 8) < 0.05);
  assert.ok(Math.abs(corre('arranca 0,8 s tarde', 'cada segundo, exacta') - 0.8) < 0.05);
  assert.ok(Math.abs(corre('salto', 'hora de medida vieja') - 1.2) < 0.05);
});

test('reloj · escuchas al azar: nunca acaba lejos y no va hacia atrás sin un salto', async () => {
  const page = await songClock;
  const enteros = { nuevo: [], viejo: [] };
  let seed = 7;
  const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let round = 0; round < 60; round++) {
    const events = sonando({ duration: 400 });
    let at = 6000; let paused = false;
    for (let i = 0; i < 6; i++) {
      at += 3000 + Math.round(random() * 9000);
      if (paused) { events.push({ at, type: 'play' }); paused = false; continue; }
      const pick = random();
      if (pick < 0.45) { events.push({ at, type: 'pause' }); paused = true; }
      else if (pick < 0.8) events.push({ at, type: 'seek', position: Math.round(random() * 2500) / 10 });
      else events.push({ at, type: 'rate', rate: random() < 0.5 ? 1 : 1.5 });
    }
    if (paused) events.push({ at: at += 2000, type: 'play' });
    for (const [nombre, app] of Object.entries(APPS)) {
      const whole = nombre.includes('sin decimales');
      const vista = ahora(page);
      const errors = simular({ events, app, vista, until: at + 25000 });
      // Con segundos enteros hay menos de un segundo de duda: se mide el conjunto, abajo.
      assert.ok(final(errors) <= (whole ? 0.8 : 0.13), `${nombre}, vuelta ${round}: ${final(errors)}`);
      if (whole) {
        enteros.nuevo.push(final(errors));
        enteros.viejo.push(final(simular({ events, app, vista: antes(), until: at + 25000 })));
      }
      for (let i = 1; i < errors.length; i++) {
        if (errors[i].time - errors[i - 1].time > 10) continue;
        const back = errors[i - 1].error - errors[i].error;
        assert.ok(back < 0.02 || back > 0.9, `${nombre}: retrocede ${back} s sin ser un salto`);
      }
    }
  }
  const media = (list) => list.reduce((sum, value) => sum + value, 0) / list.length;
  assert.ok(media(enteros.nuevo) < media(enteros.viejo) * 0.75, `${media(enteros.nuevo)} frente a ${media(enteros.viejo)}`);
});

const aviso = (extra) => ({ app: 'a', key: 'x', status: 'playing', rate: 1, duration: 200, raw: 0, updatedAt: 0, timelineAt: 0, statusAt: 0, mediaAt: 0, timestamp: 0, ...extra });

test('reloj · la app repite su posición vieja: no se la creemos; si insiste, está parada', () => {
  const clock = createMediaClock();
  clock.update(aviso({ raw: 10.2, updatedAt: 1e6, timestamp: 1e6 }));
  const again = (time) => clock.update(aviso({ raw: 10.2, updatedAt: time, timelineAt: time, timestamp: time }));
  assert.equal(again(1e6 + 5000).moved, false);
  assert.ok(Math.abs(clock.positionAt(1e6 + 5000) - 15.2) < 0.01);
  again(1e6 + 6000);
  assert.equal(again(1e6 + 7000).moved, true);
  assert.ok(Math.abs(clock.positionAt(1e6 + 7000) - 10.2) < 0.01);
});

test('reloj · la misma canción otra vez desde el principio', () => {
  const clock = createMediaClock();
  clock.update(aviso({ raw: 0, updatedAt: 1e6, timestamp: 1e6 }));
  const { position } = clock.update(aviso({ raw: 0, updatedAt: 1e6 + 200000, timelineAt: 1e6 + 200000, timestamp: 1e6 + 200120 }));
  assert.ok(Math.abs(position - 0.12) < 0.01);
});

test('reloj · al saltar desde Michi, el aviso con la posición vieja no devuelve la letra atrás', () => {
  const clock = createMediaClock();
  clock.update(aviso({ raw: 20.5, updatedAt: 1e6, timestamp: 1e6 }));
  clock.seek(90, 1e6 + 1000);
  const late = clock.update(aviso({ raw: 21.6, updatedAt: 1e6 + 1100, timelineAt: 1e6 + 1100, timestamp: 1e6 + 1220 }));
  assert.ok(Math.abs(late.position - 90.22) < 0.01);
  const real = clock.update(aviso({ raw: 90, updatedAt: 1e6 + 1400, timelineAt: 1e6 + 1400, timestamp: 1e6 + 1520 }));
  assert.ok(Math.abs(real.position - 90.12) < 0.01);
});

test('reloj · radio o mezcla larga: cambia el título y la posición sigue', () => {
  const clock = createMediaClock();
  clock.update(aviso({ raw: 600, duration: 3600, updatedAt: 1e6, timestamp: 1e6 }));
  const { position } = clock.update(aviso({ key: 'y', raw: 600, duration: 3600, updatedAt: 1e6, mediaAt: 1e6 + 9000, timestamp: 1e6 + 9120 }));
  assert.ok(Math.abs(position - 609.12) < 0.01);
});

test('página · msUntil acierta el momento de la línea, también mientras se corrige', async () => {
  const { settleDrift, songPositionAt, msUntil } = await songClock;
  for (const drift of [-1.2, -0.4, 0, 0.4, 1.2]) for (const rate of [1, 1.5]) {
    const base = { title: 'a', artist: 'b', status: 'playing', rate, duration: 300, timestamp: 1000 };
    const next = { ...base, position: 50 };
    const media = { ...next, ...settleDrift({ ...base, position: 50 + drift }, next, 1000) };
    assert.ok(Math.abs(songPositionAt(media, 1000) - 50 - drift) < 0.001, 'no salta');
    for (const target of [51, 52.5, 60]) {
      const wait = msUntil(media, target, 1000);
      if (wait > 0) assert.ok(Math.abs(songPositionAt(media, 1000 + wait) - target) < 0.01, `${drift} ${rate} ${target}`);
    }
  }
});

test('todas las vistas usan el mismo reloj, el mismo adelanto y tu ajuste', () => {
  assert.match(read('renderer/modules/lyrics.js'), /lyricPositionAt\(state\.media, state\.settings\?\.lyricsOffset\)/);
  assert.match(read('renderer/modules/michi-panel.js'), /lyricPositionAt\(state\.media, state\.settings\.lyricsOffset\)/);
  assert.match(read('renderer/floating-player.js'), /lyricPositionAt\(view, view\.lyricsOffset\)/);
  const { playerView } = require('../main/floating-player-core');
  assert.equal(playerView({ status: 'playing', title: 'x' }, null, true, -0.4).lyricsOffset, -0.4);
  assert.equal(playerView({ status: 'playing', title: 'x' }, null, true, undefined).lyricsOffset, 0);
});

test('helper · manda cada posición nueva de la app y cuándo la midió', () => {
  const cs = read('helpers/WinHelper/MediaModule.cs');
  assert.doesNotMatch(cs, /< 1\.5;/);
  for (const field of ['RawPosition', 'UpdatedAt', 'TimelineAt', 'StatusAt', 'MediaAt']) assert.match(cs, new RegExp(`${field} = `));
});

/** Carga main/music.js o main/lyrics.js con sus vecinos simulados. */
function load(file, stubs) {
  const target = path.join(root, file);
  const original = Module._load;
  delete require.cache[target];
  Module._load = function (request, parent, ...rest) {
    if (parent?.filename === target && request in stubs) return stubs[request];
    return original.call(this, request, parent, ...rest);
  };
  try { return require(target); } finally { Module._load = original; delete require.cache[target]; }
}

function loadMusic() {
  const sent = [];
  let receive;
  const music = load('main/music.js', {
    './state': { state: { settings: {} } },
    './bridge': { sendToRenderer: (channel, data) => sent.push(data) },
    './config': { saveSetting() {} },
    './helper': { onHelperMessage: (type, listener) => { receive = listener; }, onHelperStatus() {}, sendToHelper() {} },
  });
  return { music, sent, receive: (extra) => receive({ type: 'media', status: 'playing', title: 'T', artist: 'A', album: '', app: 'x', position: 0, duration: 200, rate: 1, ...extra }) };
}

test('música · los avisos que solo confirman no despiertan la página; los que corrigen, sí', () => {
  const { sent, receive } = loadMusic();
  const now = Date.now();
  const say = (raw, seconds) => receive({ rawPosition: raw, updatedAt: now + seconds * 1000, timelineAt: now + seconds * 1000, timestamp: now + seconds * 1000 });
  say(0.5, 0);
  for (const s of [1, 2, 3]) say(0.5 + s, s);
  assert.equal(sent.length, 1);
  say(4.1, 4); // la canción arrancó 0,4 s más tarde de lo que dijo
  assert.equal(sent.length, 2);
  assert.ok(Math.abs(sent[1].position - 4.1) < 0.01);
});

test('música · un helper anterior (sin rawPosition) sigue funcionando', () => {
  const { sent, receive } = loadMusic();
  const now = Date.now();
  receive({ position: 12.5, timestamp: now });
  assert.equal(sent[0].position, 12.5);
  assert.equal(sent[0].timestamp, now);
});

test('música · tras saltar, el primer aviso siempre llega a todas las vistas', () => {
  const { music, sent, receive } = loadMusic();
  const now = Date.now();
  receive({ rawPosition: 5.5, updatedAt: now, timestamp: now });
  music.sendMediaCommand('seek', 80);
  receive({ rawPosition: 80, updatedAt: now + 10, timelineAt: now + 10, timestamp: now + 130 });
  assert.equal(sent.length, 2);
  assert.ok(Math.abs(sent[1].position - 80.1) < 0.1);
});

test('música · la duración que llega después del título también avisa, y un directo no avisa sin parar', () => {
  const { music, receive } = loadMusic();
  const seen = [];
  music.onTrackChange((track) => seen.push(track.duration));
  receive({ title: 'Uno', duration: 180 });
  receive({ title: 'Dos', duration: 180 }); // aún la de la anterior
  receive({ title: 'Dos', duration: 243 });
  assert.deepEqual(seen, [180, 180, 243]);
  for (let i = 1; i <= 20; i++) receive({ title: 'Directo', duration: 100 + i * 10 });
  assert.equal(seen.length, 3 + 4);
});

// Letra inventada para las pruebas
const VERSOS = ['luz de papel', 'gato en la luna', 'tres pasos al sur', 'suena el reloj', 'vuelve a empezar', 'nadie nos ve', 'todo se va'];
const stamp = (s) => `[${String(Math.floor(s / 60)).padStart(2, '0')}:${(s % 60).toFixed(2).padStart(5, '0')}]`;
const letra = (shift = 0, last = 0) => [...VERSOS.map((text, i) => `${stamp(10 + i * 12 + shift)}${text}`), ...(last ? [`${stamp(last)}fin`] : [])].join('\n');
const record = (extra) => ({ trackName: 'Luz', artistName: 'Ana', duration: 200, plainLyrics: VERSOS.join('\n'), syncedLyrics: letra(), ...extra });

test('versión · diferencias normales de duración se siguen; otra versión, solo el texto', () => {
  const de = (duration, extra) => lrc.recordToLyrics(record(extra), { title: 'Luz', artist: 'Ana', duration }).status;
  for (const duration of [197, 198.6, 200, 201.9, 203]) assert.equal(de(duration), 'synced', String(duration));
  assert.equal(de(212), 'plain');
  assert.equal(de(260), 'plain');
  assert.equal(de(200, { syncedLyrics: letra(0, 230) }), 'plain', 'un verso después del final');
  assert.equal(de(0), 'synced', 'sin duración y sin pistas de otra versión, como siempre');
});

test('versión · unos segundos más de final se siguen si otra letra confirma los tiempos', () => {
  const track = { title: 'Luz', artist: 'Ana', duration: 206 };
  const records = [record(), record({ duration: 204.0, plainLyrics: '', trackName: 'Luz' })];
  const solo = record({ duration: 199 });
  assert.equal(lrc.timingFits(solo, { ...track, records: [solo] }), 'no');
  assert.equal(lrc.timingFits(solo, { ...track, records: [solo, ...records] }), 'yes');
  const intro = record({ duration: 215, syncedLyrics: letra(9) });
  assert.equal(lrc.timingFits(solo, { ...track, records: [solo, intro] }), 'no', 'otra con intro no confirma nada');
});

test('versión · entre varias gana la de la duración más cercana, y «en vivo» no se mezcla', () => {
  const pick = (records, track) => lrc.pickBest(records, { title: 'Luz', artist: 'Ana', duration: 200, ...track });
  const larga = record({ duration: 231, syncedLyrics: letra(18) });
  const casi = record({ duration: 202.5 });
  const justa = record({ duration: 200.4 });
  assert.equal(pick([larga, casi, justa]), justa);
  const vivo = record({ trackName: 'Luz (En vivo)', duration: 200 });
  assert.equal(pick([vivo, justa]), justa);
  assert.equal(pick([justa, record({ trackName: 'Luz (En vivo)' })], { title: 'Luz - En vivo', duration: 0 }).trackName, 'Luz (En vivo)');
  assert.equal(lrc.timingFits(record(), { title: 'Luz (Live)', duration: 0 }), 'no');
  const sinTiempos = record({ syncedLyrics: '', duration: 200 });
  assert.equal(pick([sinTiempos, justa]), justa);
  assert.ok(pick([larga]), 'si solo hay otra versión, su texto sirve');
});

function loadLyrics(t, answer) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'letra-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const asked = [];
  const states = [];
  let change;
  t.mock.timers.enable({ apis: ['setTimeout'] });
  load('main/lyrics.js', {
    electron: {
      app: { getPath: () => dir, getVersion: () => '0' },
      net: { fetch: async (url) => {
        asked.push(decodeURIComponent(url));
        const body = answer(url);
        if (body instanceof Error) throw body;
        return { status: body ? 200 : 404, ok: Boolean(body), json: async () => body };
      } },
    },
    './state': { state: { settings: { lyrics: true } } },
    './bridge': { sendToRenderer: (channel, data) => states.push(data) },
    './music': { onTrackChange: (listener) => { change = listener; }, getCurrentTrack: () => ({}) },
  });
  const settle = async () => { for (const end = Date.now() + 40; Date.now() < end;) await new Promise((resolve) => setImmediate(resolve)); };
  return { dir, asked, states, play: async (track, { wait = true } = {}) => {
    change({ title: 'Luz', artist: 'Ana', album: '', duration: 200, ...track });
    await settle();
    if (wait) { t.mock.timers.tick(1600); await settle(); }
    return states.at(-1);
  } };
}

test('búsqueda · si la exacta no trae tiempos, mira las demás; la buena sale de la caché', async (t) => {
  const page = loadLyrics(t, (url) => (url.includes('/api/get') ? record({ syncedLyrics: '' }) : [record({ duration: 201 })]));
  assert.equal((await page.play({})).status, 'synced');
  assert.equal(page.asked.length, 2);
  await page.play({ title: '' });
  assert.equal((await page.play({})).status, 'synced');
  assert.equal(page.asked.length, 2, 'sin volver a preguntar');
});

test('búsqueda · llega la duración buena: se vuelve a elegir y no se queda la de otra versión', async (t) => {
  const page = loadLyrics(t, (url) => (url.includes('/api/get') ? null : [record({ duration: 200 }), record({ duration: 231, syncedLyrics: letra(18) })]));
  const first = await page.play({ duration: 0 });
  assert.equal(first.status, 'synced');
  const second = await page.play({ duration: 231 });
  assert.equal(second.lines[0].time, 28);
  const asked = page.asked.length;
  await page.play({ duration: 231.6 });
  assert.equal(page.asked.length, asked, 'décimas de diferencia no buscan otra vez');
});

test('búsqueda · sin conexión usa la letra guardada si cabe en la canción', async (t) => {
  let online = true;
  const page = loadLyrics(t, () => (online ? [record()] : new Error('sin red')));
  await page.play({ duration: 0 });
  await page.play({ title: '' });
  online = false;
  assert.equal((await page.play({ duration: 208 })).status, 'synced');
});
