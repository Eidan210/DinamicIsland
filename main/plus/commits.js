// =============================================================================
//  main/plus/commits.js — Racha de GitHub (Premium)
// -----------------------------------------------------------------------------
//  Cuenta tus commits en las carpetas de proyecto que elegiste en la Casa (las
//  mismas de «Michi con personalidad») preguntándole a git, en este equipo: sirve
//  sin internet y con proyectos privados, y nada sale de tu PC. La isla en reposo
//  lleva una estrella en el cielo de Michi, encendida si hoy ya hubo commit, y con cada
//  commit sale una tarjeta con lo que hiciste. Lo que se subió desde otro sitio cuenta
//  en cuanto llega a este PC con un «pull».
//
//  Se mira al arrancar, al hacer un commit (mood.js vigila el registro de git),
//  cada 10 minutos, al despertar el equipo o la isla y a medianoche. Cada día se
//  lee entera una vez; después, solo la última semana. Sin git instalado, se lee
//  el registro que git deja en la carpeta. La lógica está en commits-core.js.
// =============================================================================

'use strict';

const core = require('./commits-core');

const EVERY_MS = 10 * 60 * 1000;
const WAKE_GAP_MS = 60 * 1000; // al volver a usar la isla se mira otra vez, como mucho una vez por minuto
const STAT_MS = 2000; // contar las líneas de un commit gigante no puede retrasar la tarjeta
const COMMIT_WAIT_MS = 500; // git termina de escribir y, si haces varios seguidos, se lee una vez

let deps = null;
function defaultDeps() {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { execFile } = require('node:child_process');
  const { app, powerMonitor } = require('electron');
  const { state } = require('../state');
  const file = () => path.join(app.getPath('userData'), 'plus-commits.json');
  // GitHub Desktop y otros lo instalan fuera de la lista de programas de Windows (PATH)
  const places = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs')]
    .filter(Boolean).map((dir) => path.join(dir, 'Git', 'cmd', 'git.exe'));
  let program = 'git';
  const { GIT_DIR, GIT_WORK_TREE, GIT_INDEX_FILE, ...env } = process.env;
  const run = (args, timeout) => new Promise((resolve) => {
    execFile(program, ['--no-pager', ...args], {
      windowsHide: true, timeout, maxBuffer: 32 * 1024 * 1024,
      cwd: path.dirname(process.execPath), // nunca la carpeta del proyecto: Windows buscaría ahí su propio «git.exe»
      env: { ...env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', GIT_NO_LAZY_FETCH: '1', LC_ALL: 'C' },
    }, (error, stdout) => resolve({ missing: error?.code === 'ENOENT', text: error ? null : stdout }));
  });
  return {
    now: () => Date.now(),
    settings: () => state.settings || {},
    premium: () => { try { return require('../edition').isPremiumEdition(); } catch { return false; } },
    /** Lo que contesta git, o null si no pudo. */
    async git(args, timeout = 15_000) {
      let result = await run(args, timeout);
      if (result.missing && program === 'git') {
        program = places.find((place) => fs.existsSync(place)) || '';
        if (program) result = await run(args, timeout);
      }
      return result.text;
    },
    hasGit: () => program !== '',
    readReflog(repo) {
      try {
        const log = path.join(repo, '.git', 'logs', 'HEAD');
        return fs.statSync(log).size < 32 * 1024 * 1024 ? fs.readFileSync(log, 'utf8') : null;
      } catch { return null; }
    },
    basename: (folder) => path.basename(folder),
    readTold: () => { try { return String(JSON.parse(fs.readFileSync(file(), 'utf8')).told || ''); } catch { return ''; } },
    writeTold: (told) => { try { fs.writeFileSync(file(), JSON.stringify({ version: 1, told })); } catch (error) { console.warn(`[commits] ${error.message}`); } },
    /** La isla no se ve o estás jugando: el aviso espera. */
    away: () => Boolean(state.fullscreenHidden || state.isPaused || require('./gamer').isPlaying() || !state.win || state.win.isDestroyed?.() || !state.win.isVisible?.()),
    notices: require('../notices'),
    send: (channel, value) => { try { require('../bridge').sendToRenderer(channel, value); } catch { } },
    onResume: (fn) => { powerMonitor.on('resume', fn); return () => powerMonitor.removeListener('resume', fn); },
    setTimeout, clearTimeout,
  };
}
function d() {
  if (!deps) deps = defaultDeps();
  return deps;
}

const cache = new Map(); // carpeta → { name, email, days, commits, readOn, span }
let view = null; // lo que enseña la isla (null: apagada o sin carpetas)
let viewOf = ''; // de qué carpetas es
let span = core.WINDOWS[0]; // cuántos días atrás hizo falta mirar
let lastRead = 0;
let timer = null;
let soon = null;
let running = null;
let again = false;
let told = null; // el último día que se avisó por la noche (null: aún no se leyó)
let savedOn = ''; // el último día que se celebró: una vez, aunque deshagas ese commit y hagas otro
let lines = { hash: '', added: 0, removed: 0 }; // las del último commit: se cuentan una vez
let offResume = null;
let started = false;

const repos = () => require('./mood-core').cleanRepos(d().settings().personalityRepos);
const enabled = () => started && d().premium() && d().settings().githubStreak !== false && repos().length > 0;
const hour = () => core.cleanHour(d().settings().githubStreakHour);
const toldOn = () => (told ??= d().readTold());

function publish(next) {
  const changed = JSON.stringify(next) !== JSON.stringify(view);
  view = next;
  if (changed) d().send('plus:commits', view);
}

/** Los commits de una carpeta en los últimos `days` días, o null si no se pudo mirar (un disco de red que no contesta). */
async function commitsOf(repo, entry, now, days) {
  if (d().hasGit()) {
    entry.email ||= core.emailOf(await d().git(['-C', repo, 'var', 'GIT_AUTHOR_IDENT']));
    const text = entry.email ? await d().git(core.logArgs(repo, entry.email, now, days)) : null;
    if (text !== null) return core.parseLog(text);
  }
  const reflog = d().readReflog(repo);
  return reflog === null ? null : core.parseReflog(reflog, core.dayStart(now, 1 - days));
}

/** Todas las carpetas, hasta donde haga falta para saber cuánto dura la racha. */
async function readAll(list, now) {
  const today = core.dayKey(now);
  for (const repo of cache.keys()) if (!list.includes(repo)) cache.delete(repo);
  const seen = new Set();
  for (;;) {
    for (const repo of list) {
      const entry = cache.get(repo) || { name: d().basename(repo), email: '', days: new Set(), commits: new Map(), readOn: '', span: 0 };
      cache.set(repo, entry);
      const whole = entry.readOn !== today || entry.span < span;
      if (!whole && seen.has(repo)) continue;
      if (entry.readOn !== today) entry.email = ''; // por si cambiaste de correo
      const commits = await commitsOf(repo, entry, now, whole ? span : core.RECENT_DAYS);
      if (!commits) continue; // se queda lo que ya se sabía; la próxima vuelta lo vuelve a intentar
      const from = core.heatStart(now), reread = core.dayStart(now, 1 - core.RECENT_DAYS);
      if (whole) Object.assign(entry, { days: new Set(commits.map((commit) => core.dayKey(commit.at))), readOn: today, span });
      // lo de la última semana se cambia por lo que hay ahora; lo de antes se queda
      const kept = whole ? [] : [...entry.commits].filter(([, commit]) => commit.at < reread);
      entry.commits = new Map([...kept, ...commits.filter((commit) => commit.at >= (whole ? from : reread)).map(({ id, at, hash }) => [id, { at, hash }])]);
      seen.add(repo);
    }
    const next = core.summarize([...cache.values()], now);
    // «hoy no hay» solo vale si se pudieron mirar todas las carpetas: si alguna no contestó, no se sabe
    next.known = next.today > 0 || list.every((repo) => cache.get(repo)?.readOn === today);
    const wider = core.WINDOWS.find((days) => days > span);
    if (!wider || next.days < span - 2) return withLines(next);
    span = wider;
  }
}

/** Las líneas que añade y quita un commit. */
async function linesOf(repo, hash) {
  if (lines.hash !== hash) lines = { hash, ...core.parseStat(d().hasGit() ? await d().git(core.statArgs(repo, hash), STAT_MS) : '') };
  return lines;
}
/** Con las del último commit, para la tarjeta. */
async function withLines(next) {
  const repo = next.last && [...cache].find(([, entry]) => [...entry.commits.values()].some((commit) => commit.hash === next.last.hash))?.[0];
  if (!repo) return next;
  const { added, removed } = await linesOf(repo, next.last.hash);
  return { ...next, last: { ...next.last, added, removed } };
}
/** «+124 −18», para el commit que mood.js deja en la lista. */
async function linesText(repo, hash) {
  return core.linesText(await linesOf(repo, hash));
}

/**
 * Acabas de hacer un commit: la isla lo enseña (en la lista lo deja mood.js). El primero del día lleva la racha y sale
 * una vez; los demás, si los quieres todos y son de ahora (no los que trae un «pull» de otro equipo).
 */
function celebrate(now, before) {
  const first = before.today === 0 && savedOn !== view.day;
  const atNight = first && view.days > 1 && (toldOn() === view.day || new Date(now).getHours() >= 19);
  if (before.today === 0) d().notices.clearNotice('commits:night');
  if (first) savedOn = view.day;
  else if (d().settings().githubStreakEach === false || view.last.hash === before.last?.hash || now - view.last.at > core.FRESH_MS) return;
  if (d().settings().doNotDisturb !== true && !d().away()) d().send('plus:commits-saved', { ...view, first, atNight });
}

/** Por la noche, si aún no hay commit. Con «No molestar», jugando o sin isla a la vista espera a la próxima vuelta. */
function tellTonight(now) {
  if (!core.nightDue({ now, hour: hour(), told: toldOn(), view })) return;
  if (d().settings().doNotDisturb === true || d().away()) return;
  told = view.day;
  d().writeTold(told);
  d().notices.addNotice({ key: 'commits:night', kind: 'commits', tone: 'info', alert: true, ...core.nightNotice(view) });
}

async function read() {
  if (!enabled()) {
    cache.clear();
    viewOf = '';
    publish(null);
    return;
  }
  const list = repos();
  const now = d().now();
  const next = await readAll(list, now);
  if (!enabled()) return read(); // se apagó mientras se leía
  lastRead = now;
  const before = viewOf === list.join('|') ? view : null; // con otra carpeta, un commit de hoy no es nuevo
  viewOf = list.join('|');
  publish(next);
  if (before?.day === next.day && next.today > before.today) celebrate(now, before);
  tellTonight(now);
}

/** Vuelve a mirar. Si ya se estaba mirando, se hace otra pasada al acabar: puede haber llegado algo nuevo. */
function refresh() {
  again = true;
  running ||= (async () => {
    while (again) {
      again = false;
      try { await read(); } catch (error) { console.warn(`[commits] ${error.message}`); }
    }
    running = null;
    arm();
  })();
  return running;
}

/** La siguiente vuelta. Apagada no queda ningún reloj andando. */
function arm() {
  d().clearTimeout(timer);
  timer = null;
  if (!enabled()) return;
  timer = d().setTimeout(refresh, core.nextCheck({ now: d().now(), hour: hour(), told: toldOn(), every: EVERY_MS }));
  timer.unref?.();
}

/** Acabas de hacer un commit (lo avisa mood.js). */
function onCommit() {
  if (!enabled()) return;
  d().clearTimeout(soon);
  soon = d().setTimeout(refresh, COMMIT_WAIT_MS);
}

/** Vuelves a usar la isla tras un rato. */
function onWake() {
  if (enabled() && !running && d().now() - lastRead >= WAKE_GAP_MS) void refresh();
}

let settingsKey = '';
/** Cambiaron los ajustes: se vuelve a leer si es otra lista de carpetas o se encendió; si es la hora, solo el reloj. */
function syncCommits() {
  if (!started) return;
  const key = enabled() ? repos().join('|') : '';
  if (key === settingsKey) { if (key && !running) arm(); return; }
  settingsKey = key;
  void refresh();
}

function startCommits() {
  if (started) return;
  started = true;
  offResume = d().onResume(() => { if (enabled()) void refresh(); });
  syncCommits();
}

function stopCommits() {
  if (!started) return;
  started = false;
  settingsKey = '';
  offResume?.();
  d().clearTimeout(timer);
  d().clearTimeout(soon);
  timer = soon = null;
}

function describe() {
  return { premium: d().premium(), enabled: d().settings().githubStreak !== false, ...(view || { show: false }) };
}

function configureForTests(next) {
  stopCommits();
  cache.clear();
  deps = next;
  view = told = null;
  viewOf = savedOn = '';
  lines = { hash: '', added: 0, removed: 0 };
  span = core.WINDOWS[0];
  lastRead = 0;
  running = null;
  again = false;
}

module.exports = { startCommits, stopCommits, syncCommits, onCommit, onWake, refresh, describe, linesText, configureForTests, _internal: { cache, arm } };
