// =============================================================================
//  main/plus/gamer-core.js — Modo gamer (Premium): las reglas, sin Electron
// -----------------------------------------------------------------------------
//  Mientras juegas (un juego conocido delante o cualquier app a pantalla
//  completa), los avisos de Michi no bajan a la isla: se quedan en el centro
//  de avisos y al terminar sale uno solo con lo que llegó y cuánto jugaste.
//  Las llamadas, los avisos de peligro y los del propio modo gamer sí pasan.
// =============================================================================

'use strict';

// Ejecutables de juegos populares (sin .exe, en minúsculas). La lista de
// MODO BESTIA PRO, si la tienes, se suma a esta.
const KNOWN_GAMES = new Set([
  'valorant-win64-shipping', 'cs2', 'csgo', 'fortniteclient-win64-shipping', 'leagueoflegends', 'league of legends',
  'minecraft.windows', 'gta5', 'gta5_enhanced', 'rocketleague', 'overwatch', 'eldenring', 'r5apex', 'dota2',
  'robloxplayerbeta', 'genshinimpact', 'cod', 'modernwarfare', 'rainbowsix', 'pubg', 'tslgame', 'fc25', 'fc26',
  'rdr2', 'cyberpunk2077', 'witcher3', 'hollow_knight', 'deadbydaylight-win64-shipping', 'marvel-win64-shipping',
  'destiny2', 'warframe.x64', 'helldivers2', 'baldur\'s gate 3', 'bg3', 'bg3_dx11', 'palworld-win64-shipping',
]);
const PASS_KINDS = new Set(['call', 'calls', 'gamer', 'error']);
const GRACE_MS = 60 * 1000;
const MIN_REPORT_MIN = 5;

const clean = (value, length = 80) => typeof value === 'string' ? value.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, length) : '';
const procName = value => clean(value).replace(/\.exe$/i, '').toLowerCase();

function isGame(rawName, extra = []) {
  const name = procName(rawName);
  if (!name) return false;
  return KNOWN_GAMES.has(name) || (Array.isArray(extra) && extra.includes(name));
}

function newSession() {
  return { active: false, game: '', since: 0, lastSeen: 0, held: [] };
}

/**
 * Avanza el estado. `seen` dice qué hay delante ahora:
 * { game: 'Valorant' | '', fullscreen: boolean }.
 * Devuelve { started, ended, summary } para que la capa de Electron avise.
 */
function step(session, { now, enabled, game = '', fullscreen = false }) {
  const playing = enabled && (Boolean(game) || fullscreen);
  if (playing) {
    const started = !session.active;
    if (started) Object.assign(session, { active: true, game: '', since: now, held: [] });
    if (game && !session.game) session.game = game;
    session.lastSeen = now;
    return { started, ended: false, summary: null };
  }
  if (!session.active) return { started: false, ended: false, summary: null };
  if (enabled && now - session.lastSeen < GRACE_MS) return { started: false, ended: false, summary: null };
  const summary = endSummary(session, session.lastSeen);
  Object.assign(session, newSession());
  return { started: false, ended: true, summary };
}

/** ¿Este aviso espera a que termines de jugar? */
function shouldHold(notice, session) {
  if (!session?.active || !notice?.alert) return false;
  if (notice.tone === 'danger' || PASS_KINDS.has(notice.kind)) return false;
  return true;
}

function hold(session, notice) {
  if (session.held.length < 20) session.held.push(clean(notice.title, 60));
}

function formatDuration(minutes) {
  const total = Math.max(0, Math.round(minutes));
  if (total < 60) return `${total} min`;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

function endSummary(session, endAt) {
  const minutes = (endAt - session.since) / 60000;
  const count = session.held.length;
  if (!count && (!session.game || minutes < MIN_REPORT_MIN)) return null;
  const title = session.game && minutes >= MIN_REPORT_MIN ? `Jugaste ${formatDuration(minutes)} de ${session.game}` : 'Ya puedes ver tus avisos';
  if (!count) return { title, text: 'No llegó ningún aviso mientras jugabas' };
  const names = session.held.slice(0, 3).map((t) => `«${t}»`).join(', ');
  const more = count > 3 ? ` y ${count - 3} más` : '';
  return { title, text: `${count === 1 ? 'Llegó 1 aviso' : `Llegaron ${count} avisos`}: ${names}${more}` };
}

/** Suma minutos de juego al día. `totals` = { day, minutes, warned }. */
function addPlaytime(totals, day, minutes) {
  const t = totals && totals.day === day ? totals : { day, minutes: 0, warned: false };
  t.minutes += Math.max(0, minutes);
  return t;
}

function limitReached(totals, limit) {
  return Boolean(limit > 0 && totals && !totals.warned && totals.minutes >= limit);
}

function limitMessage(limit) {
  return { title: `Llevas ${formatDuration(limit)} jugando hoy`, text: 'Buen momento para una pausa, estirarte y tomar agua' };
}

module.exports = {
  KNOWN_GAMES, GRACE_MS, isGame, procName, newSession, step, shouldHold, hold, formatDuration, endSummary,
  addPlaytime, limitReached, limitMessage,
};
