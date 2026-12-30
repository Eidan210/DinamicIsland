// =============================================================================
//  main.js — Punto de entrada del proceso principal de Electron
// -----------------------------------------------------------------------------
//  Electron tiene dos mundos:
//    • Proceso principal (este archivo y la carpeta main/): es Node.js y tiene
//      acceso al sistema. Crea la ventana, registra atajos, lee archivos...
//    • Renderer (la carpeta renderer/): una página web que solo dibuja la
//      interfaz. Por seguridad NO tiene acceso a Node: nos pide cosas por IPC a
//      través del puente que define preload.js.
//
//  Este archivo solo arranca la app y conecta los módulos de main/:
//    state.js      estado compartido (la ventana, la configuración...)
//    bridge.js     hablar con la página (IPC)
//    notices.js    los avisos de Notch (centro de avisos)
//    config.js     config/settings.json y su recarga automática
//    theme.js      tema claro u oscuro del panel
//    window.js     la ventana: posición, abrir/cerrar, foco, clics, menú
//    shortcuts.js  atajos de teclado globales (abrir/cerrar y uno por página)
//    pomodoro.js   el temporizador Pomodoro y su notificación
//    links.js      config/links.json
//    helper.js     el helper de Windows en C# (helpers/WinHelper)
//    music.js      la música que suena en Windows (vía el helper)
//    lrc.js        leer letras sincronizadas y elegir la mejor
//    lyrics.js     las letras (LRCLIB, la única conexión a internet)
//    audio.js      las salidas de audio (vía el helper)
//    volume.js     el volumen de Windows (vía el helper)
//    note.js       la nota rápida (nota.md en tu carpeta de datos)
//    clipboard-history.js / clipboard.js  lo que copias (solo texto, solo en memoria)
//    tray.js       la bandeja de archivos (sueltas archivos en la isla)
//    ai-logic.js   qué significa cada evento de Claude Code (lógica pura)
//    ai-sessions.js las sesiones de Claude Code y Antigravity, y sus decisiones
//    ai-server.js  el servidor local (127.0.0.1) que recibe sus eventos
//    ai-chat-parse.js / ai-chat.js  el chat con Claude y Gemini (sus CLI)
//    idle.js       ¿estás delante del PC? (para que Clawd se duerma)
//    ipc.js        todo lo que la página puede pedir
// =============================================================================

'use strict';

const { app, Menu, powerMonitor, screen, session } = require('electron');
// La app ahora se llama Michi, pero sus datos siguen en %APPDATA%\Notch:
// así nadie pierde ajustes, notas ni licencia al actualizar.
if (!app.commandLine.hasSwitch('studio-preview')) {
  try { app.setPath('userData', require('node:path').join(app.getPath('appData'), 'Notch')); } catch {}
}
const { APP_ID, state } = require('./main/state');
const { sendToRenderer, installRendererPermissions } = require('./main/bridge');
const config = require('./main/config');
const { applyTheme } = require('./main/theme');
const notchWindow = require('./main/window');
const shortcuts = require('./main/shortcuts');
const pomodoro = require('./main/pomodoro');
const timers = require('./main/timers');
const links = require('./main/links');
const helper = require('./main/helper');
const lyrics = require('./main/lyrics');
const aiServer = require('./main/ai-server');
const aiSessions = require('./main/ai-sessions');
const aiChat = require('./main/ai-chat');
const idle = require('./main/idle');
const clipboardHistory = require('./main/clipboard');
const { registerIpcHandlers } = require('./main/ipc');
const airpods = require('./main/airpods');
const systemTray = require('./main/system-tray');
const loginItem = require('./main/login-item');
const keyboard = require('./main/keyboard');
const tasks = require('./main/tasks');
const water = require('./main/water');
const schedule = require('./main/schedule');
const focusStats = require('./main/focus-stats');
const aiQuick = require('./main/ai-quick');
const voice = require('./main/voice');
const gaming = require('./main/gaming');
const ocr = require('./main/ocr');
const windowsNotifications = require('./main/windows-notifications');
const calendar = require('./main/calendar');

/** ¿Cambió algún atajo? (comparamos el texto de todos) */
function shortcutsKey(settings) {
  return JSON.stringify([
    settings.shortcut,
    settings.pageShortcuts,
    settings.aiShortcut,
    settings.voiceShortcut,
    settings.ocrShortcut,
    settings.translateShortcut,
    settings.pageOrder,
    settings.hiddenPages,
  ]);
}

/** Al guardar algo en config/, se aplica al momento (sin reiniciar). */
function onConfigChanged(changedFiles) {
  if (changedFiles.has('settings.json')) {
    const previousShortcuts = shortcutsKey(state.settings);
    const previous = state.settings;
    state.settings = config.loadSettings();
    if (shortcutsKey(state.settings) !== previousShortcuts) shortcuts.registerShortcuts();
    applyTheme();
    lyrics.onSettingsChanged(); // "lyrics": encender o apagar las letras al momento
    aiServer.onSettingsChanged(previous); // "ai" / "aiPort": encender, apagar o cambiar de puerto
    idle.onSettingsChanged(); // "clawd" / "clawdSleepMinutes"
    clipboardHistory.onSettingsChanged(previous); // "clipboard": encender o apagar el historial
    windowsNotifications.onSettingsChanged(previous); // "windowsNotifications" / "doNotDisturb"
    try { require('./main/brightness-watch').syncBrightnessWatch(); } catch {} // "brightnessIndicator"
    if (['floatingPlayer', 'floatingPlayerLyrics', 'lyricsOffset'].some(key => previous?.[key] !== state.settings[key])) { try { require('./main/floating-player').sync(); } catch {} } // reproductor flotante
    try { require('./main/plus/pulse').sync(); } catch {} // "musicPulse": dejar de escuchar al momento
    try { require('./main/plus/live').startLive(); } catch {} // "liveActivities": empezar a vigilar Descargas
    try { require('./main/plus/sync').onSettingsChanged(); } catch {} // "syncEnabled" / "syncFolder"
    try { require('./main/plus/mood').syncRepos(); } catch {} // "michiPersonality" / "personalityRepos" / "githubStreak"
    if (previous?.screenMode !== state.settings.screenMode) { try { require('./main/plus/screens').syncScreens(); } catch {} } // "screenMode"
    if (['studyStreak', 'streakGoalMinutes', 'streakReminderHour'].some(key => previous?.[key] !== state.settings[key])) { try { require('./main/plus/streak').syncStreak(); } catch {} } // racha de estudio
    if (['desktopWidgets', 'desktopWidgetItems', 'desktopWidgetCorner'].some(key => JSON.stringify(previous?.[key]) !== JSON.stringify(state.settings[key]))) { try { require('./main/plus/widgets').syncWidgets(); } catch {} } // widgets del escritorio
    try { require('./main/weather').onSettingsChanged(previous, state.settings); } catch {} // "weather" / "weatherCity" / "weatherMichi"
    calendar.onSettingsChanged(previous); // "calendarIcsUrl" / "calendarSyncMinutes" / "calendarReminderMinutes"
    // Si el Pomodoro está parado, la nueva duración se aplica ya; si está en
    // marcha, se aplicará al reiniciarlo.
    pomodoro.onSettingsChanged();
    timers.onSettingsChanged(); // "timerSound" / "doNotDisturb" / "hour12"
    notchWindow.applyScreenPlacement(previous);
    notchWindow.syncSmartIsland(previous); // "smartIsland": Barra inteligente
    systemTray.updateTrayMenu();
    sendToRenderer('settings:changed', state.settings);
    console.log('[config] settings.json recargado.');
  }

  if (changedFiles.has('links.json')) {
    const count = links.loadLinks();
    sendToRenderer('links:changed', links.getLinksForRenderer());
    console.log(`[config] links.json recargado (${count} links).`);
  }
}

function onDisplaysChanged() {
  notchWindow.repositionWindow();
  sendToRenderer('settings:displays:changed', notchWindow.getDisplayOptions());
}

function cleanupMainResources({ forShutdown = false } = {}) {
  try {
    if (app.isReady?.()) shortcuts.unregisterShortcuts();
  } catch {}
  config.stopConfigWatcher?.();
  notchWindow.stopDevMetricsLogger?.();
  calendar.stopCalendar?.();
  try { require('./main/weather').stopWeather(); } catch {}
  try { require('./main/calendar-accounts').stopCalendarAccounts(); } catch {}
  water.stopWater?.();
  tasks.stopTasks?.();
  schedule.stopSchedule?.();
  idle.stopIdleWatch?.();
  pomodoro.stopPomodoro?.();
  try { timers.stopTimers(); } catch {}
  try { require('./main/brightness-watch').stopBrightnessWatch(); } catch {}
  try { require('./main/hey-michi').stopHeyMichi(); } catch {}
  try { require('./main/plus/listen').stopListening(); } catch {}
  try { require('./main/plus/pulse').stopPulse(); } catch {}
  try { require('./main/plus/recorder').shutdown(); } catch {}
  for (const [file, stop] of [['wellbeing', 'stopWellbeing'], ['monitor', 'stopMonitor'], ['live', 'stopLive'], ['gamer', 'stopGamer'], ['automations', 'stopAutomations'], ['github', 'stopGithub'], ['plugins', 'stopPlugins'], ['sync', 'stopSync'], ['mood', 'stopMood'], ['commits', 'stopCommits'], ['day', 'stopDay'], ['timeline', 'stopTimeline'], ['meeting', 'stopMeeting'], ['screens', 'stopScreens'], ['widgets', 'stopWidgets'], ['streak', 'stopStreak']]) {
    try { require(`./main/plus/${file}`)[stop](); } catch {}
  }
  voice.stopVoiceModule?.();
  systemTray.destroySystemTray?.();
  airpods.stopAirPods?.();
  helper.stopHelper?.({ forShutdown });
  aiServer.stopAiServer?.();
  const chatWrites = aiChat.stopChat?.();
  const vaultWrites = require('./main/memory-vault').flushVault();
  gaming.shutdown?.();
  try { require('./main/file-share').stopShare?.(); } catch {}
  try { require('./main/computer-control').stopComputer?.('Michi cerrado'); } catch {}
  try { require('./main/ai-translate').cancelTranslation?.(); } catch {}
  try {
    screen?.removeListener?.('display-metrics-changed', onDisplaysChanged);
    screen?.removeListener?.('display-added', onDisplaysChanged);
    screen?.removeListener?.('display-removed', onDisplaysChanged);
    powerMonitor?.removeListener?.('suspend', pomodoro.pausePomodoro);
    powerMonitor?.removeListener?.('resume', timers.onResume);
  } catch {}
  return chatWrites || vaultWrites ? Promise.allSettled([chatWrites, vaultWrites]) : null;
}

// Menos RAM: funciones de Chrome que Michi no usa (traductor de páginas, sugerencias
// de autocompletar, el proceso de reserva para pestañas nuevas y las teclas multimedia,
// que ya las lee el helper de Windows). No cambia nada de lo que se ve.
app.commandLine.appendSwitch('disable-features', [
  'Translate',
  'OptimizationHints',
  'AutofillServerCommunication',
  'SpareRendererForSitePerProcess',
  'HardwareMediaKeyHandling',
  'BackForwardCache',
].join(','));
// El servicio de red corre dentro del proceso principal: un proceso menos en el
// Administrador de tareas (Michi casi no usa la red y nada cambia en lo que hace).
app.commandLine.appendSwitch('enable-features', 'NetworkServiceInProcess2,NetworkServiceInProcess');

// Solo puede haber un Notch a la vez. Si lo abres otra vez, la copia nueva se
// cierra sola y la que ya estaba abierta despliega su panel.
const hasSingleInstanceLock = app.requestSingleInstanceLock();

if (!hasSingleInstanceLock) {
  // Chromium puede escribir antes algún error de "cache" (Acceso denegado):
  // es esta copia intentando usar la caché de la que ya está abierta. Es inofensivo.
  console.log('[michi] Michi ya estaba abierto: le pido que abra su panel y cierro esta copia.');
  require('./main/relevo').skipRelay();
  app.quit();
} else {
  // Windows agrupa las notificaciones por este identificador.
  app.setAppUserModelId(APP_ID);
  require('./main/window-icon').initWindowIcons(app);

  app.on('second-instance', (_event, argv = []) => {
    if (!Array.isArray(argv) || !argv.includes('--hidden')) {
      notchWindow.openAfterLaunchGreeting();
    }
  });

  app.whenReady().then(() => {
    installRendererPermissions(session.defaultSession);
    // Grabador (Premium): la isla puede capturar la pantalla solo tras pulsar «Grabar».
    try {
      const recorder = require('./main/plus/recorder');
      require('./main/bridge').setCaptureGate(() => recorder.armed());
      session.defaultSession.setDisplayMediaRequestHandler((request, callback) => { void recorder.chooseSource(request, callback); });
    } catch (error) { console.warn(`[plus] grabador: ${error.message}`); }
    // Electron trae un corrector ortográfico que, al arrancar, descarga
    // diccionarios de servidores de Google (aunque esté desactivado). La nota
    // no lo usa: lo apagamos y mandamos esa descarga a tu propio PC
    // (127.0.0.1), donde falla sin salir a internet. Solo se permite LRCLIB.
    session.defaultSession.setSpellCheckerDictionaryDownloadURL('http://127.0.0.1:9/');
    session.defaultSession.setSpellCheckerEnabled(false);

    // La barra de tareas saca el logo del acceso directo: que lo tenga antes de abrir una ventana.
    setTimeout(() => require('./main/acceso-directo').keepShortcutLogo(), 1500);

    // Sin menú de aplicación: evita atajos por defecto como Ctrl+W (cerrar) o Ctrl+R.
    Menu.setApplicationMenu(null);

    config.keepOldDefaultsOnce(); // lo que ya usabas (ciudad y cuenta atrás) se queda
    config.applyDraftLookOnce(); // el aspecto del rediseño, una sola vez
    state.settings = config.loadSettings();
    loginItem.syncLoginItemState();
    applyTheme();
    links.loadLinks();
    pomodoro.resetPomodoro(); // aplica la duración de settings.json
    // Al pulsar la notificación del Pomodoro, se abre la pestaña Focus.
    pomodoro.setNotificationClickHandler(() => notchWindow.openTab('focus'));

    registerIpcHandlers();
    notchWindow.createWindow();
    shortcuts.registerShortcuts();
    config.watchConfigFolder(onConfigChanged);
    gaming.initGaming();
    helper.startHelper();
    airpods.initAirPods();
    keyboard.initKeyboard();
    try { require('./main/brightness-watch').startBrightnessWatch(); } catch (error) { console.warn(`[brillo] ${error.message}`); }
    try { require('./main/floating-player').sync(); } catch (error) { console.warn(`[reproductor] ${error.message}`); }
    tasks.initTasks();
    try { timers.initTimers(); } catch (error) { console.warn(`[timers] ${error.message}`); }
    water.initWater();
    // Premium · tanda 3 (cada uno comprueba la edición y su ajuste antes de actuar).
    for (const [file, start] of [['wellbeing', 'startWellbeing'], ['monitor', 'startMonitor'], ['summary', 'startSummary'], ['focus-block', 'startFocusBlock'], ['live', 'startLive'],
      ['gamer', 'startGamer'], ['automations', 'startAutomations'], ['github', 'startGithub'], ['plugins', 'startPlugins'], ['sync', 'startSync'], ['mood', 'startMood'], ['commits', 'startCommits'],
      ['day', 'startDay'], ['study', 'startStudyMode'], ['meeting', 'startMeeting'], ['screens', 'startScreens'], ['widgets', 'startWidgets'], ['streak', 'startStreak']]) {
      try { require(`./main/plus/${file}`)[start](); } catch (error) { console.warn(`[plus] ${file}: ${error.message}`); }
    }
    // El clima en la isla (con «weather» encendido): Michi se viste según el de tu ciudad. No es Premium.
    try {
      void require('./main/weather').startWeather({
        send: (channel, weather) => {
          sendToRenderer(channel, weather);
          try { require('./main/plus/widgets').onWeather(weather); } catch {}
        },
        power: powerMonitor,
        ask: (city) => {
          if (require('./main/casa-clawd').getCasaWindow()) return false; // está en Ajustes, delante de la pregunta
          require('./main/notices').addNotice({
            key: 'weather:city', kind: 'weather', tone: 'info', alert: true, title: '¿En qué ciudad estás?', text: city ? `Ahora Michi te enseña el clima de ${city}.` : 'Dímela y te enseño el clima en la isla.',
            actions: [{ type: 'weather-city', label: 'Elegir ciudad' }],
          });
          return true;
        },
      });
    } catch (error) { console.warn(`[clima] ${error.message}`); }
    schedule.initSchedule();
    calendar.initCalendar();
    focusStats.initFocusStats();
    aiQuick.initAiQuick();
    voice.initVoice();
    ocr.initOcr();
    windowsNotifications.initWindowsNotifications();
    // Licencia Premium y actualizaciones: avisan a la isla y a la Casa cuando cambian.
    const license = require('./main/license');
    const updater = require('./main/updater');
    const { isPremiumEdition } = require('./main/edition');
    let lastEdition = isPremiumEdition();
    license.onChange((status) => {
      sendToRenderer('license:state', status);
      const premium = isPremiumEdition();
      if (premium !== lastEdition) { lastEdition = premium; sendToRenderer('edition:changed', premium ? 'premium' : 'beta'); }
    });
    updater.onChange((status) => sendToRenderer('update:state', status));
    const calendarAccounts = require('./main/calendar-accounts');
    calendarAccounts.onChange((status) => sendToRenderer('calendar-accounts:state', status));
    calendarAccounts.initCalendarAccounts();
    license.initLicense();
    // Tienda: la Casa recibe el catálogo y la isla solo el aspecto revisado.
    const store = require('./main/store');
    store.onChange((status, look) => {
      sendToRenderer('store:state', status);
      sendToRenderer('store:look', look);
    });
    store.initStore();
    // Hey Michi: escucha local de la palabra de activación (apagado hasta que se encienda en la Casa).
    require('./main/hey-michi').initHeyMichi();
    require('./main/recorrido').initTour(); // Premium: ofrece el recorrido una vez a quien ya usaba Michi
    updater.initUpdater({ enabled: () => state.settings?.autoUpdate !== false });
    const pcLight = require('./main/computer-overlay');
    let fullscreen = false;
    helper.onHelperMessage('fullscreen', (msg) => {
      const active = fullscreen = Boolean(msg && msg.active);
      // Mientras la IA usa tu PC la isla no se esconde: la luz tapa el monitor sin ser un juego y, si la IA
      // pone algo a pantalla completa, «Terminar» tiene que seguir a la vista. Al acabar se mira otra vez.
      if (active && pcLight.getWindow()) { pcLight.onceGone(() => notchWindow.setFullscreenHidden(fullscreen)); return; }
      // la pantalla de «Copiar texto» tapa el monitor, pero es de Michi: no esconde la isla
      if (active && require('./main/ocr').ownScreenUp()) return;
      notchWindow.setFullscreenHidden(active);
    });

    systemTray.initSystemTray();

    // IA: el servidor local para Claude Code y Antigravity. Los eventos que
    // vengan de la carpeta del chat de Notch no son sesiones tuyas: se ignoran.
    aiSessions.setIgnoredDirs([aiChat.getChatDir()]);
    aiServer.startAiServer();
    // Si Michi se cerró mientras la IA usaba el equipo, su programa pudo quedar abierto: se cierra y se avisa.
    let leftovers = false;
    const closeLeftovers = async (status) => {
      if (status !== 'ok' || leftovers) return;
      leftovers = true;
      const who = await require('./main/computer-process').closeLeftovers();
      if (who) require('./main/notices').addNotice({ key: 'usar-mi-pc:resto', kind: 'ai', tone: 'success', alert: true, title: 'Cerré lo que quedó abierto', text: `${who} seguía activo de antes` });
    };
    helper.onHelperStatus(closeLeftovers);
    void closeLeftovers(helper.getHelperStatus());

    // Clawd se duerme si llevas un rato sin tocar el PC (o lo bloqueas).
    idle.startIdleWatch();

    // Si conectas/desconectas un monitor o cambias resolución/escala, recolocamos el notch.
    // (Son eventos del sistema: no hay ningún temporizador comprobando nada.)
    screen.on('display-metrics-changed', onDisplaysChanged);
    screen.on('display-added', onDisplaysChanged);
    screen.on('display-removed', onDisplaysChanged);

    // Si el portátil se suspende, pausamos el Pomodoro: no estabas trabajando.
    powerMonitor.on('suspend', pomodoro.pausePomodoro);
    // Un temporizador o una alarma no se pausan: al despertar se mira si alguno terminó.
    powerMonitor.on('resume', timers.onResume);

    // En reinicios/apagados de Windows (incluyendo Windows Update) no bloqueamos el cierre.
    let shutdownHandled = false;
    const onSystemShutdown = () => {
      if (shutdownHandled) return;
      shutdownHandled = true;
      state.isSystemShutdown = true;
      state.isQuitting = true;
      cleanupMainResources({ forShutdown: true });
      const { BrowserWindow } = require('electron');
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed()) win.destroy();
      }
      app.quit();
    };
    powerMonitor.on('shutdown', onSystemShutdown);
    app.on('session-end', onSystemShutdown);
  });

  let exitWaited = false;
  app.on('before-quit', () => {
    state.isQuitting = true;
    require('./main/file-share').stopShare();
    gaming.shutdown();
    if (!state.isSystemShutdown) {
      helper.stopHelper({ forShutdown: false });
    }
  });

  app.on('will-quit', (event) => {
    const forShutdown = Boolean(state.isSystemShutdown);
    const chatWrites = cleanupMainResources({ forShutdown });
    if (forShutdown || exitWaited) return;
    const pending = [];
    if (helper.hasPendingStop?.() && typeof helper.waitForHelperStop === 'function') pending.push(helper.waitForHelperStop(150));
    if (chatWrites) pending.push(chatWrites);
    if (!pending.length) return;
    exitWaited = true;
    event.preventDefault();
    Promise.allSettled(pending).finally(() => app.quit());
  });
}
