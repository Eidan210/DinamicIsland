// =============================================================================
//  main/hey-michi-card.js — Lo que la isla enseña cuando Hey Michi termina
// -----------------------------------------------------------------------------
//  Separa la respuesta en partes: lo importante (title), los datos (sub) y de qué
//  va (kind), para que la tarjeta no sea una frase larga. Sin Electron: se prueba solo.
//    { kind, tone, title, sub: [], icon?, day?, paused? }
// =============================================================================

const DAY = 86_400_000;
const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
/** Sin el punto final: en la tarjeta cada dato va en su renglón. «p. m.» se queda igual. */
const bare = (text) => String(text || '').trim().replace(/(?<![ap]\. m|\.)\.$/, '');

/** «hoy», «mañana», «el jueves 31», «el 5 de enero» (con el año solo si está lejos). */
function dayWords(at, today) {
  const days = Math.round((at - today) / DAY);
  if (days === 0) return 'hoy';
  if (days === 1) return 'mañana';
  if (days > 1 && days < 7) return `el ${WEEKDAYS[at.getDay()]} ${at.getDate()}`;
  const far = Math.abs(days) > 180 && at.getFullYear() !== today.getFullYear();
  return `el ${at.getDate()} de ${MONTHS[at.getMonth()]}${far ? ` de ${at.getFullYear()}` : ''}`;
}

/** «17:00» → «a las 5:00 p. m.» o «a las 17:00», según tu ajuste de hora. */
function hourWords(time, hour12) {
  const [hour, minute] = time.split(':').map(Number);
  const shown = hour12 ? hour % 12 || 12 : hour;
  return `a la${shown === 1 ? '' : 's'} ${shown}:${String(minute).padStart(2, '0')}${hour12 ? (hour < 12 ? ' a. m.' : ' p. m.') : ''}`;
}

/** Cuándo es una tarea, en palabras, y el día para la hojita del calendario. Sin fecha es de hoy: así se guarda. */
function whenWords({ date, time }, now, hour12 = false) {
  const base = new Date(now);
  const today = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  const [y, m, d] = String(date || '').split('-').map(Number);
  const at = date ? new Date(y, m - 1, d) : today;
  return { text: `${dayWords(at, today)}${time ? ` ${hourWords(time, hour12)}` : ''}`, day: at.getDate() };
}

/** «Pagar el arriendo» + «el 5 de enero» → la tarjeta y la frase que se oye y queda en la campana. */
function taskCard(action, now, hour12) {
  const when = whenWords(action, now, hour12);
  return {
    reply: `Tarea creada: ${bare(action.text)}, para ${when.text}${when.text.endsWith('.') ? '' : '.'}`,
    card: { kind: 'task', title: action.text, sub: [`Tarea para ${when.text}`], icon: 'dia', day: when.day },
  };
}

function findCard({ results }) {
  const [first, ...rest] = results;
  const others = rest.slice(0, 2).map((item) => item.name).join(', ');
  return {
    kind: 'file', title: first.name, icon: 'carpeta',
    sub: [`En ${first.folder}. Te lo enseño en el Explorador`, ...(rest.length ? [`También: ${others}${rest.length > 2 ? '…' : ''}`] : [])],
  };
}

/** Temporizadores y alarmas ya dicen lo suyo en dos partes (lo mismo que su aviso). */
function timerCard(action, said, reply) {
  if (!said?.title) return cardFor(reply, 'timer');
  const icon = said.done === false ? null : action.command === 'alarm' ? 'campana' : action.command === 'start' ? 'reloj' : null;
  return { kind: 'timer', title: said.title, sub: said.sub ? [said.sub] : [], ...(icon ? { icon } : {}), ...(action.command === 'pause' ? { paused: true } : {}) };
}

/**
 * Cualquier otra respuesta. Si algo no salió, el motivo va aparte: «No te oí. Di «Hey Michi»…»
 * se lee como «No te oí» y, debajo, qué hacer.
 */
function cardFor(reply, kind = 'ok') {
  const text = String(reply || '').trim();
  const split = /^((?:No|Eso no) [^.:]{2,40})[.:] (.+)$/.exec(text);
  // una respuesta larga de la IA que empieza por «No…» se deja entera
  if (split && kind !== 'answer' && split[2].length <= 90) return { kind, title: split[1], sub: [capital(bare(split[2]))] };
  // varias frases seguidas son un texto: conserva sus puntos
  return { kind, title: /[.!?] \S/.test(text.replace(/[ap]\. m\./g, '')) ? text : bare(text), sub: [] };
}

module.exports = { whenWords, taskCard, findCard, timerCard, cardFor, capital };
