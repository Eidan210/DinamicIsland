// =============================================================================
//  main/plus/mood-core.js — Michi con personalidad (Premium): reglas puras
// -----------------------------------------------------------------------------
//  Michi reacciona a lo que haces, sin leer nada de lo que escribes:
//    • La app que tienes delante (solo su nombre de proceso): programar,
//      estudiar, jugar, navegar, diseñar o charlar. Un gesto corto, como mucho
//      uno cada 20 min por tipo, para que no canse.
//    • Tus commits: Michi mira el registro de git (.git/logs/HEAD) de las
//      carpetas que elijas en la Casa y celebra cada «commit» nuevo.
//    • Tarde en la noche (de 11:30 p. m. a 4 a. m.) bosteza una vez por noche.
//  Dormirse cuando no usas el PC ya lo hace main/idle.js.
// =============================================================================

'use strict';

const COOLDOWN_MS = 20 * 60 * 1000;
const MAX_REPOS = 10;

const APPS = {
  code: ['code', 'code - insiders', 'cursor', 'devenv', 'idea64', 'idea', 'pycharm64', 'webstorm64', 'rider64', 'clion64',
    'sublime_text', 'notepad++', 'windowsterminal', 'wt', 'cmd', 'powershell', 'pwsh', 'zed', 'android studio', 'studio64', 'antigravity'],
  study: ['notion', 'obsidian', 'onenote', 'winword', 'acrord32', 'acrobat', 'anki', 'zotero'],
  browse: ['chrome', 'msedge', 'firefox', 'opera', 'brave', 'vivaldi', 'arc'],
  design: ['figma', 'photoshop', 'illustrator', 'blender', 'canva', 'afterfx', 'premiere pro', 'resolve'],
  chat: ['discord', 'whatsapp', 'telegram', 'slack', 'teams', 'ms-teams', 'zoom'],
};

// Frases cortas para el aviso (solo commits y noche); los gestos no llevan texto.
const LINES = {
  commit: ['¡Commit hecho!', '¡Otro commit más!', '¡Así se avanza!', '¡Bien ahí!'],
  late: ['Ya es tarde. ¿Lo dejamos por hoy?', 'Michi tiene sueño… y tú también deberías descansar.'],
};

const clean = (value, length = 120) => typeof value === 'string' ? value.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, length) : '';
const procName = (value) => clean(value, 80).replace(/\.exe$/i, '').toLowerCase();

/** Tipo de app por su nombre de proceso, o '' si no la conocemos. Los juegos los decide gamer-core. */
function categorize(rawName, { isGame = () => false } = {}) {
  const name = procName(rawName);
  if (!name) return '';
  if (isGame(name)) return 'game';
  for (const [kind, list] of Object.entries(APPS)) if (list.includes(name)) return kind;
  return '';
}

function newState() {
  return { category: '', last: {}, lateNight: '' };
}

/**
 * Cambió la app de delante. Devuelve { kind } si toca un gesto o null.
 * Solo reacciona al ENTRAR en un tipo nuevo y como mucho una vez cada 20 min por tipo.
 */
function onCategory(state, category, now) {
  const previous = state.category;
  state.category = category;
  if (!category || category === previous) return null;
  if (now - (state.last[category] || 0) < COOLDOWN_MS) return null;
  state.last[category] = now;
  return { kind: category };
}

function nightKey(date) {
  // La noche del 11 al 12 cuenta como la del 11 aunque ya sea la 1 a. m.
  const d = new Date(date.getTime() - 5 * 60 * 60 * 1000);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

/** ¿Toca bostezar? Una vez por noche, entre 11:30 p. m. y 4 a. m. */
function lateNight(state, nowMs) {
  const date = new Date(nowMs);
  const minutes = date.getHours() * 60 + date.getMinutes();
  if (!(minutes >= 23 * 60 + 30 || minutes < 4 * 60)) return null;
  const key = nightKey(date);
  if (state.lateNight === key) return null;
  state.lateNight = key;
  return { kind: 'late', text: LINES.late[date.getDate() % LINES.late.length] };
}

/**
 * Una línea de .git/logs/HEAD: «<viejo> <nuevo> Nombre <correo> 1700000000 -0500\tcommit: mensaje».
 * Devuelve { hash, message } si es un commit nuevo (no amend, ni checkout, ni pull).
 */
function parseReflogLine(line) {
  if (typeof line !== 'string') return null;
  const tab = line.indexOf('\t');
  if (tab < 0) return null;
  const head = line.slice(0, tab).split(' ');
  const hash = head[1] || '';
  if (!/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(hash)) return null;
  const match = /^commit(?: \((initial|merge)\))?: (.*)$/.exec(line.slice(tab + 1));
  if (!match) return null;
  return { hash, message: clean(match[2], 100) };
}

/** Las líneas completas nuevas de un reflog que creció de `fromBytes` a ahora. */
function newCommits(text, fromBytes) {
  if (typeof text !== 'string') return [];
  const fresh = Buffer.from(text, 'utf8').subarray(Math.max(0, fromBytes)).toString('utf8');
  return fresh.split('\n').map(parseReflogLine).filter(Boolean);
}

function commitNotice(repoName, commit, count = 0, lines = '') {
  return {
    title: commit.message || 'Commit sin mensaje',
    text: [`${clean(repoName, 40) || 'tu proyecto'}${lines ? `  ${lines}` : ''}`, LINES.commit[count % LINES.commit.length]].join(' · '),
  };
}

/** Carpetas de proyecto: rutas únicas, sin caracteres de control, hasta 10. */
function cleanRepos(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    const value = clean(raw, 400);
    const key = value.toLowerCase();
    if (!value || seen.has(key)) continue;
    seen.add(key);
    out.push(value);
    if (out.length >= MAX_REPOS) break;
  }
  return out;
}

module.exports = { APPS, LINES, COOLDOWN_MS, MAX_REPOS, categorize, newState, onCategory, lateNight, parseReflogLine, newCommits, commitNotice, cleanRepos };
