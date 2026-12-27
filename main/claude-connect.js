// =============================================================================
//  main/claude-connect.js — Conectar Claude Code con un botón
// -----------------------------------------------------------------------------
//  Antes había que copiar un bloque y pegarlo a mano en ~/.claude/settings.json.
//  Ahora lo hace Michi, SOLO cuando pulsas «Conectar» y luego «Permitir»:
//    • guarda primero una copia del archivo, al lado, con la fecha en el nombre;
//    • añade sus avisos y deja intacto todo lo demás;
//    • escribe en un archivo aparte y lo cambia de golpe: nunca queda a medias;
//    • si el archivo tiene un error, no lo toca y lo dice.
//  «Desconectar» quita solo lo de Michi (también con copia).
// =============================================================================

const fs = require('fs');
const os = require('os');
const path = require('path');
const aiServer = require('./ai-server');
const core = require('./claude-connect-core');

function settingsFile() {
  return path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'settings.json');
}

async function readSettings() {
  try {
    return await fs.promises.readFile(settingsFile(), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

/** Cómo está la conexión: { state: 'on' | 'old' | 'off' | 'broken' | 'error', blocked, installed } */
async function getStatus() {
  const config = aiServer.getClaudeHooksConfig();
  try {
    const text = await readSettings();
    const settings = text === null ? {} : core.parseSettings(text);
    if (!settings) return { state: 'broken', blocked: '', installed: true };
    return {
      state: core.connectionOf(settings, config),
      blocked: core.blockedBy(settings, config.hooks.SessionStart[0].hooks[0].url),
      installed: text !== null || fs.existsSync(path.dirname(settingsFile())),
    };
  } catch (error) {
    console.warn(`[claude] No se pudo leer settings.json: ${error.message}`);
    return { state: 'error', blocked: '', installed: true };
  }
}

function backupName(file, now = new Date()) {
  const two = (n) => String(n).padStart(2, '0');
  return `${file.replace(/\.json$/, '')}.copia-${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}.json`;
}

let queue = Promise.resolve();

/** Cambia el archivo con `change(settings)`; guarda antes una copia. */
function edit(change) {
  const job = queue.then(async () => {
    const text = await readSettings();
    const settings = text === null ? {} : core.parseSettings(text);
    if (!settings) return { ok: false, error: 'broken' };
    const next = change(settings);
    if (JSON.stringify(next) === JSON.stringify(settings)) return { ok: true, backup: '' };
    let file = settingsFile();
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    // si el archivo es un enlace (dotfiles), se cambia el de verdad y el enlace sigue ahí
    if (text !== null) file = await fs.promises.realpath(file);
    const mode = text === null ? 0o600 : (await fs.promises.stat(file)).mode & 0o777;
    let backup = '';
    if (text !== null) {
      backup = backupName(file);
      await fs.promises.copyFile(file, backup, fs.constants.COPYFILE_EXCL);
    }
    const temp = `${file}.michi-${process.pid}.tmp`;
    try {
      await fs.promises.writeFile(temp, core.serialize(next, text || ''), { encoding: 'utf8', mode });
      // ¿alguien lo guardó mientras tanto? Entonces no se pisa.
      if ((await readSettings()) !== text) return { ok: false, error: 'changed' };
      await fs.promises.rename(temp, file);
    } finally {
      await fs.promises.rm(temp, { force: true }).catch(() => {});
    }
    return { ok: true, backup: backup ? path.basename(backup) : '' };
  }).catch((error) => {
    console.warn(`[claude] No se pudo cambiar settings.json: ${error.message}`);
    return { ok: false, error: 'write' };
  });
  queue = job;
  return job;
}

const connect = async () => ({ ...(await edit((settings) => core.withMichi(settings, aiServer.getClaudeHooksConfig()))), status: await getStatus() });
const disconnect = async () => ({ ...(await edit(core.withoutMichi)), status: await getStatus() });

module.exports = { getStatus, connect, disconnect, settingsFile, backupName };
