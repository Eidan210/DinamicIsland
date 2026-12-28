'use strict';

// =============================================================================
//  main/plus/commits-core.js — Racha de GitHub (Premium), la lógica
// -----------------------------------------------------------------------------
//  Un día cuenta si ese día escribiste algún commit en tus carpetas de proyecto,
//  como los cuadritos de tu perfil. La racha son los días seguidos y hoy no la
//  rompe hasta que acaba. No es la racha de estudio (streak-core.js): esa sale
//  de tus minutos de Focus.
//  Vale el día en que se escribió el commit, no el de la última reescritura: un
//  rebase no borra los días de antes.
//  Sin Electron: lo prueba test/racha-github.test.js.
// =============================================================================

const DAY_MS = 86_400_000;
const RECENT_DAYS = 8; // lo que se vuelve a leer en cada vuelta
const HEAT_WEEKS = 13; // la cuadrícula: las semanas completas que se enseñan, además de esta
const WINDOWS = [100, 400, 4000]; // cuánto se mira atrás; se amplía solo si la racha llega hasta el borde
const FRESH_MS = 5 * 60_000; // un commit de hace más no se acaba de hacer: llegó de otro equipo con un «pull»
const DEFAULT_HOUR = 21;

const pad = (n) => String(n).padStart(2, '0');

/** El día de aquí al que pertenece un momento: «2026-12-22». */
function dayKey(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** La medianoche con la que empieza el día de `ms`, `days` días después (o antes). Con el calendario, que no todos los días duran 24 h. */
function dayStart(ms, days = 0) {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days).getTime();
}

/** Hora del aviso: de 7 a 11 p. m.; -1 es «nunca». */
function cleanHour(value) {
  const n = Math.round(Number(value));
  if (n === -1) return -1;
  return Number.isFinite(n) && n >= 19 && n <= 23 ? n : DEFAULT_HOUR;
}

/** El correo con el que firmas ahí, de «Nombre <correo> 1797923022 -0500» (git var GIT_AUTHOR_IDENT). */
const emailOf = (ident) => /<([^<>\s]+)>/.exec(String(ident || ''))?.[1] || '';

/**
 * Los commits de una persona desde hace `days` días, en todas las ramas. Fuera lo que git guarda como
 * commit sin serlo (los stash y las notas). El correo va tal cual, sin que sus puntos valgan por cualquier letra.
 */
function logArgs(repo, email, now, days) {
  return ['-C', repo, 'log', '--exclude=refs/stash', '--exclude=refs/notes/*', '--all', '--fixed-strings', '--regexp-ignore-case',
    `--author=<${email}>`, `--since=${dayKey(dayStart(now, 1 - days))}T00:00:00`, '--no-show-signature', '--format=%H %at %s'];
}

/** Las líneas de un commit. Sin los programas que el proyecto tenga puestos para comparar: aquí solo se cuenta. */
function statArgs(repo, hash) {
  return ['-C', repo, 'log', '-1', '--first-parent', '-m', '--shortstat', '--no-ext-diff', '--no-textconv', '--no-show-signature', '--format=', hash];
}

/** « 3 files changed, 124 insertions(+), 18 deletions(-)» → { added, removed } */
function parseStat(text) {
  const n = (word) => Number(new RegExp(`(\\d+) ${word}`).exec(String(text || ''))?.[1] || 0);
  return { added: n('insertion'), removed: n('deletion') };
}

/**
 * «huella segundos asunto» por línea → [{ at, id, hash }]. El mismo trabajo copiado (un rebase sin subir, un cherry-pick,
 * otra copia del proyecto) conserva la hora en que se escribió y su asunto: con eso se cuenta una vez.
 */
function parseLog(text) {
  const out = [];
  for (const line of String(text || '').split('\n')) {
    const match = /^([0-9a-f]{40,64}) (\d{1,12}) (.*)$/.exec(line);
    if (match) out.push({ at: Number(match[2]) * 1000, id: `${match[2]} ${match[3].trim().slice(0, 200)}`, hash: match[1] });
  }
  return out;
}

/** Lo mismo desde el registro de la carpeta (.git/logs/HEAD), por si este equipo no tiene git: los commits hechos aquí. */
function parseReflog(text, since = 0) {
  const out = [];
  for (const line of String(text || '').split('\n')) {
    const match = /^[0-9a-f]+ ([0-9a-f]+) .*> (\d{1,12}) [+-]\d{4}\tcommit(?: \((?:initial|merge|cherry-pick)\))?: (.*)$/.exec(line);
    if (match && Number(match[2]) * 1000 >= since) out.push({ at: Number(match[2]) * 1000, id: `${match[2]} ${match[3].trim().slice(0, 200)}`, hash: match[1] });
  }
  return out;
}

/** El primer día de la cuadrícula: un domingo, como en tu perfil de GitHub. */
const heatStart = (now) => dayStart(now, -HEAT_WEEKS * 7 - new Date(now).getDay());

/** Commits por día → el verde de cada cuadrito (0 a 4). Un día suelto con muchísimos no apaga a los demás. */
function levels(counts) {
  const busy = counts.filter((n) => n > 0).sort((a, b) => a - b);
  const top = Math.max(4, busy[Math.floor((busy.length - 1) * 0.9)] || 0);
  return counts.map((n) => Math.min(4, Math.ceil((n * 4) / top)));
}

/**
 * Lo que enseña la isla, con todas las carpetas juntas. Cada una trae `days` (todos los días con commits que se
 * conocen) y `commits` (id → { at, hash }, los que caben en la cuadrícula: mandan sobre `days`).
 */
function summarize(repos, now) {
  const today = dayKey(now);
  const from = heatStart(now);
  const all = new Map(); // id → { id, at, hash, name }
  const counts = new Map(); // día → commits
  const older = new Set();
  let last = null;
  for (const repo of repos) {
    for (const [id, commit] of repo.commits) if (commit.at >= from && dayKey(commit.at) <= today && !all.has(id)) all.set(id, { id, ...commit, name: repo.name });
    for (const day of repo.days) if (day < dayKey(from)) older.add(day);
  }
  for (const commit of all.values()) {
    const day = dayKey(commit.at);
    counts.set(day, (counts.get(day) || 0) + 1);
    if (!last || commit.at > last.at) last = commit;
  }
  const has = (day) => counts.has(day) || older.has(day);
  const done = counts.get(today) || 0;
  let days = 0;
  for (let back = done ? 0 : 1; has(dayKey(dayStart(now, -back))); back++) days++;
  const names = new Set([...all.values()].filter((commit) => dayKey(commit.at) === today).map((commit) => commit.name));
  return {
    show: repos.length > 0,
    day: today,
    today: done,
    days,
    heat: levels(Array.from({ length: HEAT_WEEKS * 7 + new Date(now).getDay() + 1 }, (_, i) => counts.get(dayKey(dayStart(from, i))) || 0)),
    repo: last?.name || '', // la carpeta con lo último
    more: Math.max(0, names.size - 1), // en cuántas más hubo commits hoy
    last: last && { title: last.id.slice(last.id.indexOf(' ') + 1), repo: last.name, at: last.at, hash: last.hash, added: 0, removed: 0 },
  };
}

/** ¿Toca el aviso de la noche? Una vez al día, a partir de su hora y solo si hoy aún no hay commit. */
function nightDue({ now, hour, told, view }) {
  return Boolean(view?.show) && view.known !== false && hour >= 0 && view.day === dayKey(now) && view.today === 0 && told !== view.day && new Date(now).getHours() >= hour;
}

/** Cuánto falta para volver a mirar: la vuelta normal o, si llega antes, la hora del aviso o la medianoche. */
function nextCheck({ now, hour, told, every }) {
  const midnight = dayStart(now, 1) + 2000 - now;
  const night = hour >= 0 && told !== dayKey(now) ? new Date(now).setHours(hour, 0, 1, 0) - now : 0;
  return Math.max(1000, Math.min(every, midnight, night > 0 ? night : Infinity));
}

const linesText = ({ added, removed }) => [added && `+${added}`, removed && `−${removed}`].filter(Boolean).join(' ');

const daysText = (n) => `${n} ${n === 1 ? 'día' : 'días'}`;

/** El aviso de la noche, para el centro de avisos (la isla dibuja el suyo). */
function nightNotice(view) {
  return { title: 'Aún no hay commit hoy', text: view.days ? `Tu racha de ${daysText(view.days)} se acaba a medianoche.` : 'Con uno antes de medianoche empiezas una racha.' };
}

module.exports = { DAY_MS, RECENT_DAYS, HEAT_WEEKS, WINDOWS, FRESH_MS, DEFAULT_HOUR, dayKey, dayStart, cleanHour, emailOf, logArgs, statArgs, parseStat, parseLog, parseReflog, heatStart, levels, summarize, nightDue, nextCheck, nightNotice, linesText, daysText };
