'use strict';

// =============================================================================
//  main/computer-process.js — Que el programa de la IA se cierre de verdad
// -----------------------------------------------------------------------------
//  «Usar mi PC» abre un programa (claude o agy) que trabaja por detrás. Aquí:
//    • se cierra con todo lo que abrió y se COMPRUEBA que ya no está: la isla no
//      dice «ya está cerrado» hasta que Windows lo confirma;
//    • se apunta cuál es y a qué hora empezó. Si Michi se cierra a medias, al
//      volver a abrir lo busca y lo cierra (solo si coinciden el nombre y la hora:
//      Windows reparte otra vez los números de los que ya cerraron).
// =============================================================================

const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { randomUUID } = require('node:crypto');

const HELPER_MS = 6000; // el ayudante lo intenta tres veces, un segundo cada una
const CHECK_MS = 1500;
const FILE = 'pc-abierto.json';

const defaultDeps = {
  platform: () => process.platform,
  helper: () => require('./helper'),
  dir: () => require('./ai-chat').getChatDir(),
  execFile,
  log: (text) => { try { require('./diag-log').diag('usar-mi-pc', text); } catch {} },
  now: () => Date.now(),
};
let deps = { ...defaultDeps };
const waiting = new Map(); // id → resolve
let listening = false;

const file = () => path.join(deps.dir(), FILE);
const exited = (child) => !child || !child.pid || child.exitCode !== null || Boolean(child.signalCode);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Le pide al ayudante de Windows que cierre un proceso. null: no se pudo preguntar. */
function askHelper(request) {
  const helper = deps.helper();
  if (deps.platform() !== 'win32' || helper.getHelperStatus() !== 'ok') return Promise.resolve(null);
  if (!listening) {
    listening = true;
    helper.onHelperMessage('proc-close', (message) => {
      const done = waiting.get(message.id);
      waiting.delete(message.id);
      done?.(message);
    });
  }
  return new Promise((resolve) => {
    const id = randomUUID();
    const timer = setTimeout(() => { waiting.delete(id); resolve(null); }, HELPER_MS);
    timer.unref?.();
    waiting.set(id, (message) => { clearTimeout(timer); resolve(message); });
    helper.sendToHelper(`proc-close ${JSON.stringify({ id, ...request })}`);
  });
}

/** El camino de siempre: taskkill con sus hijos (o una señal fuera de Windows), y se mira si cerró. */
async function closeByHand(child, attempt = 1) {
  if (exited(child)) return true;
  if (deps.platform() === 'win32') await new Promise((resolve) => deps.execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }, () => resolve()));
  else child.kill(attempt === 1 ? 'SIGTERM' : 'SIGKILL');
  for (let left = CHECK_MS; left > 0 && !exited(child); left -= 50) await wait(50);
  return exited(child) || (attempt < 2 ? closeByHand(child, attempt + 1) : false);
}

/** Cierra el programa y lo que abrió. true: comprobado, no queda nada. */
async function close(child) {
  if (exited(child)) { forget(child); return true; }
  const answer = await askHelper({ pid: child.pid });
  // «no lo encuentro» también es que ya cerró; si no se pudo preguntar o quedó algo, a mano
  let ok = answer?.ok === true;
  if (!ok) ok = await closeByHand(child);
  if (ok) forget(child);
  else deps.log(`no se pudo cerrar el programa de la IA (proceso ${child.pid}, quedan ${answer?.left ?? '?'})`);
  return ok;
}

/** Se acaba de abrir: queda apuntado hasta que se compruebe que cerró. */
function remember(child, name, provider) {
  if (!child?.pid) return;
  try { fs.writeFileSync(file(), JSON.stringify({ pid: child.pid, name: path.basename(String(name || '')), started: deps.now(), who: provider === 'claude' ? 'Claude' : 'Gemini' })); } catch {}
  child.once?.('close', () => forget(child));
}

function forget(child) {
  try {
    if (child?.pid && JSON.parse(fs.readFileSync(file(), 'utf8')).pid !== child.pid) return;
    fs.rmSync(file(), { force: true });
  } catch {}
}

/** Al arrancar: ¿quedó algo abierto de la vez anterior? Devuelve quién era («Claude») si se cerró algo. */
async function closeLeftovers() {
  let left;
  try { left = JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { return ''; }
  if (!Number.isSafeInteger(left?.pid) || !Number.isFinite(left.started) || !left.name) { forget(); return ''; }
  const answer = await askHelper({ pid: left.pid, name: left.name, started: left.started });
  if (!answer) return ''; // sin ayudante no se puede comprobar de quién es: no se toca
  if (!answer.ok) { deps.log(`sigue abierto lo de la vez anterior (proceso ${left.pid})`); return ''; }
  forget();
  if (!answer.found) return '';
  deps.log('se cerró lo que quedó abierto de la vez anterior');
  return left.who === 'Gemini' ? 'Gemini' : 'Claude';
}

function configureForTests(overrides) {
  deps = overrides ? { ...defaultDeps, ...overrides } : { ...defaultDeps };
  listening = false;
  waiting.clear();
}

module.exports = { close, remember, forget, closeLeftovers, configureForTests };
