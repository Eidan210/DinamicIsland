'use strict';

const { execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const CODEX_ARGS = Object.freeze([
  'exec', '--json', '--ephemeral', '--ignore-user-config', '--sandbox', 'read-only',
  '--skip-git-repo-check', '--color', 'never', '-c', 'approval_policy=never',
  '-c', 'features.shell_tool=false', '-c', 'features.view_image=false',
  '-c', 'features.apps=false', '-c', 'features.plugins=false', '-c', 'features.hooks=false',
  '-c', 'features.multi_agent=false', '-c', 'features.goals=false',
  '-c', 'web_search=disabled', '-c', 'hide_agent_reasoning=true', '-c', 'project_doc_max_bytes=0',
  '-',
]);

const CODEX_MISSING = 'No encuentro el CLI de Codex. Instálalo e inicia sesión con tu cuenta de ChatGPT para continuar.';
const CODEX_LOGIN = 'Inicia sesión con tu cuenta de ChatGPT mediante codex login y vuelve a intentarlo.';

let lookupPromise;
let lookupUntil = 0;

function executable(file) {
  if (!file) return null;
  const isCmd = /\.(cmd|bat)$/i.test(file);
  if (isCmd && /[%!"\r\n]/.test(file)) return null;
  return { file, isCmd };
}

function installedWindowsCodex() {
  try {
    const home = os.homedir();
    const local = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    const standalone = path.join(home, '.local', 'bin', 'codex.exe');
    const npm = process.env.APPDATA && path.join(process.env.APPDATA, 'npm', 'codex.cmd');
    for (const file of [standalone, npm]) {
      if (file && fs.existsSync(file) && executable(file)) return executable(file);
    }
    // El escritorio de Codex puede guardar su binario nativo en una carpeta
    // versionada sin exponerlo al PATH de las aplicaciones de Windows.
    const bin = path.join(local, 'OpenAI', 'Codex', 'bin');
    const direct = path.join(bin, 'codex.exe');
    if (fs.existsSync(direct)) return executable(direct);
    const versions = fs.readdirSync(bin, { withFileTypes: true })
      .filter(entry => entry.isDirectory() && /^[a-f0-9]{8,64}$/i.test(entry.name))
      .map(entry => path.join(bin, entry.name, 'codex.exe'))
      .map(file => ({ file, time: fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs }))
      .filter(item => item.time !== undefined)
      .sort((a, b) => b.time - a.time);
    return executable(versions[0]?.file);
  } catch { return null; }
}

function findCodex() {
  if (process.env.NOTCH_CODEX_CMD !== undefined) return Promise.resolve(executable(process.env.NOTCH_CODEX_CMD));
  if (Date.now() < lookupUntil) return lookupPromise;
  lookupUntil = Date.now() + 30_000;
  const windows = process.platform === 'win32';
  lookupPromise = new Promise(resolve => {
    execFile(windows ? 'where.exe' : 'which', [windows ? '$PATH:codex' : 'codex'], { windowsHide: true, timeout: 2500 }, (_error, stdout) => {
      const candidates = String(stdout || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
      const file = windows ? candidates.find(line => /\.exe$/i.test(line)) || candidates.find(line => /\.(cmd|bat)$/i.test(line)) : candidates[0];
      resolve(executable(file) || (windows ? installedWindowsCodex() : null));
    });
  });
  return lookupPromise;
}

// Los diagnósticos del CLI pueden contener URLs privadas, rutas o credenciales.
// La interfaz recibe solo un mensaje local según la causa reconocida.
function codexErrorMessage(detail) {
  const raw = String(detail || '');
  if (/\b(?:401|403)\b|unauthori[sz]ed|authentication|not logged in|missing .*api.key|access token|sign[ -]?in|codex login/i.test(raw)) return CODEX_LOGIN;
  if (/\b429\b|rate.limit|usage.limit|quota|credits/i.test(raw)) return 'ChatGPT alcanzó su límite de uso. Inténtalo más tarde.';
  if (/unexpected argument|unknown option|unsupported argument/i.test(raw)) return 'La versión instalada de Codex CLI es antigua. Actualízala para usar ChatGPT.';
  if (/no respondió|tardó demasiado|tiempo agotado/i.test(raw)) return 'ChatGPT tardó demasiado. Inténtalo de nuevo.';
  if (/network|stream disconnected|timed? ?out|connection|connect|reconnecting|dns/i.test(raw)) return 'Se interrumpió la conexión con ChatGPT. Comprueba tu conexión y vuelve a intentarlo.';
  return 'ChatGPT no pudo responder. Vuelve a intentarlo o revisa la sesión de Codex.';
}

module.exports = { CODEX_ARGS, CODEX_MISSING, findCodex, codexErrorMessage };
