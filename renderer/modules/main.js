// =============================================================================
//  renderer/modules/main.js — Arranque de la interfaz
// -----------------------------------------------------------------------------
//  La página corre SIN acceso a Node: todo lo que necesita se lo pide al
//  proceso principal mediante `window.notch`, la API que define preload.js.
//
//  Cada parte de la interfaz vive en su propio módulo de esta carpeta:
//    utils.js     utilidades (animate, setText, formatos de tiempo...)
//    state.js     estado compartido (configuración, forma de la isla...)
//    island.js    formas de la isla, actividades y burbujas, clics que atraviesan
//    panel.js     abrir y cerrar el panel (clic, Esc, teclado)
//    tabs.js      las páginas (Home, Música, IA, Focus, Portapapeles, Nota)
//    clock.js     fecha y hora
//    eyes.js      los ojos
//    pomodoro.js  el Pomodoro (página, isla y burbuja)
//    timers.js    temporizador y alarmas rápidas (isla, burbuja, timbre y página Focus)
//    music.js     la música (página, isla, burbuja y aviso)
//    colors.js    los colores de la carátula (k-means)
//    swipe.js     deslizar para cambiar de canción
//    lyrics.js    la letra sincronizada
//    outputs.js   elegir la salida de audio
//    links.js     los links
//    volume.js    la barra de volumen
//    notices.js   el centro de avisos (y los avisos en la isla)
//    battery.js   la batería
//    note.js      la nota rápida
//    theme.js     tema claro u oscuro del panel
//    motion.js    animar siempre, como Windows o nunca (ajuste "animations")
//    glide.js     la barra de progreso de la música y la línea de luz del borde (una animación, sin trabajo por segundo)
//    beat.js      el reloj de pasos de lo que se mueve sin parar (gasta poco)
//    eq.js        las barritas del ecualizador (suaves, con muelle)
//    backdrop.js  el fondo de la página Música (manchas que se mueven despacio)
//    ai.js        Claude Code y Antigravity: isla, decisiones y página IA
//    chat.js      el chat con Claude y Gemini (página IA)
//    glow.js      el brillo de color alrededor de la isla
//    clawd.js     Clawd, la mascota (en lugar de los ojos)
//    home.js      Home: la rejilla de widgets y el modo edición
//    home-grid.js dónde cae cada widget en la rejilla de 4×2
//    clip-page.js la página Portapapeles: sus dos partes (Copiado y Bandeja)
//    clipboard.js lo que copiaste (tarjetas para volver a copiar)
//    tray.js      la bandeja de archivos y soltar archivos sobre la isla
//    studio.js    cómo entra cada página (cascadas de una vez)
//    fx.js        destello de la isla, inclinación de los widgets y gestos de Clawd
//  Y en renderer/widgets/, un archivo por widget de Home (index.js es el catálogo).
//  Este archivo solo los pone en marcha, en orden.
// =============================================================================

import { initSelectMenus } from '../select-menu.js';
import { state } from './state.js';
import { initIsland, keepAwakeFor, startLaunchGreeting, onLaunchGreeting, updateShape, onShapeChange } from './island.js';
import { initPanel, onPanelChange } from './panel.js';
import { initWelcome, startWelcome, welcomePending } from './bienvenida.js';
import { initTour } from './recorrido.js';
import { initAutoCollapse } from './auto-collapse.js';
import { initTabs, moveTabIndicator, applyTabShortcuts, getCurrentTab, onTabChange } from './tabs.js';
import { initTopbarActions, applyTopbarShortcuts } from './topbar-actions.js';
import { applyIslandStyle } from './island-style.js';
import { initStudio } from './studio.js';
import { initLiveActivities } from './live-activities.js';
import { initFx } from './fx.js';
import { initClock, applyClockSettings } from './clock.js';
import { startEyes } from './eyes.js';
import { initPomodoro, renderPomodoro } from './pomodoro.js';
import { initTimers } from './timers.js';
import { initMusic, loadInitialMedia, renderMedia, renderIslandToggle, renderLyricsToggle } from './music.js';
import { initEq } from './eq.js';
import { initBackdrop } from './backdrop.js';
import { initMusicMesh } from './music-mesh.js';
import { initLyrics, setLyrics } from './lyrics.js';
import { initOutputs, setAudioState } from './outputs.js';
import { initAirPods } from './airpods.js';
import { initCalls } from './calls.js';
import { initLinks, setLinks } from './links.js';
import { initVolume, loadInitialVolume } from './volume.js';
import { initNotices, loadInitialNotices, addLocalNotice, removeNotice, setAnswerOpener } from './notices.js';
import { initBattery } from './battery.js';
import { handleKeyboardEvent, handleClipboardEvent } from './key-cue.js';
import { initNote, loadNote } from './note.js';
import { initTheme, setTheme } from './theme.js';
import { initShop } from './shop.js';
import { initHeyMichi } from './hey-michi.js';
import { initMotion, applyMotionSetting } from './motion.js';
import { initAi, setAiState } from './ai.js';
import { initChat, loadChat, applyChatSettings, onChatBusyChange, chatFailure, retryChat } from './chat.js';
import { initAiQuick } from './ai-quick.js';
import { initBackgroundAnswers } from './ia-fondo.js';
import { initQuickProviderPicker } from './quick-provider-picker.js';
import { initGlow } from './glow.js';
import { initClawd, greetClawd, scheduleBye, setClawdSleeping } from './clawd.js';
import { initClipPage } from './clip-page.js';
import { initClipboard, loadClipboard } from './clipboard.js';
import { initTray, loadTray } from './tray.js';
import { initDropGota } from './drop-gota.js';
import { initMichiLienzo, keepAwake } from './michi-lienzo.js';
import { initMichiClima } from './michi-clima.js';
import { initHome, loadHome, startHome } from './home.js';
import { initCoucouHome } from './coucou-home.js';
import { initLight, applyLightSettings, syncBottomLightState, playLight, stopLight, testLight, LIGHT_EVENTS, startListenHalo, setListenLevel, stopListenHalo, stopLightByName } from './light.js';
import { initVoice } from './voice.js';
import { applyComputerChoice, initComputer } from './computer.js';
import { initGaming, setGamingState } from './gaming.js';
import { initAgenda, loadInitialAgenda } from './agenda.js';


/** Pide a main.js el estado de todo. Si algo falla, lo demás se carga igual. */
async function loadInitialState(requests) {
  const names = Object.keys(requests);
  const results = await Promise.allSettled(Object.values(requests));
  const loaded = {};
  results.forEach((result, index) => {
    if (result.status === 'fulfilled') {
      loaded[names[index]] = result.value;
    } else {
      console.warn(`No se pudo cargar "${names[index]}", uso valores por defecto:`, result.reason);
      loaded[names[index]] = null;
    }
  });
  return loaded;
}

function loadInitialContent() {
  return loadInitialState({
    pomodoro: window.notch.pomodoro.getState(),
    links: window.notch.links.getAll(),
    media: window.notch.media.getState(),
    lyrics: window.notch.lyrics.get(),
    audio: window.notch.audio.getState(),
    volume: window.notch.volume.getState(),
    notices: window.notch.notices.getAll(),
    note: window.notch.note.get(),
    ai: window.notch.ai.getState(),
    chat: window.notch.chat.getState(),
    clawd: window.notch.clawd.getState(),
    home: window.notch.home.get(),
    clipboard: window.notch.clipboard.getState(),
    tray: window.notch.tray.getState(),
    gaming: window.notch.gaming?.getState(),
  });
}

async function init() {
  // 1. Cada módulo registra sus botones y los avisos de main.js que le tocan.
  initTheme();
  initShop();
  initHeyMichi();
  initMotion();
  initLight();
  initIsland();
  onShapeChange(syncBottomLightState);
  initPanel();
  initWelcome();
  initTour();
  initAutoCollapse({ island: document.getElementById('island'), state, onPanelChange, collapse: () => window.notch.collapse() });
  initTabs();
  initStudio();
  const renderLiveActivities = initLiveActivities();
  initClock();
  initPomodoro();
  initTimers();
  initMusic();
  initEq();
  initBackdrop();
  initMusicMesh();
  initLyrics();
  initOutputs();
  initAirPods();
  initCalls();
  initLinks();
  initVolume();
  initNotices();
  initNote();
  initChat();
  initAiQuick();
  initQuickProviderPicker();
  initBackgroundAnswers({ tab: getCurrentTab, onTabChange, failure: chatFailure, retry: retryChat, notify: addLocalNotice, unnotify: removeNotice, onBell: setAnswerOpener });
  initVoice();
  initComputer();
  initGaming();
  initAgenda();
  initTopbarActions();
  initAi();
  initGlow();
  initClawd({ keepAwakeFor, onChatBusyChange });
  onLaunchGreeting((opts) => greetClawd(opts));
  initClipPage();
  initClipboard();
  initTray();
  initMichiLienzo();
  initSelectMenus(document.body, { watch: false }); // menús desplegables con el estilo nuevo
  initDropGota();
  initFx(); // después de Clawd: le pide gestos
  initHome(); // después de los demás: cada widget se apunta a los avisos de su módulo
  initCoucouHome();

  // Premium: por compilación o por licencia. Si la licencia se activa con la isla abierta, se cargan al momento.
  let premiumLoaded = false;
  const loadPremium = async edition => {
    if (edition !== 'premium' || premiumLoaded) return;
    premiumLoaded = true;
    const { initPremiumTools } = await import('./premium-tools.js');
    initPremiumTools();
  };
  void window.notch.getEdition?.().then(loadPremium).catch(error => console.warn('No se pudieron cargar las herramientas Premium.', error));
  window.notch.onEditionChange?.(edition => {
    void loadPremium(edition).catch(error => console.warn('No se pudieron cargar las herramientas Premium.', error));
  });

  // Al guardar config/settings.json, se aplica al momento.
  window.notch.onSettingsChange((newSettings) => {
    const usedPc = state.settings.aiUseComputer;
    state.settings = { ...state.settings, ...newSettings };
    if (state.settings.aiUseComputer !== usedPc) applyComputerChoice();
    applyMotionSetting();
    applyLightSettings();
    applyClockSettings();
    applyTabShortcuts();
    applyTopbarShortcuts();
    applyIslandStyle();
    renderIslandToggle();
    renderLyricsToggle();
    renderLiveActivities?.();
    applyChatSettings();
    scheduleBye(); // "clawdByeTime" puede haber cambiado
    updateShape(); // (también revisa el glow y a Clawd)
  });

  // 2. Pedimos a main.js el estado actual de todo.
  const appearance = loadInitialState({ settings: window.notch.getSettings(), theme: window.notch.theme.get() });
  const content = loadInitialContent();
  const { settings, theme } = await appearance;
  if (settings) state.settings = { ...state.settings, ...settings };
  applyLightSettings(); // initLight() corrió antes con los valores por defecto
  applyMotionSetting();
  if (theme) setTheme(theme);
  applyComputerChoice();
  applyIslandStyle();
  initMichiClima(); // con los ajustes ya cargados: Michi se viste según el clima de tu ciudad
  // La ventana puede estar oculta aunque Chromium ya haya cargado la página.
  // El saludo no depende de que terminen de cargar los datos del panel.
  void window.notch.waitForLaunchWindow().then((visible) => {
    if (!visible) return;
    const relayed = visible === 'relevo'; // la isla ya se estaba viendo: la puso el instalador
    if (relayed) keepAwake();
    if (welcomePending()) { window.notch.finishLaunchGreeting(); startWelcome({ seen: relayed }); } // la primera vez, la bienvenida
    else if (state.settings?.greeting === false) window.notch.finishLaunchGreeting();
    else startLaunchGreeting({ onComplete: () => window.notch.finishLaunchGreeting() });
  });

  const loaded = await content;
  if (loaded.pomodoro) state.pomodoro = loaded.pomodoro;
  if (loaded.media) loadInitialMedia(loaded.media);
  if (loaded.lyrics) setLyrics(loaded.lyrics);
  if (loaded.audio) setAudioState(loaded.audio);
  setLinks(loaded.links);
  loadInitialVolume(loaded.volume);
  loadNote(loaded.note); // si no se pudo leer, la nota queda en solo lectura
  // La sincronización entre PCs trajo otra nota: se ve al momento si no la estás escribiendo.
  window.notch.note.onExternal?.((next) => { if (document.activeElement?.id !== 'note-text') loadNote(next); });
  loadChat(loaded.chat);
  if (loaded.ai) setAiState(loaded.ai);
  if (loaded.clawd) setClawdSleeping(loaded.clawd.sleeping);
  scheduleBye();
  loadClipboard(loaded.clipboard);
  loadTray(loaded.tray);
  if (loaded.gaming) setGamingState(loaded.gaming);
  loadInitialAgenda();
  loadHome(loaded.home); // si no se pudo leer, el Home de por defecto

  // 3. Lo dibujamos todo.
  applyClockSettings();
  applyTabShortcuts();
  applyTopbarShortcuts();
  renderIslandToggle();
  renderLyricsToggle();
  renderPomodoro();
  renderMedia();
  moveTabIndicator(false);
  startEyes();

  // 4. Al arrancar se ve como píldora un momento, para que sepas que está
  //    funcionando (si hay un aviso importante, se ve el aviso).
  startHome(); // lo que ya había no brilla como novedad
  state.initialized = true;
  loadInitialNotices(loaded.notices);
  initBattery();
  // 5. Escucha de teclado y portapapeles global (Fase 11)
  if (window.notch.keyboard?.onEvent) {
    window.notch.keyboard.onEvent(handleKeyboardEvent);
  }

  // Respaldos directos de eventos del navegador para cuando Notch tiene el foco
  window.addEventListener('copy', () => handleClipboardEvent('copy'), true);
  window.addEventListener('cut', () => handleClipboardEvent('cut'), true);
  window.addEventListener('paste', () => handleClipboardEvent('paste'), true);

  // Escucha de eventos de luz disparados desde backend (Fase 12: tareas, agua, etc.)
  if (window.notch.light?.onTrigger) {
    window.notch.light.onTrigger((payload) => {
      if (payload?.event) testLight(payload.event);
    });
  }
}

init();


// Para pruebas de luz y saludo en consola o scripts
window.__notchLight = { playLight, stopLight, testLight, LIGHT_EVENTS, startListenHalo, setListenLevel, stopListenHalo, stopLightByName, state };
window.__notchGreeting = startLaunchGreeting;
