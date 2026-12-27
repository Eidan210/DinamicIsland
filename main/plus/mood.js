// =============================================================================
//  main/plus/mood.js — Michi con personalidad (Premium)
// -----------------------------------------------------------------------------
//  Junta lo que pasa en el PC y le dice a la isla cómo reaccionar
//  (canal plus:mood). Las reglas están en mood-core.js.
//    • App de delante: el aviso «foreground» del WinHelper (solo el proceso).
//    • Commits: vigila .git/logs/HEAD de las carpetas elegidas en la Casa. Solo
//      lee las líneas nuevas que añade git; nunca el código ni otros archivos.
//      Las mismas carpetas valen para la racha de GitHub (commits.js): aquí se
//      vigilan una sola vez y se le avisa.
//    • Noche: revisa la hora cada 5 min.
//  Cada commit también suma experiencia al Michi (niveles).
// =============================================================================

'use strict';

const core = require('./mood-core');

let deps = null;
function defaultDeps() {
  const fs = require('node:fs');
  const path = require('node:path');
  const { state } = require('../state');
  const helper = require('../helper');
  return {
    now: () => Date.now(),
    settings: () => state.settings || {},
    premium: () => { try { return require('../edition').isPremiumEdition(); } catch { return false; } },
    isGame: (name) => { try { return require('./gamer-core').isGame(name, require('../gaming').getGameNames()); } catch { return false; } },
    onForeground: (fn) => {
      helper.onHelperMessage('foreground', fn);
      helper.onHelperStatus((status) => { if (status === 'ok') helper.sendToHelper('foreground on'); });
      if (helper.getHelperStatus() === 'ok') helper.sendToHelper('foreground on');
    },
    reflogPath: (repo) => path.join(repo, '.git', 'logs', 'HEAD'),
    isRepo: (repo) => { try { return fs.statSync(path.join(repo, '.git')).isDirectory(); } catch { return false; } },
    size: (file) => { try { return fs.statSync(file).size; } catch { return -1; } },
    readTail: (file, from) => {
      try {
        const size = fs.statSync(file).size;
        if (size <= from) return '';
        const length = Math.min(size - from, 64 * 1024);
        const buffer = Buffer.alloc(length);
        const fd = fs.openSync(file, 'r');
        try { fs.readSync(fd, buffer, 0, length, from); } finally { fs.closeSync(fd); }
        return buffer.toString('utf8');
      } catch { return ''; }
    },
    watch: (file, fn) => fs.watch(path.dirname(file), { persistent: false }, (event, name) => { if (!name || name === 'HEAD') fn(); }),
    basename: (p) => path.basename(p),
    pickFolder: async () => {
      const { dialog, BrowserWindow } = require('electron');
      const result = await dialog.showOpenDialog(BrowserWindow.getFocusedWindow() || undefined, {
        title: 'Elige la carpeta de un proyecto con git', properties: ['openDirectory'],
      });
      return result.canceled ? '' : (result.filePaths[0] || '');
    },
    saveSettings: (values) => require('../config').saveSettings(values),
    applySettings: (values) => { state.settings = require('../config').validateSettings({ ...state.settings, ...values }); },
    award: (reason, amount, key) => { try { require('./xp').award(reason, amount, key); } catch { } },
    addNotice: require('../notices').addNotice,
    streak: { sync: () => require('./commits').syncCommits(), changed: () => require('./commits').onCommit(), lines: (repo, hash) => require('./commits').linesText(repo, hash) },
    send: (channel, value) => { try { require('../bridge').sendToRenderer(channel, value); } catch { } },
    setInterval, clearInterval,
  };
}
function d() {
  if (!deps) deps = defaultDeps();
  return deps;
}

let mood = core.newState();
let listening = false;
let nightTimer = null;
const watched = new Map(); // carpeta → { file, offset, watcher }
let commits = 0;

function enabled() {
  return d().premium() && d().settings().michiPersonality !== false;
}

function repos() {
  return core.cleanRepos(d().settings().personalityRepos);
}

/** ¿Hay que vigilar las carpetas? Para celebrar los commits o para la racha. */
function watching() {
  return enabled() || (d().premium() && d().settings().githubStreak !== false);
}

function onForeground(message) {
  if (!enabled()) return;
  const reaction = core.onCategory(mood, core.categorize(message?.rawName, { isGame: d().isGame }), d().now());
  if (reaction) d().send('plus:mood', reaction);
}

function checkNight() {
  if (!enabled() || d().settings().michiLateNight === false) return;
  const reaction = core.lateNight(mood, d().now());
  if (!reaction) return;
  d().send('plus:mood', reaction);
  d().addNotice({ key: 'mood:late', kind: 'mood', variant: 'notch-drop', tone: 'info', title: 'Michi', text: reaction.text, alert: true });
}

/** Lee lo nuevo del reflog de una carpeta y celebra cada commit. */
function checkRepo(repo) {
  const entry = watched.get(repo);
  if (!entry) return [];
  const size = d().size(entry.file);
  if (size < 0) return [];
  if (size < entry.offset) entry.offset = 0; // git reescribió el registro (gc): empezamos de nuevo sin celebrar
  if (size === entry.offset) return [];
  const text = d().readTail(entry.file, entry.offset);
  // Si llegó a medias, solo hasta el último salto de línea.
  const complete = text.slice(0, text.lastIndexOf('\n') + 1);
  entry.offset += Buffer.byteLength(complete, 'utf8');
  d().streak?.changed();
  if (!enabled()) return [];
  const found = core.newCommits(complete, 0);
  for (const commit of found) {
    commits += 1;
    const nth = commits;
    const add = (lines) => d().addNotice({ key: `mood:commit:${commit.hash.slice(0, 12)}`, kind: 'commits', variant: 'notch-drop', tone: 'success', ...core.commitNotice(d().basename(repo), commit, nth, lines) });
    d().send('plus:mood', { kind: 'commit', text: commit.message });
    // con las líneas que añade y quita, en cuanto git las cuente
    const lines = d().streak?.lines?.(repo, commit.hash);
    if (lines) lines.then(add, () => add('')); else add('');
    d().award('commit', 1, commit.hash.slice(0, 12));
  }
  return found;
}

function unwatchAll() {
  for (const entry of watched.values()) { try { entry.watcher?.close(); } catch { } }
  watched.clear();
}

/** Vuelve a mirar la lista de carpetas (al cambiar los ajustes). */
function syncRepos() {
  const want = watching() ? repos() : [];
  for (const [repo, entry] of watched) {
    if (!want.includes(repo)) { try { entry.watcher?.close(); } catch { } watched.delete(repo); }
  }
  for (const repo of want) {
    if (watched.has(repo)) continue;
    const file = d().reflogPath(repo);
    // Empieza al final: lo que ya estaba no se celebra.
    const entry = { file, offset: Math.max(0, d().size(file)), watcher: null };
    watched.set(repo, entry);
    try { entry.watcher = d().watch(file, () => checkRepo(repo)); } catch { }
  }
  d().streak?.sync();
}

function startMood() {
  if (!listening) {
    listening = true;
    d().onForeground(onForeground);
  }
  syncRepos();
  if (!nightTimer) {
    nightTimer = d().setInterval(() => {
      checkNight();
      // Por si fs.watch se perdió un cambio (algunas carpetas de red no avisan).
      for (const repo of watched.keys()) checkRepo(repo);
    }, 5 * 60 * 1000);
    nightTimer.unref?.();
  }
}

function stopMood() {
  if (nightTimer) d().clearInterval(nightTimer);
  nightTimer = null;
  unwatchAll();
}

function describe() {
  return {
    premium: d().premium(),
    enabled: d().settings().michiPersonality !== false,
    repos: repos().map((repo) => ({ path: repo, name: d().basename(repo), ok: d().isRepo(repo) })),
  };
}

async function addRepo() {
  const folder = await d().pickFolder();
  if (!folder) return { ...describe(), cancelled: true };
  if (!d().isRepo(folder)) return { ...describe(), error: 'Esa carpeta no tiene un repositorio de git (falta la carpeta .git).' };
  const list = core.cleanRepos([...repos(), folder]);
  if (list.length === repos().length) return { ...describe(), error: repos().includes(folder) ? 'Esa carpeta ya está en la lista.' : `Puedes vigilar hasta ${core.MAX_REPOS} carpetas.` };
  d().saveSettings({ personalityRepos: list });
  d().applySettings({ personalityRepos: list });
  syncRepos();
  return describe();
}

function removeRepo(folder) {
  const list = repos().filter((repo) => repo !== folder);
  d().saveSettings({ personalityRepos: list });
  d().applySettings({ personalityRepos: list });
  syncRepos();
  return describe();
}

function configureForTests(next) {
  stopMood();
  deps = next;
  mood = core.newState();
  listening = false;
  commits = 0;
}

module.exports = { startMood, stopMood, syncRepos, describe, addRepo, removeRepo, configureForTests, _internal: { onForeground, checkRepo, checkNight, watched } };
