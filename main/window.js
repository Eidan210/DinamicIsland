// =============================================================================
//  main/window.js — La ventana del notch
// -----------------------------------------------------------------------------
//  Crea la ventana transparente, la coloca arriba del monitor principal, abre y
//  cierra el panel, gestiona el foco, los clics que atraviesan la ventana y el
//  menú del clic derecho.
// =============================================================================

'use strict';

const { app, BrowserWindow, Menu, screen } = require('electron');
const path = require('node:path');
const { IS_DEV, ROOT_DIR, state } = require('./state');
const { sendToRenderer } = require('./bridge');
const { islandPage, protectNavigation } = require('./window-security');
const pomodoro = require('./pomodoro');
const music = require('./music');
const relevo = require('./relevo');

// La ventana mide SIEMPRE lo mismo: el panel abierto + un margen transparente
// para la sombra (y para el pequeño rebote al abrirse). La animación se hace
// con CSS dentro de esta ventana fija, porque redimensionar ventanas
// transparentes en Windows produce parpadeos.
// ⚠️ Si cambias PANEL_* o el desplazamiento flotante, revisa también el CSS de la isla.
const PANEL_WIDTH = 780;
const PANEL_HEIGHT = 480;
const MAX_TOP_GAP = 12; // máximo del margen configurable en Pantalla
const FLOAT_OFFSET = 14; // separación extra en island-placement.css
const SHADOW_MARGIN = 50; // espacio extra alrededor para que la sombra no se corte
const WINDOW_WIDTH = PANEL_WIDTH + SHADOW_MARGIN * 2; // 880 px
// Reserva el margen máximo para evitar redimensionar la ventana al cambiar de forma.
const WINDOW_HEIGHT = MAX_TOP_GAP + FLOAT_OFFSET + PANEL_HEIGHT + SHADOW_MARGIN;
let launchGreetingFinished = false;
let openPanelAfterGreeting = false;

// Premium (isla por pantalla): «Sigue al ratón» puede mover la isla a otra pantalla sin tocar el ajuste guardado.
let displayOverride = null;
function setDisplayOverride(id) {
  const next = id ? String(id) : null;
  if (next === displayOverride) return false;
  displayOverride = next;
  repositionWindow();
  return true;
}

/** Obtiene el monitor configurado o el principal. */
function getTargetDisplay() {
  const displays = screen.getAllDisplays();
  if (displayOverride) {
    const chosen = displays.find((d) => String(d.id) === displayOverride);
    if (chosen) return chosen;
  }
  if (state.settings && state.settings.monitor && state.settings.monitor !== 'primary') {
    const match = displays.find((d) => String(d.id) === String(state.settings.monitor));
    if (match) return match;
  }
  return screen.getPrimaryDisplay();
}

function getDisplayOptions() {
  return screen.getAllDisplays().map(({ id, label, bounds }, index) => ({
    id: String(id),
    label: `${label || `Pantalla ${index + 1}`} · ${bounds.width} × ${bounds.height}`,
  }));
}

/** Calcula dónde va la ventana según el monitor y la escala. */
function getWindowBounds() {
  const display = getTargetDisplay();
  const zoomFactor = ((state.settings && state.settings.scale) || 100) / 100;
  const scaledWidth = Math.round(WINDOW_WIDTH * zoomFactor);
  const scaledHeight = Math.round(WINDOW_HEIGHT * zoomFactor);
  // bounds = el monitor completo → centramos: display.bounds.width - WINDOW_WIDTH escalado
  return {
    x: Math.round(display.bounds.x + (display.bounds.width - scaledWidth) / 2),
    y: display.workArea.y,
    width: scaledWidth,
    height: scaledHeight,
  };
}

function createWindow() {
  const studioPreview = app.commandLine?.hasSwitch?.('studio-preview') === true;
  const win = new BrowserWindow({
    ...getWindowBounds(),
    title: studioPreview ? 'Michi Studio · Preview' : 'Michi',
    show: false, // la mostramos cuando el HTML esté listo (evita un destello)
    frame: false, // sin barra de título ni bordes
    transparent: true, // lo que no pinte el CSS se ve transparente
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true, // siempre por encima del resto de ventanas
    skipTaskbar: !studioPreview, // la prueba puede encontrarse en Alt+Tab sin afectar a la app habitual
    type: studioPreview ? 'normal' : 'toolbar',
    webPreferences: {
      preload: path.join(ROOT_DIR, 'preload.js'),
      contextIsolation: true, // la página no puede tocar el preload ni Node
      nodeIntegration: false, // nada de require() en la página
      sandbox: true,
      spellcheck: false,
    },
  });
  state.win = win;
  if (studioPreview) {
    openAfterLaunchGreeting();
    win.on('page-title-updated', (event) => event.preventDefault());
  }

  protectNavigation(win.webContents);
  // npm run fps (o Michi.exe --fps): la isla muestra arriba a la izquierda sus fotogramas por segundo.
  if (process.argv.includes('--fps')) win.loadFile(islandPage, { query: { fps: '1' } });
  else win.loadFile(islandPage);

  // Empezamos en modo "atravesable": los clics pasan a las ventanas de abajo.
  // Con forward: true la página sigue recibiendo los MOVIMIENTOS del ratón, y
  // así sabe cuándo te acercas al notch.
  win.setIgnoreMouseEvents(true, { forward: true });

  // showInactive = mostrar la ventana SIN robarle el foco a la app que uses.
  // Recién instalado, primero se espera a que el instalador ceda el sitio de su isla.
  win.once('ready-to-show', () => relevo.whenRelayed(syncFullscreenPresentation));
  // npm run perf: mide arranque, CPU y memoria en reposo (no hace nada sin --perf-report).
  if (process.argv.includes('--perf-report')) require('./perf-report').startPerfReport({ app, win });

  // Cada vez que la página (re)carga, le mandamos el estado actual. Así un
  // Ctrl+R en las DevTools no deja a main y a la página desincronizados.
  win.webContents.on('did-finish-load', () => {
    const zoomFactor = ((state.settings && state.settings.scale) || 100) / 100;
    win.webContents.setZoomFactor(zoomFactor);
    setMouseInteractive(false);
    sendToRenderer('notch:expanded', state.isExpanded);
  });

  win.webContents.on('console-message', ({ level, message, lineNumber, sourceId }) => {
    if (level === 'warning' || level === 'error') {
      console.warn(`[renderer] ${message} (${sourceId}:${lineNumber})`);
    }
  });

  // Clic fuera del panel (en otra ventana, el escritorio, el otro monitor...)
  // = nuestra ventana pierde el foco → cerramos el panel. Salvo mientras está
  // abierta la ventana de elegir archivos (la bandeja): esa se lleva el foco.
  win.on('blur', () => {
    // La IA está respondiendo y el puntero sigue sobre la isla: no fue un clic fuera, sino otro programa que
    // se puso delante (un juego, un aviso de Windows). La respuesta se queda a la vista.
    if (mouseInteractive && (state.isExpanded || state.aiQuickOpen) && require('./ai-chat').isAnswering()) return;
    // el recorrido de Premium espera a que pruebes algo en otra ventana (main/recorrido.js)
    if (state.isExpanded && !IS_DEV && !state.dialogOpen && !state.tourHold) setExpanded(false);
    if (state.aiQuickOpen && !IS_DEV) {
      const { closeAiQuick } = require('./ai-quick');
      closeAiQuick({ restoreFocus: false });
    }
  });

  // Alt+F4 con el panel abierto: lo cerramos en lugar de salir de la app.
  // Para salir de verdad: clic derecho en el notch → "Salir de Notch".
  win.on('close', (event) => {
    if (!state.isQuitting) {
      event.preventDefault();
      setExpanded(false, { restoreFocus: true });
    }
  });

  win.on('session-end', () => {
    state.isSystemShutdown = true;
    state.isQuitting = true;
    if (!win.isDestroyed()) win.destroy();
  });

  win.on('closed', () => {
    stopDevMetricsLogger();
    if (state.win === win) state.win = null;
  });

  // Clic derecho en cuadros de texto o selección en Ask Notch: menú contextual.
  win.webContents.on('context-menu', (_event, params) => {
    if (params.isEditable) showEditMenu();
    else if ((params.selectionText || '').trim() || state.aiQuickOpen) showSelectionMenu(params);
  });

  // Si el proceso de la página se cae, lo recargamos: el notch no debe desaparecer.
  win.webContents.on('render-process-gone', (_event, details) => {
    if (state.isQuitting || details.reason === 'clean-exit') return;
    console.error(`[notch] La página se cerró inesperadamente (${details.reason}). Recargando...`);
    state.isExpanded = false;
    win.reload();
  });

  if (IS_DEV) {
    win.webContents.openDevTools({ mode: 'detach' });
    startDevMetricsLogger();
  }
}

/** Recoloca la ventana cuando cambian los monitores (resolución, escala, conectar/desconectar...). */
function repositionWindow() {
  const { win } = state;
  if (win && !win.isDestroyed()) {
    win.setBounds(getWindowBounds());
    const zoomFactor = ((state.settings && state.settings.scale) || 100) / 100;
    win.webContents.setZoomFactor(zoomFactor);
  }
}

function applyScreenPlacement(previous) {
  if (previous.scale !== state.settings.scale || previous.monitor !== state.settings.monitor) repositionWindow();
}

let metricsInterval = null;

/** Medidor de consumo de CPU y memoria exclusivo para modo desarrollo (npm run dev). */
function startDevMetricsLogger() {
  if (metricsInterval || !IS_DEV) return;
  metricsInterval = setInterval(() => {
    try {
      if (!app || typeof app.getAppMetrics !== 'function') return;
      const metrics = app.getAppMetrics();
      const totalCpu = metrics.reduce((acc, m) => acc + (m.cpu?.percentCPUUsage || 0), 0);
      const rssMb = (process.memoryUsage().rss / (1024 * 1024)).toFixed(1);
      console.log(`[dev:perf] CPU: ${totalCpu.toFixed(1)}% | RAM (main): ${rssMb} MB | Procesos: ${metrics.length}`);
    } catch {}
  }, 5000);
  if (metricsInterval.unref) metricsInterval.unref();
}

function stopDevMetricsLogger() {
  if (metricsInterval) {
    clearInterval(metricsInterval);
    metricsInterval = null;
  }
}

let isFullscreenHidden = false;
let gamingPromptVisible = false;

function syncFullscreenPresentation() {
  const { win } = state;
  if (!win || win.isDestroyed() || relevo.isWaiting()) return;
  // Barra inteligente: en pantalla completa la isla no se esconde, se queda más chiquita
  const smart = state.settings?.smartIsland === true;
  const hidden = isFullscreenHidden && !smart && !gamingPromptVisible && !state.aiQuickOpen;
  if (hidden || state.isPaused) win.hide();
  else win.showInactive();
  sendToRenderer('notch:smart-compact', isFullscreenHidden && smart);
  sendToRenderer('notch:fullscreen', hidden);
}

/** The game invitation may briefly appear over a game, without taking focus. */
function setGamingPromptVisible(visible) {
  const next = visible === true;
  if (gamingPromptVisible === next) return;
  gamingPromptVisible = next;
  if (isFullscreenHidden) syncFullscreenPresentation();
}

/** Oculta o muestra la ventana de Notch al entrar o salir de pantalla completa. */
function setFullscreenHidden(active) {
  const { win } = state;
  isFullscreenHidden = Boolean(active);
  state.fullscreenHidden = isFullscreenHidden;
  if (!win || win.isDestroyed()) return;
  if (isFullscreenHidden && state.isExpanded) setExpanded(false);
  syncFullscreenPresentation();
}

/** Al encender o apagar la Barra inteligente con algo en pantalla completa, se aplica ya. */
function syncSmartIsland(previous) {
  if (previous?.smartIsland === state.settings?.smartIsland) return;
  syncFullscreenPresentation();
}

function isFullscreenActive() {
  return isFullscreenHidden;
}

/** El reloj del saludo empieza cuando la ventana nativa ya se puede ver. */
function waitForLaunchWindow() {
  const { win } = state;
  if (!win || win.isDestroyed()) return false;
  const visibleNow = () => (relevo.wasRelayed() ? 'relevo' : true); // 'relevo': la isla ya se estaba viendo, la puso el instalador
  if (win.isVisible()) return visibleNow();
  return new Promise(resolve => {
    const shown = () => finish(visibleNow());
    const closed = () => finish(false);
    function finish(visible) {
      win.removeListener('show', shown);
      win.removeListener('closed', closed);
      resolve(visible);
    }
    win.once('show', shown);
    win.once('closed', closed);
  });
}

/** Apertura solicitada por la vista previa o por otra instancia durante el arranque. */
function openAfterLaunchGreeting() {
  if (launchGreetingFinished) setExpanded(true);
  else openPanelAfterGreeting = true;
}

function finishLaunchGreeting() {
  launchGreetingFinished = true;
  if (openPanelAfterGreeting) setExpanded(true);
}

// -----------------------------------------------------------------------------
// Abrir y cerrar el panel
// -----------------------------------------------------------------------------

/**
 * Abre (true) o cierra (false) el panel. La página hace la animación.
 * @param {boolean} expanded
 * @param {{ restoreFocus?: boolean }} [options]
 *   restoreFocus: al cerrar, devolver el foco a la app que estabas usando.
 *   (No hace falta cuando se cierra por un clic fuera: ese clic ya movió el foco.)
 */
function setExpanded(expanded, { restoreFocus = false } = {}) {
  const { win } = state;
  if (!win || win.isDestroyed()) return;
  if (expanded) openPanelAfterGreeting = false;
  if (expanded === state.isExpanded) return;
  state.isExpanded = expanded;
  sendToRenderer('notch:expanded', expanded);
  require('./local-ai').syncLocalAiSection();

  if (expanded) {
    // Tomamos el foco para (1) recibir la tecla Esc y (2) enterarnos con el
    // evento 'blur' de cuándo haces clic fuera del panel.
    win.focus();
  } else if (restoreFocus && win.isFocused()) {
    giveFocusBack();
  }
}

function toggleExpanded() {
  setExpanded(!state.isExpanded, { restoreFocus: true });
}

/** Respondiste algo en la isla con el panel cerrado: el foco vuelve a tu app. */
function releaseFocus() {
  const { win } = state;
  if (win && !win.isDestroyed() && !state.isExpanded && win.isFocused()) giveFocusBack();
}

/** Abre el panel directamente en una página (atajos Ctrl+Alt+1…6, la notificación...). */
function openTab(tabName, { files = false, chat = false } = {}) {
  const { win } = state;
  if (!win || win.isDestroyed()) return;
  const hidden = Array.isArray(state.settings?.hiddenPages) ? state.settings.hiddenPages : [];
  if (hidden.includes(tabName) && !files && !chat) return;
  state.currentTab = tabName;
  // Primero cambiamos de página y después abrimos: así el panel se abre ya en
  // ella, sin verse antes la anterior.
  if (files) sendToRenderer('notch:show-tray');
  else sendToRenderer('notch:show-tab', tabName);
  if (chat) sendToRenderer('notch:show-chat');
  if (state.isExpanded) win.focus(); // ya abierto: el foco, para poder escribir (p. ej. en la Nota)
  else setExpanded(true);
}

/** Atajo de una página: la abre y, si ya se estaba viendo, cierra el panel. */
function togglePage(tabName) {
  const hidden = Array.isArray(state.settings?.hiddenPages) ? state.settings.hiddenPages : [];
  if (hidden.includes(tabName)) return;
  if (state.isExpanded && state.currentTab === tabName) setExpanded(false, { restoreFocus: true });
  else openTab(tabName);
}

/**
 * Devuelve el foco a la app que estabas usando antes de abrir el notch, para
 * que puedas seguir escribiendo sin tener que hacer clic en ella.
 *
 * En Windows, win.blur() activa "la siguiente ventana visible" en el orden Z
 * (de arriba a abajo). Como el notch es always-on-top, esa ventana podría ser
 * la barra de tareas. Truco: salimos un instante del grupo always-on-top (así
 * la siguiente ventana es tu app), hacemos blur y volvemos arriba.
 */
function giveFocusBack() {
  const { win } = state;
  if (!win || win.isDestroyed()) return;
  try {
    win.setAlwaysOnTop(false);
    win.blur();
    win.setAlwaysOnTop(true, 'screen-saver');
  } catch (err) {
    console.warn('[window] Error devolviendo el foco:', err.message);
  }
}

// -----------------------------------------------------------------------------
// Clics que atraviesan la ventana
// -----------------------------------------------------------------------------
// La ventana es más grande que la isla (mide lo que el panel abierto). Para que
// no "bloquee" esa zona de la pantalla, normalmente ignora el ratón: los clics
// pasan a la ventana de abajo. La página nos avisa cuando el cursor entra o sale
// de la isla y cambiamos de modo.

/**
 * @param {boolean} interactive
 *   true  → el cursor está sobre la isla: la ventana recibe los clics.
 *   false → el cursor está fuera: los clics pasan a la ventana de abajo
 *           (forward: true mantiene los eventos de movimiento en la página).
 */
function setMouseInteractive(interactive) {
  const { win } = state;
  if (!win || win.isDestroyed()) return;
  mouseInteractive = interactive === true;
  pointerMuted = false; // desde aquí manda la página; si sigue en reposo, la vigilancia vuelve a decidir
  if (aiHasMouse) return;
  if (interactive) {
    win.setIgnoreMouseEvents(false);
  } else {
    win.setIgnoreMouseEvents(true, { forward: true });
  }
}

/**
 * «Usar mi PC»: mientras el mouse lo lleva la IA, la isla no existe para él. Ella no la ve en sus capturas,
 * y un clic suyo a lo que hay detrás no puede pulsar «Terminar». En cuanto lo coges tú, vuelve a escuchar.
 */
let aiHasMouse = false;
function setAiMouse(on) {
  const { win } = state;
  if (aiHasMouse === on) return;
  aiHasMouse = on;
  if (!win || win.isDestroyed()) return;
  if (on) {
    win.setIgnoreMouseEvents(true);
    win.webContents.sendInputEvent({ type: 'mouseLeave', x: 0, y: 0 });
    return;
  }
  setMouseInteractive(mouseInteractive);
  // si ya está encima de la isla, la página se entera sin tener que salir y volver a entrar
  const point = screen.getCursorScreenPoint(), b = win.getBounds(), x = point.x - b.x, y = point.y - b.y;
  if (x >= 0 && y >= 0 && x < b.width && y < b.height) win.webContents.sendInputEvent({ type: 'mouseMove', x, y });
}

// En reposo la página no necesita cada movimiento del ratón. La ventana es mucho más grande que la isla:
// mover el puntero por el centro de arriba de la pantalla la hacía trabajar en cada refresco sin que nada
// cambiara. En reposo se mira dónde está el puntero 15 veces por segundo (menos si está parado) y solo se
// le pasan los movimientos cuando anda por la isla. La zona cubre de sobra el aviso más grande, para que
// la página ya esté escuchando cuando llegues, también con un archivo a rastras.
const POINTER_CHECK_MS = 66;
const POINTER_ZONE = { x: 350, y: 250 }; // desde el centro de arriba de la ventana, con la escala al 100 %
const POINTER_FAR_MS = 1500; // lejos este rato antes de dejar de pasarlos: la página ve cómo te vas
let mouseInteractive = false;
let pointerMuted = false;
let pointerTimer = null;
let pointerNearAt = 0;
let pointerAt = null; // dónde estaba y desde cuándo

/** ¿Está el puntero por la isla? `bounds`: la ventana; `scale`: 1 = 100 %. */
function pointerNearIsland(point, bounds, scale = 1) {
  return Math.abs(point.x - (bounds.x + bounds.width / 2)) <= POINTER_ZONE.x * scale
    && point.y >= bounds.y - POINTER_ZONE.y * scale && point.y <= bounds.y + POINTER_ZONE.y * scale;
}

function checkPointer() {
  const { win } = state;
  if (!win || win.isDestroyed() || aiHasMouse) return;
  // con la isla en uso, los clics y los movimientos los decide la página
  if (mouseInteractive || state.isExpanded || state.aiQuickOpen) { pointerMuted = false; return; }
  const point = screen.getCursorScreenPoint();
  const moved = !pointerAt || point.x !== pointerAt.x || point.y !== pointerAt.y;
  if (moved) pointerAt = { x: point.x, y: point.y, since: Date.now() };
  else if (pointerMuted) return; // parado y lejos: no hay nada más que mirar
  const scale = ((state.settings && state.settings.scale) || 100) / 100;
  const bounds = win.getBounds();
  const near = pointerNearIsland(point, bounds, scale);
  const now = Date.now();
  if (near) pointerNearAt = now;
  const mute = !near && now - pointerNearAt >= POINTER_FAR_MS;
  if (mute === pointerMuted) return;
  pointerMuted = mute;
  if (mute) {
    win.setIgnoreMouseEvents(true);
    win.webContents.sendInputEvent({ type: 'mouseLeave', x: 0, y: 0 }); // para la página, el ratón se fue
    return;
  }
  win.setIgnoreMouseEvents(true, { forward: true });
  // Un gesto rápido puede haber acabado ya sobre la isla: la página recibe dónde está ahora mismo
  const x = point.x - bounds.x, y = point.y - bounds.y;
  if (x >= 0 && y >= 0 && x < bounds.width && y < bounds.height) win.webContents.sendInputEvent({ type: 'mouseMove', x, y });
}

/** Cada despertar cuesta más que la propia pregunta: cuanto más rato lleva quieto el ratón, menos se mira. */
function watchPointer() {
  const still = pointerAt ? Date.now() - pointerAt.since : 0;
  const hidden = state.win?.isVisible?.() === false; // con un juego a pantalla completa no hay isla que tocar
  pointerTimer = setTimeout(() => { if (!hidden) checkPointer(); watchPointer(); }, hidden ? 500 : still >= 10_000 ? 250 : still >= 2000 ? 120 : POINTER_CHECK_MS);
  pointerTimer.unref?.();
}

/** Modo reposo: true al entrar, false en cuanto usas la isla. */
function setPointerResting(resting) {
  clearTimeout(pointerTimer);
  pointerTimer = null;
  if (resting) {
    pointerNearAt = Date.now();
    pointerAt = null;
    watchPointer();
    return;
  }
  const { win } = state;
  if (pointerMuted && !aiHasMouse && win && !win.isDestroyed() && !mouseInteractive && !state.isExpanded && !state.aiQuickOpen) win.setIgnoreMouseEvents(true, { forward: true });
  pointerMuted = false;
}

// -----------------------------------------------------------------------------
// Menú contextual (clic derecho sobre la isla)
// -----------------------------------------------------------------------------
// Como no hay icono en la barra de tareas, este menú es la forma de salir.

/** «Temporizador»: poner una cuenta rápida o quitar las que hay (por voz: «Hey Michi, 10 minutos»). */
function timersMenu() {
  const timers = require('./timers');
  const running = timers.runningTimers();
  return {
    label: 'Temporizador',
    submenu: [
      ...[5, 10, 15, 30, 60].map((minutes) => ({
        label: minutes === 60 ? '1 hora' : `${minutes} minutos`,
        click: () => timers.startTimer({ seconds: minutes * 60 }),
      })),
      ...(running.length ? [{ type: 'separator' }, ...running.slice(0, 8).map((timer) => ({
        label: `Quitar «${timer.name}»`,
        click: () => timers.timerAction(timer.id, 'stop'),
      }))] : []),
    ],
  };
}

function showContextMenu() {
  const { win } = state;
  const musicPlaying = music.isMusicPlaying();
  const canOpenFocus = !state.settings.hiddenPages?.includes('focus');
  const menu = Menu.buildFromTemplate([
    { label: state.isExpanded ? 'Cerrar panel' : 'Abrir panel', click: toggleExpanded },
    {
      label: pomodoro.isPomodoroRunning() ? 'Pausar Pomodoro' : 'Iniciar Pomodoro',
      click: pomodoro.togglePomodoro,
    },
    {
      label: 'Temporizadores Focus',
      enabled: canOpenFocus,
      submenu: [
        { label: 'Abrir Focus', click: () => openTab('focus') },
        { type: 'separator' },
        ...Object.entries(require('./config').FOCUS_PRESETS).map(([id, preset]) => ({
          label: `${preset.label} · ${preset.minutes} min + ${preset.breakMinutes} min`,
          enabled: !pomodoro.isPlanLocked(),
          click: () => { pomodoro.setFocusPreset(id); openTab('focus'); },
        })),
      ],
    },
    timersMenu(),
    {
      label: musicPlaying ? 'Pausar música' : 'Reanudar música',
      enabled: music.canToggleMusic(),
      click: () => music.sendMediaCommand('toggle'),
    },
    {
      label: 'Música en la isla',
      type: 'checkbox',
      checked: state.settings.musicActivity,
      click: (item) => music.setMusicActivity(item.checked),
    },
    { type: 'separator' },
    {
      label: 'Ajustes',
      click: () => {
        const casaClawd = require('./casa-clawd');
        casaClawd.openCasaClawd();
      },
    },
    { label: 'Salir de Michi', click: () => app.quit() },
  ]);

  menu.popup({
    window: win,
    // Si cierras el menú sin elegir nada y el panel está cerrado, devolvemos
    // el foco a tu app (el clic derecho se lo había dado al notch).
    callback: () => {
      if (win && !win.isDestroyed() && !state.isExpanded && win.isFocused()) giveFocusBack();
    },
  });
}

/** Menú de edición para los cuadros de texto (Ctrl+C, Ctrl+V... también funcionan). */
function showEditMenu() {
  const win = state.win;
  if (!win || win.isDestroyed()) return;
  const inQuick = Boolean(state.aiQuickOpen);
  Menu.buildFromTemplate([
    inQuick
      ? {
          label: 'Deshacer',
          accelerator: 'CmdOrCtrl+Z',
          click: () => { if (!win.isDestroyed()) win.webContents.send('ai-quick:edit', 'undo'); },
        }
      : { role: 'undo', label: 'Deshacer' },
    inQuick
      ? {
          label: 'Rehacer',
          accelerator: 'CmdOrCtrl+Shift+Z',
          click: () => { if (!win.isDestroyed()) win.webContents.send('ai-quick:edit', 'redo'); },
        }
      : { role: 'redo', label: 'Rehacer' },
    { type: 'separator' },
    { role: 'cut', label: 'Cortar' },
    { role: 'copy', label: 'Copiar' },
    { role: 'paste', label: 'Pegar' },
    { type: 'separator' },
    { role: 'selectAll', label: 'Seleccionar todo' },
  ]).popup({ window: win });
}

function showSelectionMenu(params) {
  const win = state.win;
  if (!win || win.isDestroyed()) return;
  const hasSelection = Boolean((params?.selectionText || '').trim());
  Menu.buildFromTemplate([
    { role: 'copy', label: 'Copiar', enabled: hasSelection },
    { role: 'selectAll', label: 'Seleccionar todo' },
  ]).popup({ window: win });
}

module.exports = {
  getTargetDisplay,
  setDisplayOverride,
  startDevMetricsLogger,
  stopDevMetricsLogger,
  createWindow,
  repositionWindow,
  getDisplayOptions,
  applyScreenPlacement,
  setExpanded,
  toggleExpanded,
  releaseFocus,
  giveFocusBack,
  openTab,
  togglePage,
  setMouseInteractive,
  setAiMouse,
  setPointerResting,
  pointerNearIsland,
  showContextMenu,
  setFullscreenHidden,
  syncSmartIsland,
  isFullscreenActive,
  setGamingPromptVisible,
  waitForLaunchWindow,
  openAfterLaunchGreeting,
  finishLaunchGreeting,
};
