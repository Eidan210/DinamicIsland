// Simulador para medir la letra: una canción que suena de verdad, una app que la
// cuenta a su manera a Windows, el helper y lo que Michi enseña. Todo en ms
// simulados (sin esperas). `antes` reproduce la cuenta de 594b94e.
'use strict';

const { createMediaClock } = require('../../main/media-clock');

const DEBOUNCE = 120; // lo que espera MediaModule.cs para juntar avisos

/** La canción: tramos { at, position, rate } (rate 0 = no suena). */
function createSong(events) {
  const spans = [];
  let playing = false; let speed = 1; let position = 0; let last = 0; let track = 1; let duration = 200; let heard = false;
  const push = (at) => spans.push({ at, position, rate: heard ? speed : 0, playing, track, duration, speed });
  for (const event of [...events].sort((a, b) => a.at - b.at)) {
    if (heard) position += ((event.at - last) / 1000) * speed;
    last = event.at;
    if (event.type === 'track') { track = event.track; position = event.position || 0; duration = event.duration || 200; playing = true; heard = false; }
    if (event.type === 'sound') heard = true; // empieza a oírse (o sigue tras una carga)
    if (event.type === 'stall') heard = false; // se queda cargando, pero dice que suena
    if (event.type === 'pause') { playing = false; heard = false; }
    if (event.type === 'play') { playing = true; heard = true; }
    if (event.type === 'seek') position = event.position;
    if (event.type === 'rate') speed = event.rate;
    push(event.at);
  }
  return (time) => {
    let span = spans[0];
    for (const candidate of spans) if (candidate.at <= time) span = candidate; else break;
    return { ...span, position: span.position + Math.max(0, (time - span.at) / 1000) * span.rate };
  };
}

/** Lo que calculaba el helper (MediaModule.cs) y lo que enseñaba la página, antes del cambio. */
function antes() {
  let sent = null;
  return {
    report(r) {
      let position = r.raw;
      if (r.status === 'playing' && r.updatedAt > 0) {
        const elapsed = (r.timestamp - r.updatedAt) / 1000;
        if (elapsed > 0 && elapsed < 6 * 3600) position += elapsed * r.rate;
      }
      if (r.duration > 0) position = Math.min(position, r.duration);
      const now = { ...r, position };
      if (sent && sent.status === now.status && sent.key === now.key && Math.abs(sent.duration - now.duration) <= 0.5 && Math.abs(sent.rate - now.rate) <= 0.01) {
        const expected = sent.position + (sent.status === 'playing' ? ((now.timestamp - sent.timestamp) / 1000) * sent.rate : 0);
        if (Math.abs(expected - now.position) < 1.5) return;
      }
      sent = now;
    },
    shown: (time) => (sent ? sent.position + (sent.status === 'playing' ? ((time - sent.timestamp) / 1000) * sent.rate : 0) : 0),
  };
}

/** Lo de ahora: main/media-clock.js y la corrección suave de song-clock.js. */
function ahora(songClock) {
  const clock = createMediaClock();
  let media = null;
  return {
    report(r) {
      const { position, timestamp, moved } = clock.update({ app: 'app', ...r });
      const next = { title: r.key, artist: '', status: r.status, rate: r.rate, duration: r.duration, position, timestamp };
      if (media && !moved && media.status === next.status) return;
      media = { ...next, ...songClock.settleDrift(media, next, r.timestamp) };
    },
    shown: (time) => (media ? songClock.songPositionAt(media, time) : 0),
  };
}

/**
 * Cómo cuenta la posición cada app. on: con qué sucesos vuelve a decir dónde va;
 * every: cada cuánto lo repite; read: qué número dice; stamp: qué hora le pone.
 */
const APPS = {
  'solo al pausar o saltar': { on: ['track', 'pause', 'seek'] },
  'cada 5 s, exacta': { on: ['track', 'pause', 'play', 'seek', 'rate'], every: 5000 },
  'cada segundo, exacta': { on: ['track', 'pause', 'play', 'seek', 'rate'], every: 1000 },
  'cada segundo, sin decimales': { on: ['track', 'pause', 'play', 'seek', 'rate'], every: 1013, read: Math.floor },
  'hora de medida vieja': { on: ['track', 'pause', 'play', 'seek', 'rate'], every: 3000, stamp: (time) => time - 1200 },
  'sin hora de medida': { on: ['track', 'pause', 'play', 'seek', 'rate'], every: 3000, stamp: () => 0 },
  'casi nunca avisa': { on: ['track', 'seek'] },
};

/** Corre una canción con una app y devuelve el error (s) en cada momento en que se oye. */
function simular({ events, app, vista, until, settle = 400 }) {
  const song = createSong(events);
  const read = app.read || ((value) => value);
  const stamp = app.stamp || ((time) => time);
  let raw = 0; let updatedAt = 0; let timelineAt = 0; let statusAt = 0; let mediaAt = 0; let flushAt = 0;
  let nextTick = app.every ? app.every : Infinity;
  const queue = [...events].sort((a, b) => a.at - b.at);
  const errors = [];
  const quiet = (time) => events.some((event) => time >= event.at && time < event.at + settle);
  const wake = (time) => { if (!flushAt) flushAt = time + DEBOUNCE; };
  const tell = (time) => { raw = Math.round(read(song(time).position) * 1000) / 1000; updatedAt = stamp(time); timelineAt = time; wake(time); };
  for (let time = 0; time <= until; time += 10) {
    while (queue.length && queue[0].at <= time) {
      const event = queue.shift();
      if (event.type === 'track') { mediaAt ||= time; statusAt ||= time; wake(time); }
      if (['play', 'pause', 'rate'].includes(event.type)) { statusAt ||= time; wake(time); }
      if (app.on.includes(event.type) && !(event.type === 'track' && event.silent)) tell(time);
    }
    if (time >= nextTick) { nextTick += app.every; if (song(time).playing) tell(time); }
    if (flushAt && time >= flushAt) {
      const now = song(time);
      vista.report({
        key: `Canción ${now.track}`, status: now.playing ? 'playing' : 'paused', rate: now.speed, duration: now.duration,
        raw, updatedAt, timelineAt, statusAt, mediaAt, timestamp: time,
      });
      flushAt = 0; timelineAt = 0; statusAt = 0; mediaAt = 0;
    }
    const now = song(time);
    if (now.rate && !quiet(time)) errors.push({ time, error: vista.shown(time) - now.position });
  }
  return errors;
}

module.exports = { APPS, simular, antes, ahora, createSong };
