// =============================================================================
//  main/config.js — La carpeta config/ (settings.json y links.json)
// -----------------------------------------------------------------------------
//  Lee y revisa la configuración, guarda cambios sueltos (p. ej. la duración del
//  Pomodoro) y vigila la carpeta para aplicar al momento lo que guardes.
//  Si un archivo tiene un error, se usa lo de por defecto y sale un aviso en la
//  isla (y en el centro de avisos) diciendo qué pasa.
// =============================================================================

'use strict';

const { app } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { ROOT_DIR, PAGES } = require('./state');
const { addNotice, clearNotice } = require('./notices');

const KNOWN_PAGES = Array.from(new Set([
  ...(Array.isArray(PAGES) ? PAGES : []),
  'home', 'music', 'ai', 'focus', 'agenda', 'clipboard', 'note', 'gaming',
]));

const FOCUS_PRESETS = Object.freeze({
  brief: Object.freeze({ label: 'Breve', minutes: 15, breakMinutes: 3 }),
  classic: Object.freeze({ label: 'Clásico', minutes: 25, breakMinutes: 5 }),
  deep: Object.freeze({ label: 'Profundo', minutes: 50, breakMinutes: 10 }),
});

// Valores por defecto de config/settings.json (si falta una clave, se usa esta).
const DEFAULT_SETTINGS = {
  shortcut: 'Control+Alt+T', // atajo global para abrir/cerrar
  // Un atajo por página del panel. "" = esa página sin atajo.
  pageShortcuts: {
    home: 'Control+Alt+1',
    music: 'Control+Alt+2',
    ai: 'Control+Alt+3',
    focus: 'Control+Alt+4',
    clipboard: 'Control+Alt+5',
    note: 'Control+Alt+6',
    gaming: 'Control+Alt+7',
    agenda: 'Control+Alt+8',
  },
  // Hito 3: Gestión de páginas (orden y visibilidad en el dock) y Agenda iCal
  pageOrder: ['home', 'music', 'focus', 'ai', 'gaming', 'note', 'clipboard', 'agenda'], // el de la barra y «Más»
  hiddenPages: [],
  calendarIcsUrl: '',
  calendarSyncMinutes: 30,
  calendarReminderMinutes: 10,
  calendarReminders: true,
  // "always": animar siempre | "system": como Windows (si tienes los "Efectos de
  // animación" apagados, no anima) | "off": nunca
  animations: 'always',
  locale: 'es-ES', // idioma para la fecha y la hora
  hour12: false, // true = reloj de 12 horas (a. m. / p. m.)
  autoHide: true, // cuando no lo usas, se encoge a una mini-muesca (no tapa pestañas)
  smartIsland: false, // Barra inteligente: con un juego o algo en pantalla completa, la isla se queda más chiquita en vez de esconderse
  revealOnHover: true, // pasar el ratón por la mini-muesca la despierta
  pomodoroMinutes: 25, // tiempo total del plan personalizado
  focusPreset: 'custom',
  musicActivity: true, // mostrar la música en la isla mientras suena (y avisar al cambiar de canción)
  focusActivity: true, // mostrar las sesiones de Focus en la isla
  timerSound: true, // temporizadores y alarmas: que suenen al terminar (con «No molestar» nunca suenan)
  aiActivity: true, // mostrar la actividad de los agentes, además de las decisiones pendientes
  lyrics: true, // buscar las letras en LRCLIB (la única conexión a internet de Notch)
  volumeIndicator: true, // al cambiar el volumen, la isla enseña una barra 1,5 s
  brightnessIndicator: true, // al cambiar el brillo del portátil, la misma barra con un sol
  floatingPlayer: false, // reproductor flotante con letra, encima de las ventanas
  floatingPlayerLyrics: true, // el reproductor flotante enseña la letra
  floatingPlayerPos: null, // { x, y } donde lo dejaste al arrastrarlo
  pinnedApps: [], // apps fijadas en el widget «Accesos» (Premium): [{ name, appId }]
  glow: true, // brillo de color alrededor de la isla (colores en renderer/styles.css, sección 1b)
  clipboard: true, // historial del portapapeles: los últimos 30 textos que copias (solo en memoria)
  // Clawd (Fase 5)
  clawd: true, // Clawd vive en la isla en lugar de los ojos (false = los ojos de siempre)
  mascot: 'kitten', // 'kitten' (Michi) o 'clawd'
  christmasDecor: false, // detalles navideños discretos en la isla y la Casa
  greeting: true, // saludo de buenos días, tardes o noches al abrir Michi
  welcomeDone: true, // false: falta la bienvenida de la primera vez (lo pone keepOldDefaultsOnce)
  premiumTourDone: false, // el recorrido de Premium ya se ofreció o se vio (main/recorrido.js)
  greetingName: '', // cómo te llama Michi en el saludo (vacío = sin nombre)
  islandClock: true, // hora junto a Clawd en la isla compacta; false vuelve a centrarlo
  closedIslandContent: 'auto', // 'auto', 'mascot', 'clock', 'date' o 'both' en la isla cerrada
  dockWhenMinimized: true, // pegar la rayita de inactividad al borde superior
  clawdSleepMinutes: 5, // se duerme tras estos minutos sin tocar el PC (o al bloquearlo)
  taskAlerts: 'urgent', // avisar a la hora: 'urgent', 'all' o 'off'
  taskOrder: 'new', // 'new' (las nuevas primero) o 'time' (por hora); las urgentes van siempre arriba
  taskPurge: true, // quitar cada día las terminadas
  clawdByeTime: '18:00', // a esta hora se despide hasta mañana ("" = nunca)
  clawdCostume: 'auto', // disfraz: "auto" (según la fecha), "none", "halloween" o "christmas"
  // IA (Fase 3)
  ai: true, // escuchar a Claude Code y Antigravity (servidor solo en tu PC, 127.0.0.1)
  aiPort: 47823, // su puerto (si lo cambias, cambia también la URL en la configuración de Claude Code)
  chatProvider: 'gemini', // "gemini", "claude", "chatgpt", "local" o "both" (Gemini y Claude)
  claudeModel: 'sonnet', // modelo de Claude en el chat: "opus", "sonnet", "haiku" o "fable"
  claudeSeen: {}, // qué versión respondió la última vez con cada nombre (lo anota Michi)
  geminiModel: '', // vacío = el que traiga tu Antigravity o tu Gemini CLI
  geminiCli: 'auto', // 'auto' (Antigravity y, si falla o no está, Gemini CLI), 'agy' o 'gemini'
  antigravityOff: false, // pulsaste «Desconectar» en Ajustes: Michi no usa Antigravity ni Gemini (siguen en tu PC)
  aiUseComputer: false, // «Usar mi PC»: apagado al instalar; se queda como lo dejes
  // Fase 9: La ventana
  startWithWindows: false, // iniciar con Windows
  monitor: 'primary', // monitor: 'primary' o ID numérico
  topGap: 8, // margen superior (de 0 a 12 px)
  scale: 100, // escala de la isla (del 80 al 130 %)
  autoHideIdle: false, // auto-ocultar a rayita de 120x6 tras inactividad
  autoHideIdleSeconds: 30, // segundos sin actividad para auto-ocultar
  hoverToOpen: false, // abrir el panel al pasar el ratón (250 ms / 400 ms)
  autoCollapseSeconds: 60, // cerrar el panel tras N s sin usarlo (0 = nunca); avisa en los últimos 10 s
  // Fase 10: Motor de luz («Light Engine»)
  light: true, // activar motor de luz
  lightIntensity: 100, // intensidad: 60, 100 o 140 %
  lightSpill: true, // derrame difuso hacia abajo
  // Fase 11: Teclado («Keyboard Module»)
  keyboard: true,
  keyboardShift: false,
  keyboardCaps: true,
  keyboardShortcuts: true,
  keyboardRightCtrl: true,
  // Fase 12: Tareas, agua y horario
  waterTargetMl: 2000,
  waterCupMl: 250,
  waterReminderMinutes: 60,
  focusTargetMinutes: 120,
  focusLongBreakMinutes: 15,
  // Fase 13: Widgets nuevos
  countdownDate: '', // vacías: las pone cada uno en Ajustes › Widgets de Inicio
  countdownTitle: '',
  worldClockCities: [], // las pone cada uno en Ajustes › Widgets de Inicio
  weather: false, // Apagado por defecto (excepción a la regla 1)
  weatherCity: '', // sin ciudad de fábrica: Michi la pregunta al encender el clima
  weatherLat: null,
  weatherLon: null,
  weatherPlace: '', // la ciudad de esas coordenadas (la pone Michi al buscarla)
  weatherMichi: true, // Michi se viste según el clima y la isla enseña la temperatura (con «weather» encendido)
  weatherAsked: false, // ya se preguntó una vez en qué ciudad estás
  // Fase 14: IA rápida (estilo Sentient OS)
  aiShortcut: 'Control+Alt+I',
  aiActiveAppChip: false,
  aiQuickReplyRightCtrl: false,
  // Fase 15: Dictado por voz local (estilo «Murmur»)
  voiceShortcut: 'Control+Alt+D',
  voiceLanguage: 'es',
  voiceModelPath: '',
  voicePasteOnFinish: false,
  voiceMicDevice: 'default',
  // Hey Michi (Premium): palabra de activación local, apagada hasta que se encienda en la Casa
  heyMichi: false,
  heyMichiAi: true, // si ninguna regla entiende la orden, preguntar a la IA rápida (lista cerrada de acciones)
  heyMichiSpeak: false, // leer la respuesta en voz alta con las voces de Windows
  heyMichiSensitivity: 'normal', // 'low' | 'normal' | 'high'
  heyMichiModelDir: '', // carpeta del modelo de palabras clave; vacío = carpeta de modelos de Michi
  // IA local: 'auto' usa la tarjeta gráfica si puede (Vulkan), 'off' solo el procesador
  localAiGpu: 'auto',
  musicPulse: true, // Premium: la isla se mueve con lo que suena (bandas del WinHelper)
  // Premium · tanda 3
  wellbeingEyes: true, // descansar la vista cada 20 min frente al PC (20-20-20)
  wellbeingPosture: true, // revisar la postura cada 45 min frente al PC
  pcMonitorAlerts: true, // avisar si la CPU o la RAM siguen al límite un minuto
  startupSummary: true, // resumen del día al encender (una vez al día)
  focusBlock: false, // durante Focus, minimizar las apps y páginas de la lista
  focusBlockApps: '', // p. ej. "Discord, Steam"
  focusBlockSites: 'youtube.com, instagram.com, tiktok.com, facebook.com, reddit.com',
  liveActivities: true, // descargas y «michi-actividad» en el widget Actividades
  // Premium · tanda 4
  michiLevels: true, // el Michi gana experiencia con enfoque, tareas y agua
  gamerMode: true, // mientras juegas, los avisos esperan en el centro de avisos
  gamerLimitMinutes: 0, // avisar tras jugar tantos minutos al día (0 = nunca)
  githubAlerts: true, // avisar de revisiones pedidas y pruebas que fallan
  githubStreak: true, // racha de commits: la estrella del día en el cielo de Michi (carpetas: personalityRepos)
  githubStreakEach: true, // una tarjeta con cada commit (si no, solo con el primero del día)
  githubStreakHour: 21, // si a esa hora no hay commit, un aviso en la isla (-1 = sin aviso)
  recorderAudio: true, // el grabador también guarda el sonido del equipo
  automations: [], // reglas «cuando pase X, haz Y» (main/plus/automations-core.js)
  // Premium · tanda 5
  plugins: {}, // plugins activados: { id: huella del plugin.json } (main/plus/plugins-core.js)
  syncEnabled: false, // sincronización entre PCs por una carpeta de la nube
  syncFolder: '', // carpeta elegida (OneDrive, Google Drive, Dropbox…)
  syncSections: ['settings', 'tasks', 'schedule', 'note', 'links', 'xp'],
  // Premium · 12 funciones más, tanda A
  michiPersonality: true, // Michi reacciona a la app de delante y celebra tus commits
  michiLateNight: true, // de noche bosteza una vez y te sugiere descansar
  personalityRepos: [], // carpetas de proyecto con git cuyos commits celebra
  // Premium · 12 funciones más, tanda B
  dayHistory: true, // historial de tu día: cuánto tiempo pasa cada app delante (solo el nombre, en este PC)
  daySummaryHour: 21, // resumen del día en la isla desde esa hora (0 = no enviarlo)
  // Premium · 12 funciones más, tanda C
  translateShortcut: 'Control+Alt+R', // traductor por selección ("" = sin atajo)
  translateTarget: 'auto', // 'auto': lo que está en español va al inglés y lo demás al español
  dictationSmart: true, // dictado con puntuación: órdenes habladas, mayúsculas y ¿¡
  dictationCommands: true, // «coma», «punto y aparte», «nueva línea»… (solo en español)
  dictationPolish: false, // además, Qwen repasa la puntuación y las tildes (más lento)
  meetingIsland: true, // calendario en la isla: cuenta atrás y botón «Unirse»
  meetingLeadMinutes: 10, // cuántos minutos antes aparece (5, 10, 15 o 30)
  // Premium · 12 funciones más, tanda D
  quickReplyDrafts: true, // «Borrador» en avisos de WhatsApp, Discord… (Michi nunca envía: lo copias y lo envías tú)
  quickReplyAi: true, // el borrador lo escribe Qwen en este PC; si no, solo respuestas rápidas
  phoneNotices: true, // los avisos del teléfono (Enlace Móvil, Intel Unison, KDE Connect) bajan a la isla
  gestureDown: 'palette', // deslizar hacia abajo sobre la isla: 'palette' (Ctrl+K), 'expand' (abrirla) u 'off'
  gestureHold: 'off', // mantener pulsada la isla: 'dictate' (dictar mientras la sujetas), 'palette' u 'off'
  // Premium · tanda E
  activeProfile: 'none', // perfil en uso: 'none', 'clase', 'gaming' o 'noche'
  profileRestore: {}, // cómo estaban los ajustes antes del perfil (para volver a lo normal)
  screenMode: 'fixed', // 'fixed' (la pantalla elegida), 'follow' (la del ratón) o 'all' (mini isla en las demás)
  // Premium · tanda F
  voiceRoutines: null, // tus comandos de voz (frase + pasos de una lista cerrada); null = los de serie (plus/routines-core.js)
  terminalIsland: true, // terminal en la isla: lo que lanzas con michi-actividad, con su % o cronómetro
  desktopWidgets: false, // widgets en el escritorio (debajo de tus ventanas)
  desktopWidgetItems: ['clock', 'weather', 'tasks', 'music', 'focus'], // cuáles y en qué orden
  desktopWidgetCorner: 'top-right', // 'top-right' | 'bottom-right' | 'top-left' | 'bottom-left'
  // Premium · tanda G
  studyStreak: true, // racha de estudio: días seguidos cumpliendo tu meta de Focus
  streakGoalMinutes: 25, // minutos de Focus para que un día cuente (5-240)
  streakReminderHour: 19, // hora del aviso si hay racha y hoy aún no cuenta (-1 = sin aviso)
  weatherScenes: true, // fondos animados según el clima en el widget Clima
  // Premium · tanda H
  agentSteps: true, // la isla enseña cada paso cuando una IA usa tu PC
  agentAskBeforeClick: true, // cada clic, texto o tecla de la IA espera tu «Permitir»
  writeForYou: true, // «Escribe por ti»: borradores con Qwen que copias tú
  formProfile: null, // tus datos para formularios (solo en este PC); se limpia en validateSettings
  // 12 funciones más · tanda I: memoria y privacidad (todo en este PC)
  knowMe: true, // «Michi te conoce»: el chat recuerda lo que le pides recordar de ti
  knowMeCloud: false, // también con IAs en la nube (Claude, Gemini, ChatGPT); apagado de serie
  knowMeAuto: true, // aprende sola de lo que cuentas en el chat (solo en este PC); se puede apagar
  timeline: true, // línea de tiempo de tu día (7 días, en este PC)
  // 12 funciones más · tanda J: diseño y asistente de inicio
  springBounce: 'normal', // rebote de las animaciones: 'suave' | 'normal' | 'vivo'
  setupDone: false, // el asistente de inicio de la Casa ya se vio (o se saltó)
  liveCaptionsTarget: 'es', // subtítulos en vivo: 'off' (tal cual), 'es' (Qwen) o 'en' (Whisper)
  // Fase 16: Pulido y ajustes
  // Fase E: acabado visual
  islandStyle: 'floating', // 'floating' (píldora flotante, por defecto), 'attached' (integrada al borde) o 'notch' (clásica)
  islandBackground: 'default', // fondo del panel abierto: 'default', 'color' o 'image' (tu foto)
  islandColor: '#1b2a4a', // color del panel abierto si islandBackground es 'color'
  islandImageDim: 45, // cuánto se oscurece tu foto (0–80 %) para que el texto se lea
  tabbarTransparent: false, // menú de pestañas sin fondo (solo se ve la pestaña activa)
  agentSweep: false, // barrido de luz cada ~15 s mientras Claude Code/Antigravity trabajan
  lyricsOffset: 0, // desfase de la letra sincronizada en segundos (-2 a +2 s)
  lyricsVisible: true, // mostrar u ocultar la letra en la página Música (botón 💬)
  // Hito 2: Smart OCR (Imagen 4) y Notificaciones de Windows (Imagen 7)
  ocrShortcut: 'Control+Alt+O', // atajo global para capturar texto con Smart OCR
  ocrLanguage: 'auto', // 'auto' (idiomas de Windows) o etiqueta BCP-47 (ej. 'es', 'en')
  windowsNotifications: true, // mostrar notificaciones de Windows calmadamente en la isla
  focusCalendarEvents: false, // Premium: cada bloque de Focus crea un evento «Concentración» en el calendario conectado
  mutedNotificationApps: [], // Premium: apps de Windows cuyos avisos no pasan a la isla ([{ id, name }])
  autoUpdate: true, // buscar y descargar versiones nuevas firmadas (main/updater.js)
  doNotDisturb: false, // silenciar avisos emergentes y notificaciones en la isla
  respectSystemDnd: true, // respetar No Molestar / Asistente de concentración de Windows
};

// Ajustes que ya no existen (el diseño nuevo es siempre oscuro y macizo): si alguien los tenía, no cuentan.
const RETIRED_KEYS = ['theme', 'glass', 'glassTint'];
const CHAT_PROVIDERS = ['gemini', 'claude', 'chatgpt', 'local', 'both'];
const CLAUDE_MODELS = ['opus', 'sonnet', 'haiku', 'fable'];
const GEMINI_CLIS = ['auto', 'agy', 'gemini'];
const CLAWD_COSTUMES = ['auto', 'none', 'halloween', 'christmas'];
const ANIMATION_MODES = ['always', 'system', 'off'];
const POMODORO_MIN_MINUTES = 1;
const POMODORO_MAX_MINUTES = 180;

/** Carpeta editable de configuración. */
function getConfigDir() {
  if (app?.commandLine?.hasSwitch?.('studio-preview') || app?.isPackaged) {
    return path.join(app.getPath('userData'), 'config');
  }
  return path.join(ROOT_DIR, 'config');
}

/** Quita el BOM: un carácter invisible que el Bloc de notas a veces pone al principio. */
function stripBom(text) {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** Lee un archivo de texto JSON y lo convierte en objeto. Lanza error si está mal. */
function parseJsonFile(filePath) {
  // Sin quitar el BOM, JSON.parse falla con un error muy confuso.
  return JSON.parse(stripBom(fs.readFileSync(filePath, 'utf8')));
}

function getLinksConfigPath() {
  return app?.isPackaged && typeof app.getPath === 'function'
    ? path.join(app.getPath('userData'), 'links.json')
    : path.join(getConfigDir(), 'links.json');
}

function getConfigSource(fileName, destination) {
  if (fs.existsSync(destination) || !app?.isPackaged || app.commandLine?.hasSwitch?.('studio-preview')) {
    return destination;
  }
  return path.join(process.resourcesPath, 'config', fileName);
}

/** Edita enlaces sin sobrescribir un JSON roto ni perder los datos si falla la escritura. */
function updateLinksConfig(update) {
  const destination = getLinksConfigPath();
  const source = getConfigSource('links.json', destination);
  let data;
  try {
    data = fs.existsSync(source) ? parseJsonFile(source) : [];
    if (!Array.isArray(data)) return { ok: false, error: 'invalid-file' };
  } catch { return { ok: false, error: 'invalid-file' }; }
  const next = update(data);
  if (!Array.isArray(next)) return { ok: false, error: next?.error || 'invalid' };
  try {
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(`${destination}.tmp`, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
    fs.renameSync(`${destination}.tmp`, destination);
    return { ok: true };
  } catch { return { ok: false, error: 'write' }; }
}

/** Lee un JSON de config/. Si falta o está mal escrito, avisa y devuelve undefined. */
function readConfigJson(fileName) {
  const destination = fileName === 'links.json' ? getLinksConfigPath() : path.join(getConfigDir(), fileName);
  const filePath = getConfigSource(fileName, destination);
  const noticeKey = `config:${fileName}`;
  try {
    const data = parseJsonFile(filePath);
    clearNotice(noticeKey); // si había un aviso de error, ya está arreglado
    return data;
  } catch (error) {
    if (error.code === 'ENOENT') {
      if (app?.isPackaged && fileName === 'settings.json') return undefined;
      console.warn(`[config] ${filePath} no existe. Uso valores por defecto.`);
    } else {
      console.warn(`[config] ${filePath} tiene un error: ${error.message}. Uso valores por defecto.`);
      addNotice({
        key: noticeKey,
        kind: 'error',
        tone: 'danger',
        title: `${fileName} tiene un error`,
        text: `${error.message}. Mientras tanto uso lo de por defecto.`,
        alert: true,
      });
    }
    return undefined;
  }
}

/** Ajusta los minutos del Pomodoro a un número entero entre 1 y 180. */
function clampMinutes(value) {
  const minutes = Math.round(Number(value));
  if (!Number.isFinite(minutes)) return DEFAULT_SETTINGS.pomodoroMinutes;
  return Math.min(POMODORO_MAX_MINUTES, Math.max(POMODORO_MIN_MINUTES, minutes));
}

/**
 * Atajos de las páginas: los de settings.json encima de los de por defecto.
 * "" (o false/null) deja esa página sin atajo; las páginas que no pongas
 * conservan el suyo.
 */
function normalizePageShortcuts(value) {
  const result = { ...DEFAULT_SETTINGS.pageShortcuts };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return result;
  for (const page of KNOWN_PAGES) {
    if (!(page in value)) continue;
    const accelerator = value[page];
    if (accelerator === '' || accelerator === false || accelerator === null) result[page] = '';
    else if (typeof accelerator === 'string' && accelerator.trim()) result[page] = accelerator.trim();
  }
  return result;
}

// El orden de fábrica de antes no coincidía con el de la barra: quien no lo tocó pasa al nuevo.
const OLD_PAGE_ORDER = 'home,music,ai,focus,agenda,clipboard,note,gaming';

function normalizePageOrder(value) {
  if (Array.isArray(value) && value.join() === OLD_PAGE_ORDER) return [...DEFAULT_SETTINGS.pageOrder];
  const seen = new Set();
  const ordered = [];
  if (Array.isArray(value)) {
    for (const item of value) {
      const p = typeof item === 'string' ? item.trim() : '';
      if (KNOWN_PAGES.includes(p) && !seen.has(p)) {
        seen.add(p);
        ordered.push(p);
      }
    }
  }
  for (const p of DEFAULT_SETTINGS.pageOrder) {
    if (!seen.has(p)) {
      seen.add(p);
      ordered.push(p);
    }
  }
  return ordered;
}

function normalizeHiddenPages(value, pageOrder = DEFAULT_SETTINGS.pageOrder) {
  if (!Array.isArray(value)) return [];
  const hidden = [];
  const seen = new Set();
  for (const item of value) {
    const p = typeof item === 'string' ? item.trim() : '';
    if (KNOWN_PAGES.includes(p) && !seen.has(p)) {
      seen.add(p);
      hidden.push(p);
    }
  }
  // Al menos una página debe permanecer visible en la isla.
  if (hidden.length >= KNOWN_PAGES.length) {
    const keep = pageOrder[0] || 'home';
    return hidden.filter((p) => p !== keep);
  }
  return hidden;
}

/** Valida y corrige cualquier objeto de ajustes asegurando tipos válidos. */
/** Apps de Windows silenciadas en la isla: [{ id, name }], sin repetir y como mucho 60. */
function normalizeMutedApps(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const result = [];
  for (const item of list) {
    const id = typeof item?.id === 'string' ? item.id.trim().slice(0, 200) : '';
    if (!id || seen.has(id.toLowerCase())) continue;
    seen.add(id.toLowerCase());
    const name = typeof item.name === 'string' && item.name.trim() ? item.name.trim().slice(0, 80) : id;
    result.push({ id, name });
    if (result.length >= 60) break;
  }
  return result;
}

function validateSettings(data) {
  const result = { ...DEFAULT_SETTINGS };
  if (data && typeof data === 'object' && !Array.isArray(data)) Object.assign(result, data);

  // Corregimos valores con el tipo equivocado para que nada falle más adelante.
  if (typeof result.shortcut !== 'string' || !result.shortcut.trim()) result.shortcut = DEFAULT_SETTINGS.shortcut;
  result.shortcut = result.shortcut.trim();
  result.pageShortcuts = normalizePageShortcuts(result.pageShortcuts);
  for (const key of RETIRED_KEYS) delete result[key];
  if (!ANIMATION_MODES.includes(result.animations)) result.animations = DEFAULT_SETTINGS.animations;
  if (typeof result.locale !== 'string') result.locale = DEFAULT_SETTINGS.locale;
  result.hour12 = result.hour12 === true;
  result.autoHide = result.autoHide !== false;
  result.smartIsland = result.smartIsland === true;
  result.revealOnHover = result.revealOnHover !== false;
  result.pomodoroMinutes = clampMinutes(result.pomodoroMinutes);
  if (typeof result.focusPreset !== 'string' || !Object.hasOwn(FOCUS_PRESETS, result.focusPreset)) {
    result.focusPreset = DEFAULT_SETTINGS.focusPreset;
  }
  result.musicActivity = result.musicActivity !== false;
  result.focusActivity = result.focusActivity !== false;
  result.aiActivity = result.aiActivity !== false;
  result.lyrics = result.lyrics !== false;
  result.volumeIndicator = result.volumeIndicator !== false;
  result.brightnessIndicator = result.brightnessIndicator !== false;
  result.pinnedApps = require('./island-search-core').cleanPinned(result.pinnedApps);
  result.floatingPlayer = result.floatingPlayer === true;
  result.floatingPlayerLyrics = result.floatingPlayerLyrics !== false;
  result.floatingPlayerPos = require('./floating-player-core').cleanSavedPosition(result.floatingPlayerPos);
  result.glow = result.glow !== false;
  result.clipboard = result.clipboard !== false;
  result.clawd = result.clawd !== false;
  if (!['clawd', 'kitten'].includes(result.mascot)) result.mascot = DEFAULT_SETTINGS.mascot;
  result.christmasDecor = result.christmasDecor === true;
  result.greeting = result.greeting !== false;
  result.greetingName = typeof result.greetingName === 'string'
    ? result.greetingName.replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 24)
    : '';
  result.islandClock = result.islandClock === true;
  if (!['auto', 'mascot', 'clock', 'date', 'both'].includes(result.closedIslandContent)) result.closedIslandContent = DEFAULT_SETTINGS.closedIslandContent;
  result.dockWhenMinimized = result.dockWhenMinimized !== false;
  const sleepMinutes = Math.round(Number(result.clawdSleepMinutes));
  result.clawdSleepMinutes =
    Number.isFinite(sleepMinutes) && sleepMinutes >= 1 && sleepMinutes <= 240 ? sleepMinutes : DEFAULT_SETTINGS.clawdSleepMinutes;
  // "HH:MM" (de 00:00 a 23:59) o "" para que no se despida
  if (typeof result.clawdByeTime !== 'string' || !/^(([01]?\d|2[0-3]):[0-5]\d)?$/.test(result.clawdByeTime.trim())) {
    result.clawdByeTime = DEFAULT_SETTINGS.clawdByeTime;
  }
  result.clawdByeTime = result.clawdByeTime.trim().replace(/^(\d):/, '0$1:'); // el campo de hora pide dos cifras
  if (!CLAWD_COSTUMES.includes(result.clawdCostume)) result.clawdCostume = DEFAULT_SETTINGS.clawdCostume;
  result.ai = result.ai !== false;
  const port = Math.round(Number(result.aiPort));
  result.aiPort = Number.isFinite(port) && port >= 1024 && port <= 65535 ? port : DEFAULT_SETTINGS.aiPort;
  if (!CHAT_PROVIDERS.includes(result.chatProvider)) result.chatProvider = DEFAULT_SETTINGS.chatProvider;
  if (!CLAUDE_MODELS.includes(result.claudeModel)) result.claudeModel = DEFAULT_SETTINGS.claudeModel;
  // El modelo de Gemini va a la línea de comandos: solo letras, números y . _ : -
  if (typeof result.geminiModel !== 'string' || !/^[A-Za-z0-9._:-]{0,60}$/.test(result.geminiModel)) result.geminiModel = DEFAULT_SETTINGS.geminiModel;
  else if (['gemini-1.5-flash-8b', 'gemini-3.8-flash-high', 'gemini-4-hydrogen-xhigh'].includes(result.geminiModel)) result.geminiModel = OLD_DEFAULTS.geminiModel; // ya retirados
  else result.geminiModel = result.geminiModel.replace(/^gemini-4-helium(?=-|$)/, 'gemini-helium'); // así se llama de verdad
  result.claudeSeen = Object.fromEntries(Object.entries(result.claudeSeen && typeof result.claudeSeen === 'object' ? result.claudeSeen : {})
    .filter(([alias, id]) => CLAUDE_MODELS.includes(alias) && /^claude-[a-z0-9.[\]-]{1,60}$/.test(String(id))));
  result.aiUseComputer = result.aiUseComputer === true;
  if (!GEMINI_CLIS.includes(result.geminiCli)) result.geminiCli = DEFAULT_SETTINGS.geminiCli;
  result.antigravityOff = result.antigravityOff === true;

  // Fase 9: La ventana
  result.startWithWindows = result.startWithWindows === true;
  result.monitor = typeof result.monitor === 'string' || typeof result.monitor === 'number' ? String(result.monitor).trim() : DEFAULT_SETTINGS.monitor;
  const topGap = Math.round(Number(result.topGap));
  result.topGap = Number.isFinite(topGap) && topGap >= 0 && topGap <= 12 ? topGap : DEFAULT_SETTINGS.topGap;
  const scale = Math.round(Number(result.scale));
  result.scale = Number.isFinite(scale) && scale >= 80 && scale <= 130 ? scale : DEFAULT_SETTINGS.scale;
  result.autoHideIdle = result.autoHideIdle === true;
  const idleSecs = Math.round(Number(result.autoHideIdleSeconds));
  result.autoHideIdleSeconds = Number.isFinite(idleSecs) && idleSecs >= 5 && idleSecs <= 300 ? idleSecs : DEFAULT_SETTINGS.autoHideIdleSeconds;
  result.hoverToOpen = result.hoverToOpen === true;
  const collapseSecs = Math.round(Number(result.autoCollapseSeconds));
  result.autoCollapseSeconds = [0, 30, 60, 120, 300].includes(collapseSecs) ? collapseSecs : DEFAULT_SETTINGS.autoCollapseSeconds;

  // Fase 10: Motor de luz («Light Engine»)
  result.light = result.light !== false;
  const intensity = Math.round(Number(result.lightIntensity));
  result.lightIntensity = Number.isFinite(intensity) && intensity >= 40 && intensity <= 200 ? intensity : DEFAULT_SETTINGS.lightIntensity;
  result.lightSpill = result.lightSpill !== false;

  // Fase 11: Teclado («Keyboard Module»)
  result.keyboard = result.keyboard !== false;
  result.keyboardShift = result.keyboardShift === true;
  result.keyboardCaps = result.keyboardCaps !== false;
  result.keyboardShortcuts = result.keyboardShortcuts !== false;
  result.keyboardRightCtrl = result.keyboardRightCtrl !== false;

  // Fase 12: Tareas, agua y horario
  const waterTarget = Math.round(Number(result.waterTargetMl));
  result.waterTargetMl = Number.isFinite(waterTarget) && waterTarget >= 500 && waterTarget <= 10000 ? waterTarget : DEFAULT_SETTINGS.waterTargetMl;
  const waterCup = Math.round(Number(result.waterCupMl));
  result.waterCupMl = Number.isFinite(waterCup) && waterCup >= 50 && waterCup <= 1000 ? waterCup : DEFAULT_SETTINGS.waterCupMl;
  const waterReminder = Math.round(Number(result.waterReminderMinutes));
  result.waterReminderMinutes = Number.isFinite(waterReminder) && waterReminder >= 15 && waterReminder <= 240 ? waterReminder : DEFAULT_SETTINGS.waterReminderMinutes;
  const focusTarget = Math.round(Number(result.focusTargetMinutes));
  result.focusTargetMinutes = Number.isFinite(focusTarget) && focusTarget >= 15 && focusTarget <= 600 ? focusTarget : DEFAULT_SETTINGS.focusTargetMinutes;
  const focusLongBreak = Math.round(Number(result.focusLongBreakMinutes));
  result.focusLongBreakMinutes = Number.isFinite(focusLongBreak) && focusLongBreak >= 5 && focusLongBreak <= 60 ? focusLongBreak : DEFAULT_SETTINGS.focusLongBreakMinutes;

  if (!['urgent', 'all', 'off'].includes(result.taskAlerts)) result.taskAlerts = DEFAULT_SETTINGS.taskAlerts;
  if (!['new', 'time'].includes(result.taskOrder)) result.taskOrder = DEFAULT_SETTINGS.taskOrder;
  result.taskPurge = result.taskPurge !== false;

  // Fase 13: Widgets nuevos
  if (typeof result.countdownDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(result.countdownDate.trim())) {
    result.countdownDate = result.countdownDate.trim();
  } else {
    result.countdownDate = DEFAULT_SETTINGS.countdownDate;
  }
  if (typeof result.countdownTitle === 'string' && result.countdownTitle.trim()) {
    result.countdownTitle = result.countdownTitle.trim();
  } else {
    result.countdownTitle = DEFAULT_SETTINGS.countdownTitle;
  }
  if (Array.isArray(result.worldClockCities) && result.worldClockCities.length >= 1) {
    result.worldClockCities = result.worldClockCities.filter((c) => typeof c === 'string' && c.trim()).slice(0, 4);
    if (result.worldClockCities.length === 0) result.worldClockCities = [...DEFAULT_SETTINGS.worldClockCities];
  } else {
    result.worldClockCities = [...DEFAULT_SETTINGS.worldClockCities];
  }
  result.weather = result.weather === true;
  if (typeof result.weatherCity === 'string' && result.weatherCity.trim()) {
    result.weatherCity = result.weatherCity.trim();
  } else {
    result.weatherCity = DEFAULT_SETTINGS.weatherCity;
  }
  result.weatherPlace = typeof result.weatherPlace === 'string' ? result.weatherPlace.trim().slice(0, 80) : '';
  result.weatherMichi = result.weatherMichi !== false;
  result.weatherAsked = result.weatherAsked === true;
  const degrees = (value) => (value === null || value === '' ? NaN : Number(value));
  const lat = degrees(result.weatherLat);
  result.weatherLat = Number.isFinite(lat) && lat >= -90 && lat <= 90 ? lat : DEFAULT_SETTINGS.weatherLat;
  const lon = degrees(result.weatherLon);
  result.weatherLon = Number.isFinite(lon) && lon >= -180 && lon <= 180 ? lon : DEFAULT_SETTINGS.weatherLon;

  // Fase 14: IA rápida (estilo Sentient OS)
  if (typeof result.aiShortcut !== 'string' || !result.aiShortcut.trim()) {
    result.aiShortcut = DEFAULT_SETTINGS.aiShortcut;
  }
  result.aiShortcut = result.aiShortcut.trim();
  result.aiActiveAppChip = result.aiActiveAppChip === true;
  result.aiQuickReplyRightCtrl = result.aiQuickReplyRightCtrl === true;

  // Fase E: acabado visual
  result.islandStyle = ['notch', 'floating', 'attached'].includes(result.islandStyle) ? result.islandStyle : DEFAULT_SETTINGS.islandStyle;
  {
    const bg = require('./island-background-core');
    result.islandBackground = bg.cleanMode(result.islandBackground);
    result.islandColor = bg.cleanColor(result.islandColor);
    result.islandImageDim = bg.cleanDim(result.islandImageDim);
  }
  result.tabbarTransparent = result.tabbarTransparent === true;
  result.agentSweep = result.agentSweep === true;

  // Fase 15: Dictado por voz local (estilo «Murmur»)
  if (typeof result.voiceShortcut !== 'string' || !result.voiceShortcut.trim()) {
    result.voiceShortcut = DEFAULT_SETTINGS.voiceShortcut;
  }
  result.voiceShortcut = result.voiceShortcut.trim();

  if (typeof result.voiceLanguage !== 'string' || !result.voiceLanguage.trim()) {
    result.voiceLanguage = DEFAULT_SETTINGS.voiceLanguage;
  }
  result.voiceLanguage = result.voiceLanguage.trim().toLowerCase();

  if (typeof result.voiceModelPath !== 'string') {
    result.voiceModelPath = DEFAULT_SETTINGS.voiceModelPath;
  }
  result.voiceModelPath = result.voiceModelPath.trim();

  result.voicePasteOnFinish = result.voicePasteOnFinish === true;
  result.heyMichi = result.heyMichi === true;
  result.heyMichiAi = result.heyMichiAi !== false;
  result.heyMichiSpeak = result.heyMichiSpeak === true;
  if (!['low', 'normal', 'high'].includes(result.heyMichiSensitivity)) result.heyMichiSensitivity = 'normal';
  result.heyMichiModelDir = typeof result.heyMichiModelDir === 'string' ? result.heyMichiModelDir.trim().slice(0, 500) : '';
  result.localAiGpu = result.localAiGpu === 'off' ? 'off' : 'auto';
  result.musicPulse = result.musicPulse !== false;
  for (const key of ['wellbeingEyes', 'wellbeingPosture', 'pcMonitorAlerts', 'startupSummary', 'liveActivities']) result[key] = result[key] !== false;
  result.focusBlock = result.focusBlock === true;
  for (const key of ['michiLevels', 'gamerMode', 'githubAlerts', 'githubStreak', 'githubStreakEach', 'recorderAudio']) result[key] = result[key] !== false;
  result.githubStreakHour = require('./plus/commits-core').cleanHour(result.githubStreakHour);
  result.gamerLimitMinutes = [0, 60, 90, 120, 180, 240].includes(Number(result.gamerLimitMinutes)) ? Number(result.gamerLimitMinutes) : 0;
  result.automations = require('./plus/automations-core').normalizeRules(result.automations);
  result.plugins = require('./plus/plugins-core').cleanEnabled(result.plugins);
  result.syncEnabled = result.syncEnabled === true;
  result.syncFolder = typeof result.syncFolder === 'string' ? result.syncFolder.replace(/[\u0000-\u001f]/g, '').trim().slice(0, 400) : '';
  result.syncSections = require('./plus/sync-core').cleanSections(result.syncSections);
  for (const key of ['michiPersonality', 'michiLateNight']) result[key] = result[key] !== false;
  result.personalityRepos = require('./plus/mood-core').cleanRepos(result.personalityRepos);
  result.dayHistory = result.dayHistory !== false;
  const summaryHour = Math.round(Number(result.daySummaryHour));
  result.daySummaryHour = require('./plus/day-core').HOURS.includes(summaryHour) ? summaryHour : DEFAULT_SETTINGS.daySummaryHour;
  result.translateShortcut = typeof result.translateShortcut === 'string' ? result.translateShortcut.trim().slice(0, 60) : DEFAULT_SETTINGS.translateShortcut;
  result.translateTarget = require('./plus/translate-sel-core').cleanTarget(result.translateTarget);
  result.dictationSmart = result.dictationSmart !== false;
  result.dictationCommands = result.dictationCommands !== false;
  result.dictationPolish = result.dictationPolish === true;
  result.meetingIsland = result.meetingIsland !== false;
  result.meetingLeadMinutes = require('./plus/meeting-core').cleanLead(result.meetingLeadMinutes);
  for (const key of ['quickReplyDrafts', 'quickReplyAi', 'phoneNotices']) result[key] = result[key] !== false;
  result.gestureDown = require('./plus/gestures-core').cleanGestureDown(result.gestureDown);
  result.gestureHold = require('./plus/gestures-core').cleanGestureHold(result.gestureHold);
  result.activeProfile = require('./plus/profiles-core').cleanProfile(result.activeProfile);
  result.profileRestore = require('./plus/profiles-core').cleanRestore(result.profileRestore);
  result.screenMode = require('./plus/screens-core').cleanScreenMode(result.screenMode);
  result.voiceRoutines = require('./plus/routines-core').cleanRoutines(result.voiceRoutines);
  result.terminalIsland = result.terminalIsland !== false;
  result.desktopWidgets = result.desktopWidgets === true;
  result.studyStreak = result.studyStreak !== false;
  result.streakGoalMinutes = require('./plus/streak-core').cleanGoal(result.streakGoalMinutes);
  result.streakReminderHour = require('./plus/streak-core').cleanHour(result.streakReminderHour);
  result.weatherScenes = result.weatherScenes !== false;
  result.agentSteps = result.agentSteps !== false;
  result.agentAskBeforeClick = result.agentAskBeforeClick !== false;
  result.writeForYou = result.writeForYou !== false;
  result.formProfile = require('./plus/forms-core').cleanProfile(result.formProfile);
  result.knowMe = result.knowMe !== false;
  result.knowMeCloud = result.knowMeCloud === true;
  result.knowMeAuto = result.knowMeAuto !== false;
  result.timeline = result.timeline !== false;
  result.springBounce = ['suave', 'normal', 'vivo'].includes(result.springBounce) ? result.springBounce : 'normal';
  result.setupDone = result.setupDone === true;
  result.welcomeDone = result.welcomeDone !== false;
  result.premiumTourDone = result.premiumTourDone === true;
  result.desktopWidgetItems = require('./plus/widgets-core').cleanItems(result.desktopWidgetItems);
  result.desktopWidgetCorner = require('./plus/widgets-core').cleanCorner(result.desktopWidgetCorner);
  for (const key of ['focusBlockApps', 'focusBlockSites']) {
    result[key] = typeof result[key] === 'string' ? result[key].replace(/[\u0000-\u001f]/g, ' ').slice(0, 600) : DEFAULT_SETTINGS[key];
  }
  result.liveCaptionsTarget = ['off', 'es', 'en'].includes(result.liveCaptionsTarget) ? result.liveCaptionsTarget : 'es';

  if (typeof result.voiceMicDevice !== 'string' || !result.voiceMicDevice.trim()) {
    result.voiceMicDevice = DEFAULT_SETTINGS.voiceMicDevice;
  }
  result.voiceMicDevice = result.voiceMicDevice.trim();

  // Fase 16: Pulido y ajustes
  const lyricsOffset = Number(result.lyricsOffset);
  result.lyricsOffset = Number.isFinite(lyricsOffset) && lyricsOffset >= -2 && lyricsOffset <= 2
    ? Math.round(lyricsOffset * 10) / 10
    : DEFAULT_SETTINGS.lyricsOffset;
  result.lyricsVisible = result.lyricsVisible !== false;

  // Hito 2: Smart OCR y Notificaciones de Windows
  if (typeof result.ocrShortcut !== 'string' || !result.ocrShortcut.trim()) {
    result.ocrShortcut = DEFAULT_SETTINGS.ocrShortcut;
  }
  result.ocrShortcut = result.ocrShortcut.trim();

  if (typeof result.ocrLanguage !== 'string' || !result.ocrLanguage.trim()) {
    result.ocrLanguage = DEFAULT_SETTINGS.ocrLanguage;
  }
  result.ocrLanguage = result.ocrLanguage.trim();

  result.windowsNotifications = result.windowsNotifications !== false;
  result.mutedNotificationApps = normalizeMutedApps(result.mutedNotificationApps);
  result.focusCalendarEvents = result.focusCalendarEvents === true;
  result.autoUpdate = result.autoUpdate !== false;
  result.doNotDisturb = result.doNotDisturb === true;
  result.timerSound = result.timerSound !== false;
  result.respectSystemDnd = result.respectSystemDnd !== false;

  // Hito 3: Gestión de Páginas (reordenar y ocultar) y Agenda (Google Calendar iCal)
  result.pageOrder = normalizePageOrder(result.pageOrder);
  result.hiddenPages = normalizeHiddenPages(result.hiddenPages, result.pageOrder);

  if (typeof result.calendarIcsUrl === 'string') {
    const trimmedUrl = result.calendarIcsUrl.trim().slice(0, 2048);
    result.calendarIcsUrl = !trimmedUrl || /^(https?|webcals?):\/\/\S+$/i.test(trimmedUrl)
      ? trimmedUrl
      : '';
  } else {
    result.calendarIcsUrl = DEFAULT_SETTINGS.calendarIcsUrl;
  }

  const calSync = Math.round(Number(result.calendarSyncMinutes));
  result.calendarSyncMinutes = Number.isFinite(calSync) && calSync >= 5 && calSync <= 720
    ? calSync
    : DEFAULT_SETTINGS.calendarSyncMinutes;

  const calRem = Math.round(Number(result.calendarReminderMinutes));
  result.calendarReminderMinutes = Number.isFinite(calRem) && calRem >= 0 && calRem <= 120
    ? calRem
    : DEFAULT_SETTINGS.calendarReminderMinutes;

  result.calendarReminders = result.calendarReminders !== false;

  return result;
}

/** settings.json mezclado con los valores por defecto y revisado. */
function loadSettings() {
  const data = readConfigJson('settings.json');
  return validateSettings(data);
}

/**
 * Rediseño de Michi: la primera vez que abres esta versión, los ajustes de aspecto
 * vuelven a los del borrador (isla flotante, sin Navidad,
 * Michi sin disfraz, fondo del panel automático). Pasa una sola vez: después
 * puedes cambiarlos en Ajustes como siempre.
 */
const DRAFT_LOOK = Object.freeze({
  islandStyle: 'floating',
  tabbarTransparent: false,
  christmasDecor: false,
  clawdCostume: 'none',
  islandBackground: 'default',
});
const DRAFT_LOOK_MARK = 'michiRedesignLook';

function applyDraftLookOnce() {
  const data = readConfigJson('settings.json');
  if (data && typeof data === 'object' && data[DRAFT_LOOK_MARK] === 1) return false;
  return saveSettings({ ...DRAFT_LOOK, [DRAFT_LOOK_MARK]: 1 });
}

/**
 * Lo que Michi traía de fábrica y ya no trae: la cuenta atrás y la ciudad del clima (primera marca), y
 * el modelo y el programa de Gemini, los relojes mundiales y «Usar mi PC» encendido (segunda). Quien ya
 * la usaba los conserva: se escriben una vez en su settings.json si no los tenía ahí.
 * Va antes de applyDraftLookOnce: su marca dice si esta instalación ya se había usado.
 */
const OLD_DEFAULTS = Object.freeze({
  countdownDate: '2026-12-31', countdownTitle: 'Fin de Campuslands', weatherCity: 'Bucaramanga', weatherLat: 7.1193, weatherLon: -73.1227,
  geminiModel: 'gemini-helium-xhigh', geminiCli: 'agy', worldClockCities: Object.freeze(['America/Bogota', 'Europe/Madrid']), aiUseComputer: true,
});
const OLD_DEFAULTS_MARK = 'michiEmptyDefaults';
const OLD_TASTES_MARK = 'michiCleanDefaults';

function keepOldDefaultsOnce() {
  const data = readConfigJson('settings.json');
  if (data === undefined && fs.existsSync(path.join(getConfigDir(), 'settings.json'))) return false; // mal escrito: no se toca
  const places = data?.[OLD_DEFAULTS_MARK] !== 1, tastes = data?.[OLD_TASTES_MARK] !== 1, welcome = data?.welcomeDone === undefined;
  if (!places && !tastes && !welcome) return false;
  const used = data?.[DRAFT_LOOK_MARK] === 1 || !places || Boolean(app?.isPackaged && fs.existsSync(path.join(getConfigDir(), 'settings.json')));
  const keep = {};
  const missing = (key) => data?.[key] === undefined;
  if (used && places) {
    for (const key of ['countdownDate', 'countdownTitle']) if (missing(key)) keep[key] = OLD_DEFAULTS[key];
    // con otra ciudad escrita, sus coordenadas las busca main/weather.js
    if (missing('weatherCity')) keep.weatherCity = OLD_DEFAULTS.weatherCity;
    if (missing('weatherCity') && missing('weatherLat') && missing('weatherLon')) Object.assign(keep, { weatherLat: OLD_DEFAULTS.weatherLat, weatherLon: OLD_DEFAULTS.weatherLon });
  }
  if (used && tastes) {
    for (const key of ['geminiModel', 'geminiCli', 'worldClockCities', 'aiUseComputer']) if (missing(key)) keep[key] = OLD_DEFAULTS[key];
  }
  if (welcome) keep.welcomeDone = used; // quien ya la usaba no ve la bienvenida; quien la estrena, sí
  return saveSettings({ ...keep, [OLD_DEFAULTS_MARK]: 1, [OLD_TASTES_MARK]: 1 });
}

/**
 * Guarda UNA clave en settings.json sin tocar las demás.
 * Si el archivo tiene un error de sintaxis no lo sobrescribimos: perderías lo que escribiste.
 */
function saveSettings(values) {
  const filePath = path.join(getConfigDir(), 'settings.json');
  try {
    const source = getConfigSource('settings.json', filePath);
    const data = fs.existsSync(source) ? parseJsonFile(source) : {};
    if (typeof data !== 'object' || data === null || Array.isArray(data)) {
      throw new Error('el archivo debe contener un objeto { ... }');
    }
    for (const [key, value] of Object.entries(values)) data[key] = value;
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
    return true;
  } catch (error) {
    console.warn(`[config] No se pudieron guardar los ajustes (${Object.keys(values).join(', ')}): ${error.message}`);
    return false;
  }
}

function saveSetting(key, value) {
  return saveSettings({ [key]: value });
}

/**
 * Vigila la carpeta config/: cuando guardas settings.json o links.json, llama
 * a onChange(archivosQueCambiaron) para aplicarlo al momento, sin reiniciar.
 * fs.watch usa avisos del sistema (no comprueba nada periódicamente).
 * @param {(changedFiles: Set<string>) => void} onChange
 */
let configWatcher = null;
let reloadTimer = null;

function stopConfigWatcher() {
  if (reloadTimer) {
    clearTimeout(reloadTimer);
    reloadTimer = null;
  }
  if (configWatcher) {
    try {
      configWatcher.close();
    } catch {}
    configWatcher = null;
  }
}

function watchConfigFolder(onChange) {
  stopConfigWatcher();
  if (typeof onChange !== 'function') return;
  const changedFiles = new Set();
  try {
    const dir = getConfigDir();
    fs.mkdirSync(dir, { recursive: true });
    const watcher = fs.watch(dir, (_eventType, fileName) => {
      if (configWatcher !== watcher) return;
      // fileName puede venir vacío en algunos sistemas: entonces recargamos los dos.
      if (!fileName) {
        changedFiles.add('settings.json').add('links.json');
      } else if (fileName === 'settings.json' || fileName === 'links.json') {
        changedFiles.add(fileName);
      } else {
        return;
      }
      // Los editores guardan en varios pasos: esperamos medio segundo a que terminen.
      clearTimeout(reloadTimer);
      reloadTimer = setTimeout(() => {
        reloadTimer = null;
        if (configWatcher !== watcher) return;
        onChange(new Set(changedFiles));
        changedFiles.clear();
      }, 500);
      reloadTimer.unref?.();
    });
    configWatcher = watcher;
    watcher.on?.('error', (error) => {
      console.warn(`[config] Error vigilando ${dir}: ${error.message}`);
      if (configWatcher === watcher) stopConfigWatcher();
    });
  } catch (error) {
    console.warn(`[config] No se pueden vigilar los cambios de ${getConfigDir()}: ${error.message}`);
  }
}

module.exports = {
  DEFAULT_SETTINGS,
  FOCUS_PRESETS,
  validateSettings,
  clampMinutes,
  stripBom,
  readConfigJson,
  loadSettings,
  applyDraftLookOnce,
  keepOldDefaultsOnce,
  DRAFT_LOOK,
  saveSetting,
  saveSettings,
  updateLinksConfig,
  watchConfigFolder,
  stopConfigWatcher,
};
