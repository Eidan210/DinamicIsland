'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const BUSY = new Set(['starting', 'active', 'restoring']);
const PROFILE = Object.freeze({ menu: 1, cpuProfile: 3, name: 'Alto FPS CPU + Anti-Picos', pCoreMHz: 3500, eCoreMHz: 2700, gpuTargetW: 50 });
// La invitación del juego: lo que espera tu respuesta y, si dices que sí, cuánto se ve cómo terminó
const OFFER_MS = 30000, DONE_MS = 3300, FAIL_MS = 3000;
const num = (value, max = 100000) => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max ? value : null;
const clean = (value, length = 160) => typeof value === 'string' ? value.replace(/[\u0000-\u001f]/g, ' ').slice(0, length) : '';
const gameName = value => clean(value, 80).trim().replace(/\.exe$/i, '').toLowerCase();

function probeGameProcess(name, options = {}) {
  return new Promise(resolve => {
    let output = '', finished = false;
    const child = (options.spawn || spawn)(options.powershell || 'powershell.exe', [
      '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', options.bridgePath,
      '-Mode', 'Detect', '-GameName', name,
    ], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    const finish = result => { if (finished) return; finished = true; clearTimeout(timeout); resolve(result); };
    const timeout = setTimeout(() => { child.kill(); finish([]); }, 6000);
    timeout.unref?.();
    child.stdout?.setEncoding?.('utf8');
    child.stdout?.on('data', data => { if (output.length < 65536) output += data; });
    child.on('error', () => finish([]));
    child.on('exit', code => {
      try { finish(code === 0 ? JSON.parse(output.replace(/^\uFEFF/, '')).games || [] : []); }
      catch { finish([]); }
    });
  });
}

function inspectSource(batPath, io = fs) {
  try {
    if (path.extname(batPath).toLowerCase() !== '.bat') throw new Error('Elige MODO_BESTIA_PRO.bat.');
    const sourcePath = path.join(path.dirname(batPath), 'MODO_BESTIA_PRO.ps1');
    if (!io.statSync(batPath).isFile() || io.statSync(sourcePath).size > 1024 * 1024) throw new Error('No se encontró el script de MODO BESTIA.');
    const source = io.readFileSync(sourcePath, 'utf8');
    const required = ['Start-GameSession', 'Restore-GameSession', 'Invoke-GameMonitor', 'Get-GpuTelemetry', 'Read-Config'];
    if (!required.every(name => source.includes(`function ${name} `)) || !/InvocationName\s+-ne\s+'\.'/.test(source)) {
      throw new Error('Esta versión del script no permite la integración de Gaming.');
    }
    const version = source.match(/\$script:Version\s*=\s*'([^']+)'/)?.[1];
    if (version !== '11.3') throw new Error('Gaming admite MODO BESTIA PRO 11.3. Selecciona tu script original.');
    let configuredGames = 0;
    let gameNames = [];
    let configStamp = 0;
    try {
      const cfg = JSON.parse(io.readFileSync(path.join(path.dirname(batPath), 'games_config.json'), 'utf8').replace(/^\uFEFF/, ''));
      gameNames = [...new Set([...(Array.isArray(cfg.esports) ? cfg.esports : []), ...(Array.isArray(cfg.aaa) ? cfg.aaa : [])]
        .filter(name => typeof name === 'string' && name.length <= 80).map(gameName))];
      configuredGames = gameNames.length;
      configStamp = io.statSync(path.join(path.dirname(batPath), 'games_config.json')).mtimeMs;
    } catch { /* The original script supplies its own default list. */ }
    return {
      available: true, version, sourcePath, batPath, configuredGames, gameNames, configStamp,
      hash: crypto.createHash('sha256').update(source).digest('hex').toUpperCase(),
      recoveryNeeded: io.existsSync(path.join(path.dirname(batPath), 'state', 'session.json')),
    };
  } catch (error) {
    // Los errores del sistema (ENOENT, EACCES...) traen rutas internas y jerga: la página
    // solo muestra un mensaje humano. Si el script no existe aún, invitamos a elegirlo.
    const message = error?.code === 'ENOENT'
      ? 'Selecciona tu script para empezar.'
      : error?.code
        ? 'No se pudo leer el script. Revisa los permisos de la carpeta.'
        : error?.message || 'No se encontró MODO_BESTIA_PRO.bat.';
    return { available: false, missing: error?.code === 'ENOENT', batPath, configuredGames: 0, recoveryNeeded: false, error: clean(message) };
  }
}

function normalizeTelemetry(value) {
  if (!value || typeof value !== 'object') return null;
  const g = value.gpu;
  return {
    at: Date.now(), acOnline: typeof value.acOnline === 'boolean' ? value.acOnline : null,
    gpu: g && typeof g === 'object' ? {
      name: clean(g.name ?? g.Name, 90), utilization: num(g.util ?? g.Util, 100), temperature: num(g.temp ?? g.Temp, 150),
      power: num(g.power ?? g.Power, 2000), powerLimit: num(g.powerLimit ?? g.PowerLimit, 2000), clockMHz: num(g.clockGr ?? g.ClockGr, 10000),
      vramUsedMB: num(g.vramUsed ?? g.VramUsed, 1000000), vramTotalMB: num(g.vramTotal ?? g.VramTotal, 1000000),
      reasons: num(g.reasons ?? g.Reasons, Number.MAX_SAFE_INTEGER),
    } : null,
    games: (Array.isArray(value.games) ? value.games : []).slice(0, 12)
      .filter(game => game && typeof game.name === 'string' && Number.isInteger(game.pid) && game.pid > 0)
      .map(game => ({ name: clean(game.name, 80), pid: game.pid, memory: num(game.memory, Number.MAX_SAFE_INTEGER) || 0 }))
      .sort((a, b) => b.memory - a.memory),
  };
}

/** El disco del sistema: { usedGB, totalGB }. */
function systemDisk(io = fs) {
  try {
    const s = io.statfsSync(process.platform === 'win32' ? `${process.env.SystemDrive || 'C:'}\\` : '/');
    const total = s.bsize * s.blocks, free = s.bsize * s.bavail;
    return total > 0 ? { usedGB: (total - free) / 2 ** 30, totalGB: total / 2 ** 30 } : null;
  } catch { return null; }
}

function createGamingController(options) {
  const io = options.fs || fs;
  const launch = options.spawn || spawn;
  const clock = options.now || Date.now;
  const emit = options.emit || (() => {});
  const native = options.native;
  const timers = options.timers || { setInterval, clearInterval };
  let selectedPath = options.sourcePath;
  const preferencePath = path.join(options.dataDir, 'source.json');
  try {
    const saved = JSON.parse(io.readFileSync(preferencePath, 'utf8'));
    if (typeof saved.path === 'string') selectedPath = saved.path;
  } catch { }
  let source = inspectSource(selectedPath, io);
  let status = { phase: 'idle', message: '', startedAt: null, events: [], warnings: [], telemetry: null, prompt: null };
  let observer = null;
  let job = null;
  let visible = false;
  let disposed = false;
  let poll = null;
  let lastCpu = os.cpus();
  let lastStatusAt = 0;
  let denied = false; // Windows preguntó y no se le dio el permiso
  let promptTimer = null;
  let follow = null; // la invitación aceptada: la isla cuenta el permiso de Windows y si Bestia quedó activo
  let followTimer = null;
  const seenLaunches = new Set();
  const probes = new Set();
  let latestForeground = '';
  const later = timers.setTimeout || setTimeout;
  const cancelLater = timers.clearTimeout || clearTimeout;

  function clearPrompt() {
    if (promptTimer) cancelLater(promptTimer);
    promptTimer = null;
    status.prompt = null;
  }
  function endFollow() {
    if (followTimer) cancelLater(followTimer);
    followTimer = follow = null;
  }
  /** En qué va lo que aceptaste desde la isla: permiso → starting → active o error. Si se cancela, se deja de contar. */
  function syncFollow() {
    if (!follow) return;
    const phase = status.phase === 'starting' && !lastStatusAt ? 'permiso' : status.phase;
    if (phase === follow.phase) return;
    if (!['permiso', 'starting', 'active', 'error'].includes(phase) || follow.phase === 'error') { endFollow(); return; }
    if (followTimer) cancelLater(followTimer);
    followTimer = null;
    follow = { ...follow, phase, why: phase === 'error' ? (denied ? 'No se dio el permiso de Windows' : status.message) : '' };
    if (phase !== 'active' && phase !== 'error') return;
    const ms = phase === 'active' ? DONE_MS : FAIL_MS;
    follow.until = clock() + ms;
    followTimer = later(() => { endFollow(); publish(); }, ms);
    followTimer?.unref?.();
  }
  async function probe(name) {
    if (options.probeGame) return options.probeGame(name);
    if (native?.supported()) {
      const result = await native.request('gaming-probe', [name]);
      if (Array.isArray(result?.games)) return result.games;
    }
    return probeGameProcess(name, options);
  }

  async function handleForeground(message) {
    const raw = typeof message?.rawName === 'string' ? message.rawName.trim().replace(/\.exe$/i, '') : '';
    const name = gameName(raw);
    latestForeground = name;
    if (!disposed && source.available) {
      try {
        if (io.statSync(path.join(path.dirname(selectedPath), 'games_config.json')).mtimeMs !== source.configStamp) source = inspectSource(selectedPath, io);
      } catch { }
      source.recoveryNeeded = io.existsSync(path.join(path.dirname(selectedPath), 'state', 'session.json'));
    }
    if (status.prompt && gameName(status.prompt.processName) !== name) { clearPrompt(); publish(); }
    if (disposed || job || BUSY.has(status.phase) || source.recoveryNeeded || options.canOffer?.() === false) return;
    if (!source.available || !/^[\p{L}\p{N} ._!()+-]{1,80}$/u.test(raw) || /launcher$/i.test(raw) || !source.gameNames?.includes(name) || probes.has(name)) return;
    probes.add(name);
    let instances;
    try { instances = await probe(raw); }
    catch { return; }
    finally { probes.delete(name); }
    if (disposed || latestForeground !== name || job || BUSY.has(status.phase) || options.canOffer?.() === false || !Array.isArray(instances)) return;
    const running = instances.filter(game => gameName(game?.name) === name && Number.isInteger(game.pid) && game.pid > 0)
      .sort((a, b) => (Number(b.memory) || 0) - (Number(a.memory) || 0))[0];
    if (!running) return;
    const key = `${name}:${running.pid}:${num(running.startedAt, Number.MAX_SAFE_INTEGER) || 0}`;
    if (seenLaunches.has(key)) return;
    seenLaunches.add(key);
    if (seenLaunches.size > 128) seenLaunches.delete(seenLaunches.values().next().value);
    clearPrompt();
    endFollow();
    status.prompt = {
      id: crypto.randomBytes(12).toString('hex'), name: clean(message.title, 64).trim() || raw,
      processName: raw, pid: running.pid, expiresAt: clock() + OFFER_MS, lasts: OFFER_MS,
    };
    promptTimer = later(() => { clearPrompt(); publish(); }, OFFER_MS);
    promptTimer?.unref?.();
    publish();
  }
  function respondToPrompt(id, accept) {
    if (!status.prompt || typeof id !== 'string' || id !== status.prompt.id) return getState();
    if (clock() >= status.prompt.expiresAt) { clearPrompt(); publish(); return getState(); }
    const { name } = status.prompt;
    clearPrompt();
    if (accept) { endFollow(); follow = { id, name, phase: '', why: '', until: null }; return start(); }
    publish();
    return getState();
  }

  function getState() {
    return {
      ...status, follow: follow && { ...follow }, profile: { ...PROFILE }, source: {
        available: source.available, name: 'MODO BESTIA PRO', version: source.version || '',
        path: source.batPath, configuredGames: source.configuredGames, recoveryNeeded: source.recoveryNeeded,
        error: source.error || '', missing: source.missing === true,
      },
    };
  }
  function publish() { if (disposed) return; syncFollow(); emit(getState()); }
  function withSystem(sample) {
    const next = os.cpus();
    let total = 0; let idle = 0;
    next.forEach((cpu, index) => {
      const prev = lastCpu[index]?.times;
      if (!prev) return;
      for (const key of Object.keys(cpu.times)) total += Math.max(0, cpu.times[key] - prev[key]);
      idle += Math.max(0, cpu.times.idle - prev.idle);
    });
    lastCpu = next;
    const totalBytes = os.totalmem();
    return { ...sample, cores: next.length, disk: systemDisk(io), cpu: total ? Math.round(100 * (1 - idle / total)) : null, ramUsedGB: (totalBytes - os.freemem()) / 2 ** 30, ramTotalGB: totalBytes / 2 ** 30 };
  }
  function stopObserver() {
    if (!observer) return;
    const previous = observer;
    observer = null;
    if (previous.interval !== undefined) timers.clearInterval(previous.interval);
    else previous.kill(); // Read-only observer.
  }

  function startNativeObserver() {
    const current = { interval: null, pending: false };
    observer = current;
    const sample = async () => {
      if (current.pending || observer !== current) return;
      current.pending = true;
      const result = await native.request('gaming-sample', source.gameNames || []);
      current.pending = false;
      if (observer !== current) return;
      if (!result) {
        stopObserver();
        startObserver({ allowNative: false });
        return;
      }
      status.telemetry = withSystem(normalizeTelemetry(result));
      publish();
    };
    current.interval = timers.setInterval(() => { void sample(); }, 2400);
    current.interval?.unref?.();
    publishSystem(); // el procesador y la memoria se ven ya, sin esperar a la tarjeta gráfica
    void sample();
  }

  function publishSystem() {
    status.telemetry = withSystem({ at: clock(), acOnline: null, gpu: status.telemetry?.gpu || null, games: status.telemetry?.games || [] });
    publish();
  }

  /** Sin tu script y sin el ayudante de Windows: el uso del equipo que Node ya sabe. No lanza ningún programa. */
  function startSystemObserver() {
    const current = { interval: null };
    observer = current;
    status.telemetry = null;
    current.interval = timers.setInterval(() => { if (observer === current) publishSystem(); }, 2400);
    current.interval?.unref?.();
    publishSystem();
  }

  function startObserver({ allowNative = true } = {}) {
    if (observer || job || !visible || disposed) return;
    if (allowNative && native?.supported() && (!source.available || source.configStamp)) {
      startNativeObserver();
      return;
    }
    if (!source.available) { startSystemObserver(); return; }
    let buffered = '';
    const child = launch(options.powershell || 'powershell.exe', [
      '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', options.bridgePath,
      '-Mode', 'Observe', '-SourcePath', source.sourcePath, '-HostProcessId', String(process.pid),
    ], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    observer = child;
    child.stdout?.setEncoding?.('utf8');
    child.stdout?.on('data', chunk => {
      if (observer !== child) return;
      buffered += chunk.toString('utf8');
      if (buffered.length > 131072) { buffered = ''; return; }
      let split;
      while ((split = buffered.indexOf('\n')) >= 0) {
        const line = buffered.slice(0, split).trim(); buffered = buffered.slice(split + 1);
        try {
          const sample = normalizeTelemetry(JSON.parse(line));
          if (sample) { status.telemetry = withSystem(sample); publish(); }
        } catch { }
      }
    });
    child.on('error', () => { if (observer === child) { observer = null; status.message = 'No se pudo leer la telemetría. Vuelve a abrir Gaming.'; publish(); } });
    child.on('exit', () => { if (observer === child) observer = null; });
  }
  function tick() {
    if (!job) return;
    try { io.writeFileSync(job.requestPath + '.pulse', String(clock()), 'utf8'); } catch { }
    try {
      const data = JSON.parse(io.readFileSync(job.requestPath + '.status', 'utf8').replace(/^\uFEFF/, ''));
      if (data.token !== job.token || !['starting', 'active', 'restoring', 'idle', 'error'].includes(data.phase) || !num(data.at, Number.MAX_SAFE_INTEGER) || data.at <= lastStatusAt) return;
      lastStatusAt = data.at;
      status.phase = job.stopRequested && ['starting', 'active'].includes(data.phase) ? 'restoring' : data.phase;
      status.message = clean(data.message, 260);
      status.startedAt = num(data.startedAt, Number.MAX_SAFE_INTEGER);
      status.events = (Array.isArray(data.events) ? data.events : []).slice(-8).map(event => ({ text: clean(event?.text, 200), kind: clean(event?.kind, 12) }));
      status.warnings = (Array.isArray(data.warnings) ? data.warnings : []).slice(-4).map(event => ({ text: clean(event?.text, 200), kind: clean(event?.kind, 12) }));
      if (data.telemetry) {
        const telemetry = normalizeTelemetry(data.telemetry);
        if (telemetry) status.telemetry = withSystem(telemetry);
      }
      source.recoveryNeeded = io.existsSync(path.join(path.dirname(source.sourcePath), 'state', 'session.json'));
      publish();
    } catch { /* An atomic rename may race a read; next tick retries. */ }
  }
  function finishJob(child, code, failed = false) {
    if (!job || job.child !== child) return;
    tick();
    const wasBusy = BUSY.has(status.phase);
    denied = wasBusy && code === 1223;
    job = null;
    if (poll) timers.clearInterval(poll);
    poll = null;
    source = inspectSource(selectedPath, io);
    if (wasBusy) {
      status.phase = 'error';
      status.message = code === 1223 ? 'Inicio cancelado en Windows. Puedes volver a intentarlo.'
        : failed ? 'No se pudo iniciar PowerShell.'
          : source.recoveryNeeded ? 'La sesión se interrumpió. Recupera los ajustes antes de continuar.' : 'El script terminó sin confirmar la sesión. Vuelve a intentarlo.';
    }
    publish();
    startObserver();
  }
  function start(action = 'start') {
    if (disposed || job || BUSY.has(status.phase)) return getState();
    clearPrompt();
    source = inspectSource(selectedPath, io);
    if (!source.available) { status.phase = 'error'; status.message = source.error; publish(); return getState(); }
    stopObserver();
    io.mkdirSync(options.dataDir, { recursive: true });
    const token = crypto.randomBytes(16).toString('hex');
    const requestPath = path.join(options.dataDir, token + '.json');
    io.writeFileSync(requestPath, JSON.stringify({ token, action, sourcePath: source.sourcePath, sourceHash: source.hash, parentPid: process.pid }), { encoding: 'utf8', flag: 'wx' });
    io.writeFileSync(requestPath + '.pulse', String(clock()), 'utf8');
    status = { ...status, phase: action === 'restore' ? 'restoring' : 'starting', message: 'Autoriza MODO BESTIA en la ventana de Windows…', startedAt: null, events: [], warnings: [] };
    lastStatusAt = 0;
    denied = false;
    const child = launch(options.powershell || 'powershell.exe', [
      '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', options.bridgePath,
      '-Mode', 'Launch', '-RequestPath', requestPath,
    ], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    job = { child, token, requestPath };
    child.on('error', () => finishJob(child, null, true));
    child.on('exit', code => finishJob(child, code));
    poll = timers.setInterval(tick, 1000);
    poll?.unref?.();
    publish();
    return getState();
  }
  function stop() {
    if (!job) return getState();
    io.writeFileSync(job.requestPath + '.stop', job.token, 'utf8');
    job.stopRequested = true;
    status.phase = 'restoring';
    status.message = 'Terminando la sesión y restaurando los ajustes…';
    publish();
    return getState();
  }
  return {
    getState, start, stop, handleForeground,
    gameNames: () => (source.available && Array.isArray(source.gameNames) ? [...source.gameNames] : []),
    acceptOffer: id => respondToPrompt(id, true),
    declineOffer: id => respondToPrompt(id, false),
    restore: () => start('restore'),
    setVisible(value) { visible = value === true; if (visible) { source = inspectSource(selectedPath, io); startObserver(); } else stopObserver(); },
    selectSource(value) {
      if (job || BUSY.has(status.phase)) return getState();
      const checked = inspectSource(value, io);
      if (!checked.available) throw new Error(checked.error);
      stopObserver(); selectedPath = value; source = checked;
      clearPrompt(); endFollow(); seenLaunches.clear();
      io.mkdirSync(options.dataDir, { recursive: true });
      io.writeFileSync(preferencePath, JSON.stringify({ path: value }), 'utf8');
      status.phase = 'idle'; status.message = ''; publish(); startObserver();
      return getState();
    },
    dispose() {
      if (disposed) return;
      if (job) { try { stop(); } catch { /* Missing heartbeat still triggers the worker's restoration watchdog. */ } }
      disposed = true; stopObserver();
      clearPrompt();
      endFollow();
      if (poll) timers.clearInterval(poll);
      poll = null; // Worker watchdog independently restores on parent exit.
    },
  };
}

let controller;
let nativeGaming;
let hidePrompt = null;
const EXIT_MS = 900; // sobre un juego en pantalla completa, lo que tarda el aviso en recogerse antes de esconder la ventana

function connectGamingHelper(helper) {
  let nextId = 0;
  const pending = new Map();
  helper.onHelperMessage('gaming-result', message => pending.get(message.id)?.(message.failed ? null : message));
  helper.onHelperStatus(status => {
    if (status !== 'ok') for (const finish of pending.values()) finish(null);
  });
  return {
    supported: () => helper.supportsGamingTelemetry?.() === true,
    request(command, names) {
      if (!helper.supportsGamingTelemetry?.()) return Promise.resolve(null);
      return new Promise(resolve => {
        const id = ++nextId;
        const finish = value => {
          clearTimeout(timer);
          pending.delete(id);
          resolve(value);
        };
        const timer = setTimeout(() => finish(null), 3500);
        timer.unref?.();
        pending.set(id, finish);
        helper.sendToHelper(`${command} ${JSON.stringify({ id, names })}`);
      });
    },
  };
}

function getController() {
  if (!controller) {
    const { app } = require('electron');
    const { sendToRenderer } = require('./bridge');
    controller = createGamingController({
      sourcePath: path.join(app.getPath('desktop'), 'hp config+ (1)', 'MODO_BESTIA_PRO.bat'),
      dataDir: path.join(app.getPath('userData'), 'gaming'),
      bridgePath: app.isPackaged ? path.join(process.resourcesPath, 'GamingBridge.ps1') : path.join(__dirname, '..', 'helpers', 'GamingBridge.ps1'),
      native: nativeGaming,
      canOffer: () => { const { state } = require('./state'); return !state.isPaused && !state.isQuitting; },
      emit: value => {
        const { setGamingPromptVisible } = require('./window');
        clearTimeout(hidePrompt);
        if (value.prompt || value.follow?.phase) setGamingPromptVisible(true);
        else hidePrompt = setTimeout(() => setGamingPromptVisible(false), EXIT_MS);
        sendToRenderer('gaming:state', value);
      },
    });
  }
  return controller;
}
let initialized = false;
function initGaming() {
  if (initialized) return;
  initialized = true;
  const helper = require('./helper');
  nativeGaming = connectGamingHelper(helper);
  helper.onHelperMessage('foreground', message => { getController().handleForeground(message).catch(() => {}); });
  helper.onHelperStatus(status => { if (status === 'ok') helper.sendToHelper('foreground on'); });
  if (helper.getHelperStatus() === 'ok') helper.sendToHelper('foreground on');
}
async function chooseScript() {
  const { dialog } = require('electron');
  const { state } = require('./state');
  state.dialogOpen = true;
  try {
    const result = await dialog.showOpenDialog(state.win, { title: 'Seleccionar MODO BESTIA PRO', filters: [{ name: 'MODO BESTIA PRO', extensions: ['bat'] }], properties: ['openFile'] });
    return result.canceled ? getController().getState() : getController().selectSource(result.filePaths[0]);
  } finally { state.dialogOpen = false; }
}
async function openTool(kind) {
  const { shell } = require('electron');
  const current = getController().getState();
  if (kind === 'steam') return shell.openExternal('steam://open/games');
  if (kind === 'graphics') return shell.openExternal('ms-settings:display-advancedgraphics');
  if (kind === 'processes') {
    const error = await shell.openPath(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'Taskmgr.exe'));
    if (error) throw new Error(error);
    return;
  }
  if (kind === 'source' && current.source.available) return shell.showItemInFolder(current.source.path);
  if (kind === 'config' && current.source.available) {
    const file = path.join(path.dirname(current.source.path), 'games_config.json');
    if (!fs.existsSync(file)) throw new Error('La lista se creará al iniciar tu primera sesión.');
    const error = await shell.openPath(file);
    if (error) throw new Error(error);
    return;
  }
  throw new Error('Acceso no disponible.');
}
module.exports = {
  createGamingController, inspectSource, normalizeTelemetry, probeGameProcess, PROFILE, initGaming,
  getState: () => getController().getState(), start: () => getController().start(), stop: () => getController().stop(),
  restore: () => getController().restore(), setVisible: value => getController().setVisible(value),
  acceptOffer: id => getController().acceptOffer(id), declineOffer: id => getController().declineOffer(id),
  chooseScript, openTool, shutdown: () => controller?.dispose(),
  getGameNames: () => getController().gameNames(),
};
