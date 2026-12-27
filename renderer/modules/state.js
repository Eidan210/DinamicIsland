// =============================================================================
//  renderer/modules/state.js — Estado compartido de la interfaz
// -----------------------------------------------------------------------------
//  Lo que varios módulos necesitan leer vive aquí, en un único objeto. Cada
//  módulo cambia solo "su" parte (p. ej. pomodoro.js cambia state.pomodoro) y
//  los demás la leen cuando la necesitan.
// =============================================================================

export const state = {
  gaming: { phase: 'idle', startedAt: null, telemetry: null },
  // config/settings.json (main.js lo rellena al arrancar y cada vez que lo guardas)
  settings: {
    shortcut: 'Control+Alt+T',
    pageShortcuts: {},
    theme: 'auto',
    animations: 'always',
    locale: 'es-ES',
    hour12: false,
    islandClock: true,
    dockWhenMinimized: true,
    keyboardShift: false,
    autoHide: true,
    revealOnHover: true,
    pomodoroMinutes: 25,
    musicActivity: true,
    lyricsOffset: 0,
    lyricsVisible: true,
    volumeIndicator: true,
    brightnessIndicator: true,
    pinnedApps: [],
    floatingPlayer: false,
    floatingPlayerLyrics: true,
    glow: true,
    clawd: true,
    mascot: 'clawd',
    christmasDecor: false,
    clawdSleepMinutes: 5,
    clawdByeTime: '18:00',
    clawdCostume: 'auto',
  },
  isExpanded: false, // ¿el panel está abierto?
  airpodsOpen: false,
  audio: { devices: [], pendingId: null },
  call: { status: 'idle', available: 'starting', id: '', app: '', caller: '', startedAt: 0, canOpen: false, dismissed: false },
  initialized: false, // ¿terminó el arranque?

  // Ratón (solo nos llegan sus movimientos cuando pasa por la zona de la ventana)
  mouseInteractive: false, // ¿le hemos pedido a main que la ventana reciba clics?
  pointerInside: false, // ¿el ratón está dentro de la zona de la ventana?
  lastPointer: { x: 0, y: 0 }, // última posición conocida

  // Forma actual de la isla:
  // 'mini' | 'pill' | 'activity' | 'volume' | 'banner' | 'alert' | 'timer' | 'drop' | 'decision' | 'expanded'
  shape: 'mini',
  aiQuickOpen: false, // ¿está abierta la caja de IA rápida? (Fase 14)
  fileDrag: false, // ¿estás arrastrando archivos sobre la isla? (tray.js)

  // Pomodoro (lo actualiza pomodoro.js con lo que manda main)
  pomodoro: {
    status: 'idle',
    phase: 'focus',
    preset: 'custom',
    blockMinutes: 25,
    blockIndex: 1,
    blocksTotal: 1,
    blocksCompleted: 0,
    breaksCompleted: 0,
    breakMinutes: 5,
    durationMs: 25 * 60 * 1000,
    remainingMs: 25 * 60 * 1000,
    endsAt: null,
    minutes: 25,
    completedToday: 0,
  },
  celebrateUntil: 0, // hasta cuándo dura la celebración de "Pomodoro terminado"

  // Temporizadores y alarmas (timers.js, con lo que manda main/timers.js)
  timers: [], // todas las cuentas: la que suena, las que corren (la más próxima antes) y las que están en pausa
  timer: null, // la que se ve en la isla
  ringing: null, // la que llegó a cero y aún no has tocado

  // Música (la actualiza music.js con lo que manda el helper)
  media: {
    available: 'starting',
    status: 'none',
    title: '',
    artist: '',
    album: '',
    appName: '',
    position: 0,
    duration: 0,
    rate: 1,
    timestamp: 0,
    canPlayPause: false,
    canNext: false,
    canPrevious: false,
    canSeek: false,
  },
  musicGraceUntil: 0, // la actividad de música aguanta un momento al dejar de sonar
  meeting: null, // Premium · calendario en la isla: el evento que se ve ahora (plus-meeting.js)
  meetingOpenUntil: 0, // ...y hasta cuándo se ve abierta sola, a la hora de empezar
  terminal: null, // Premium · terminal en la isla: el comando de michi-actividad que se ve (plus-terminal.js)
  download: null, // Premium · la descarga que se ve en la isla (plus-live.js)
  liveItems: [], // Premium · todo lo que está en marcha: descargas, copias y comandos (plus-live.js)
  commits: null, // Premium · racha de GitHub: lo que dibuja la isla (plus-commits.js)
  commitCard: null, // …y el commit que se acaba de hacer, tal como estaba la cuenta
  sky: null, // el clima de tu ciudad, listo para dibujar (michi-clima.js)
  weather: null, // lo mismo con las horas, para la tarjeta del Inicio
  alertNotice: null, // el aviso que está en la isla, entero (michi-avisos.js elige su escena)
  alertKey: '', // la clave del aviso que está en la isla (notices.js)
  liveAlerted: '', // la última actividad que ya se anunció al terminar: no se repite cerrada

  // Volumen de Windows (lo actualiza volume.js), de 0 a 1
  volume: { level: 0, muted: false },

  // Batería (la actualiza battery.js). En un PC de sobremesa: llena y "cargando".
  battery: { level: 1, charging: true, available: false },

  // IA: sesiones de Claude Code / Antigravity y decisiones pendientes (ai.js)
  ai: { server: { listening: false, port: 0, error: '' }, lastEventAt: 0, sessions: [], pending: [] },
  aiDoneUntil: 0, // al terminar una sesión, la isla enseña "Hecho" hasta entonces
  aiDoneId: '', // ...de esta sesión

  // Clawd: ¿llevas un rato sin tocar el PC (o está bloqueado)? (lo cuenta main.js)
  clawdSleeping: false,

  // Chat (chat.js)
  answer: null, // la respuesta que sigue de fondo o que aún no has visto (ia-fondo.js)
  chat: { messages: [], busy: false, provider: 'gemini', claudeModel: 'sonnet' },
  // Dictado por voz (Fase 15, voice.js)
  voice: { status: 'idle', level: 0, transcript: '', error: null },
};

// Tarjetas con texto y botones propios: el dictado, una decisión y la IA rápida. Ahí la rueda, el clic y el
// puntero son para leer y pulsar, nunca para abrir el panel (que las taparía).
const OWN_CONTROLS = ['voice', 'decision', 'ai-input'];
export const hasOwnControls = () => OWN_CONTROLS.includes(state.shape) || state.aiQuickOpen === true;
