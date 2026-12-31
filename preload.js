// =============================================================================
//  preload.js — El puente entre la página (renderer) y el proceso principal
// -----------------------------------------------------------------------------
//  La página NO tiene acceso a Node ni a Electron (nodeIntegration: false,
//  contextIsolation: true). Aquí exponemos con contextBridge una API pequeña
//  y controlada en `window.notch`: es lo ÚNICO que la página puede pedirle
//  a main.js. Nunca expongas ipcRenderer entero.
// =============================================================================

'use strict';

const { contextBridge, ipcRenderer, webUtils, webFrame } = require('electron');

/**
 * Escucha un mensaje que manda main.js.
 * @returns {() => void} función para dejar de escuchar
 */
const subscriptions = new Map();
function subscribe(channel, callback) {
  if (typeof callback !== 'function') throw new TypeError('Se esperaba una función para la suscripción');
  let subscription = subscriptions.get(channel);
  if (!subscription) {
    subscription = { callbacks: new Set(), listener: null };
    subscription.listener = (_event, data) => {
      observeIpcChannel(channel, data);
      for (const entry of [...subscription.callbacks]) {
        if (!subscription.callbacks.has(entry)) continue;
        try { entry.callback(data); }
        catch (error) { console.error(`[preload:${channel}]`, error); }
      }
    };
    subscriptions.set(channel, subscription);
    ipcRenderer.on(channel, subscription.listener);
  }
  const entry = { callback };
  subscription.callbacks.add(entry);
  return () => {
    subscription.callbacks.delete(entry);
    if (!subscription.callbacks.size && subscriptions.get(channel) === subscription) {
      ipcRenderer.removeListener(channel, subscription.listener);
      subscriptions.delete(channel);
    }
  };
}

// Estado pasivo para suspender el temporizador de memoria en reposo/oculto
// sin añadir suscripciones IPC adicionales.
const BLINK_LIMIT_KB = 64 * 1024;
const MEMORY_CHECK_MS = 30 * 1000;
const MEMORY_IDLE_MS = 60 * 1000;
const DROP_BYTES_MAX = 64 * 1024 * 1024; // lo que sueltas sin ser un archivo del disco (ver tray.addFiles)
const canMonitorMemory = Boolean(
  webFrame
  && typeof setInterval === 'function'
  && typeof clearInterval === 'function'
  && typeof process !== 'undefined'
  && typeof process.getBlinkMemoryInfo === 'function'
);

let hasIslandLifecycle = false;
let isExpanded = false;
let isFullscreen = false;
let isPaused = false;
let isMediaPlaying = false;
let isClawdSleeping = false;
let isAiQuickOpen = false;
let isMouseInteractive = false;
let lastActivityAt = Date.now();
let memoryTimer = null;

function shouldPauseMemoryGuard() {
  if (typeof document !== 'undefined' && document.hidden) return true;
  if (isFullscreen || isPaused) return true;
  if (
    hasIslandLifecycle
    && !isExpanded
    && !isAiQuickOpen
    && !isMediaPlaying
    && !isMouseInteractive
    && (isClawdSleeping || (Date.now() - lastActivityAt >= MEMORY_IDLE_MS))
  ) {
    return true;
  }
  return false;
}

function stopMemoryGuard() {
  if (!memoryTimer) return;
  clearInterval(memoryTimer);
  memoryTimer = null;
}

function checkBlinkMemory() {
  if (shouldPauseMemoryGuard()) {
    stopMemoryGuard();
    return;
  }
  if (process.getBlinkMemoryInfo().allocated > BLINK_LIMIT_KB) webFrame.clearCache();
}

function syncMemoryGuard() {
  if (!canMonitorMemory) return;
  if (shouldPauseMemoryGuard()) {
    stopMemoryGuard();
  } else if (!memoryTimer) {
    memoryTimer = setInterval(checkBlinkMemory, MEMORY_CHECK_MS);
    memoryTimer.unref?.();
  }
}

function markMemoryActivity() {
  lastActivityAt = Date.now();
  syncMemoryGuard();
}

function observeIpcChannel(channel, data) {
  switch (channel) {
    case 'notch:expanded':
      hasIslandLifecycle = true;
      isExpanded = data === true;
      if (isExpanded) markMemoryActivity();
      else syncMemoryGuard();
      break;
    case 'notch:fullscreen':
      hasIslandLifecycle = true;
      isFullscreen = data === true;
      syncMemoryGuard();
      break;
    case 'notch:paused':
      hasIslandLifecycle = true;
      isPaused = data === true;
      syncMemoryGuard();
      break;
    case 'media:state':
      if (data && typeof data === 'object' && 'status' in data) {
        isMediaPlaying = data.status === 'playing';
        syncMemoryGuard();
      }
      break;
    case 'clawd:sleep':
      isClawdSleeping = data === true;
      syncMemoryGuard();
      break;
    case 'ai:quick-show':
      isAiQuickOpen = true;
      markMemoryActivity();
      break;
    case 'ai:quick-hide':
      isAiQuickOpen = false;
      syncMemoryGuard();
      break;
    default:
      break;
  }
}

if (process.isMainFrame) contextBridge.exposeInMainWorld('notch', {
  // ---------- Ventana y configuración ----------

  /** Devuelve (Promise) config/settings.json con sus valores por defecto. */
  getSettings: () => ipcRenderer.invoke('settings:get'),
  getEdition: () => ipcRenderer.invoke('edition:get'),
  getDisplayOptions: () => ipcRenderer.invoke('settings:displays:get'),
  saveSetting: (key, value) => ipcRenderer.invoke('settings:save-key', String(key), value),
  /** Ajustes: grabar un atajo (los globales descansan) y la foto de la isla de verdad. */
  recordShortcut: (on) => ipcRenderer.invoke('casa:record-shortcut', on === true),
  getIslandPicture: () => ipcRenderer.invoke('casa:island-picture'),
  openCasaDeClawd: (section) => ipcRenderer.send('casa:open', section === 'sec-ia' ? section : ''), // 'sec-ia': en Chat e IA
  onCasaSection: (callback) => subscribe('casa:section', callback),
  /** Fondo del panel abierto: tu foto (Casa › Apariencia). */
  islandBackground: {
    get: () => ipcRenderer.invoke('island:background-get'),
    pick: () => ipcRenderer.invoke('island:background-pick'),
    clear: () => ipcRenderer.invoke('island:background-clear'),
    onChange: (callback) => subscribe('island:background', callback),
  },
  openFileTray: () => ipcRenderer.send('casa:open-tray'),
  openDataFolder: () => ipcRenderer.send('app:open-data-folder'),
  getVersion: () => ipcRenderer.invoke('app:get-version'),
  /** La bienvenida de la primera vez: abrirla (la isla) y volver a verla (Ajustes). */
  openWelcome: () => ipcRenderer.send('notch:open-welcome'),
  showWelcome: () => ipcRenderer.invoke('welcome:show'),
  onShowWelcome: (callback) => subscribe('welcome:show', () => callback()),
  /** El recorrido de Premium: qué hay descargado, empezar descargas, qué paso se ve y volver a él. */
  tour: {
    get: () => ipcRenderer.invoke('tour:get'),
    download: (want) => ipcRenderer.invoke('tour:download', { voice: want?.voice === true, local: want?.local === true }),
    view: (view, hold) => ipcRenderer.send('tour:view', String(view || ''), hold === true),
    back: () => ipcRenderer.invoke('tour:back'),
    onState: (callback) => subscribe('tour:state', callback),
    onShow: (callback) => subscribe('tour:show', () => callback()),
  },
  waitForLaunchWindow: () => ipcRenderer.invoke('notch:wait-launch-window'),
  finishLaunchGreeting: () => ipcRenderer.send('notch:launch-greeting-finished'),

  /** true = el ratón está sobre el notch (recibir clics); false = dejar pasar los clics. */
  setMouseInteractive: (interactive) => {
    isMouseInteractive = interactive === true;
    if (isMouseInteractive) markMemoryActivity();
    else syncMemoryGuard();
    ipcRenderer.send('notch:set-mouse-interactive', isMouseInteractive);
  },

  /** Pide abrir el panel. */
  expand: () => {
    markMemoryActivity();
    ipcRenderer.send('notch:expand');
  },

  /** Pide cerrar el panel (y devolver el foco a la app que estabas usando). */
  collapse: () => {
    syncMemoryGuard();
    ipcRenderer.send('notch:collapse');
  },

  /** Muestra el menú del clic derecho (abrir/cerrar, Pomodoro y salir). */
  showContextMenu: () => ipcRenderer.send('notch:context-menu'),

  /** Avisa cada vez que el panel se abre o se cierra: callback(expanded). */
  onExpandedChange: (callback) => subscribe('notch:expanded', (expanded) => callback(expanded === true)),

  /** Avisa cuando guardas config/settings.json: callback(settings). */
  onSettingsChange: (callback) => subscribe('settings:changed', callback),
  onDisplayOptionsChange: (callback) => subscribe('settings:displays:changed', callback),

  /** Avisa cuando una app entra o sale de pantalla completa: callback(isFullscreen). */
  onFullscreenChange: (callback) => subscribe('notch:fullscreen', (active) => callback(active === true)),

  /** Barra inteligente: hay un juego o algo en pantalla completa y la isla se queda chiquita: callback(active). */
  onSmartCompactChange: (callback) => subscribe('notch:smart-compact', (active) => callback(active === true)),

  /** La isla lleva rato quieta: suelta lo que Chrome guardaba en memoria (imágenes ya usadas, etc.). */
  trimMemory: () => { try { webFrame.clearCache(); } catch {} },

  /** Modo reposo (30 s sin usar la isla): suelta cachés y, en Windows, recorta la RAM de Michi. */
  restMemory: () => { try { webFrame.clearCache(); } catch {} ipcRenderer.send('app:rest-memory'); },

  /** Se usó la isla otra vez: sale del modo eficiencia. */
  restEnd: () => ipcRenderer.send('app:rest-end'),

  /** Avisa cuando Notch se pausa desde la bandeja: callback(isPaused). */
  onPausedChange: (callback) => subscribe('notch:paused', (isPaused) => callback(isPaused === true)),

  /** Tema del panel: 'light' o 'dark' (ya resuelto: "auto" = el modo de Windows). */
  theme: {
    get: () => ipcRenderer.invoke('theme:get'),
    onChange: (callback) => subscribe('theme:changed', callback),
  },

  /** main.js pide mostrar una página (atajos Ctrl+Alt+1…6, la notificación...): callback(nombre). */
  onShowTab: (callback) => subscribe('notch:show-tab', callback),

  /** Le cuenta a main.js qué página se ve (para que el atajo de esa página cierre el panel). */
  setCurrentTab: (tab) => ipcRenderer.send('notch:tab-changed', String(tab)),

  // ---------- Gaming ----------
  gaming: {
    getState: () => ipcRenderer.invoke('gaming:get'),
    start: () => ipcRenderer.invoke('gaming:start'),
    stop: () => ipcRenderer.invoke('gaming:stop'),
    restore: () => ipcRenderer.invoke('gaming:restore'),
    acceptOffer: (id) => ipcRenderer.invoke('gaming:accept-offer', String(id)),
    declineOffer: (id) => ipcRenderer.invoke('gaming:decline-offer', String(id)),
    chooseScript: () => ipcRenderer.invoke('gaming:choose-script'),
    openTool: (kind) => ipcRenderer.invoke('gaming:open-tool', String(kind)),
    setVisible: (visible) => ipcRenderer.send('gaming:visible', visible === true),
    onChange: (callback) => subscribe('gaming:state', callback),
  },

  // ---------- Pomodoro ----------
  pomodoro: {
    /** Devuelve (Promise) el estado actual del Pomodoro. */
    getState: () => ipcRenderer.invoke('pomodoro:get'),
    start: () => ipcRenderer.send('pomodoro:start'),
    pause: () => ipcRenderer.send('pomodoro:pause'),
    reset: () => ipcRenderer.send('pomodoro:reset'),
    /** Cambia la duración (solo si no está en marcha). Se guarda en settings.json. */
    setMinutes: (minutes) => ipcRenderer.send('pomodoro:set-minutes', Number(minutes)),
    setPreset: (preset) => ipcRenderer.send('pomodoro:set-preset', preset),
    /** Avisa de cada cambio de estado: callback(state). */
    onChange: (callback) => subscribe('pomodoro:state', callback),
  },

  // ---------- Temporizador y alarmas rápidas (aparte del Focus) ----------
  timers: {
    /** Devuelve (Promise) { timers } con las cuentas en marcha. */
    get: () => ipcRenderer.invoke('timers:get'),
    /** Pone una cuenta de `seconds` segundos. Devuelve (Promise) { ok, error? }. */
    start: (seconds, label = '') => ipcRenderer.invoke('timers:start', Number(seconds), String(label)),
    /** toggle (pausar o seguir) | add (+1 min) | stop | done (Listo) | repeat (Repetir o +5 min). */
    action: (id, action) => ipcRenderer.send('timers:action', String(id), String(action)),
    /** Avisa de cada cambio: callback({ timers }). */
    onChange: (callback) => subscribe('timers:state', callback),
    /** Lo que Michi confirma un momento en la isla: callback({ title, sub, done }). */
    onNote: (callback) => subscribe('timers:note', callback),
  },

  // ---------- Links ----------
  links: {
    /** Devuelve (Promise) la lista de links (nombre, inicial, color y logo). */
    getAll: () => ipcRenderer.invoke('links:get'),
    details: (id) => ipcRenderer.invoke('links:details', String(id)),
    save: (id, value) => ipcRenderer.invoke('links:save', typeof id === 'string' ? id : '', value),
    remove: (id) => ipcRenderer.invoke('links:remove', String(id)),
    /** Abre el link número `index` de la lista (la url la pone main.js, no la página). */
    open: (index) => ipcRenderer.send('links:open', Number(index)),
    /** Avisa cuando guardas config/links.json: callback(links). */
    onChange: (callback) => subscribe('links:changed', callback),
  },

  // ---------- Home: los widgets ----------
  home: {
    /** Devuelve (Promise) { widgets: [{ type, size }] }: los widgets de Home, en orden. */
    get: () => ipcRenderer.invoke('home:get'),
    /** Guarda los widgets (en tu carpeta de datos, home.json). Devuelve (Promise) { ok, error? }. */
    save: (widgets) => ipcRenderer.invoke('home:save', widgets),
  },

  // ---------- Música (Fase 3) ----------
  media: {
    /** Devuelve (Promise) lo que suena ahora, con la carátula. */
    getState: () => ipcRenderer.invoke('media:get'),
    /** Órdenes para la app que suena. */
    play: () => ipcRenderer.send('media:command', 'play'),
    pause: () => ipcRenderer.send('media:command', 'pause'),
    toggle: () => ipcRenderer.send('media:command', 'toggle'),
    next: () => ipcRenderer.send('media:command', 'next'),
    previous: () => ipcRenderer.send('media:command', 'previous'),
    /** Salta al segundo indicado (si la app lo permite). */
    seek: (seconds) => ipcRenderer.send('media:command', 'seek', Number(seconds)),
    /**
     * Avisa de cada cambio: callback(state). Si la carátula cambió, state.art
     * trae la nueva (o null); si no viene "art", es la misma de antes.
     */
    onChange: (callback) => subscribe('media:state', callback),
    /** Mostrar (true) u ocultar (false) la música en la isla. Se guarda en settings.json. */
    setActivity: (enabled) => ipcRenderer.send('media:set-activity', enabled === true),
    /** Abre (true) o cierra (false) el reproductor flotante con letra. */
    setFloating: (open) => ipcRenderer.invoke('player:set-open', open === true),
  },

  // ---------- Letras (LRCLIB) ----------
  lyrics: {
    /** Devuelve (Promise) la letra de la canción: { status, lines, plain }. */
    get: () => ipcRenderer.invoke('lyrics:get'),
    /** Vuelve a buscarla (tras un error de conexión). */
    retry: () => ipcRenderer.send('lyrics:retry'),
    clearCache: () => ipcRenderer.invoke('lyrics:clear-cache'),
    /** Avisa cuando cambia (otra canción, ya llegó...): callback(estado). */
    onChange: (callback) => subscribe('lyrics:state', callback),
  },

  // ---------- Micrófono y cámara en uso (punto naranja y verde) ----------
  privacy: {
    getState: () => ipcRenderer.invoke('privacy:get'),
    onChange: (callback) => subscribe('privacy:state', callback),
  },

  // ---------- Salidas de audio ----------
  audio: {
    /** Devuelve (Promise) { devices: [{ id, name, isDefault }], pendingId }. */
    getState: () => ipcRenderer.invoke('audio:get'),
    /** Pide usar otra salida (el id viene de la lista). */
    setOutput: (id) => ipcRenderer.send('audio:set-output', String(id)),
    /** Avisa cuando cambia la lista o la salida: callback(estado). */
    onChange: (callback) => subscribe('audio:state', callback),
  },

  // ---------- Volumen de Windows ----------
  airpods: {
    getState: () => ipcRenderer.invoke('airpods:get'),
    refresh: () => ipcRenderer.invoke('airpods:refresh'),
    stopScan: () => ipcRenderer.send('airpods:stop-scan'),
    setMode: mode => ipcRenderer.invoke('airpods:set-mode', String(mode)),
    repair: () => ipcRenderer.invoke('airpods:repair'),
    openSetup: () => ipcRenderer.invoke('airpods:setup'),
    openBluetooth: () => ipcRenderer.invoke('airpods:bluetooth-settings'),
    onChange: callback => subscribe('airpods:state', callback),
  },
  calls: {
    getState: () => ipcRenderer.invoke('calls:get'),
    open: id => ipcRenderer.invoke('calls:open', String(id)),
    onChange: callback => subscribe('calls:state', callback),
  },

  volume: {
    /** Devuelve (Promise) el último volumen conocido: { level (0 a 1 o null), muted }. */
    getState: () => ipcRenderer.invoke('volume:get'),
    /** Avisa cada vez que cambias el volumen o el silencio: callback({ level, muted }). */
    onChange: (callback) => subscribe('volume:changed', callback),
  },

  // ---------- Brillo de la pantalla (main/brightness-watch.js) ----------
  search: {
    query: (query) => ipcRenderer.invoke('search:query', String(query || '')),
    openApp: (appId) => ipcRenderer.invoke('search:open-app', String(appId || '')),
    openFolder: (id) => ipcRenderer.invoke('search:open-folder', String(id || '')),
    pin: (appId, pinned) => ipcRenderer.invoke('search:pin', String(appId || ''), pinned === true),
    fileAction: (action) => ipcRenderer.invoke('notices:action', { type: String(action?.type || ''), token: String(action?.token || '') }),
  },
  brightness: {
    /** Avisa cuando cambia el brillo del portátil: callback({ level de 0 a 1 }). */
    onChange: (callback) => subscribe('brightness:change', callback),
  },

  // ---------- Nota rápida ----------
  note: {
    /** Devuelve (Promise) { text } o, si no se pudo leer, { text: '', error }. */
    get: () => ipcRenderer.invoke('note:get'),
    /** Guarda el texto. Devuelve (Promise) { ok, error? }. */
    save: (text) => ipcRenderer.invoke('note:save', String(text)),
    /** La nota cambió desde fuera (sincronización entre PCs): callback({ text }). */
    onExternal: (callback) => subscribe('note:external', callback),
  },

  memory: {
    list: query => ipcRenderer.invoke('memory:list', query),
    read: id => ipcRenderer.invoke('memory:read', id),
    create: title => ipcRenderer.invoke('memory:create', title),
    save: (id, text, revision) => ipcRenderer.invoke('memory:save', id, text, revision),
    archive: (id, revision) => ipcRenderer.invoke('memory:archive', id, revision),
    openFolder: () => ipcRenderer.invoke('memory:open-folder'),
    ask: (question, options) => ipcRenderer.invoke('memory:ask', question, options),
    cancel: request => ipcRenderer.send('memory:cancel', request),
    onAnswer: callback => subscribe('memory:answer', callback),
  },

  premium: {
    suggestNote: id => ipcRenderer.invoke('premium:suggest-note', id),
    cancelNote: id => ipcRenderer.send('premium:cancel-note', id),
    saveNote: (title, text) => ipcRenderer.invoke('premium:save-note', title, text),
  },

  // Funciones Premium nuevas (main/plus/ipc.js): solo estos canales.
  plus: {
    aiState: () => ipcRenderer.invoke('plus:ai-get'),
    downloadAi: pack => ipcRenderer.invoke('plus:ai-download', pack === 'vision' ? 'vision' : 'text'),
    cancelAi: pack => ipcRenderer.send('plus:ai-cancel', pack === 'vision' ? 'vision' : 'text'),
    removeOldAi: () => ipcRenderer.invoke('plus:ai-remove-old'),
    onAi: callback => subscribe('plus:ai', callback),
    clipAi: (id, action) => ipcRenderer.invoke('plus:clip-ai', String(id), action === 'translate' ? 'translate' : 'summary'),
    cancelClipAi: () => ipcRenderer.send('plus:clip-ai-cancel'),
    askMichi: text => ipcRenderer.invoke('plus:agent', String(text || '').slice(0, 300)),
    listenState: () => ipcRenderer.invoke('plus:listen-get'),
    toggleListen: mode => ipcRenderer.invoke('plus:listen-toggle', mode === 'meeting' ? 'meeting' : 'subtitles'),
    onListen: callback => subscribe('plus:listen', callback),
    wantPulse: value => ipcRenderer.send('plus:pulse-want', value === true),
    onPulse: callback => subscribe('plus:pulse', callback),
    wantMonitor: value => ipcRenderer.send('plus:monitor-want', value === true),
    onMonitor: callback => subscribe('plus:monitor', callback),
    controls: () => ipcRenderer.invoke('plus:controls-get'),
    setAppVolume: (pid, value) => ipcRenderer.invoke('plus:app-volume', Number(pid), Number(value)),
    setAppMute: (pid, muted) => ipcRenderer.invoke('plus:app-mute', Number(pid), muted === true),
    setMasterVolume: value => ipcRenderer.invoke('plus:master-volume', Number(value)),
    setMasterMute: muted => ipcRenderer.invoke('plus:master-mute', muted === true),
    setBluetooth: on => ipcRenderer.invoke('plus:bluetooth', on === true),
    setBrightness: value => ipcRenderer.invoke('plus:brightness', Number(value)),
    liveList: () => ipcRenderer.invoke('plus:live-get'),
    liveCancel: id => ipcRenderer.invoke('plus:live-cancel', String(id || '').slice(0, 320)),
    onLive: callback => subscribe('plus:live', callback),
    xp: () => ipcRenderer.invoke('plus:xp-get'),
    onXp: callback => subscribe('plus:xp', callback),
    github: () => ipcRenderer.invoke('plus:github-get'),
    githubRefresh: () => ipcRenderer.invoke('plus:github-refresh'),
    setGithubToken: value => ipcRenderer.invoke('plus:github-token', typeof value === 'string' ? value.slice(0, 300) : ''),
    openGithub: url => ipcRenderer.invoke('plus:github-open', String(url || '').slice(0, 400)),
    onGithub: callback => subscribe('plus:github', callback),
    automations: () => ipcRenderer.invoke('plus:auto-get'),
    saveAutomations: rules => ipcRenderer.invoke('plus:auto-save', Array.isArray(rules) ? rules.slice(0, 20) : []),
    recorder: () => ipcRenderer.invoke('plus:recorder-get'),
    recorderStart: () => ipcRenderer.invoke('plus:recorder-start'),
    recorderChunk: (id, data) => { if (data instanceof ArrayBuffer && data.byteLength <= 64 * 1024 * 1024) ipcRenderer.send('plus:recorder-chunk', Number(id), data); },
    recorderStop: (id, cancelled) => ipcRenderer.invoke('plus:recorder-stop', Number(id), cancelled === true),
    recorderShow: () => ipcRenderer.invoke('plus:recorder-show'),
    onRecorder: callback => subscribe('plus:recorder', callback),
    onRecorderLimit: callback => subscribe('plus:recorder-limit', callback),
    plugins: () => ipcRenderer.invoke('plus:plugins-get'),
    togglePlugin: (id, on) => ipcRenderer.invoke('plus:plugin-toggle', String(id || '').slice(0, 40), on === true),
    runPlugin: (id, command) => ipcRenderer.invoke('plus:plugin-run', String(id || '').slice(0, 40), String(command || '').slice(0, 40)),
    pluginsFolder: () => ipcRenderer.invoke('plus:plugins-folder'),
    pluginsExample: () => ipcRenderer.invoke('plus:plugins-example'),
    onPlugins: callback => subscribe('plus:plugins', callback),
    sync: () => ipcRenderer.invoke('plus:sync-get'),
    syncChoose: () => ipcRenderer.invoke('plus:sync-choose'),
    syncNow: () => ipcRenderer.invoke('plus:sync-now'),
    syncSet: value => ipcRenderer.invoke('plus:sync-set', {
      enabled: typeof value?.enabled === 'boolean' ? value.enabled : undefined,
      sections: Array.isArray(value?.sections) ? value.sections.slice(0, 10).map(String) : undefined,
      forget: value?.forget === true,
    }),
    onSync: callback => subscribe('plus:sync', callback),
    mood: () => ipcRenderer.invoke('plus:mood-get'),
    moodAddRepo: () => ipcRenderer.invoke('plus:mood-add-repo'),
    moodRemoveRepo: folder => ipcRenderer.invoke('plus:mood-remove-repo', String(folder || '').slice(0, 400)),
    onMood: callback => subscribe('plus:mood', callback),
    commits: () => ipcRenderer.invoke('plus:commits-get'),
    onCommits: callback => subscribe('plus:commits', callback),
    onCommitsSaved: callback => subscribe('plus:commits-saved', callback),
    profilesGet: () => ipcRenderer.invoke('plus:profiles-get'),
    profileApply: (id) => ipcRenderer.invoke('plus:profile-apply', String(id || '').slice(0, 20)),
    profileRestore: () => ipcRenderer.invoke('plus:profile-restore'),
    screensGet: () => ipcRenderer.invoke('plus:screens-get'),
    streakGet: () => ipcRenderer.invoke('plus:streak-get'),
    onStreak: callback => subscribe('plus:streak', callback),
    agentSteps: () => ipcRenderer.invoke('plus:agent-steps-get'),
    agentDecide: (id, decision) => ipcRenderer.invoke('plus:agent-decide', { id, decision }),
    onAgentSteps: callback => subscribe('plus:agent-steps', callback),
    writeGet: () => ipcRenderer.invoke('plus:write-get'),
    write: (ask, tone, variant) => ipcRenderer.invoke('plus:write', { ask, tone, variant }),
    writeRewrite: (text, action) => ipcRenderer.invoke('plus:write-rewrite', { text, action }),
    writeCancel: () => ipcRenderer.invoke('plus:write-cancel'),
    writeClipboard: () => ipcRenderer.invoke('plus:write-clipboard'),
    writeCopy: text => ipcRenderer.invoke('plus:write-copy', text),
    formPrompt: () => ipcRenderer.invoke('plus:form-prompt'),
    knowMe: () => ipcRenderer.invoke('plus:know-me-get'),
    knowMeAdd: text => ipcRenderer.invoke('plus:know-me-add', String(text || '').slice(0, 400)),
    knowMeForget: id => ipcRenderer.invoke('plus:know-me-forget', String(id || '').slice(0, 20)),
    knowMeUndo: id => ipcRenderer.invoke('plus:know-me-undo', String(id || '').slice(0, 20)),
    onKnowMe: callback => subscribe('plus:know-me', callback),
    timeline: date => ipcRenderer.invoke('plus:timeline-get', String(date || '').slice(0, 10)),
    timelineForget: id => ipcRenderer.invoke('plus:timeline-forget', String(id || '').slice(0, 24)),
    timelineForgetDay: date => ipcRenderer.invoke('plus:timeline-forget-day', String(date || '').slice(0, 10)),
    timelineForgetHour: () => ipcRenderer.invoke('plus:timeline-forget-hour'),
    onTimeline: callback => subscribe('plus:timeline', callback),
    privacy: () => ipcRenderer.invoke('plus:privacy-get'),
    privacyClear: id => ipcRenderer.invoke('plus:privacy-clear', String(id || '').slice(0, 20)),
    backupExport: () => ipcRenderer.invoke('plus:backup-export'),
    backupOpen: () => ipcRenderer.invoke('plus:backup-open'),
    backupRestore: keys => ipcRenderer.invoke('plus:backup-restore', Array.isArray(keys) ? keys.slice(0, 10).map(String) : []),
    backupCancel: () => ipcRenderer.invoke('plus:backup-cancel'),
    recall: query => ipcRenderer.invoke('plus:recall', String(query || '').slice(0, 200)),
    recallAsk: question => ipcRenderer.invoke('plus:recall-ask', String(question || '').slice(0, 200)),
    recallCancel: () => ipcRenderer.send('plus:recall-cancel'),
    study: () => ipcRenderer.invoke('plus:study-get'),
    studyMake: noteId => ipcRenderer.invoke('plus:study-make', String(noteId || '').slice(0, 200)),
    studyCancel: () => ipcRenderer.send('plus:study-cancel'),
    studyReview: id => ipcRenderer.invoke('plus:study-review', String(id || '').slice(0, 40)),
    studyGrade: (id, index, knew) => ipcRenderer.invoke('plus:study-grade', String(id || '').slice(0, 40), Number(index), knew === true),
    studyRemove: id => ipcRenderer.invoke('plus:study-remove', String(id || '').slice(0, 40)),
    studyStart: id => ipcRenderer.invoke('plus:study-start', String(id || '').slice(0, 40)),
    onStudy: callback => subscribe('plus:study', callback),
    day: () => ipcRenderer.invoke('plus:day-get'),
    dayClear: () => ipcRenderer.invoke('plus:day-clear'),
    onDay: callback => subscribe('plus:day', callback),
    translateSel: () => ipcRenderer.invoke('plus:translate-sel-get'),
    translateSelTarget: to => ipcRenderer.invoke('plus:translate-sel-target', to),
    translateSelCopy: () => ipcRenderer.invoke('plus:translate-sel-copy'),
    translateSelReplace: () => ipcRenderer.invoke('plus:translate-sel-replace'),
    translateSelClose: () => ipcRenderer.send('plus:translate-sel-close'),
    onTranslateSel: callback => subscribe('plus:translate-sel', callback),
    meeting: () => ipcRenderer.invoke('plus:meeting-get'),
    meetingJoin: id => ipcRenderer.invoke('plus:meeting-join', id),
    onMeeting: callback => subscribe('plus:meeting', callback),
    // Tanda D: respuesta rápida (Michi propone; tú envías) y gestos
    replyDraft: (id, variant) => ipcRenderer.invoke('plus:reply-draft', Number(id), String(variant || 'auto')),
    replyCopy: (id, text) => ipcRenderer.invoke('plus:reply-copy', Number(id), String(text || '')),
    replyCancel: () => ipcRenderer.send('plus:reply-cancel'),
  },

  localAi: {
    getState: () => ipcRenderer.invoke('local-ai:get'),
    download: () => ipcRenderer.invoke('local-ai:download'),
    cancelDownload: () => ipcRenderer.send('local-ai:cancel-download'),
    onStatus: callback => subscribe('local-ai:status', callback),
  },

  // ---------- Portapapeles: lo que copias (solo en memoria) ----------
  clipboard: {
    /** Devuelve (Promise) { status, message, paused, items }. Cada item trae solo el principio del texto. */
    getState: () => ipcRenderer.invoke('clipboard:get'),
    /** Avisa de cada cambio (copiaste algo, fijaste...): callback(estado). */
    onChange: (callback) => subscribe('clipboard:state', callback),
    /** Vuelve a copiar el texto entero de un elemento. Devuelve (Promise) true si se copió. */
    copy: (id) => ipcRenderer.invoke('clipboard:copy', String(id)),
    read: (id) => ipcRenderer.invoke('clipboard:read', String(id)),
    /** Fijar (true) o soltar (false). Devuelve (Promise) { ok, error? }. */
    pin: (id, pinned) => ipcRenderer.invoke('clipboard:pin', String(id), pinned === true),
    remove: (id) => ipcRenderer.send('clipboard:remove', String(id)),
    /** Abre el Explorador con el archivo copiado marcado. */
    showInFolder: (id) => ipcRenderer.send('clipboard:show', String(id)),
    /** "Borrar": todo menos lo fijado. */
    clear: () => ipcRenderer.send('clipboard:clear'),
    /** Pausar (true) o volver a guardar lo que copias (false). */
    pause: (paused) => ipcRenderer.send('clipboard:pause', paused === true),
  },

  // ---------- Bandeja de archivos ----------
  tray: {
    /** Devuelve (Promise) { items, max }. Sin las rutas: solo nombre, tamaño e icono. */
    getState: () => ipcRenderer.invoke('tray:get'),
    /** Avisa de cada cambio: callback(estado). */
    onChange: (callback) => subscribe('tray:state', callback),
    /**
     * Añade los archivos que soltaste: un ARRAY de File (p. ej.
     * Array.from(event.dataTransfer.files); un FileList no cruza este puente).
     * Las rutas las saca este puente y van directas a main.js: la página no las ve.
     * Devuelve (Promise) { ok, added, duplicate, missing, full }.
     */
    addFiles: async (files) => {
      const dropped = [];
      for (const file of (Array.isArray(files) ? files : []).slice(0, 200)) {
        let path = '';
        try {
          path = webUtils.getPathForFile(file);
        } catch {
          path = ''; // no es un archivo de verdad
        }
        // El nombre también: lo que arrastras desde el navegador llega como un temporal de Windows
        // ("6f3a.tmp") y el suyo solo lo sabe la página. Y si no tiene ruta, sus bytes.
        const name = typeof file?.name === 'string' ? file.name : '';
        let bytes = null;
        if (!path && file?.size > 0 && file.size <= DROP_BYTES_MAX && typeof file.arrayBuffer === 'function') {
          bytes = await file.arrayBuffer().then((data) => new Uint8Array(data), () => null);
        }
        if (path || bytes) dropped.push({ path, name, bytes });
      }
      return ipcRenderer.invoke('tray:add', dropped);
    },
    /** "Añadir…": elegir archivos con la ventana de Windows. Devuelve (Promise) lo mismo que addFiles. */
    pick: () => ipcRenderer.invoke('tray:pick'),
    remove: (id) => ipcRenderer.send('tray:remove', String(id)),
    /** "Vaciar" (los archivos siguen en su sitio). */
    clear: () => ipcRenderer.send('tray:clear'),
    /** Comprueba que los archivos siguen en su sitio (al abrir la página). */
    refresh: () => ipcRenderer.send('tray:refresh'),
    /** Empieza a arrastrar estos archivos hacia fuera (en el dragstart de la página). */
    startDrag: (ids) => ipcRenderer.send('tray:drag', Array.from(ids || [], String)),
    /** Avisa cuando termina ese arrastre (soltaste o lo cancelaste). */
    onDragEnd: (callback) => subscribe('tray:drag-end', callback),
    /** Abre el Explorador con el archivo marcado. */
    open: (id) => ipcRenderer.invoke('tray:open', String(id)),
    showInFolder: (id) => ipcRenderer.send('tray:show', String(id)),
    onOpen: (callback) => subscribe('notch:show-tray', callback),
    readConversion: (id, format) => ipcRenderer.invoke('tray:read-conversion', String(id), String(format)),
    saveConversion: (id, format, bytes) => ipcRenderer.invoke('tray:save-conversion', String(id), String(format), bytes),
    startShare: (ids) => ipcRenderer.invoke('tray:start-share', Array.from(ids || [], String)),
    stopShare: () => ipcRenderer.invoke('tray:stop-share'),
    zip: (ids) => ipcRenderer.invoke('tray:zip', Array.from(ids || [], String)),
  },

  // ---------- IA: Claude Code y Antigravity ----------
  ai: {
    /** Devuelve (Promise) { server, lastEventAt, sessions, pending }. */
    getState: () => ipcRenderer.invoke('ai:get'),
    /** Avisa de cada cambio: callback(estado). */
    onChange: (callback) => subscribe('ai:state', callback),
    /**
     * Responde a una decisión pendiente. Devuelve (Promise) true si se aplicó.
     * decision: 'allow' | 'always' | 'deny' | 'answer' | 'approve' | 'reject' | 'terminal'
     * data: { answers: { "pregunta": "respuesta" } } en las preguntas
     */
    decide: (id, decision, data) => ipcRenderer.invoke('ai:decide', String(id), String(decision), data ?? null),
    /** Copia al portapapeles la configuración para pegar: 'claude' o 'agy'. */
    copySetup: (kind) => ipcRenderer.invoke('ai:copy-setup', String(kind)),
    /** Conectar Claude Code con un botón: { state, blocked } y { ok, error, backup, status }. */
    claudeStatus: () => ipcRenderer.invoke('ai:claude-status'),
    claudeConnect: () => ipcRenderer.invoke('ai:claude-connect'),
    claudeDisconnect: () => ipcRenderer.invoke('ai:claude-disconnect'),
    /** El mismo bloque para enseñarlo, con la clave tapada. */
    setupPreview: (kind) => ipcRenderer.invoke('ai:setup-preview', String(kind)),
  },

  // ---------- Conectar ChatGPT, Antigravity y Gemini ----------
  ia: {
    /** (Promise) { chatgpt: { step, error, email, intro } | false, agy: { step, error }, gemini, available }. */
    getState: () => ipcRenderer.invoke('ia:get'),
    onChange: (callback) => subscribe('ia:state', callback),
    /** who: 'chatgpt' | 'agy' | 'gemini'. Abre tu navegador en la página oficial. */
    connect: (who) => ipcRenderer.invoke('ia:connect', String(who)),
    /** Baja e instala Antigravity; solo vale justo después de preguntártelo. */
    install: () => ipcRenderer.invoke('ia:install'),
    cancel: (who) => ipcRenderer.invoke('ia:cancel', String(who)),
    disconnect: (who) => ipcRenderer.invoke('ia:disconnect', String(who)),
    introSeen: () => ipcRenderer.invoke('ia:intro-seen'),
    openUsage: () => ipcRenderer.invoke('ia:usage'),
  },

  // ---------- Chat (Claude y Gemini) ----------
  chat: {
    /** Devuelve (Promise) { messages, busy, provider, claudeModel }. */
    getState: () => ipcRenderer.invoke('chat:get'),
    /** Manda un mensaje. options: { provider, claudeModel }. Devuelve (Promise) { ok, error? }. */
    send: (text, options) => ipcRenderer.invoke('chat:send', String(text), options ?? {}),
    /** Estás escribiendo con la IA local elegida: el motor se va abriendo mientras tanto. */
    typing: (text, quick) => ipcRenderer.send('chat:typing', String(text ?? '').slice(0, 20000), quick === true),
    /** Copia al portapapeles el texto completo de un mensaje por su id. */
    copy: (id) => ipcRenderer.invoke('chat:copy', String(id)),
    open: () => ipcRenderer.send('chat:open'),
    /** Para la respuesta que se está escribiendo. */
    cancel: () => ipcRenderer.send('chat:cancel'),
    /** Nueva conversación (se olvida la anterior). */
    clear: () => ipcRenderer.send('chat:clear'),
    /** Avisa de cada mensaje nuevo o actualizado: callback({ message, busy }). */
    onUpdate: (callback) => subscribe('chat:update', callback),
    onChange: (callback) => subscribe('chat:update', (payload) => callback(payload?.message || payload)),
    /** Avisa cuando se borra la conversación. */
    onClear: (callback) => subscribe('chat:cleared', callback),
    onRestore: (callback) => subscribe('chat:restored', callback),
    onOpen: (callback) => subscribe('notch:show-chat', callback),
    getHistory: () => ipcRenderer.invoke('chat:history'),
    resume: (id) => ipcRenderer.invoke('chat:resume', String(id)),
    forget: (id) => ipcRenderer.invoke('chat:forget', String(id)),
  },
  computer: {
    getState: () => ipcRenderer.invoke('computer:get'),
    stop: () => ipcRenderer.send('computer:stop'),
    /** Un botón de su tarjeta en la isla: 'stop', 'wait', 'retry' o 'leave'. */
    press: (id) => ipcRenderer.send('computer:press', String(id)),
    onStatus: callback => subscribe('computer:status', callback),
  },

  // ---------- Clawd ----------
  clawd: {
    /** Devuelve (Promise) { sleeping }: si llevas un rato sin tocar el PC (o está bloqueado). */
    getState: () => ipcRenderer.invoke('clawd:get'),
    /** Avisa cuando se duerme (true) o se despierta (false): callback(sleeping). */
    onSleepChange: (callback) => subscribe('clawd:sleep', (sleeping) => callback(sleeping === true)),
  },

  /** Tras responder en la isla con el panel cerrado: devolver el foco a tu app. */
  releaseFocus: () => ipcRenderer.send('notch:release-focus'),

  // ---------- Tareas (Fase 12 + Hito 3) ----------
  tasks: {
    get: () => ipcRenderer.invoke('tasks:get'),
    add: (data) => ipcRenderer.invoke('tasks:add', data),
    update: (id, changes) => ipcRenderer.invoke('tasks:update', String(id), changes ?? {}),
    toggle: (id) => ipcRenderer.invoke('tasks:toggle', String(id)),
    remove: (id) => ipcRenderer.invoke('tasks:remove', String(id)),
    onChange: (callback) => subscribe('tasks:state', callback),
  },

  // ---------- Calendario iCal / Agenda (Hito 3 · Imagen 6) ----------
  calendar: {
    get: () => ipcRenderer.invoke('calendar:get'),
    sync: (options) => ipcRenderer.invoke('calendar:sync', options ?? {}),
    setUrl: (url) => ipcRenderer.invoke('calendar:set-url', String(url || '')),
    onChange: (callback) => subscribe('calendar:state', callback),
    /** Premium: crear, cambiar o borrar un evento de Outlook o Google desde la Agenda. */
    createEvent: (accountId, draft) => ipcRenderer.invoke('calendar:event-create', String(accountId), draft ?? {}),
    updateEvent: (accountId, remoteId, draft) => ipcRenderer.invoke('calendar:event-update', String(accountId), String(remoteId), draft ?? {}),
    deleteEvent: (accountId, remoteId) => ipcRenderer.invoke('calendar:event-delete', String(accountId), String(remoteId)),
  },

  // ---------- Agua / Hidratación (Fase 12) ----------
  water: {
    get: () => ipcRenderer.invoke('water:get'),
    drink: (ml) => ipcRenderer.invoke('water:drink', ml),
    onChange: (callback) => subscribe('water:state', callback),
  },

  // ---------- Horario (Fase 12) ----------
  schedule: {
    get: () => ipcRenderer.invoke('schedule:get'),
    add: (data) => ipcRenderer.invoke('schedule:add', data),
    remove: (id) => ipcRenderer.invoke('schedule:remove', String(id)),
    toggle: (id) => ipcRenderer.invoke('schedule:toggle', String(id)),
    onChange: (callback) => subscribe('schedule:state', callback),
  },

  // ---------- Focus Stats (Fase 12) ----------
  focusStats: {
    get: () => ipcRenderer.invoke('focus:get-stats'),
    /** Semana en barras, racha, mejor hora y comparación con la semana anterior. */
    insights: () => ipcRenderer.invoke('focus:get-insights'),
    onChange: (callback) => subscribe('focus:stats', callback),
  },

  // ---------- Premium: cuentas de calendario (Outlook y Google) ----------
  calendarAccounts: {
    get: () => ipcRenderer.invoke('calendar-accounts:get'),
    connect: (provider, options) => ipcRenderer.invoke('calendar-accounts:connect', String(provider), { mail: options?.mail === true }),
    disconnect: (id) => ipcRenderer.invoke('calendar-accounts:disconnect', String(id)),
    sync: () => ipcRenderer.invoke('calendar-accounts:sync'),
    onChange: (callback) => subscribe('calendar-accounts:state', callback),
  },

  // ---------- Clima (Fase 13) ----------
  weather: {
    get: () => ipcRenderer.invoke('weather:get'),
    onChange: (callback) => subscribe('weather:changed', callback),
    // Ajustes: la ciudad que escribiste, o una de las que se llaman igual
    setCity: (text) => ipcRenderer.invoke('weather:set-city', String(text ?? '')),
    setPlace: (place) => ipcRenderer.invoke('weather:set-place', { name: String(place?.name ?? ''), where: String(place?.where ?? ''), lat: Number(place?.lat), lon: Number(place?.lon) }),
    // la bienvenida: lo escrito, o una ciudad ya encontrada, con su clima y sin guardar nada
    peek: (query) => ipcRenderer.invoke('weather:peek', typeof query === 'string' ? query.slice(0, 80) : { name: String(query?.name ?? ''), where: String(query?.where ?? ''), lat: Number(query?.lat), lon: Number(query?.lon) }),
  },

  // ---------- IA Rápida (Fase 14 + Hito 1) ----------
  aiQuick: {
    open: (prompt) => ipcRenderer.send('ai:quick-open', typeof prompt === 'string' && prompt ? { prompt } : undefined),
    close: () => ipcRenderer.send('ai:quick-close'),
    pasteToApp: (text) => ipcRenderer.send('ai:paste-to-app', String(text || '')),
    captureScreen: () => ipcRenderer.invoke('ai:capture-screen'),
    getActiveApp: () => ipcRenderer.invoke('ai:get-active-app'),
    getCurrencyRates: () => ipcRenderer.invoke('currency:get-rates'),
    translate: (payload) => ipcRenderer.invoke('ai:translate', payload),
    cancelTranslate: () => ipcRenderer.send('ai:translate-cancel'),
    onShow: (callback) => subscribe('ai:quick-show', callback),
    onHide: (callback) => subscribe('ai:quick-hide', callback),
    onActiveApp: (callback) => subscribe('ai:active-app', callback),
    onEditAction: (callback) => subscribe('ai-quick:edit', callback),
  },

  // ---------- Motor de luz (Fase 10 / 12) ----------
  light: {
    onTrigger: (callback) => {
      const off1 = subscribe('light:trigger', (event) => callback(typeof event === 'string' ? { event } : event));
      const off2 = subscribe('light:urgentTask', (data) => callback({ event: 'urgentTask', data }));
      const off3 = subscribe('light:waterReminder', (data) => callback({ event: 'waterReminder', data }));
      const off4 = subscribe('light:celebrateWater', (data) => callback({ event: 'celebrateWater', data }));
      return () => { off1?.(); off2?.(); off3?.(); off4?.(); };
    },
  },

  // ---------- Teclado (Fase 11) ----------
  keyboard: {
    onEvent: (callback) => subscribe('keyboard:event', callback),
  },

  // ---------- Dictado por Voz Local (Fase 15) ----------
  voice: {
    /** Inicia la grabación del micrófono. */
    start: () => ipcRenderer.send('voice:start'),
    /** Detiene la grabación y activa la transcripción en WinHelper. */
    stop: () => ipcRenderer.send('voice:stop'),
    /** Cancela la grabación sin transcribir. */
    cancel: () => ipcRenderer.send('voice:cancel'),
    /** Devuelve (Promise) el estado actual: { state, modelAvailable, engine, preciseReady, whisperReady, downloading, micAllowed, language, shortcut }. */
    getStatus: () => ipcRenderer.invoke('voice:status'),
    /** Pega el texto proporcionado (o el último transcrito) en la aplicación activa previa. */
    paste: (text) => ipcRenderer.send('voice:paste', String(text || '')),
    /** Abre la configuración de privacidad del micrófono de Windows 11. */
    openPrivacySettings: () => ipcRenderer.send('voice:open-privacy'),
    /** Descarga un modelo de voz: 'precise' (Parakeet), 'whisper', o el que falte para dictar. Promise { ok, error? }. */
    downloadModel: (kind) => ipcRenderer.invoke('voice:download-model', kind),
    /** Avisa de cambios de estado: callback({ state, error?, ... }). */
    onStatus: (callback) => subscribe('voice:status', callback),
    /** Avisa de variaciones de nivel de audio (0 a 1): callback({ level, peak, rms }). */
    onLevel: (callback) => subscribe('voice:onLevel', callback),
    /** Avisa de transcripción completada: callback({ text, durationMs }). */
    onTranscript: (callback) => subscribe('voice:onTranscript', callback),
    /** Dictado en vivo: lo que llevas dicho mientras hablas: callback({ text }). */
    onPartial: (callback) => subscribe('voice:onPartial', callback),
    /** Avisa del progreso de descarga del modelo: callback({ kind, phase: 'download' | 'extract' | 'done', percent }). */
    onDownloadProgress: (callback) => subscribe('voice:download-progress', callback),
  },

  // ---------- Hey Michi (Premium) ----------
  heyMichi: {
    /** Devuelve (Promise) { state, reason, heard, reply, enabled, premium, modelReady, downloading, speak, ai }. */
    status: () => ipcRenderer.invoke('hey:status'),
    /** Descarga el modelo de la palabra de activación. Devuelve (Promise) { ok, error? }. */
    downloadModel: () => ipcRenderer.invoke('hey:download-model'),
    /** Avisa de cada cambio: escuchando, oyendo la orden, pensando o respondiendo. */
    onState: (callback) => subscribe('hey:state', callback),
  },

  // ---------- Centro de avisos ----------
  notices: {
    /** Devuelve (Promise) los avisos del proceso principal (Pomodoro, errores...). */
    getAll: () => ipcRenderer.invoke('notices:get'),
    /** Avisa de cada aviso nuevo: callback(aviso). */
    onAdd: (callback) => subscribe('notice:add', callback),
    /** Avisa cuando un aviso ya no hace falta (p. ej. el error se arregló): callback(clave). */
    onRemove: (callback) => subscribe('notice:remove', callback),
    /** "Borrar todo". */
    clear: () => ipcRenderer.send('notices:clear'),
    /** Quita avisos concretos (ids numéricos de main). */
    dismiss: (ids) => ipcRenderer.send('notices:dismiss', Array.isArray(ids) ? ids : []),
    /** Premium: abre la app que mandó la notificación de Windows. */
    openApp: (appId) => ipcRenderer.invoke('notifications:open-app', String(appId)),
    /** Casa: apps que mandaron avisos y cuáles están silenciadas. */
    apps: () => ipcRenderer.invoke('notifications:apps'),
    /** Premium: busca el correo del aviso y dice a quién iría la respuesta. */
    replyPrepare: (id) => ipcRenderer.invoke('notices:reply-prepare', Number(id)),
    /** Premium: manda la respuesta al correo que se enseñó. */
    replySend: (token, text) => ipcRenderer.invoke('notices:reply-send', String(token), String(text)),
    replyCancel: (token) => ipcRenderer.send('notices:reply-cancel', String(token)),
    /** Pulsa un botón de un aviso ({ type, token }): main decide si se permite. */
    action: (action) => ipcRenderer.invoke('notices:action', { type: String(action?.type || ''), token: String(action?.token || '') }),
  },

  // ---------- Smart OCR local (Hito 2 · Imagen 4) ----------
  ocr: {
    start: (options) => ipcRenderer.invoke('ocr:start', options ?? {}),
    cancel: () => ipcRenderer.send('ocr:cancel'),
    getStatus: () => ipcRenderer.invoke('ocr:status'),
    copy: (text) => ipcRenderer.invoke('ocr:copy', String(text || '')),
    /** Abre el enlace número `index` de lo último que leyó (main saca la dirección del texto). */
    openLink: (index) => ipcRenderer.invoke('ocr:open-link', Number(index)),
    openLanguageSettings: () => ipcRenderer.send('ocr:open-language-settings'),
    onStatus: (callback) => subscribe('ocr:status', callback),
    onResult: (callback) => subscribe('ocr:result', callback),
    cardShown: () => ipcRenderer.send('ocr:card-shown'),
    onIslandFade: (callback) => subscribe('ocr:island-fade', callback),
    islandFaded: () => ipcRenderer.send('ocr:island-faded'),
  },

  // ---------- Premium: licencia y actualizaciones ----------
  onEditionChange: (callback) => subscribe('edition:changed', callback),
  license: {
    get: () => ipcRenderer.invoke('license:get'),
    activate: (text) => ipcRenderer.invoke('license:activate', String(text || '').slice(0, 2048)),
    deactivate: () => ipcRenderer.invoke('license:deactivate'),
    startTrial: () => ipcRenderer.invoke('license:start-trial'),
    onChange: (callback) => subscribe('license:state', callback),
  },
  // ---------- Premium: tienda de temas y accesorios del gatito ----------
  store: {
    get: () => ipcRenderer.invoke('store:get'),
    refresh: () => ipcRenderer.invoke('store:refresh'),
    buy: (options) => ipcRenderer.invoke('store:buy', {
      item: String(options?.item || '').slice(0, 40), email: String(options?.email || '').slice(0, 254),
      acceptedTerms: options?.acceptedTerms === true, authorizedData: options?.authorizedData === true,
    }),
    equip: (kind, id) => ipcRenderer.invoke('store:equip', String(kind), String(id || '').slice(0, 40)),
    openTerms: () => ipcRenderer.invoke('store:open-terms'),
    onChange: (callback) => subscribe('store:state', callback),
    /** La isla: colores y figuras revisados del tema y el accesorio puestos. */
    look: () => ipcRenderer.invoke('store:look'),
    onLook: (callback) => subscribe('store:look', callback),
  },
  updates: {
    get: () => ipcRenderer.invoke('update:get'),
    check: () => ipcRenderer.invoke('update:check'),
    install: () => ipcRenderer.invoke('update:install'),
    onChange: (callback) => subscribe('update:state', callback),
  },
});

// ---------- Memoria ----------
// Blink (el motor de la página) acumula estilos desechados y tarda mucho en recogerlos: medido, el
// proceso de la página pasaba de ~180 MB a ~1 GB con música. Cada 30 s mientras la página está activa
// se mira su montón y, si pasa del límite, se le pide que libere (clearCache avisa de presión de memoria).
// Se pausa automáticamente cuando está oculta, en pantalla completa, pausada o en reposo colapsado.
if (canMonitorMemory) {
  syncMemoryGuard();
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        stopMemoryGuard();
        webFrame.clearCache();
      } else {
        markMemoryActivity();
      }
    });
    document.addEventListener('pointerdown', markMemoryActivity, { passive: true, capture: true });
    document.addEventListener('keydown', markMemoryActivity, { passive: true, capture: true });
  }
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('beforeunload', stopMemoryGuard, { once: true });
  }
}
