// =============================================================================
//  main/timers-core.js — Temporizador y alarmas rápidas, sin Electron
// -----------------------------------------------------------------------------
//  Una cuenta aparte del Focus: «10 minutos», «media hora para la siesta»,
//  «alarma a las 7 y media». Aquí se entienden las frases (la voz y la paleta
//  Ctrl+K pasan por hey-michi-core.js), se calcula a qué hora avisa y se
//  escribe lo que se lee en la isla. Lo que cuenta de verdad está en timers.js.
//  Todo son funciones puras: se prueban en cualquier sistema.
// =============================================================================

'use strict';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const MAX_SECONDS = 24 * 3600; // un día: para más, una alarma o una tarea
const MAX_LABEL = 40;
const MAX_TIMERS = 20;
const SNOOZE_MS = 5 * MINUTE; // «+5 min» de una alarma
/** Una alarma ocupa la isla en su última hora; antes espera en la página de Focus. */
const ALARM_SHOW_MS = 60 * MINUTE;
/** Acabó con el equipo dormido o Michi cerrado: hasta este retraso todavía suena; después solo se cuenta. */
const LATE_MS = 5 * MINUTE;
/** Suena y vibra hasta que la tocas, pero no toda la noche… */
const RING_MS = 10 * MINUTE;
/** …y con la isla escondida (un juego o una película a pantalla completa), solo un rato: ya hay notificación. */
const HIDDEN_RING_MS = 20 * SECOND;

const COMMANDS = ['start', 'alarm', 'add', 'cancel', 'pause', 'resume', 'left'];
const RINGING_COMMANDS = ['done', 'repeat']; // solo se entienden mientras algo suena

// -----------------------------------------------------------------------------
//  Números dichos con palabras
// -----------------------------------------------------------------------------

const UNITS = { un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9 };
const NUMBERS = {
  ...UNITS, diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18,
  diecinueve: 19, veinte: 20, veintiun: 21, veintiuno: 21, veintiuna: 21, veintidos: 22, veintitres: 23, veinticuatro: 24,
  veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29, treinta: 30, cuarenta: 40, cincuenta: 50,
  sesenta: 60, setenta: 70, ochenta: 80, noventa: 90, cien: 100, ciento: 100,
};

/** El número que empieza en `words[i]`: [valor, cuántas palabras ocupa] o null. */
function readNumber(words, i) {
  const value = NUMBERS[words[i]];
  if (value === undefined) return null;
  if (words[i] === 'ciento') {
    const rest = readNumber(words, i + 1);
    return rest && rest[0] < 100 ? [100 + rest[0], 1 + rest[1]] : [100, 1];
  }
  if (value >= 30 && value < 100 && words[i + 1] === 'y' && UNITS[words[i + 2]]) return [value + UNITS[words[i + 2]], 3];
  return [value, 1];
}

/**
 * Las palabras con los números en cifras, apuntando de dónde sale cada una:
 * «cuarenta y cinco minutos» → «45 minutos». Así el nombre («para dos pizzas») se recupera tal como se dijo.
 */
function digits(text) {
  const words = String(text || '').split(' ').filter(Boolean);
  const out = [];
  for (let i = 0; i < words.length; i++) {
    const number = readNumber(words, i);
    if (!number) { out.push({ w: words[i], from: i, to: i + 1 }); continue; }
    out.push({ w: String(number[0]), from: i, to: i + number[1] });
    i += number[1] - 1;
  }
  return { words, out, text: out.map((token) => token.w).join(' ') };
}

/** El trozo [start, end) del texto con cifras, con las palabras que se dijeron. */
function spoken(read, start, end) {
  let at = 0;
  let from = -1;
  let to = -1;
  for (const token of read.out) {
    if (at >= start && at + token.w.length <= end) { if (from < 0) from = token.from; to = token.to; }
    at += token.w.length + 1;
  }
  return from < 0 ? '' : read.words.slice(from, to).join(' ');
}

/** «1.5 horas» o «2,5 min» → «90 minutos»: al quitar la puntuación, el decimal se perdía. */
function spellDecimals(text) {
  return String(text || '').replace(/(\d{1,3})[.,](\d{1,2})\s*(horas?|hrs?|h|minutos?|mins?|m)\b/gi, (all, whole, part, unit) => {
    const value = Number(`${whole}.${part}`);
    return /^h/i.test(unit) ? `${Math.round(value * 60)} minutos` : `${Math.round(value * 60)} segundos`;
  });
}

// -----------------------------------------------------------------------------
//  Cuánto dura
// -----------------------------------------------------------------------------

const H = '(?:horas?|hrs?|h)';
const M = '(?:minutos?|minutitos?|mins?|m)';
const S = '(?:segundos?|segs?|s)';
const DURATIONS = [
  [new RegExp(`\\b(\\d{1,2}):(\\d{2}) ?(?:${H}|${M})\\b`), (m) => (/m(?:in|$)/.test(m[0]) ? Number(m[1]) * 60 + Number(m[2]) : Number(m[1]) * 3600 + Number(m[2]) * 60)],
  [/\b3 cuartos de hora\b/, () => 2700],
  [/\b(?:1 )?cuarto de hora\b/, () => 900],
  [/\bmedia hora\b/, () => 1800],
  [/\bmedia horita\b/, () => 1800],
  [/\bhora y (media|cuarto)\b/, (m) => (m[1] === 'media' ? 5400 : 4500)],
  [/\b(\d{1,2})h(\d{2})\b/, (m) => Number(m[1]) * 3600 + Number(m[2]) * 60],
  [new RegExp(`\\b(\\d{1,3}) ?${H}\\b(?: y (media|cuarto|3 cuartos)\\b| (?:y |con )?(\\d{1,2})(?: ?${M})?\\b(?! ?${S}\\b)(?!:))?`),
    (m) => Number(m[1]) * 3600 + (m[2] ? { media: 1800, cuarto: 900, '3 cuartos': 2700 }[m[2]] : 0) + Number(m[3] || 0) * 60],
  [/\bmedio minuto\b/, () => 30],
  [/\bminuto y medio\b/, () => 90],
  [new RegExp(`\\b(\\d{1,4}) ?${M}\\b(?: y (medio|media)\\b| (?:y |con )?(\\d{1,2})(?: ?${S})?\\b(?! ?(?:${H}|${M})\\b)(?!:))?`),
    (m) => Number(m[1]) * 60 + (m[2] ? 30 : 0) + Number(m[3] || 0)],
  [new RegExp(`\\b1 par de (horas|minutos)\\b`), (m) => (m[1] === 'horas' ? 7200 : 120)],
  [new RegExp(`\\b(\\d{1,5}) ?${S}\\b`), (m) => Number(m[1])],
];

/** La primera duración de la frase: { seconds, start, end } o null. */
function readDuration(text, max = MAX_SECONDS) {
  let best = null;
  for (const [pattern, seconds] of DURATIONS) {
    const match = pattern.exec(text);
    if (!match) continue;
    const found = { seconds: seconds(match), start: match.index, end: match.index + match[0].length };
    if (!best || found.start < best.start || (found.start === best.start && found.end > best.end)) best = found;
  }
  return best && best.seconds > 0 && best.seconds <= max ? best : null;
}

// -----------------------------------------------------------------------------
//  A qué hora
// -----------------------------------------------------------------------------

const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
const pad = (n) => String(n).padStart(2, '0');
const isoDate = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

/**
 * «a las 7», «a las 7 y media de la tarde», «a las 17:30», «a las 8 menos cuarto», «al mediodia».
 * `either`: no dijiste si es de la mañana o de la tarde (vale la más próxima).
 */
function readClock(text) {
  const noon = /\b(?:a |al |a el |para (?:el )?)?(mediodia|medianoche|la medianoche)\b/.exec(text);
  if (noon) return { time: /medianoche/.test(noon[1]) ? '00:00' : '12:00', either: false, start: noon.index, end: noon.index + noon[0].length };
  const match = /\b(?:a|para|de|desde|sobre)? ?las? (\d{1,2})(?::(\d{2})| y (media|cuarto|\d{1,2})(?: minutos)?| menos (cuarto|\d{1,2})(?: minutos)?| (\d{2}))?(?: ?(?:horas|hrs|hs|h)\b)?(?: en punto)?(?: ?(am|pm|a m|p m)\b| (?:de la |en la |por la )(manana|tarde|noche|madrugada)\b| del (mediodia|dia)\b)?/.exec(text)
    || /\b(\d{1,2}):(\d{2})()()()(?: ?(am|pm|a m|p m)\b| (?:de la |en la |por la )(manana|tarde|noche|madrugada)\b| del (mediodia|dia)\b)?/.exec(text)
    || /\b(\d{1,2})()()()() ?(am|pm|a m|p m)\b()()/.exec(text);
  if (!match) return null;
  let hour = Number(match[1]);
  let minute = 0;
  if (match[2]) minute = Number(match[2]);
  else if (match[3]) minute = { media: 30, cuarto: 15 }[match[3]] ?? Number(match[3]);
  else if (match[4]) minute = -({ cuarto: 15 }[match[4]] ?? Number(match[4]));
  else if (match[5]) minute = Number(match[5]);
  if (hour > 24 || Math.abs(minute) > 59) return null;
  const half = String(match[6] || '').replace(' ', '');
  let part = match[7] || (match[8] ? 'tarde' : '');
  const apart = !half && !part && /\b(?:(?:por|en|de) la|esta) (manana|tarde|noche|madrugada)\b/.exec(text);
  if (apart) part = apart[1];
  const twelve = hour >= 1 && hour <= 12; // «las 7» puede ser de la mañana o de la tarde; «las 19» no
  if (twelve) {
    if (half === 'pm' || part === 'tarde' || part === 'noche') hour = part === 'noche' && hour === 12 ? 0 : hour === 12 ? 12 : hour + 12;
    else if (half === 'am' || part === 'manana' || part === 'madrugada') hour = hour === 12 ? 0 : hour;
  }
  const total = (((hour % 24) * 60 + minute) + 1440) % 1440;
  return {
    time: `${pad(Math.floor(total / 60))}:${pad(total % 60)}`,
    either: twelve && !half && !part && !(match[1].length === 2 && match[1].startsWith('0')),
    start: match.index,
    end: match.index + match[0].length,
    ...(apart ? { also: [apart.index, apart.index + apart[0].length] } : {}),
  };
}

/** «mañana», «pasado mañana», «hoy», «el lunes» → { date, start, end } o null. */
function readDay(text, now) {
  const rules = [[/\bpasado manana\b/, 2], [/(?<!(?:la|esta) )\bmanana\b/, 1], [/\bhoy\b/, 0]];
  const day = (days, match) => {
    const date = new Date(now);
    date.setDate(date.getDate() + days);
    return { date: isoDate(date), days, start: match.index, end: match.index + match[0].length };
  };
  for (const [pattern, days] of rules) {
    const match = pattern.exec(text);
    if (match) return day(days, match);
  }
  const week = /\b(?:(?:para |de )?(?:el |este |proximo ))*(domingo|lunes|martes|miercoles|jueves|viernes|sabado)\b(?: que viene| proximo)?/.exec(text);
  if (!week) return null;
  const ahead = (WEEKDAYS.indexOf(week[1]) - new Date(now).getDay() + 7) % 7;
  return day(ahead, week);
}

/**
 * El próximo momento en que toca esa hora. Sin decir si es de la mañana o de la tarde, vale la más próxima:
 * a las 4 de la tarde, «alarma a las 7» es a las 7 de hoy por la tarde; a las 11 de la noche, a las 7 de mañana.
 */
function nextAt({ time, either = false, date = null }, now = Date.now()) {
  const [hour, minute] = String(time).split(':').map(Number);
  const base = new Date(now);
  if (date) {
    const [year, month, day] = date.split('-').map(Number);
    base.setFullYear(year, month - 1, day);
  }
  const hours = either ? [hour % 12, (hour % 12) + 12] : [hour];
  const at = (h, days) => new Date(base.getFullYear(), base.getMonth(), base.getDate() + days, h, minute, 0, 0).getTime();
  const today = hours.map((h) => at(h, 0)).filter((ms) => ms > now);
  if (today.length) return Math.min(...today);
  // esa hora de ese día ya pasó: con fecha dicha, la misma semana que viene no se adivina; se pone para el día siguiente
  return Math.min(...hours.map((h) => at(h, 1)));
}

// -----------------------------------------------------------------------------
//  La frase entera
// -----------------------------------------------------------------------------

const NOUN = '(?:temporizador|temporizadora|timer|taimer|cuenta atras|cuenta regresiva|cronometro|minutero|reloj)';
const VERB = '(?:pon|ponme|poner|ponle|crea|creame|crear|inicia|iniciar|empieza|empezar|arranca|activa|activar|programa|programame|programar|haz|hazme|quiero|dame|cuenta|cuentame|marca|mide|necesito|configura)';
const ART = '(?:1|el|la|otro|otra|mi|nuevo|nueva)';
// «avísame», «me avisas», «quiero que me avises», «puedes avisarme»…
const REMIND = '(?:(?:quiero que |necesito que |puedes |podrias |por favor )?(?:me )?(?:recuerdame|recuerdas|recuerdes|recordarme|avisame|avisa|avisas|avises|avisarme|notificame|despiertame|despierta|despiertas|despiertes|despertarme|levantame|levantas|levantes|levantarme))';
const LINK = '(?:para|de|del|que diga|llamad[oa]|que se llame|con (?:el )?nombre(?: de)?|con etiqueta)';
// un nombre no puede ser otra orden ni una pregunta
const NOT_LABEL = /\b(?:musica|cancion|focus|foco|pomodoro|concentracion|segundos?|minutos?|horas?|que|cuanto|cuantos|cuantas|como|donde|cual|porque)\b/;

function cleanLabel(fragment) {
  const label = String(fragment || '').trim()
    // «en 10 minutos avísame», «en 10 minutos recuérdame sacar la basura»
    .replace(new RegExp(`^${REMIND}(?: |$)`), '')
    .replace(/^(?:(?:que (?:me )?|para |de |del |el |la |los |las |mi |mis |un |una |sobre )+)/, '')
    .replace(/ (?:por favor|porfa|gracias|ya|ahora)$/, '')
    .replace(/^(?:por favor|porfa|gracias|ya|ahora|solo|nada mas)$/, '')
    .replace(/ (?:para|de|en|a|el|la|y|con|dentro)$/, '')
    .trim();
  return label;
}

/** El nombre que va detrás: «para la pasta» → «pasta». null si lo que sobra no es un nombre. */
function readLabel(read, start, end) {
  const plain = read.text.slice(start, end).trim();
  if (!plain || /^(?:por favor|porfa|gracias|ya|ahora|solo)$/.test(plain)) return '';
  const linked = new RegExp(`^${LINK} `).exec(`${plain} `);
  const from = start + read.text.slice(start, end).indexOf(plain) + (linked ? linked[0].length : 0);
  const label = cleanLabel(spoken(read, from, end));
  if (!label) return '';
  if (NOT_LABEL.test(label)) return null;
  // sin «para», solo un nombre corto: «10 minutos pasta»
  if (!linked && label.split(' ').length > 3) return null;
  return label;
}

/** Quitar, pausar, seguir, sumar o preguntar cuánto queda. */
function parseControl(text, read) {
  const things = `(${NOUN}(?:es|s)?|alarmas?|despertador)`;
  const cancel = new RegExp(`^(?:cancela|cancelar|cancelame|quita|quitar|quitame|borra|borrar|elimina|eliminar|para|parar|deten|detener|apaga|apagar|termina|terminar|desactiva|desactivar|silencia|calla)`
    + `((?: (?:todos|todas|el|la|los|las|mi|mis|ese|esa))*) ${things}(?: (?:de|del|para|llamad[oa]) (.+))?$`).exec(text);
  if (cancel) {
    const kind = /alarma|despertador/.test(cancel[2]) ? 'alarm' : 'timer';
    const rest = cancel[3] || '';
    // «la alarma de las 7», «el temporizador de 10 minutos», «el temporizador de la pasta»
    const clock = kind === 'alarm' && rest ? readClock(`a ${rest.startsWith('la') ? rest : `las ${rest}`}`) : null;
    const length = !clock && rest ? readDuration(rest) : null;
    const whole = length && length.start === 0 && length.end === rest.length;
    return {
      action: 'timer', command: 'cancel', kind, all: /todos|todas/.test(cancel[1]) || /s$/.test(cancel[2]),
      label: clock || whole ? '' : cleanLabel(rest), ...(clock ? { time: clock.time, either: clock.either } : {}), ...(whole ? { seconds: length.seconds } : {}),
    };
  }
  const pause = new RegExp(`^(pausa|pausar|congela|reanuda|reanudar|continua|continuar|reactiva|sigue)(?: (?:con|el|la|mi))* ${NOUN}(?: (?:de|del|para) (.+))?$`).exec(text);
  if (pause) return { action: 'timer', command: /^(?:pausa|pausar|congela)$/.test(pause[1]) ? 'pause' : 'resume', label: cleanLabel(pause[2]) };
  if (new RegExp(`^cuanto (?:tiempo )?(?:me |le |nos )?(?:falta|queda)(?: (?:para|al|a|a el|a la|del|de|en|el|la|mi))*(?: (?:${NOUN}|alarma|despertador)(?: (?:de|del|para) (.+))?)?$`).test(text)) {
    const label = new RegExp(`(?:${NOUN}|alarma|despertador) (?:de|del|para) (.+)$`).exec(text);
    return { action: 'timer', command: 'left', label: cleanLabel(label?.[1]) };
  }
  // «5 minutos más», «suma 5 minutos al temporizador (de la pasta)»
  const duration = readDuration(read.text);
  if (!duration) return null;
  const pre = read.text.slice(0, duration.start).trim();
  const post = read.text.slice(duration.end).trim();
  const plus = /^(?:suma|sumale|sumar|agrega|agregale|agregar|anade|anadele|anadir|aumenta|aumentale|dale|ponle)$/.test(pre);
  const to = new RegExp(`^(?:mas)?(?: ?(?:al|a el|a la|en el) (?:${NOUN}|alarma)(?: (?:de|del|para) (.+))?)?$`).exec(post);
  if (to && (plus || (/^mas\b/.test(post) && (!pre || new RegExp(`^${VERB}$`).test(pre))))) {
    return { action: 'timer', command: 'add', seconds: duration.seconds, label: cleanLabel(to[1]) };
  }
  return null;
}

/** «alarma a las 7 para levantarme», «despiértame mañana a las 6 y media», «avísame a las 5 de la tarde». */
function parseAlarm(read, now) {
  const text = read.text;
  const intro = new RegExp(`^(?:(?:${VERB}(?: ${ART})* )?(?:nueva )?(?:alarma|despertador)|(?!(?:me )?(?:recu|reco))${REMIND})\\b`).exec(text);
  // «mañana a las 7 despiértame»: el verbo al final
  const outro = intro ? null : new RegExp(` (?!(?:me )?(?:recu|reco))${REMIND}$`).exec(text);
  if (!intro && !outro) return null;
  const clock = readClock(text);
  if (!clock) return null;
  if (/\b(?:todos los dias|todas las (?:mananas|tardes|noches)|cada dia|diariamente|entre semana|(?:los|cada) (?:lunes|martes|miercoles|jueves|viernes|sabados?|domingos?|fines? de semana))\b/.test(text)) {
    return { action: 'answer', text: 'Mis alarmas suenan una sola vez. Dime el día y la hora, por ejemplo «alarma mañana a las 7».' };
  }
  // lo que queda al quitar la entrada, el día y la hora es el nombre
  const day = readDay(text.slice(0, clock.start) + ' '.repeat(clock.end - clock.start) + text.slice(clock.end), now);
  const used = [intro ? [0, intro[0].length] : [outro.index, text.length], [clock.start, clock.end], ...(clock.also ? [clock.also] : []), ...(day ? [[day.start, day.end]] : [])]
    .sort((a, b) => a[0] - b[0]);
  const gaps = [];
  let at = 0;
  for (const [from, to] of [...used, [text.length, text.length]]) {
    if (from > at && !/^(?: |para|el|de|a|en|y|dia|la|las|al)*$/.test(text.slice(at, from))) gaps.push([at, from]);
    at = Math.max(at, to);
  }
  if (gaps.length > 1) return null;
  const label = gaps.length ? readLabel(read, gaps[0][0], gaps[0][1]) : '';
  if (label === null) return null;
  return { action: 'timer', command: 'alarm', time: clock.time, either: clock.either, date: day?.date || null, label };
}

/** «10 minutos», «pon un temporizador de media hora para la siesta», «avísame en 5 minutos», «recuérdame en 20 minutos sacar la ropa». */
function parseStart(read) {
  const text = read.text;
  // «temporizador 5», «temporizador de 5 para el té»: minutos
  const bare = new RegExp(`^(?:${VERB} )?(?:${ART} )*${NOUN} (?:de |en )?(\\d{1,3})(?: ${LINK} .+)?$`).exec(text);
  if (bare && Number(bare[1]) >= 1) {
    const from = text.indexOf(bare[1], bare[0].search(/ \d/)) + bare[1].length;
    const name = readLabel(read, from, text.length);
    return name === null ? null : { action: 'timer', command: 'start', seconds: Number(bare[1]) * 60, label: name };
  }
  const duration = readDuration(text);
  if (!duration) return null;
  let pre = text.slice(0, duration.start).trim();
  const remind = new RegExp(`^${REMIND}\\b(?: (.+?))??(?: (?:en|dentro de|pasados?|cuando pasen))?$`).exec(pre);
  if (remind) {
    const post = readLabel(read, duration.end, text.length);
    if (post === null) return null;
    let before = '';
    if (remind[1]) {
      const start = pre.indexOf(remind[1]);
      before = cleanLabel(spoken(read, start, start + remind[1].length));
    }
    if (before && post) return null;
    // «recuérdame 10 minutos antes…» no es una cuenta: hace falta «en» o «dentro de»
    if (!/ (?:en|dentro de|pasados?|cuando pasen)$/.test(` ${pre}`)) return null;
    return { action: 'timer', command: 'start', seconds: duration.seconds, label: post || before };
  }
  pre = pre.replace(/(?:(?:^| )(?:de|en|por|a|para|con|dentro|durante))+$/, '').trim();
  let label = '';
  if (pre) {
    const known = new RegExp(`^(?:${VERB})?(?: ?${ART})*(?: ?nuevo)?(?: ?(?:${NOUN}|alarma))?(?: ?${LINK} (.+))?$`).exec(pre)
      // «temporizador pasta 10 minutos»
      || new RegExp(`^(?:${VERB} )?(?:${ART} )*${NOUN} ((?:\\S+ ){0,2}\\S+)$`).exec(pre);
    if (!known) return null;
    if (known[1]) {
      const start = pre.lastIndexOf(known[1]);
      label = cleanLabel(spoken(read, start, start + known[1].length));
      if (NOT_LABEL.test(label)) return null;
    }
  }
  const post = readLabel(read, duration.end, text.length);
  if (post === null || (post && label)) return null;
  return { action: 'timer', command: 'start', seconds: duration.seconds, label: post || label };
}

/**
 * Una frase ya normalizada (sin tildes ni signos) → la acción, o null si no va de temporizadores.
 * `label` sale con las palabras que se dijeron: hey-michi-core le devuelve sus tildes.
 */
function parseTimer(text, { now = Date.now() } = {}) {
  const read = digits(text);
  if (!read.text) return null;
  return parseControl(read.text, read) || parseAlarm(read, now) || parseStart(read) || askMissing(read.text);
}

/** «pon un temporizador», «pon una alarma», «temporizador de 30 horas»: falta un dato y se dice cuál. */
function askMissing(text) {
  const asked = new RegExp(`^(?:${VERB} )?(?:${ART} )*(${NOUN}|alarma|despertador)(?: nuevo| nueva)?(?: (?:de |en )?(\\d.*))?$`).exec(text);
  if (!asked) return null;
  const alarm = /alarma|despertador/.test(asked[1]);
  if (asked[2]) return !alarm && readDuration(asked[2], Infinity) ? { action: 'answer', text: 'Cuento hasta 24 horas. Para más tiempo, pídeme una alarma con el día y la hora.' } : null;
  return { action: 'answer', text: alarm ? '¿A qué hora? Dime, por ejemplo, «alarma a las 7».' : '¿De cuánto? Dime, por ejemplo, «10 minutos para la pasta».' };
}

/** Lo que se dice cuando está sonando: «para», «ya», «listo», «repite». */
function parseRinging(text) {
  if (/^(?:ya|ya esta|ya voy|listo|para|parar|basta|silencio|silencia(?:l[oa])?|calla|callate|cancela|cancelar|detente|detener|deten(?:lo|la)?|paral[oa]|apaga(?:l[oa])?|quital[oa]|ok|okay|vale|gracias|entendido|nada)(?: (?:ya|gracias|michi))?$/.test(text)) return { action: 'timer', command: 'done' };
  if (/^(?:repite|repitelo|repetir|otra vez|de nuevo|otro igual|vuelve a contar)$/.test(text)) return { action: 'timer', command: 'repeat' };
  if (/^(?:pospon|posponer|posponla|posponlo|aplaza|aplazala|un rato mas|un poco mas|dejame dormir)(?: (?:la alarma|el temporizador|un poco|un rato))?$/.test(text)) return { action: 'timer', command: 'add', seconds: SNOOZE_MS / SECOND, label: '' };
  return null;
}

// -----------------------------------------------------------------------------
//  Revisar una acción (también las que propone la IA)
// -----------------------------------------------------------------------------

function cleanText(value, max) {
  if (typeof value !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
}

const capital = (text) => (text ? text.charAt(0).toUpperCase() + text.slice(1) : '');
const isTime = (value) => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
const isSeconds = (value) => Number.isFinite(value) && Math.round(value) >= 1 && Math.round(value) <= MAX_SECONDS;

/** La acción limpia, o null si le falta algo. */
function validateTimer(raw) {
  if (!raw || (!COMMANDS.includes(raw.command) && !RINGING_COMMANDS.includes(raw.command))) return null;
  const label = capital(cleanText(raw.label ?? raw.text, MAX_LABEL));
  const base = { action: 'timer', command: raw.command, label };
  if (raw.command === 'start' || raw.command === 'add') {
    const seconds = typeof raw.seconds === 'string' && raw.seconds.trim() ? Number(raw.seconds) : raw.seconds;
    return isSeconds(seconds) ? { ...base, seconds: Math.round(seconds) } : null;
  }
  if (raw.command === 'alarm') {
    if (!isTime(raw.time)) return null;
    const date = typeof raw.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.date) ? raw.date : null;
    return { ...base, time: raw.time, either: raw.either === true, date };
  }
  if (raw.command === 'cancel') {
    return {
      ...base, kind: raw.kind === 'alarm' ? 'alarm' : raw.kind === 'timer' ? 'timer' : '', all: raw.all === true,
      ...(isTime(raw.time) ? { time: raw.time, either: raw.either === true } : {}),
      ...(isSeconds(raw.seconds) ? { seconds: Math.round(raw.seconds) } : {}),
    };
  }
  return base;
}

// -----------------------------------------------------------------------------
//  Lo que se lee
// -----------------------------------------------------------------------------

/** 600 → «10 min»; 5400 → «1 h 30 min»; 90 → «1 min 30 s». */
function durationText(seconds) {
  const total = Math.max(0, Math.round(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return [h ? `${h} h` : '', m ? `${m} min` : '', s && !h ? `${s} s` : ''].filter(Boolean).join(' ') || '0 s';
}

/** 600 → «10 minutos»; 5400 → «1 hora y 30 minutos». Para lo que Michi dice en voz alta. */
function durationWords(seconds) {
  const total = Math.max(0, Math.round(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const say = (n, one, many) => (n ? `${n} ${n === 1 ? one : many}` : '');
  const parts = [say(h, 'hora', 'horas'), say(m, 'minuto', 'minutos'), h ? '' : say(s, 'segundo', 'segundos')].filter(Boolean);
  return parts.join(' y ') || '0 segundos';
}

/** 347 s → «5:47»; 3907 → «1:05:07». */
function countText(ms) {
  const total = Math.max(0, Math.ceil(ms / SECOND));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  return `${h ? `${h}:${pad(m)}` : m}:${pad(total % 60)}`;
}

/** La hora como el reloj de la isla: «4:28». Con `half`, en 12 horas dice si es a. m. o p. m. */
function clockText(ms, hour12, half = false) {
  const date = new Date(ms);
  const hour = date.getHours();
  const minute = pad(date.getMinutes());
  if (!hour12) return `${hour}:${minute}`;
  return `${hour % 12 || 12}:${minute}${half ? (hour < 12 ? ' a. m.' : ' p. m.') : ''}`;
}

/** «a las 4:28» o «a la 1:05». */
function atText(ms, hour12, half = false) {
  const text = clockText(ms, hour12, half);
  return `a ${/^1:/.test(text) ? 'la' : 'las'} ${text}`;
}

/** Días de calendario entre dos momentos (0 = hoy). */
function daysAhead(ms, now) {
  const a = new Date(now);
  const b = new Date(ms);
  return Math.round((new Date(b.getFullYear(), b.getMonth(), b.getDate()) - new Date(a.getFullYear(), a.getMonth(), a.getDate())) / DAY);
}

function dayText(ms, now) {
  const days = daysAhead(ms, now);
  if (days <= 0) return '';
  if (days === 1) return 'mañana';
  if (days < 7) return `el ${['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'][new Date(ms).getDay()]}`;
  return `el ${new Date(ms).getDate()}/${new Date(ms).getMonth() + 1}`;
}

/** El nombre de una cuenta: «Pasta · 10 min», «Temporizador · 10 min», «Alarma · 7:00 a. m.». */
function labelOf(timer, hour12 = false) {
  if (timer.kind === 'alarm') return `${timer.label || 'Alarma'} · ${clockText(timer.at ?? timer.endsAt, hour12, true)}`;
  return `${timer.label || 'Temporizador'} · ${durationText(timer.durationMs / SECOND)}`;
}

/** Al pedirlo: qué entendió Michi y a qué hora avisa. */
function confirmText(timer, now, hour12 = false) {
  if (timer.kind === 'alarm') {
    const day = dayText(timer.endsAt, now);
    // redondeado al minuto: «faltan 8 h 32 min»
    const left = durationText(Math.max(1, Math.round((timer.endsAt - now) / MINUTE)) * 60);
    return {
      title: timer.label ? `${timer.label} · ${clockText(timer.endsAt, hour12, true)}` : `Alarma ${atText(timer.endsAt, hour12, true)}`,
      sub: day ? `${capital(day)} · faltan ${left}` : `Suena en ${left}`,
    };
  }
  const day = dayText(timer.endsAt, now);
  const seconds = timer.durationMs / SECOND;
  return {
    title: timer.label ? labelOf(timer, hour12) : `Temporizador de ${durationText(seconds)}`,
    sub: seconds < 60 ? `Te aviso en ${durationText(seconds)}` : `Te aviso ${day ? `${day} ` : ''}${atText(timer.endsAt, hour12)}`,
  };
}

/** Cuánto le queda (ms). Las que suenan, 0. */
function leftOf(timer, now = Date.now()) {
  if (timer.status === 'ringing') return 0;
  return Math.max(0, timer.status === 'paused' ? timer.remainingMs : timer.endsAt - now);
}

// -----------------------------------------------------------------------------
//  Lo guardado en el disco
// -----------------------------------------------------------------------------

/** Un temporizador guardado, revisado. null si no se entiende. */
function cleanTimer(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const kind = raw.kind === 'alarm' ? 'alarm' : 'timer';
  const status = ['running', 'paused', 'ringing'].includes(raw.status) ? raw.status : 'running';
  const durationMs = Number(raw.durationMs);
  const endsAt = Number(raw.endsAt);
  const remainingMs = Number(raw.remainingMs);
  if (typeof raw.id !== 'string' || !/^[a-z0-9]{1,24}$/.test(raw.id)) return null;
  if (!Number.isFinite(durationMs) || durationMs < SECOND || durationMs > 400 * DAY) return null;
  if (status === 'paused' ? !(remainingMs > 0) || kind === 'alarm' : !(endsAt > 0)) return null;
  return {
    id: raw.id,
    kind,
    label: cleanText(raw.label, MAX_LABEL),
    durationMs,
    totalMs: Math.max(durationMs, Number(raw.totalMs) || 0),
    status,
    endsAt: status === 'paused' ? null : endsAt,
    remainingMs: status === 'paused' ? remainingMs : null,
    createdAt: Number(raw.createdAt) || 0,
    ...(kind === 'alarm' ? { at: Number(raw.at) > 0 ? Number(raw.at) : endsAt } : {}),
  };
}

function cleanStored(data) {
  const list = Array.isArray(data?.timers) ? data.timers.map(cleanTimer).filter(Boolean) : [];
  const seen = new Set();
  return list.filter((timer) => !seen.has(timer.id) && seen.add(timer.id)).slice(0, MAX_TIMERS);
}

/** Las que cuentan, por orden: primero las que suenan, luego la que antes termina y al final las pausadas. */
function sortTimers(list) {
  const rank = { ringing: 0, running: 1, paused: 2 };
  return [...list].sort((a, b) => rank[a.status] - rank[b.status]
    || (a.status === 'paused' ? a.remainingMs - b.remainingMs : a.endsAt - b.endsAt));
}

module.exports = {
  SECOND, MINUTE, HOUR, MAX_SECONDS, MAX_TIMERS, SNOOZE_MS, ALARM_SHOW_MS, LATE_MS, RING_MS, HIDDEN_RING_MS, COMMANDS,
  digits, spellDecimals, readDuration, readClock, readDay, nextAt, parseTimer, validateTimer,
  durationText, durationWords, countText, clockText, atText, dayText, labelOf, confirmText, leftOf, cleanTimer, cleanStored, sortTimers, parseRinging,
};
