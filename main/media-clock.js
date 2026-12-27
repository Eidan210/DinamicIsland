// =============================================================================
//  main/media-clock.js — Por dónde va la canción de verdad
// -----------------------------------------------------------------------------
//  Windows no dice la posición "de ahora": dice la última que contó la app y
//  cuándo la contó. Entre un aviso y otro la calculamos nosotros, y ahí es donde
//  la letra se atrasaba o se adelantaba:
//
//    • Al seguir tras una pausa, o al cambiar de velocidad, muchas apps no
//      vuelven a contar su posición: el tiempo de la pausa no se debe sumar.
//    • La canción a veces arranca tarde (mientras carga). El aviso siguiente
//      trae la posición buena y hay que hacerle caso, aunque cambie poco.
//    • Algunas apps solo cuentan segundos enteros: 12 quiere decir "entre 12 y
//      13". Con varios avisos se sabe dónde, dentro de ese segundo.
//    • Otras repiten la posición vieja, o no dicen cuándo la midieron.
//
//  Módulo puro (sin Electron ni relojes propios): recibe avisos y devuelve la
//  posición. No sondea nada. Quien la pinta suaviza las correcciones pequeñas
//  (renderer/modules/song-clock.js).
// =============================================================================

'use strict';

const JUMP_S = 1.5; // a partir de aquí no es un desfase: es un salto (o una repetición)
const DEADBAND_S = 0.06; // por debajo no se nota: no movemos nada
const WHOLE_DEADBAND_S = 0.12; // lo mismo, para las apps que cuentan segundos enteros
const WHOLE_SAMPLES = 120; // avisos que se comparan entre sí en esas apps
const WHOLE_SURE_S = 0.5; // con menos duda que esto, vamos al centro de lo posible
const STALE_STAMP_MS = 400; // una hora de medida más vieja que esto, en un aviso recién llegado, no vale
const MAX_AGE_MS = 6 * 3600 * 1000;
const SEEK_GUARD_MS = 900; // tras saltar desde Michi, un aviso con la posición vieja llega tarde
const SKIP_GUARD_MS = 5000; // tras pasar de canción desde Michi

const finite = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);
const isWhole = (seconds) => Math.abs(seconds - Math.round(seconds)) < 0.0015;

function createMediaClock() {
  let s = null; // lo que sabemos de la sesión actual

  /** Posición (en segundos) en el instante `at`, sin recortar. */
  const at = (time) => (s ? s.position + (s.playing ? ((time - s.at) / 1000) * s.rate : 0) : 0);
  const clamp = (seconds) => Math.max(0, s.duration > 0 ? Math.min(seconds, s.duration) : seconds);

  function anchor(position, time) {
    s.position = position;
    s.at = time;
  }

  /** Un instante que vino en el aviso, si tiene sentido; si no, 0. */
  function moment(value, now) {
    const time = finite(value);
    return time > 0 && time <= now + 1000 && now - time < MAX_AGE_MS ? Math.min(time, now) : 0;
  }

  /** ¿Cuándo era cierta la posición de este aviso? */
  function measuredAt(report, now) {
    const stamp = moment(report.updatedAt, now);
    const event = moment(report.timelineAt, now);
    // Si el aviso acaba de llegar pero dice que se midió hace rato, la app no puso bien la hora.
    if (event && (!stamp || event - stamp > STALE_STAMP_MS)) return event;
    return stamp || now;
  }

  /** ¿La app solo cuenta segundos enteros? (se aprende de sus últimos avisos) */
  function learnWhole(raw) {
    if (raw > 0.0015) {
      s.whole.push(isWhole(raw));
      if (s.whole.length > 6) s.whole.shift();
    }
    return s.whole.length >= 2 && s.whole.filter(Boolean).length / s.whole.length >= 0.8;
  }

  /**
   * Cada aviso entero acota la posición a un segundo: la buena está donde
   * coinciden todos. Devuelve cuánto hay que mover nuestra cuenta.
   */
  function wholeCorrection(raw, time) {
    const offset = raw - (time / 1000) * s.rate;
    s.samples.push({ offset });
    if (s.samples.length > WHOLE_SAMPLES) s.samples.shift();
    let low;
    let high;
    for (;;) {
      const offsets = s.samples.map((sample) => sample.offset);
      low = Math.max(...offsets);
      high = Math.min(...offsets) + 1;
      if (low <= high || s.samples.length === 1) break;
      s.samples.shift(); // ya no cuadran: la canción se paró un momento, manda lo reciente
    }
    const mine = s.position - (s.at / 1000) * s.rate;
    // Aún hay mucha duda: solo corregimos lo que seguro está mal.
    const target = high - low > WHOLE_SURE_S ? Math.min(Math.max(mine, low), high) : (low + high) / 2;
    return Math.abs(target - mine) < WHOLE_DEADBAND_S ? 0 : target - mine;
  }

  function start(report, now) {
    s = {
      app: report.app, key: report.key, status: report.status, playing: report.status === 'playing',
      rate: report.rate, duration: report.duration, raw: report.raw, updatedAt: finite(report.updatedAt),
      position: 0, at: now, now, whole: [], samples: [], repeats: 0, seek: null, skipUntil: 0,
    };
    const time = measuredAt({ ...report, timelineAt: 0 }, now); // aún no sabemos si es reciente
    anchor(report.raw + (s.playing ? ((now - time) / 1000) * s.rate : 0), now);
    learnWhole(report.raw);
    if (s.playing) s.samples.push({ offset: report.raw - (time / 1000) * s.rate });
  }

  /** Una posición nueva de la app. Devuelve true si movió nuestra cuenta. */
  function takePosition(report, now, change) {
    let time = measuredAt(report, now);
    let raw = report.raw;
    const whole = learnWhole(raw);
    // Medida antes de pausar, seguir o cambiar de velocidad: la llevamos hasta ese momento.
    if (change && time < change.time) {
      if (change.wasPlaying) raw += ((change.time - time) / 1000) * change.rate;
      time = change.time;
    }
    const error = raw - at(time);

    if (s.seek && now < s.seek.until) {
      const before = s.seek.position + (s.seek.playing ? ((time - s.seek.at) / 1000) * s.rate : 0);
      if (Math.abs(error) >= JUMP_S && Math.abs(raw - before) < JUMP_S) return false;
    }
    // La misma posición otra vez mientras suena: la app no la volvió a medir. Si insiste, está parada.
    if (report.raw === s.raw && s.playing && report.raw > 0.05 && error < -0.25) {
      s.repeats += 1;
      if (s.repeats < 3 && !(whole && error > -1)) return false;
    } else s.repeats = 0;

    if (Math.abs(error) >= JUMP_S) {
      s.samples = whole && s.playing ? [{ offset: raw - (time / 1000) * s.rate }] : [];
      anchor(raw, time);
      return true;
    }
    if (whole) {
      // En pausa, 12 sigue queriendo decir "entre 12 y 13": si ya estamos ahí, no se toca.
      const correction = s.playing ? wholeCorrection(raw, time) : (error <= 0.02 && error > -1 ? 0 : error);
      if (!correction) return false;
      anchor(at(now) + correction, now);
      return true;
    }
    if (Math.abs(error) < DEADBAND_S) return false;
    anchor(raw, time);
    return true;
  }

  /**
   * Un aviso del helper: { app, key, status, rate, duration, raw, updatedAt,
   * timelineAt, statusAt, mediaAt, timestamp }. Los tiempos, en ms Unix (0 = no
   * se sabe). Devuelve { position, timestamp, moved }.
   */
  function update(input) {
    const now = finite(input.timestamp);
    const rate = finite(input.rate) > 0 ? finite(input.rate) : 1;
    const report = {
      ...input, rate, raw: Math.max(0, finite(input.raw)), duration: Math.max(0, finite(input.duration)),
      app: String(input.app || ''), key: String(input.key || ''), status: String(input.status || 'none'),
    };
    if (!report.key || report.status === 'none') {
      s = null;
      return { position: report.raw, timestamp: now, moved: true };
    }
    if (!s || s.app !== report.app) {
      start(report, now);
      return { position: clamp(at(now)), timestamp: now, moved: true };
    }

    const playing = report.status === 'playing';
    const fresh = report.raw !== s.raw || finite(report.updatedAt) !== s.updatedAt;
    let moved = false;
    let change = null;
    // Sonar, pausar o cambiar de velocidad: seguimos desde donde íbamos en ese momento.
    if (playing !== s.playing || Math.abs(rate - s.rate) > 0.01) {
      const time = Math.max(s.now, moment(report.statusAt, now) || now);
      change = { time, wasPlaying: s.playing, rate: s.rate };
      anchor(at(time), time);
      s.playing = playing;
      s.rate = rate;
      s.samples = [];
      moved = true;
    }
    if (report.key !== s.key) {
      moved = true;
      // La canción acabó sola (o la pasaste desde Michi) y la app aún no contó la posición de la nueva.
      const ended = s.duration > 0 && at(now) >= s.duration - 2;
      if (!fresh && (ended || now < s.skipUntil)) {
        anchor(0, Math.max(s.now, moment(report.mediaAt, now) || now));
        s.samples = [];
      }
      s.key = report.key;
      s.skipUntil = 0;
      s.seek = null;
    }
    s.duration = report.duration;
    if (fresh) moved = takePosition(report, now, change) || moved;
    s.raw = report.raw;
    s.updatedAt = finite(report.updatedAt);
    s.status = report.status;
    s.now = now;
    return { position: clamp(at(now)), timestamp: now, moved };
  }

  /** Michi pidió saltar a `seconds`: contamos desde ahí sin esperar a la app. */
  function seek(seconds, now) {
    if (!s || !Number.isFinite(seconds)) return;
    s.seek = { position: at(now), at: now, playing: s.playing, until: now + SEEK_GUARD_MS };
    s.samples = [];
    anchor(Math.max(0, seconds), now);
  }

  /** Michi pidió otra canción. */
  function skip(now) {
    if (s) s.skipUntil = now + SKIP_GUARD_MS;
  }

  const positionAt = (now) => (s ? clamp(at(now)) : 0);

  return { update, seek, skip, positionAt };
}

module.exports = { createMediaClock, JUMP_S };
