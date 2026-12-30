// =============================================================================
//  renderer/modules/michi-lienzo.js — La isla dibujada como en el borrador
// -----------------------------------------------------------------------------
//  El borrador aprobado se dibujaba en un lienzo (vendor/michi-isla.js): la forma
//  con muelles, el contenido que entra desenfocado, Michi en píxeles y las luces
//  de IA de colores. Este módulo pinta ESE MISMO dibujo encima de la isla de
//  verdad, con los datos de la app (la hora, la canción, el tiempo de Focus,
//  la sesión de Claude Code, la batería, el volumen, las teclas, el archivo que
//  arrastras, la llamada y lo que vas dictando).
//
//  Tres maneras de estar:
//   · lienzo  → la isla de HTML se queda invisible (pero sigue recibiendo los
//               clics) y el lienzo la pinta entera.
//   · mixto   → la isla de HTML se ve (permiso de Claude, IA rápida, resultado
//               del dictado: tienen texto que se edita y muchos botones) y el
//               lienzo le pone encima las luces de IA y a Michi.
//   · html    → el lienzo no pinta nada (notificaciones de Windows, barra…).
//
//  Fluidez: un solo bucle con requestAnimationFrame (sigue el refresco de la
//  pantalla), solo borra y pinta el recuadro de la isla, y se duerme del todo
//  cuando no hay nada que mover. Con el modo juego (pantalla completa) se para.
//  Consumo: con la isla cerrada y en calma (Michi durmiendo, la música de fondo)
//  no hace falta pintar 60 o 144 veces por segundo: lienzo-ritmo.js dice a qué
//  ritmo basta, y entre cuadro y cuadro no se hace nada. En cuanto algo cambia o
//  acercas el puntero vuelve al ritmo completo de la pantalla.
//  Medidor: arranca Michi con --fps (npm run fps) y arriba a la izquierda verás
//  los fotogramas por segundo, el peor fotograma y los tirones.
// =============================================================================

import { QUICK_BASE, closeQuickRow, hideSheet, quickRow, quickRowHit, quickRowWheel, quickSheet } from './michi-rapida.js';
import { state } from './state.js';
import { onShapeChange } from './island.js';
import { getMediaArt, getMediaPosition, toggleMedia, skipTrack, seekTo, trackKey } from './music.js';
import { dragFileOut, getTray, onTrayChange } from './tray.js';
import { getDragPoint } from './drop-gota.js';
import { isMotionReduced } from './utils.js';
import { finishHiddenAnimations } from './hidden-animations.js';
import { iaScrolling, permScrolling } from './michi-panel.js';
import { onClipsChange } from './clipboard.js';
import { setRepaint } from './michi-fotos.js';
import { onSegmentChange } from './clip-page.js';
import { drawDropOver } from './michi-bandeja.js';
import { OPEN_SHAPES, canOpen, enters, feedActivity, isAnswer, isLively, pickActivity, pickAlert, pickRest, pressActivity, restHolds, restSpot, shake, streakFeed } from './michi-actividades.js';
import { feedScene, isScene, pickScene, pressScene } from './michi-avisos.js';
import { feedGame } from './michi-juego.js';
import { feedPc, pcScene, pressPc } from './michi-pc.js';
import { FULL_AFTER_MS, calmBox, calmFps, canShrink, isDue, learnRefresh, nextDue, untilTick, waitFor } from './lienzo-ritmo.js';
import { drawLineField } from './campo-dibujado.js';
import { panelProto, flushTab, feedPanel, panelHits, panelWheel, dropPanelCaches, drawMenu, drawFieldText, syncOverlays, hideOverlays, fieldScrolling, seekFromHit, resetPanel, menuOpen, marcoState, setPointer, hoverBusy, hoverFrame, hoverHits, drawHover, drawModelMenu, drawOutputButton } from './michi-panel.js';

const M = typeof window !== 'undefined' ? window.MichiIsla : null;

// Botones dibujados en el lienzo → el botón de verdad que se pulsa (coordenadas dentro de la isla)
const HITS = {
  llamada: (w, h) => [
    { x: w - 96, y: h / 2, r: 24, id: 'call-dismiss' },
    { x: w - 40, y: h / 2, r: 24, id: 'call-open' },
  ],
  llamadaActiva: (w, h) => [{ x: w / 2, y: h / 2, r: Math.max(w, h), id: 'call-open' }],
  // los mismos círculos que dibuja la tarjeta (TJ en michi-isla.js); el clic agarra 5 px más alrededor
  musicaAbierta: (w) => {
    const T = M?.H?.MUSIC_TJ || { CY: 127, BR: 16, BX: 57 };
    return [
      { x: w / 2 - T.BX, y: T.CY, r: T.BR, pad: 5, fn: () => skipTrack(-1) },
      { x: w / 2, y: T.CY, r: T.BR, pad: 5, fn: () => toggleMedia() },
      { x: w / 2 + T.BX, y: T.CY, r: T.BR, pad: 5, fn: () => skipTrack(1) },
    ];
  },
  // Focus abierto: Pausar/Reanudar y Terminar dentro de la isla; un clic en el resto abre el panel de Focus (panel.js)
  focoVivo: (w, h) => {
    // las mismas medidas con que la isla los dibuja (FOCO en michi-isla.js)
    const F = M?.FOCO || { P: 12, BR: 16, BG: 8 }, x2 = w - F.P - F.BR;
    return [
      // se llaman directo: un .click() en los botones del panel subiría hasta la isla y la abriría
      { x: x2 - F.BR * 2 - F.BG, y: h / 2, r: F.BR, fn: () => (state.pomodoro.status === 'running' ? window.notch?.pomodoro?.pause?.() : window.notch?.pomodoro?.start?.()) },
      { x: x2, y: h / 2, r: F.BR, fn: () => window.notch?.pomodoro?.reset?.() },
    ];
  },
  dictado: (w) => [
    { x: w - 27, y: 27, r: 16, id: 'voice-stop' },
    { x: w - 59, y: 27, r: 15, id: 'voice-cancel' },
  ],
  // lo que hizo Hey Michi: solo la × (cerrar ya); se cierra sola a los pocos segundos
  // Hey Michi: × arriba a la izquierda; terminar arriba a la derecha o tocando a Michi
  heyEscucha: (w) => [{ x: w - 26, y: 24, r: 16, id: 'voice-stop' }, { x: 26, y: 24, r: 16, id: 'voice-cancel' }, { x: w / 2, y: 38, r: 24, id: 'voice-stop' }],
  heyRespuesta: (w) => [{ x: w - 26, y: 24, r: 16, id: 'voice-cancel' }],
};
// Estados en los que un clic fuera de los botones no abre el panel
const NO_OPEN = new Set(['llamada', 'dictado', 'heyEscucha', 'heyRespuesta', 'avisoJuego', 'pcVivo', 'pcCierra', 'pcListo', 'pcColgado', 'pcFalla']);

let canvas = null;
let ctx = null;
let island = null;
let isl = null;
let dpr = 1;
let idleDrop = 0;
let raf = 0;
let rest = 0; // temporizador hasta el siguiente cuadro cuando la isla está en calma
let tick = 0; // sin animaciones: hasta que cambie el segundo o el minuto que se lee
let ticked = false; // este cuadro es solo por eso: Michi y lo demás no se mueven
let refreshMs = 1000 / 60; // lo que tarda la pantalla en refrescar (se aprende sola: 60, 144, 240 Hz…)
let lastRaf = 0;
let waited = false; // el cuadro viene de una espera ya cumplida
let pace = 0; // cuadros por segundo pedidos (0 = al ritmo de la pantalla)
let due = 0; // cuándo toca el siguiente cuadro
let livelyAt = 0; // la última vez que algo cambió (hasta FULL_AFTER_MS después, ritmo completo)
let lastT = 0;
// el trozo de la ventana que cubre el lienzo: entero en movimiento, solo la isla cuando está en calma
const area = { x: 0, y: 0, w: 0, h: 0, calm: false };
let mode = 'html';
let proto = '';
let hoverOpen = false; // el puntero lleva un momento sobre la isla cerrada: la actividad se ve abierta
let restOpen = ''; // …o, con la isla en reposo, lo que hay debajo (el clima con el commit de hoy, o la racha)
const pointer = { x: -1, y: -1 }; // dónde está, dentro de la isla
let commitSeen = null, commitAt = 0; // el commit de la tarjeta y desde cuándo
let prevBox = null;
let showFps = false;
let suspended = false;
const fps = { frames: 0, since: 0, worst: 0, jank: 0, text: '' };

// Mixto: cuánto brillan las luces de IA (con muelle, para que entren y salgan suaves)
const glow = { k: 0, v: 0, target: 0, r: 30, kind: '' };
const words = { list: [], text: '', n: 0 };
const drop = { near: 0, droppedAt: null, toldAt: null, from: null, k: 0 };
let voiceLevel = 0;
let voiceStart = 0;
let clockText = '';
let clockAt = 0;
let artSrc = null;
let accentSrc = '';
// Música: la canción que se ve, el cambio que espera a su carátula y la barra que se arrastra en la tarjeta
const song = { key: undefined, paused: null, pending: null, title: '', artist: '', seen: -9 };
const scrub = { on: false, id: null, frac: 0, over: false, eatClick: 0 };
let buds = null; // el último estado de los audífonos (batería de cada uno y del estuche)

// -----------------------------------------------------------------------------
//  Qué dibujar según la forma de la isla
// -----------------------------------------------------------------------------
function pick() {
  const shape = state.shape;
  // La mini-muesca (ocultar en reposo) se ve igual que el reposo del borrador; sigue dejando pasar los clics.
  if (shape === 'pill' || shape === 'mini') return ['lienzo', greetingVisible() ? 'saludo' : pickRest(restOpen)];
  if (shape === 'activity') {
    const kind = island.dataset.activity;
    if (kind === 'music') return ['lienzo', 'musica'];
    if (kind === 'ai') return ['lienzo', aiSession() ? 'claude' : 'hecho'];
    // Focus, descargas, comandos…: cerrada y, con el puntero encima, abierta con sus botones
    const drawn = pickActivity(kind, hoverOpen);
    return drawn ? ['lienzo', drawn] : ['html', ''];
  }
  if (shape === 'banner') return ['lienzo', 'musicaAbierta'];
  if (shape === 'timer') return ['lienzo', 'cuentaFin'];
  if (shape === 'alert') {
    // Audífonos: se conectan (tarjeta con batería) o cambias el control de ruido. Descargas y comandos: su tarjeta.
    // Los demás (agua, batería, agenda, errores…): su escena. Las notificaciones de Windows, en HTML.
    const al = document.getElementById('alert');
    const live = pickAlert(al);
    if (live) return ['lienzo', live];
    if (al?.dataset.kind === 'airpods' || al?.dataset.kind === 'headphones') return ['lienzo', al.dataset.mode ? 'modoRuido' : 'audifonos'];
    const scene = pickScene();
    return scene ? ['lienzo', scene] : ['html', ''];
  }
  if (shape === 'charging') return ['lienzo', 'bateria'];
  // juego detectado: Michi pregunta y luego cuenta si Bestia quedó activo (michi-juego.js)
  if (shape === 'game-prompt') return ['lienzo', 'avisoJuego'];
  // una IA usa tu PC: su tarjeta, con «Terminar» (michi-pc.js)
  if (shape === 'pc') return ['lienzo', pcScene() || (proto.startsWith('pc') ? proto : 'reposo')];
  if (shape === 'volume') return ['lienzo', 'nivel'];
  if (shape === 'keys') return ['lienzo', 'aviso'];
  if (shape === 'drop') return ['lienzo', 'soltar'];
  if (shape === 'call') return ['lienzo', state.call?.status === 'active' ? 'llamadaActiva' : 'llamada'];
  if (shape === 'voice') {
    const vs = document.getElementById('voice-banner')?.dataset.state || 'recording';
    if (vs === 'answer') return ['lienzo', 'heyRespuesta']; // Hey Michi: lo que hizo y lo que dijiste
    // Hey Michi te escucha: su propia tarjeta (el dictado normal no cambia)
    if (state.voice?.mode === 'command' && (vs === 'recording' || vs === 'transcribing')) return ['lienzo', 'heyEscucha'];
    return vs === 'recording' || vs === 'transcribing' || vs === 'idle' ? ['lienzo', 'dictado'] : ['mixto', 'dictado'];
  }
  // permiso de un comando de una línea: la tarjeta del borrador; los demás (cambios en archivos, preguntas, planes) en HTML
  if (shape === 'decision') return compactPermission() ? ['lienzo', 'permiso'] : ['mixto', 'permiso'];
  // IA rápida al preguntar: la tarjeta del borrador; la respuesta, el traductor, el OCR y la calculadora en HTML
  if (shape === 'ai-input') {
    // copiar texto de una zona: la tarjeta nueva (captura, Michi con gafas y el texto)
    const ocr = document.getElementById('ai-ocr-pane');
    if (ocr && !ocr.hidden && island.dataset.aiMode === 'ocr') return ['mixto', 'lectura'];
    return quickOnCanvas() ? ['lienzo', 'iaRapida'] : ['mixto', 'iaRapida'];
  }
  if (shape === 'expanded') {
    // el panel abierto, dibujado como el borrador (con «Vista completa» vuelve la página de siempre)
    const p = panelProto();
    // «Vista completa» y lo que el borrador no dibuja: la página de siempre con la barra nueva encima
    return p ? ['lienzo', p] : ['marco', 'panel'];
  }
  return ['html', ''];
}

function compactPermission() {
  const el = document.getElementById('decision');
  return Boolean(el && el.dataset.kind === 'permission' && el.dataset.compact === 'true' && el.querySelector('.decision-command'));
}

/** Preguntar va siempre dibujado (con su hoja debajo, michi-rapida.js); el traductor y leer pantalla, en HTML. */
function quickOnCanvas() {
  return (island.dataset.aiMode || 'ask') === 'ask';
}

const QUICK_IDEAS = ['Resumir', 'Explicar', 'Traducir', 'Mejorar texto', 'Crear pasos'];

function greetingVisible() {
  const el = document.getElementById('island-greeting');
  return Boolean(el && !el.hidden);
}

function aiSession() {
  return state.ai.sessions.find((s) => s.status === 'working' || s.status === 'waiting') || null;
}

// -----------------------------------------------------------------------------
//  Datos de la app → datos del dibujo
// -----------------------------------------------------------------------------
function clock(now) {
  if (now - clockAt < 1000 && clockText) return clockText;
  clockAt = now;
  const d = new Date();
  const h = state.settings.hour12 ? (d.getHours() % 12 || 12) : d.getHours();
  clockText = `${h}:${String(d.getMinutes()).padStart(2, '0')}`;
  return clockText;
}

function parseColor(str) {
  if (!str) return null;
  const probe = parseColor.ctx || (parseColor.ctx = document.createElement('canvas').getContext('2d'));
  probe.fillStyle = '#000';
  probe.fillStyle = str.trim();
  const v = probe.fillStyle;
  if (v.startsWith('#')) return [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16));
  const m = v.match(/[\d.]+/g);
  return m ? m.slice(0, 3).map(Number) : null;
}

function syncArt(d) {
  const src = getMediaArt();
  if (src !== artSrc) {
    artSrc = src;
    M.H.setArt(null);
    if (src) {
      const img = new Image();
      img.onload = () => { if (artSrc === src) M.H.setArt(img); };
      img.src = src;
    }
  }
  const accent = document.documentElement.style.getPropertyValue('--music-accent');
  if (accent !== accentSrc) {
    accentSrc = accent;
    const next = parseColor(accent);
    // el color pasa al de la canción nueva en medio segundo (michi-isla.js, mmColor)
    if (d.tint && next && !d.still) { d.tintWas = d.tint; d.tintAt = isl ? isl.t : null; }
    d.tint = next;
  }
}

function syncWords(t) {
  const v = state.voice || {};
  const text = String(v.partial || '').trim(); // el dictado en vivo (el texto final se ve en la tarjeta de HTML)
  if (text === words.text) return words.list;
  const next = text ? text.split(/\s+/) : [];
  const old = words.list;
  let same = 0;
  while (same < old.length && same < next.length && old[same].w === next[same]) same++;
  const list = old.slice(0, same);
  // las palabras nuevas llegan una detrás de otra (aunque el motor las mande juntas)
  for (let i = same; i < next.length; i++) list.push({ w: next[i], at: t + (i - same) * 0.11, i: words.n++, final: true });
  words.list = list;
  words.text = text;
  return list;
}

function feed(d, t, now, dt = 1 / 60) {
  d.still = isMotionReduced(); // sin movimiento: todo aparece ya en su sitio y nada flota
  if (proto.startsWith('panel')) {
    d.drag = null;
    // la pestaña de antes se sigue dibujando un instante al cambiar: conserva sus datos reales
    feedPanel(proto, d, t, dt, { ctx, isl, buds, prev: isl.t - isl.changedAt < 0.6 ? isl.prev : '' });
    if (d.still) d.ancK = d.anc; // el modo de ruido salta al elegido (su resorte está parado)
    if (proto === 'panelInicio' || proto === 'panelMusica') syncArt(d);
    return;
  }
  d.clock = clock(now);
  d.showClock = state.settings.islandClock !== false;
  d.streak = streakFeed(now);
  d.sky = state.sky;
  d.dots = privacy.m.want > 0 || privacy.c.want > 0 || privacy.m.k > 0.01 || privacy.c.k > 0.01; // los puntos van en el hueco del medio
  d.commit = state.commitCard;
  // desde cuándo se ve este estado: sus piezas entran una detrás de otra (las del anterior ya no)
  d.liveFor = proto;
  if (enters(proto)) d.liveT = d.still ? 9 : isl.t - isl.changedAt;
  // otro commit con la tarjeta del anterior aún a la vista: el número vuelve a subir, sin entrar otra vez desde cero
  if (commitSeen !== d.commit) { commitSeen = d.commit; commitAt = isl.t; }
  if (proto === 'commitNuevo' && !d.still && commitAt > isl.changedAt + 0.5) d.liveT = isl.t - commitAt + 0.6;
  feedActivity(proto, d, now);
  if (isAnswer(proto)) { // la luz de la IA se enciende al pensar y se apaga al terminar, sin saltos
    const lit = ['thinking', 'writing'].includes(d.bg?.phase) ? 1 : 0;
    d.bgGlow = d.still || d.bgGlow == null ? lit : d.bgGlow + (lit - d.bgGlow) * Math.min(1, dt * 5);
  }
  const { media, pomodoro } = state;
  if (proto === 'musica' || proto === 'musicaAbierta') {
    feedSong(d, media, now, dt);
  }
  if (proto === 'temporizador' || proto === 'focoVivo') {
    const left = pomodoro.status === 'running' && pomodoro.endsAt ? Math.max(0, pomodoro.endsAt - now) : pomodoro.remainingMs;
    d.timerLeft = Math.ceil((left || 0) / 1000);
    d.timerFrac = pomodoro.durationMs ? Math.max(0, Math.min(1, left / pomodoro.durationMs)) : 0;
    d.timerPaused = pomodoro.status === 'paused';
    d.timerBreak = pomodoro.phase === 'break';
    d.block = pomodoro.blockIndex || 1;
    d.blocks = pomodoro.blocksTotal || 1;
    if (proto === 'focoVivo') {
      // Pausar se vuelve ▶ con un fundido corto
      const want = d.timerPaused ? 1 : 0;
      d.swapK = d.swapK == null ? want : d.swapK + (want - d.swapK) * Math.min(1, dt * 14);
    } else d.swapK = null;
  }
  if (proto === 'claude' || proto === 'hecho' || proto === 'permiso') {
    const s = aiSession() || state.ai.sessions.find((x) => x.id === state.aiDoneId) || state.ai.sessions[0];
    const src = proto === 'permiso' ? state.ai.pending[0]?.source : s?.source;
    d.agent = src === 'agy' ? 'Antigravity' : src === 'codex' ? 'ChatGPT' : src === 'gemini' ? 'Gemini' : 'Claude';
    if (proto === 'permiso') {
      const dec = document.getElementById('decision');
      const cmd = dec?.querySelector('.decision-command');
      const shell = cmd?.dataset.shell === 'true';
      const title = dec?.querySelector('.decision-title')?.textContent || '';
      d.perm = {
        cmd: (cmd?.textContent || '').trim(),
        shell,
        // el botón «Siempre» no tiene sitio para decir a qué se refiere: lo dice esta línea
        sub: shell ? state.ai.pending[0]?.canAlways ? `quiere ejecutar · siempre: ${state.ai.pending[0].alwaysLabel}` : 'quiere ejecutar un comando' : title.replace(/^\S+\s+/, '') || 'quiere tu permiso',
        terminal: Boolean(dec?.querySelector('.decision-terminal')),
        always: Boolean(dec?.querySelector('.decision-btn.is-always')),
      };
      d.pressK = d.pressAt != null ? Math.max(0, Math.min(1, (t - d.pressAt) / 0.22)) : 0;
    }
    d.claudeWaiting = s?.status === 'waiting';
    if (s?.startedAt) d.claudeElapsed = ((s.endedAt || now) - s.startedAt) / 1000;
    if (proto === 'hecho' && d.checkAt == null) d.checkAt = isMotionReduced() ? t - 10 : t;
    d.checkK = d.checkAt != null ? Math.max(0, Math.min(1, (t - d.checkAt - 0.12) / 0.35)) : 1;
  } else d.checkAt = null;
  if (proto === 'iaRapida') feedQuick(d, t);
  if (proto === 'audifonos' || proto === 'modoRuido') {
    // el aviso pone el estado arriba («Conectados») y el nombre debajo; el dibujo los quiere al revés
    d.budsName = document.getElementById('alert-body')?.textContent || 'Tus audífonos';
    d.budsText = document.getElementById('alert-title')?.textContent || 'Conectados';
    const ANC = { off: 0, cancellation: 1, transparency: 2, adaptive: 3 };
    d.anc = ANC[document.getElementById('alert')?.dataset.mode] ?? 1;
    const bat = buds?.battery;
    const lv = (k) => (Number.isFinite(bat?.[k]?.level) ? bat[k].level : null);
    d.budsL = lv('left');
    d.budsR = lv('right');
    d.budsCase = lv('case') ?? 0;
    d.budsCaseCharging = bat?.case?.charging === true;
    d.budsCaseKnown = lv('case') != null;
    // unos audífonos cualquiera no traen este estuche (los AirPods Max tampoco)
    d.budsHasCase = document.getElementById('alert')?.dataset.kind === 'airpods';
  }
  if (isScene(proto)) {
    const old = proto === 'avisoJuego' ? feedGame(isl, ctx, now) : feedScene(proto, d);
    if (old && isl.state === proto && isl.t - isl.changedAt > 0.1 && !d.still) isl.again(old); // otro aviso de la misma clase: entra como nuevo
  }
  if (proto.startsWith('pc')) feedPc(d, t, dt);
  if (proto === 'nivel') {
    const vol = document.getElementById('volume');
    d.levelKind = vol?.dataset.device === 'brightness' ? 'brillo' : 'volumen';
    const v = parseFloat(vol?.style.getPropertyValue('--volume'));
    d.level = Number.isFinite(v) ? v : (state.volume.muted ? 0 : state.volume.level);
  }
  if (proto === 'aviso') {
    const label = document.getElementById('key-label')?.textContent || '';
    d.cue = label.startsWith('Pegando') ? 'app-paste' : (island.dataset.cue || 'copy');
  }
  if (proto === 'soltar') feedDrop(d, t);
  else d.drag = null;
  if (proto === 'llamada' || proto === 'llamadaActiva') {
    d.call = { name: state.call.caller || 'Llamada', app: state.call.app || 'Llamada' };
    d.real = true;
    // el tiempo empieza en 0:00 cuando la llamada empieza de verdad (lo marca el helper de Windows)
    if (state.call.startedAt) d.callAt = t - (now - state.call.startedAt) / 1000;
    else if (proto === 'llamadaActiva' && d.callAt == null) d.callAt = t;
  } else d.callAt = null;
  if (proto === 'saludo') {
    d.period = { morning: 'manana', afternoon: 'tarde' }[island.dataset.greetingPeriod] || 'noche'; // la misma parte del día que dice el título
    d.greetTitle = document.getElementById('island-greeting-title')?.textContent || '';
    d.greetSub = document.getElementById('island-greeting-sub')?.textContent || '';
  }
  if (proto === 'dictado' || proto === 'heyEscucha') {
    const raw = state.voice?.level || 0;
    const target = Math.min(1, (Math.max(0, raw - 0.014) / 0.66) ** 0.68);
    voiceLevel += (target - voiceLevel) * 0.35;
    d.voiceLevel = voiceLevel;
    const vs = document.getElementById('voice-banner')?.dataset.state;
    d.voicePhase = vs === 'transcribing' ? 'processing' : 'recording';
    d.voiceSecs = (now - voiceStart) / 1000;
    d.words = syncWords(t);
    d.voiceCmd = state.voice?.mode === 'command'; // Hey Michi: «Michi te escucha…» / «Entendiendo la orden…»
    // sin movimiento se pinta un solo cuadro: las letras ya puestas (antes la tarjeta salía sin texto)
    if (d.still) { d.dictAt = t - 10; d.words = d.words.map((word) => ({ ...word, at: t - 10 })); }
  }
  if (proto === 'heyRespuesta') {
    if (state.voice?.card) d.hey = state.voice.card; // al cerrarse se queda la última: se apaga con sus letras
  }
}

const quickK = { pc: null, pcV: 0, glow: 0, glowV: 0 };
// La canción que se ve en la isla y en la tarjeta. Al cambiar de canción se sostienen el título y la carátula
// de antes hasta que llega la nueva (como mucho 0,7 s) y entonces la carátula da la vuelta; al empezar a sonar
// o al cambiar, la luz brilla una vez («Calma»).
function feedSong(d, media, now, dt) {
  const t = isl.t, key = trackKey(media), playing = media.status === 'playing';
  const prevArt = M.H.getArt();
  // la música vuelve a verse después de un rato (o por primera vez): empieza sin dar la vuelta, con su brillo
  if (song.key === undefined || t - song.seen > 1.5 || t < song.seen) { song.key = key; song.title = media.title; song.artist = media.artist; song.pending = null; song.paused = null; d.artHold = null; if (!d.still) d.startAt = t; }
  else if (key !== song.key && !song.pending) {
    if (d.still || !song.key) { song.key = key; song.title = media.title; song.artist = media.artist; if (!d.still) d.startAt = t; }
    else song.pending = { at: t, was: { title: song.title, artist: song.artist, songKey: song.key }, art: prevArt, src: getMediaArt() };
  }
  syncArt(d);
  if (song.pending) {
    const p = song.pending, art = M.H.getArt(), src = getMediaArt();
    // la carátula nueva ya cargó, la canción no tiene, o ya esperó bastante
    if ((art && art !== p.art) || !src || t - p.at > 0.7) {
      d.was = p.was; d.artWas = p.art; d.songAt = t; d.hopAt = t; d.artHold = null;
      song.key = trackKey(media); song.title = media.title; song.artist = media.artist; song.pending = null;
    } else d.artHold = p.art;
  } else { song.title = media.title; song.artist = media.artist; }
  d.songKey = song.key;
  d.title = song.title;
  d.artist = song.artist;
  // en pausa se apaga despacio; al volver a sonar, la luz brilla otra vez
  if (song.paused !== null && song.paused === playing && !d.still) { d.pauseAt = t; d.hopAt = t; if (playing) d.startAt = t; }
  song.paused = !playing;
  d.paused = !playing;
  d.songLen = media.duration || 1;
  d.live = !(media.duration > 0); // sin duración (radio, directo): «En vivo»
  // la barra se arrastra solo si la app deja mover la canción y no es un directo
  d.canSeek = Boolean(media.canSeek) && media.duration > 0;
  if (!d.canSeek && scrub.on) scrub.on = false;
  d.songPos = scrub.on ? scrub.frac * d.songLen : getMediaPosition(now);
  d.scrub = scrub.on;
  const want = proto !== 'musicaAbierta' ? 0 : scrub.on ? 1 : scrub.over && d.canSeek ? 0.5 : 0;
  song.seen = t;
  d.scrubK = d.still ? want : (d.scrubK || 0) + (want - (d.scrubK || 0)) * Math.min(1, dt * 14);
}

function feedQuick(d, t) {
  M.SHAPES.iaRapida.h = quickSheet(isl.state === 'iaRapida' ? isl.h.x : QUICK_BASE);
  const input = document.getElementById('ai-quick-input');
  const pc = document.getElementById('quick-computer');
  const busy = (island.dataset.quickPhase || 'idle') === 'working' || island.dataset.quickPhase === 'writing';
  const dt = 1 / 60;
  const pcOn = pc ? pc.checked : true;
  if (quickK.pc == null) quickK.pc = pcOn ? 1 : 0;
  quickK.pcV += ((((pcOn ? 1 : 0) - quickK.pc) * 320) - quickK.pcV * 2 * 0.7 * Math.sqrt(320)) * dt; quickK.pc += quickK.pcV * dt;
  quickK.glowV += ((((busy ? 1 : 0) - quickK.glow) * 60) - quickK.glowV * 2 * 0.9 * Math.sqrt(60)) * dt; quickK.glow += quickK.glowV * dt;
  // «Pantalla» elegida: la ficha se llena de blanco con un pequeño rebote
  const shotOn = !document.getElementById('ai-screen-preview-wrap')?.hidden;
  quickK.shot = quickK.shot ?? (shotOn ? 1 : 0); quickK.shotV = quickK.shotV || 0;
  quickK.shotV += ((((shotOn ? 1 : 0) - quickK.shot) * 260) - quickK.shotV * 2 * 0.62 * Math.sqrt(260)) * dt; quickK.shot += quickK.shotV * dt;
  d.q = {
    ...quickRow(QUICK_IDEAS, d.q?.rowMax),
    rowMax: d.q?.rowMax || 0,
    usePc: pcOn,
    usePcK: quickK.pc,
    busy,
    glowK: Math.max(0, quickK.glow),
    typed: input?.value || '',
    // con el menú de modelos abierto no se dibuja el cursor de escribir: se está eligiendo, no escribiendo
    focused: document.activeElement === input && !document.querySelector('[data-provider-menu="open"]'),
    shot: shotOn,
    shotK: Math.max(0, Math.min(1.15, quickK.shot)),
    field: input ? (ctx, at, o) => drawLineField(ctx, input, at, { ...o, size: 13.5, font: M.H.FONT, focused: d.q.focused, still: d.still }) : null,
    rects: d.q?.rects || [],
  };
}

/** Los botones que dibuja la isla fuera del panel, para que se aclaren al pasar el puntero. */
function drawnHits() {
  const d = isl.data, S = M.SHAPES[proto];
  if (!S) return [];
  const out = [];
  if (proto === 'iaRapida') for (const r of d.q?.rects || []) out.push({ ...r, key: `q:${r.key}`, hl: r.key === 'pc' || r.key === 'enviar' ? 'circle' : 'pill' });
  if (proto === 'permiso') for (const r of d.permRects || []) out.push({ ...r, key: `perm:${r.key}`, hl: 'pill' });
  (HITS[proto]?.(S.w, S.h) || []).forEach((c, i) => { if (c.r < 40) out.push({ x: c.x - c.r, y: c.y - c.r, w: c.r * 2, h: c.r * 2, key: `c:${i}`, hl: 'circle' }); });
  // en la isla cerrada no cabe el halo: solo se aclara (tight)
  M.H.actButtons(proto, S.w, S.h, d).forEach((r, i) => out.push({ x: r.x, y: r.y, w: r.w, h: r.h, key: `c:${i}`, hl: r.w > r.h ? 'pill' : 'circle', tight: S.h < 40 }));
  out.panel = false;
  return out;
}

function quickHit(key) {
  const $ = (id) => document.getElementById(id);
  if (key === 'pantalla') return $('ai-input-attach-btn')?.click();
  if (key === 'ocr') return $('ai-ocr-trigger-btn')?.click();
  if (key === 'pc') return $('quick-computer')?.click();
  if (key === 'enviar') return $('ai-quick-submit')?.click();
  if (quickRowHit(key)) return;
  if (key === 'idea:Traducir') return $('ai-translate-toggle')?.click();
  if (key.startsWith('idea:')) {
    const label = key.slice(5);
    const btn = [...document.querySelectorAll('#quick-prompts [data-quick-prompt]')].find((b) => b.textContent.trim() === label);
    btn?.click();
    $('ai-quick-input')?.focus();
  }
}

const PERM_BUTTON = { deny: '.decision-btn.is-deny', allow: '.decision-btn.is-allow', always: '.decision-btn.is-always', terminal: '.decision-terminal' };

function feedDrop(d, t) {
  const el = document.getElementById('drop');
  const st = el?.dataset.state || 'over';
  const pt = getDragPoint();
  const rect = island.getBoundingClientRect();
  const fresh = pt.over && performance.now() - pt.at < 400;
  if (fresh) {
    const dx = Math.max(rect.left - pt.x, 0, pt.x - rect.right);
    const dy = Math.max(rect.top - pt.y, 0, pt.y - rect.bottom);
    const near = Math.max(0, Math.min(1, 1 - Math.hypot(dx, dy) / 220));
    drop.near += (near - drop.near) * 0.25;
    drop.from = { x: pt.x, y: pt.y };
  } else if (st === 'over') drop.near += (1 - drop.near) * 0.15;
  // cae dentro («landing») y, cuando la bandeja contesta, se cuenta cómo fue («done» o «full»)
  const landed = st !== 'over';
  const told = st === 'done' || st === 'full';
  if (!landed) drop.droppedAt = drop.toldAt = null;
  else if (drop.droppedAt == null) drop.droppedAt = d.still ? -Infinity : t;
  if (told && drop.toldAt == null) drop.toldAt = d.still ? -Infinity : t;
  drop.k += ((fresh && !landed ? 1 : 0) - drop.k) * 0.3;
  const { items, max } = getTray();
  d.dropNear = d.still ? 1 : drop.near;
  d.droppedAt = drop.droppedAt;
  d.dropFull = landed ? st === 'full' : items.length >= max;
  d.dropFrom = drop.from;
  d.drop = {
    toldAt: drop.toldAt,
    title: landed ? document.getElementById('drop-title')?.textContent || '' : '',
    sub: landed ? document.getElementById('drop-sub')?.textContent || '' : '',
    ext: el?.dataset.ext || '',
  };
  d.trayCount = items.length;
  d.drag = fresh || drop.k > 0.02 ? { x: pt.x, y: pt.y, k: drop.k, gone: landed } : null;
}

// -----------------------------------------------------------------------------
//  Cambiar de estado
// -----------------------------------------------------------------------------
function fitShape() {
  if (isl.state !== proto) return;
  const S = M.SHAPES[proto], w = M.H.fitWidth?.(ctx, proto, isl.data);
  const grew = (isScene(proto) || proto === 'heyRespuesta') && Math.abs(isl.h.target - S.h) > 0.5; // un renglón más o menos
  if (!S || !w || (Math.abs(w - S.w) < 1 && !grew)) return;
  S.w = w;
  isl.w.target = w;
  if (grew) { isl.h.target = S.h; isl.r.target = S.r; }
  if (isMotionReduced()) isl.snap(S.w, S.h, S.r);
  setDomSize(S);
}

const GROWS = new Set(['panelIA', 'panelFocus', 'iaRapida', 'respuesta', 'climaAbierto']);
const SEARCH_H = 470; // con el buscador (Ctrl+K) abierto, como mucho
/** Lo que debe medir la isla dibujada ahora mismo. */
function heightNow() {
  const h = M.SHAPES[proto].h;
  const search = proto.startsWith('panel') && document.getElementById('action-palette');
  if (!search?.open) return h;
  return Math.max(220, Math.min(SEARCH_H, Number(search.dataset.alto) || SEARCH_H)); // justo lo que ocupan sus resultados
}

function setDomSize(s) {
  const st = island.style;
  st.setProperty('width', `${s.w}px`, 'important');
  st.setProperty('height', `${s.h}px`, 'important');
  st.setProperty('min-width', '0', 'important');
  st.setProperty('max-width', 'none', 'important');
  st.setProperty('border-radius', `${s.r}px`, 'important');
  // para las ventanas que se abren sobre el panel (michi-luces.css): caben en lo que está dibujado
  st.setProperty('--michi-lienzo-w', `${s.w}px`);
  st.setProperty('--michi-lienzo-h', `${s.h}px`);
  st.setProperty('--michi-lienzo-r', `${s.r}px`);
}

function clearDomSize() {
  for (const p of ['width', 'height', 'min-width', 'max-width', 'border-radius', '--michi-lienzo-w', '--michi-lienzo-h', '--michi-lienzo-r']) island.style.removeProperty(p);
}

/** ¿Este gesto es de una ventana abierta sobre el panel (el buscador, Control rápido…)? */
const onDialog = (event) => event.target instanceof Element && Boolean(event.target.closest('dialog[open]'));

/** ¿Es un clic del puntero? Un .click() nuestro sobre un botón de verdad, o Intro con el teclado, no traen posición. */
const byPointer = (event) => event.isTrusted && event.detail > 0;

function radiusOf(rect) {
  const r = parseFloat(getComputedStyle(island).borderTopLeftRadius);
  return Number.isFinite(r) ? Math.min(r, rect.height / 2, rect.width / 2) : rect.height / 2;
}

// -----------------------------------------------------------------------------
//  Barra inteligente: con un juego o algo en pantalla completa la isla se achica
// -----------------------------------------------------------------------------
const SMART_SCALE = 0.78;
const SMART_IDLE_MS = 30000; // sin tocar la isla 30 s: también se achica
const smart = { fullscreen: false, on: false, idle: false, idleT: 0, lastPoke: 0 };

/** Algo pasó en la isla (el puntero, un aviso, la música): vuelve a su tamaño y cuenta de nuevo. */
function smartActive() {
  const now = performance.now();
  if (!smart.idle && now - smart.lastPoke < 1000) return;
  smart.lastPoke = now;
  clearTimeout(smart.idleT);
  smart.idleT = setTimeout(() => { smart.idle = true; syncSmart(); }, SMART_IDLE_MS);
  if (smart.idle) { smart.idle = false; syncSmart(); }
}

function syncSmart() {
  const stage = document.getElementById('stage');
  if (!stage || !island) return;
  const want = state.settings?.smartIsland === true && !state.isExpanded && !state.aiQuickOpen
    && !['voice', 'decision', 'call', 'timer', 'game-prompt', 'pc'].includes(state.shape)
    && (smart.fullscreen || state.gaming?.phase === 'active' || smart.idle);
  // con un juego o pantalla completa un poco más chiquita que tras un rato sin usarla
  const scale = smart.fullscreen || state.gaming?.phase === 'active' ? SMART_SCALE : 0.84;
  document.documentElement.style.setProperty('--michi-small', String(scale));
  if (want === smart.on) return;
  smart.on = want;
  if (want) {
    // se achica hacia el centro de arriba de la isla, esté donde esté
    const sr = stage.getBoundingClientRect();
    const ir = island.getBoundingClientRect();
    smart.ox = ir.left + ir.width / 2;
    stage.style.transformOrigin = `${smart.ox - sr.left}px ${-sr.top}px`;
    document.documentElement.dataset.michiSmall = 'on';
  } else {
    delete document.documentElement.dataset.michiSmall;
  }
  wake();
}

/** Cuánto está achicada la isla ahora mismo (sigue la transición del CSS). */
function domScale() {
  if (!island || !smart.on && !document.documentElement.dataset.michiSmall && !smart.easing) return 1;
  const w = island.offsetWidth;
  const s = w > 0 ? island.getBoundingClientRect().width / w : 1;
  return s > 0.3 && s < 1.2 ? s : 1;
}

// Al pasar del dibujo a la tarjeta de HTML, el último cuadro del dibujo se desvanece encima
// mientras la tarjeta entra: no queda ningún cuadro vacío entre las dos.
const GHOST_HOLD = 170; // la tarjeta de HTML tarda un poco en pintar su fondo
const GHOST_MS = 210;
const GHOST_IN_MS = 90; // dentro de la tarjeta nueva el cuadro viejo se va mucho antes
let ghost = null;
const GROW_S = 0.9;
let follower = null; // la ventana que crece con la isla (followIsland; con data-soon, lo suyo entra casi al momento)
let seenBox = null; // lo que medía la isla de HTML la última vez que se vio
const QUICK_GLOW_BOOST = 1.15; // la luz de la IA rápida, un 15 % más que la del panel
let closeTrim = 0;
let lastUse = performance.now(), resting = false; // modo reposo de la RAM (ver checkRest)
function takeGhost() {
  if (ghost) { ghost.c.width = 0; ghost.c.height = 0; } // la anterior se suelta ya (no espera al recolector)
  ghost = null;
  if (!prevBox || isMotionReduced()) return;
  const x = Math.max(0, Math.floor((prevBox.x - area.x) * dpr)), y = Math.max(0, Math.floor((prevBox.y - area.y) * dpr));
  const w = Math.min(canvas.width - x, Math.ceil(prevBox.w * dpr)), h = Math.min(canvas.height - y, Math.ceil(prevBox.h * dpr));
  if (w < 4 || h < 4) return;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  c.getContext('2d').drawImage(canvas, x, y, w, h, 0, 0, w, h);
  ghost = { c, x: x / dpr + area.x, y: y / dpr + area.y, w: w / dpr, h: h / dpr, at: performance.now() };
}

function drawGhost() {
  if (!ghost) return false;
  const age = performance.now() - ghost.at;
  const p = Math.max(0, age - GHOST_HOLD) / GHOST_MS;
  if (p >= 1) { ghost.c.width = 0; ghost = null; return false; }
  // Por fuera de la tarjeta nueva el último cuadro se desvanece despacio (no queda un hueco);
  // por dentro se va en un instante, para que no se vea encima de lo nuevo (antes los botones
  // de «pensando» se transparentaban sobre la respuesta).
  const r = island.getBoundingClientRect();
  const pin = Math.min(1, age / GHOST_IN_MS);
  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, canvas.width, canvas.height); ctx.roundRect(r.left, r.top, r.width, r.height, radiusOf(r)); ctx.clip('evenodd');
  ctx.globalAlpha = (1 - p) * (1 - p);
  ctx.drawImage(ghost.c, ghost.x, ghost.y, ghost.w, ghost.h);
  ctx.restore();
  if (pin < 1) {
    ctx.save();
    ctx.beginPath(); ctx.roundRect(r.left, r.top, r.width, r.height, radiusOf(r)); ctx.clip();
    ctx.globalAlpha = (1 - pin) * (1 - pin);
    ctx.drawImage(ghost.c, ghost.x, ghost.y, ghost.w, ghost.h);
    ctx.restore();
  }
  return true;
}

function apply() {
  const [nextMode, nextProto] = pick();
  if (nextMode !== mode || nextProto !== proto) smartActive();
  syncSmart();
  if (nextMode === mode && nextProto === proto) return;
  markUse();
  // al cerrar el panel o la IA rápida, Chrome suelta lo que guardó para pintarlos (cientos de MB):
  // se hace un momento después, cuando la isla ya se cerró, y solo si sigue cerrada
  if ((proto.startsWith('panel') || proto === 'iaRapida' || mode === 'marco') && !nextProto.startsWith('panel') && nextProto !== 'iaRapida') {
    clearTimeout(closeTrim);
    closeTrim = setTimeout(() => { if (quietIsland()) { finishHiddenAnimations(); M.H.dropCaches?.(); window.notch?.trimMemory?.(); } }, 1600);
  }
  const wasLienzo = mode === 'lienzo';
  if (nextMode === 'lienzo') {
    if (!wasLienzo) {
      // la isla de HTML tenía otro tamaño: el dibujo arranca desde ahí y se estira con su muelle
      // (lo último que se vio: al abrir el panel, el HTML ya mide de golpe lo del panel grande y la isla daba un salto)
      const rect = seenBox || island.getBoundingClientRect();
      if (rect.width > 4) isl.snap(rect.width, rect.height, seenBox?.r ?? radiusOf(rect));
      seenBox = null;
      isl.state = 'controlPC';
    }
    if ((nextProto === 'dictado' || nextProto === 'heyEscucha') && proto !== nextProto && proto !== 'dictado' && proto !== 'heyEscucha') { voiceStart = Date.now(); words.list = []; words.text = ''; }
    if (nextProto === 'soltar' && proto !== 'soltar') { drop.near = 0; drop.droppedAt = drop.toldAt = null; drop.k = 0; }
    isl.set(nextProto);
    // de la Bandeja al Portapapeles se vuelve hacia atrás (los dos están en la misma pestaña)
    if (proto === 'panelBandeja' && nextProto === 'panelPortapapeles') isl.tabDir = -1;
    if (!wasLienzo) isl.prev = null;
    if (isMotionReduced()) {
      // Sin animaciones se pinta un solo cuadro: tiene que ser el último, con todo ya en su sitio.
      // (Antes era el primero del cambio, y la isla se quedaba a medias con lo que había antes.)
      isl.snap(M.SHAPES[nextProto].w, M.SHAPES[nextProto].h, M.SHAPES[nextProto].r);
      isl.tab.x = isl.tab.target; // la pestaña marcada, también
      isl.prev = null;
      isl.changedAt = isl.data.stateAt = isl.t - 10;
    }
    setDomSize(M.SHAPES[nextProto]);
    island.dataset.michiCanvas = 'on';
    island.dataset.michiDraw = nextProto;
  } else {
    if (wasLienzo) { takeGhost(); clearDomSize(); }
    delete island.dataset.michiCanvas;
    if (nextMode === 'mixto' || nextMode === 'marco') island.dataset.michiDraw = nextProto;
    else delete island.dataset.michiDraw;
    if ((nextMode === 'mixto' || nextMode === 'marco') && (nextProto !== proto || nextMode !== mode)) {
      glow.r = 0; // se vuelve a medir
      glow.since = performance.now();
      if (nextProto === 'dictado' && proto === 'dictado') glow.k = Math.max(glow.k, 0.5);
    }
  }
  if ((!nextProto.startsWith('panel') && nextProto !== 'iaRapida') || nextMode !== 'lienzo') hideOverlays();
  if (proto === 'iaRapida' && (nextProto !== 'iaRapida' || nextMode !== 'lienzo')) { hideSheet(); closeQuickRow(); M.SHAPES.iaRapida.h = QUICK_BASE; }
  if (nextMode === 'marco') document.documentElement.dataset.michiMarco = 'on';
  else delete document.documentElement.dataset.michiMarco;
  if (state.shape !== 'expanded') resetPanel();
  mode = nextMode;
  proto = nextProto;
  wake();
}

// -----------------------------------------------------------------------------
//  El bucle
// -----------------------------------------------------------------------------
function wake() {
  livelyAt = performance.now();
  if (raf || suspended || !canvas) return;
  clearTimeout(rest);
  rest = pace = due = lastRaf = 0;
  lastT = 0;
  raf = requestAnimationFrame(frame);
}

function resize() {
  dpr = Math.min(2, window.devicePixelRatio || 1);
  setArea(null);
  wake();
}

/** El lienzo cubre toda la ventana (null) o solo un recuadro (la isla en calma): menos píxeles que mover. */
function setArea(box) {
  const x = box ? box.x : 0, y = box ? box.y : 0;
  const cw = box ? box.w : window.innerWidth, ch = box ? box.h : window.innerHeight;
  const w = Math.round(cw * dpr), h = Math.round(ch * dpr);
  if (canvas.width === w && canvas.height === h && area.x === x && area.y === y) return;
  canvas.width = w;
  canvas.height = h;
  Object.assign(area, { x, y, w: cw, h: ch, calm: Boolean(box) });
  const st = canvas.style;
  st.left = `${x}px`;
  st.top = `${y}px`;
  st.width = box ? `${cw}px` : '';
  st.height = box ? `${ch}px` : '';
  prevBox = null; // cambiar el tamaño ya lo deja en blanco
}

/** Coordenadas de la ventana → píxeles del lienzo (k: la isla achicada hacia ox). */
function baseTransform(k = 1, ox = 0) {
  ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * (ox * (1 - k) - area.x), -dpr * area.y);
}

/** Pide el siguiente cuadro: enseguida, o tras una espera si hace rato que nada cambia. */
function nextFrame(fps, ms) {
  clearTimeout(rest);
  rest = 0;
  due = fps ? nextDue(pace === fps ? due : 0, ms, fps) : 0;
  pace = fps;
  askFrame();
}

function askFrame() {
  const wait = pace ? waitFor(due, performance.now(), refreshMs) : 0;
  if (!wait) { raf = requestAnimationFrame(frame); return; }
  // Tras una espera el navegador entrega el cuadro con la hora del refresco anterior: comparar esa hora
  // decía «aún no toca» y se pedía otro (uno de cada tres cuadros en reposo se tiraba). Ya se esperó: toca.
  rest = setTimeout(() => { rest = lastRaf = 0; waited = true; if (!raf && !suspended) raf = requestAnimationFrame(frame); }, wait);
}

function union(a, b) {
  if (!a) return b;
  if (!b) return a;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

function glowTarget() {
  if (proto === 'iaRapida') {
    const ph = island.dataset.quickPhase || 'idle';
    // el traductor también brilla mientras traduce
    const translating = island.dataset.aiMode === 'translate' && document.getElementById('ai-translate-pane')?.dataset.translating === 'true';
    // como la IA rápida compacta: un destello suave al abrir y la luz completa solo mientras trabaja
    return ph === 'working' || ph === 'writing' || translating ? 1 : performance.now() - (glow.since || 0) < 600 ? 0.28 : 0;
  }
  // dictado listo: una vuelta de luz al terminar y luego queda suave en el borde
  if (proto === 'dictado') return mode === 'mixto' && performance.now() - (glow.since || 0) < 1200 ? 0.8 : 0.3;
  // Leer pantalla (como el borrador): la luz pasa al llegar y la isla queda quieta (no gasta);
  // vuelve mientras Michi piensa una respuesta, traduce o mira la imagen
  if (proto === 'lectura') {
    const pane = document.getElementById('ai-ocr-pane');
    if (pane?.hasAttribute('data-busy')) return 1;
    const since = pane?._ocrShownAt || 0;
    return since && performance.now() - since < 1100 ? 1 : 0;
  }
  if (proto === 'panel') {
    const panel = document.querySelector('.panel');
    const busy = state.chat?.busy || document.getElementById('ai')?.dataset.chatBusy === 'true';
    return panel?.dataset.tab === 'ai' && busy ? 1 : 0;
  }
  return 0;
}

// Un fallo al dibujar no puede dejar la isla congelada a medio camino (negra, con la sombra y la luz en el
// tamaño anterior): se anota una vez, el lienzo se limpia y la animación sigue hasta su sitio.
const FAILS_AT_FULL = 90;
let drawFails = 0;
let lastFail = '';
function frame(ms) {
  if (drawFails) { ctx.reset(); prevBox = null; } // suelta los recortes que el fallo dejó puestos
  try {
    drawFrame(ms);
    drawFails = 0;
  } catch (error) {
    drawFails += 1;
    const what = `${proto}: ${error?.message || error}`;
    if (what !== lastFail) { lastFail = what; console.error(`[isla] no se pudo dibujar ${what}`, error?.stack || ''); }
    if (!raf && !rest && !suspended) nextFrame(drawFails > FAILS_AT_FULL ? 12 : 0, ms);
  }
}

function drawFrame(ms) {
  raf = 0;
  if (lastRaf) refreshMs = learnRefresh(refreshMs, ms - lastRaf);
  lastRaf = ms;
  // aún no toca (lienzo-ritmo.js): se deja pasar este refresco. Si algo acaba de cambiar, se pinta ya
  const onTime = waited || isDue(ms, due, refreshMs);
  waited = false;
  if (pace && lastT && !onTime && performance.now() - livelyAt > FULL_AFTER_MS) { askFrame(); return; }
  const now = Date.now();
  // en calma los cuadros van más separados: el tiempo del dibujo sigue siendo el real
  const dt = ticked ? 0 : lastT ? Math.min(area.calm ? 0.2 : 0.05, (ms - lastT) / 1000) : 1 / 60;
  ticked = false;
  if (showFps && lastT) trackFps(ms - lastT, ms);
  lastT = ms;
  const reduced = isMotionReduced();
  const t = isl.t;
  let box = null;
  let moving = false;

  // Barra inteligente: la isla de HTML está achicada con CSS; el dibujo se achica igual
  const ks = mode === 'lienzo' ? domScale() : 1;
  smart.easing = Math.abs(ks - (smart.on ? Number(document.documentElement.style.getPropertyValue('--michi-small')) || SMART_SCALE : 1)) > 0.003;
  const ox = smart.ox || 0;
  if (mode === 'lienzo') {
    const rect = island.getBoundingClientRect();
    const middle = ox + (rect.left + rect.width / 2 - ox) / ks;
    isl.cx = middle + shake(proto, t - isl.changedAt, isl.data);
    isl.top = rect.top / ks;
    feed(isl.data, t, now, dt);
    // el panel de IA y la IA rápida crecen con la respuesta y el de Focus con los temporizadores: la isla de verdad y el dibujo siguen su alto
    // Con el buscador abierto, cualquier panel crece para enseñar más resultados.
    const tall = heightNow();
    if ((GROWS.has(proto) || proto.startsWith('panel')) && isl.state === proto && Math.abs(isl.h.target - tall) > 0.5) {
      isl.h.target = tall;
      const shape = { ...M.SHAPES[proto], h: tall };
      if (reduced) isl.snap(shape.w, shape.h, shape.r);
      setDomSize(shape);
    }
    // el buscador crece al mismo paso. Va en su ventana y solo abierto: puesto en la isla, cada cuadro recalcularía todo el panel
    const search = proto.startsWith('panel') && document.getElementById('action-palette');
    if (search?.open) search.style.setProperty('--michi-lienzo-ahora', `${isl.h.x.toFixed(1)}px`);
    // los avisos chicos toman el ancho justo de lo que muestran (Focus con la hora, Claude, teclas, batería…)
    fitShape();
    if (proto.startsWith('panel')) hoverFrame(proto, ctx, isl, isl.data, dt);
    else hoverHits(drawnHits(), isl.data, dt);
    // en pasos cortos: los muelles son estables aunque el cuadro llegue tarde
    if (!reduced) for (let left = dt; left > 1e-4; left -= 1 / 20) isl.step(Math.min(left, 1 / 20));
    else {
      isl.t += dt;
      // las animaciones se apagaron a mitad de un cambio de tamaño: llega de una vez a su sitio, que los muelles ya no andan
      if (!isl.settled()) { isl.snap(isl.w.target, isl.h.target, isl.r.target); }
      isl.press.x = isl.press.target; isl.press.v = 0; // tras un clic no se queda encogida
    }
    const W = isl.w.x;
    const H = isl.h.x;
    box = { x: middle - W / 2 - 70, y: isl.top - 40, w: W + 140, h: H + 110 };
    if (isl.data.drag) box = union(box, { x: isl.data.drag.x - 60, y: isl.top, w: 120, h: isl.data.drag.y - isl.top + 60 });
    moving = true;
  } else {
    isl.t += dt;
    if ((mode === 'mixto' || mode === 'marco') && proto !== 'dictado') feed(isl.data, t, now, dt);
    // luces de IA: un muelle suave para que no aparezcan ni desaparezcan de golpe
    glow.target = mode === 'mixto' || mode === 'marco' ? glowTarget() : 0;
    if (reduced) glow.k = glow.target;
    else {
      glow.v += ((glow.target - glow.k) * 60 - glow.v * 2 * 0.9 * Math.sqrt(60)) * dt;
      glow.k += glow.v * dt;
    }
    const needKitten = mode === 'mixto' && (proto === 'permiso' || proto === 'lectura' || proto === 'iaRapida'); // Michi y la captura se dibujan aunque la luz esté apagada
    if (glow.k > 0.004 || glow.target > 0 || needKitten || mode === 'marco') {
      const rect = island.getBoundingClientRect();
      // el radio se mide en cada cuadro: la tarjeta de HTML cambia de tamaño con su transición
      glow.r = radiusOf(rect);
      box = { x: rect.left - 100, y: rect.top - 100, w: rect.width + 200, h: Math.max(rect.height, 420) + 200 };
      if (mode === 'marco') {
        isl.cx = rect.left + rect.width / 2;
        isl.top = rect.top;
        M.SHAPES.marco = { w: rect.width, h: 600, r: 46 };
        hoverFrame('marco', ctx, isl, isl.data, dt);
      }
      moving = glow.k > 0.004 || glow.target > 0 || needKitten || (mode === 'marco' && (hoverBusy() || menuOpen()));
    }
  }

  if (ghost) { box = union(box, { x: ghost.x, y: ghost.y, w: ghost.w, h: ghost.h }); moving = true; }
  {
    // cada punto con su propio muelle: aparece con un pequeño rebote y se va suave, como en el teléfono
    let busy = false;
    // solo en la isla cerrada (como en la maqueta); en cualquier otro estado se desvanecen
    const closed = proto === 'reposo' || proto === 'pensando';
    privacy.m.want = closed && privacy.mic ? 1 : 0;
    privacy.c.want = closed && privacy.cam ? 1 : 0;
    for (const d of [privacy.m, privacy.c]) {
      if (reduced) { d.k = d.want; d.v = 0; continue; }
      d.v += ((d.want - d.k) * 260 - d.v * 2 * 0.58 * Math.sqrt(260)) * dt; d.k += d.v * dt;
      if (Math.abs(d.want - d.k) > 0.004 || Math.abs(d.v) > 0.01) busy = true; else { d.k = d.want; d.v = 0; }
    }
    if (busy) moving = true;
    M.H.setIdleCalm?.(privacy.m.k > 0.01 || privacy.c.k > 0.01 || privacy.m.want > 0 || privacy.c.want > 0);
    const pb = privacyBox(mode);
    if (pb && mode !== 'lienzo') box = union(box, { x: pb.x - 12, y: pb.y - 12, w: 24, h: 24 });
  }
  const calm = calmRate(ks, reduced);
  setArea(calm && ks === 1 && !showFps && canShrink(proto) ? calmBox(box, window.innerWidth, window.innerHeight) : null);
  baseTransform();
  const clearBox = union(prevBox, box);
  if (ks !== 1 || smart.wasScaled) ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
  else if (clearBox) ctx.clearRect(clearBox.x - 2, clearBox.y - 2, clearBox.w + 4, clearBox.h + 4);
  smart.wasScaled = ks !== 1;
  prevBox = box;
  if (ks !== 1) baseTransform(ks, ox);
  if (smart.easing) moving = true;

  if (mode === 'lienzo') {
    // «Pegada al borde» (Integrada): la isla sale del borde de arriba, sin esquinas arriba
    if (document.documentElement.dataset.islandStyle === 'attached' && isl.top < 6) {
      const W = isl.w.x * isl.press.x;
      ctx.fillStyle = '#000';
      ctx.fillRect(isl.cx - W / 2, 0, W, isl.top + Math.min(isl.r.x, isl.h.x / 2, W / 2));
    }
    drawEco(mode);
    isl.draw(ctx);
    placeFollower();
    if (!proto.startsWith('panel') && isl.data.hits?.length && M.SHAPES[proto] && isl.t - isl.changedAt > 0.2) {
      const S = M.SHAPES[proto];
      drawHover(ctx, { x: isl.cx - S.w / 2, y: isl.top, w: S.w, h: S.h }, isl.data);
    }
    if (proto === 'iaRapida') {
      // el campo recibe el teclado desde el primer cuadro: es transparente, su texto lo pinta el lienzo
      syncOverlays(proto, island.getBoundingClientRect(), true);
    }
    if (proto.startsWith('panel')) {
      const rect = island.getBoundingClientRect();
      const b = { x: isl.cx - M.SHAPES[proto].w / 2, y: isl.top, w: M.SHAPES[proto].w, h: M.SHAPES[proto].h };
      if (isl.t - isl.changedAt > 0.25) drawFieldText(ctx, proto, b, isl.t);
      if (proto === 'panelMusica') { ctx.save(); ctx.globalAlpha *= Math.min(1, Math.max(0, (isl.t - isl.changedAt - 0.1) / 0.25)); drawOutputButton(ctx, b, isl.data); ctx.restore(); }
      drawHover(ctx, b, isl.data);
      drawModelMenu(ctx, isl, b);
      drawMenu(ctx, isl, b);
      drawDropOver(ctx, isl, dt, reduced);
      // los campos de texto aparecen cuando el panel ya se abrió del todo
      syncOverlays(proto, rect, isl.t - isl.changedAt > 0.25 && Math.abs(isl.h.x - M.SHAPES[proto].h) < 6 && !menuOpen());
    }
  } else if (box) {
    // «Vista completa»: primero la barra de pestañas y encima la luz, como en el panel compacto
    // (al revés, el fondo negro de la barra tapaba la luz y la dejaba cortada en recto)
    if (mode === 'marco') drawMarco();
    drawMixed(t);
  }
  if (mode !== 'lienzo') drawGhost();
  else if (ghost) { ghost.c.width = 0; ghost = null; }
  drawPrivacy(mode);

  if (showFps) drawFps();
  const keepGoing = showFps || (moving && !reduced) || (mode === 'lienzo' && !isl.settled()) || (mode === 'lienzo' && hoverBusy(reduced)) || (proto === 'panelIA' && iaScrolling()) || (proto === 'panelSesiones' && permScrolling()) || fieldScrolling(proto) || ecoMoving();
  if (keepGoing && !suspended) nextFrame(calm, ms);
  else if (reduced && mode === 'lienzo' && !isl.settled()) raf = requestAnimationFrame(frame);
  clearTimeout(tick);
  if (reduced && mode === 'lienzo' && !raf && !rest && !suspended) tick = setTimeout(() => { ticked = true; wake(); }, untilTick(proto, now));
  // quieta un rato: suelta las máscaras de luz que guardaba (se rehacen al volver a brillar)
  clearTimeout(idleDrop);
  if (!raf && !rest) idleDrop = setTimeout(() => {
    if (raf || rest) return;
    M.H.dropCaches?.();
    if (!state.isExpanded && !state.aiQuickOpen) window.notch?.trimMemory?.();
  }, 15000);
}

/** A qué ritmo basta pintar ahora (cuadros por segundo), o 0 para ir al ritmo de la pantalla. */
function calmRate(ks, reduced) {
  if (mode !== 'lienzo' || reduced || smart.easing || ghost) return 0;
  if (performance.now() - livelyAt < FULL_AFTER_MS || !isl.settled() || hoverBusy() || ecoMoving() || isl.data.drag) return 0;
  if ([privacy.m, privacy.c].some((d) => d.k !== d.want)) return 0;
  return calmFps(proto, { paused: isl.data.paused, onBreak: isl.data.timerBreak, awake: M.H.skySceneAwake(isl.t, isl.data.sky), lively: isLively(proto, isl.data), resting });
}

// Modo reposo de la RAM: 30 s sin usar la isla (sin puntero, teclas ni cambios) y con la isla
// cerrada, Michi suelta lo que guardaba (máscaras de luz, la última imagen de transición y las
// cachés de Chrome), pinta a un ritmo más bajo (lienzo-ritmo.js) y en Windows pasa a modo eficiencia y
// recorta su memoria una vez (main/memory-rest.js decide si hace falta otra). Nada se apaga: Michi sigue
// animado y todo se rehace solo en cuanto se usa.
const REST_AFTER_MS = 30000;
function markUse(e) {
  // La ventana de Michi es más grande que la isla y transparente: Windows le pasa el puntero aunque
  // pases lejos de la isla (por ejemplo al ir a una pestaña del navegador). Ese movimiento no cuenta
  // como usarla; si contara, el reposo casi nunca llegaba y la memoria no bajaba.
  if (e && (e.type === 'pointermove' || e.type === 'wheel') && !nearIsland(e)) return;
  if (e && e.type === 'keydown' && !document.hasFocus()) return;
  lastUse = performance.now();
  if (resting) {
    resting = false;
    delete document.documentElement.dataset.michiRest;
    window.notch?.restEnd?.();
    wake();
  }
}
function nearIsland(e) {
  if (!island || state.isExpanded || state.aiQuickOpen) return true;
  const r = island.getBoundingClientRect();
  const m = 48;
  return e.clientX >= r.left - m && e.clientX <= r.right + m && e.clientY >= r.top - m && e.clientY <= r.bottom + m;
}
function quietIsland() {
  return !state.isExpanded && !state.aiQuickOpen && mode === 'lienzo' && !proto.startsWith('panel') && proto !== 'iaRapida' && proto !== 'dictado' && proto !== 'heyEscucha' && proto !== 'heyRespuesta' && !OPEN_SHAPES.has(proto)
    && !(proto === 'cuentaFin' && isLively(proto, isl.data));
}
function checkRest() {
  const now = performance.now();
  if (resting) {
    if (!quietIsland()) markUse();
    else finishHiddenAnimations();
    return;
  }
  if (now - lastUse < REST_AFTER_MS) return;
  if (!quietIsland()) { lastUse = now; return; }
  resting = true;
  finishHiddenAnimations();
  document.documentElement.dataset.michiRest = 'on';
  M.H.dropCaches?.();
  dropPanelCaches();
  if (ghost) { ghost.c.width = 0; ghost = null; }
  window.notch?.restMemory?.();
}
for (const ev of ['pointermove', 'pointerdown', 'keydown', 'wheel']) window.addEventListener(ev, markUse, { passive: true, capture: true });
// la rueda sobre el panel dibujado: la respuesta de la IA, lo copiado y la bandeja (cuando no caben)
window.addEventListener('wheel', (e) => {
  if (proto === 'iaRapida' && mode === 'lienzo') { if (quickRowWheel(e, island.getBoundingClientRect().top)) { e.preventDefault(); wake(); } return; }
  if (!(proto.startsWith('panel') && mode === 'lienzo') && !(mode === 'marco' && menuOpen())) return;
  if (onDialog(e)) return;
  if (panelWheel(proto, e)) { e.preventDefault(); wake(); }
}, { passive: false });
// mover el cursor o seleccionar con el teclado también se tiene que ver
document.addEventListener('selectionchange', () => { if (document.activeElement?.dataset?.michiOverlay === 'on') wake(); });
setInterval(checkRest, 5000);
// Con el panel o la IA rápida abiertos, Chrome va guardando lo que pinta y la RAM sube sin parar.
// Cada 6 s se le pide que suelte lo que ya no usa (lo que se ve no se toca): el uso se queda estable.
setInterval(() => { if (!quietIsland() && !document.hidden) window.notch?.trimMemory?.(); }, 6000);
/** Para las pruebas: cuánto falta y si ya está en reposo. */
export function restState() { return { resting, idleMs: Math.round(performance.now() - lastUse) }; }

// «Vista completa»: la barra de pestañas del dibujo nuevo encima de la página de siempre
function drawMarco() {
  const st = marcoState();
  isl.state = st;
  isl.tab.x = isl.tab.target = M.H.tabIndex(st);
  // la barra se pinta al ancho de la página de siempre, que en «Vista completa» puede ser más ancha
  const w = island.getBoundingClientRect().width || M.SHAPES.panelInicio.w;
  const keepW = M.SHAPES.panelInicio.w;
  M.SHAPES.marco = { w, h: 600, r: 46 };
  const b = { x: isl.cx - w / 2, y: isl.top, w, h: island.getBoundingClientRect().height };
  ctx.save();
  // el fondo de la barra, recortado a la forma de la isla: sin esquinas cuadradas que se salgan
  const ir = island.getBoundingClientRect();
  ctx.beginPath();
  ctx.roundRect(ir.left, ir.top, ir.width, ir.height, glow.r || radiusOf(ir));
  ctx.clip();
  ctx.fillStyle = '#000';
  ctx.fillRect(b.x, b.y, b.w, 62);
  M.SHAPES.panelInicio.w = w;
  try {
    M.H.drawTabBar(ctx, isl, 1);
    drawMenu(ctx, isl, b);
  } finally {
    M.SHAPES.panelInicio.w = keepW;
  }
  ctx.restore();
}

// -----------------------------------------------------------------------------
//  Leer pantalla: la tarjeta pone tu captura de verdad (en HTML); el lienzo pinta a
//  Michi con gafas en la vista completa y a Michi que saluda junto a la respuesta.
// -----------------------------------------------------------------------------
const lectura = { key: '', since: 0, ans: '', ansSince: 0 };

function catSpot(el, b) {
  if (!el || !el.offsetParent) return null;
  const ir = island.getBoundingClientRect(), r = el.getBoundingClientRect();
  if (!r.width || !r.height) return null;
  return { x: b.x + (r.left - ir.left) + r.width / 2, y: b.y + (r.top - ir.top) + r.height / 2, h: r.height };
}

function drawLectura(t, b) {
  const H = M.H;
  const pane = document.getElementById('ai-ocr-pane');
  const view = pane?.dataset.view || 'done';
  const now = performance.now();
  if (view !== lectura.key) { lectura.key = view; lectura.since = now; }
  const age = (now - lectura.since) / 1000;
  // Michi con gafas, arriba a la izquierda en la vista completa: mira el texto y el brillo del lente pasa
  const top = view === 'full' ? catSpot(document.getElementById('ai-ocr-cat'), b) : null;
  if (top) {
    const kh = top.h * 1.02, kx = top.x, ky = top.y + 2 + Math.sin(t * 2.4) * 0.6;
    const look = Math.sin(t * 1.3) > 0 ? -1 : 1;
    ctx.save();
    ctx.globalAlpha = H.clamp((age - 0.12) / 0.35, 0, 1);
    H.kitten(ctx, 'sentado', kx, ky, kh, 0, { look, breathe: 0.6 });
    H.glasses(ctx, kx, ky, kh, '#1c1c1f');
    const gl = Math.max(0, Math.sin(t * 2.4 + 0.6));
    ctx.fillStyle = `rgba(255,255,255,${0.5 * gl})`; ctx.fillRect(kx - 6, ky - 10, 2, 1.5);
    ctx.restore();
  }
  // junto a la respuesta: Michi te saluda con lo que encontró
  const ansEl = document.getElementById('ai-ocr-ans');
  const ans = ansEl && !ansEl.hidden ? catSpot(document.getElementById('ai-ocr-ans-cat'), b) : null;
  const ansKey = ans ? document.getElementById('ai-ocr-ans-text')?.textContent || '' : '';
  if (ansKey !== lectura.ans) { lectura.ans = ansKey; lectura.ansSince = now; }
  if (ans) {
    const p = (now - lectura.ansSince) / 1000;
    ctx.save();
    ctx.globalAlpha = H.clamp(p / 0.3, 0, 1);
    const kh = ans.h * 1.05;
    if (p < 1.2) H.kitten(ctx, 'saludando', ans.x, ans.y + 2, kh, 0, {});
    else H.kitten(ctx, 'sentado', ans.x, ans.y + 2, kh, 0, { look: 1, breathe: 0.6 });
    ctx.restore();
  }
}

/** IA rápida en HTML: Michi se sienta en el hueco libre de la fila de arriba, sin tapar ningún botón. */
function placeQuickCat() {
  const sp = island.querySelector('#ai-input-view[data-mode="ask"] .ai-input-spacer');
  if (!sp || !sp.offsetParent) { island.style.removeProperty('--quick-cat-x'); island.style.removeProperty('--quick-cat-y'); return; }
  const ir = island.getBoundingClientRect(), r = sp.getBoundingClientRect();
  const k = island.offsetWidth ? ir.width / island.offsetWidth : 1;
  const x = Math.round((r.left + r.width / 2 - ir.left) / k), y = Math.round((r.top + r.height / 2 - ir.top) / k);
  if (x !== quickCat.x || y !== quickCat.y) {
    quickCat.x = x; quickCat.y = y;
    island.style.setProperty('--quick-cat-x', `${x}px`);
    island.style.setProperty('--quick-cat-y', `${y}px`);
  }
}
const quickCat = { x: 0, y: 0 };

// Puntos de privacidad: verde (cámara) y naranja (micrófono) dentro de la isla cerrada, pequeños y sin brillo, como en el teléfono
const privacy = { mic: false, cam: false, m: { want: 0, k: 0, v: 0 }, c: { want: 0, k: 0, v: 0 } };
const PRIV_GAP = 8, PRIV_R = 2.2;
function privacyBox(mode) {
  if (privacy.m.k < 0.01 && privacy.c.k < 0.01) return null;
  let x, y, w, h;
  if (mode === 'lienzo' && isl) { w = isl.w.x; h = isl.h.x; x = isl.cx - w / 2; y = isl.top; }
  else { const r = island.getBoundingClientRect(); x = r.left; y = r.top; w = r.width; h = r.height; }
  // en el hueco de la isla cerrada, entre la hora y el cielo de Michi: la isla
  // le guarda siempre ese sitio, así no cambia de tamaño cuando salen
  const free = mode === 'lienzo' && isl ? (proto === 'pensando' ? M.H.answerLayout : M.H.restLayout)(ctx, isl.data).free : null;
  return { x: x + (free ?? w / 2 + w * 0.13), y: y + Math.min(h, 36) / 2 };
}
// Modo eficiencia: una hojita verde pequeña junto a la hora al empezar; a los 3 s se va y el modo sigue.
// La dibuja la propia isla cerrada (vendor «reposo»), en el hueco tras la hora, así
// nunca queda suelta ni encima de otra cosa: en cualquier otra forma de la isla no se dibuja.
const eco = { k: 0, at: 0, since: 0 }; // since: cuándo empezó (la hojita entra y sale al ritmo de la pantalla)
function drawEco(mode) {
  const now = performance.now();
  const dt = Math.min(0.05, (now - (eco.at || now)) / 1000); eco.at = now;
  const show = resting && mode === 'lienzo' && proto === 'reposo';
  if (!show) eco.k = eco.since = 0; // fuera del reposo cerrado se quita al instante (antes se desvanecía encima de lo nuevo)
  else { eco.since ||= now; eco.k += (1 - eco.k) * Math.min(1, dt * 5); }
  if (show && eco.k > 0.996) eco.k = 1;
  if (isl?.data) isl.data.eco = eco.k;
}
function ecoMoving() { return resting && mode === 'lienzo' && proto === 'reposo' && (eco.k < 1 || performance.now() - eco.since < (M.H.LEAF_S + 0.2) * 1000); }

function drawPrivacy(mode) {
  const pb = privacyBox(mode);
  if (!pb) return;
  ctx.save();
  if (mode !== 'lienzo') baseTransform();
  const dots = [[privacy.c, '#30D158', -1], [privacy.m, '#FF9F0A', 1]];
  for (const [d, col, side] of dots) {
    const k = d.k;
    if (k < 0.01) continue;
    const other = side < 0 ? privacy.m.k : privacy.c.k;
    // los dos se separan con suavidad cuando aparece el otro
    const x = pb.x + side * (PRIV_GAP / 2) * Math.max(0, Math.min(1, other));
    ctx.globalAlpha = Math.max(0, Math.min(1, k));
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.arc(x, pb.y, PRIV_R * Math.max(0, k), 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function drawMixed(t) {
  const rect = island.getBoundingClientRect();
  // la isla de HTML tiene esquinas redondas normales (border-radius): la luz sigue esa misma forma
  const b = { x: rect.left, y: rect.top, w: rect.width, h: rect.height, round: true };
  M.H.setNow(t);
  if (glow.k > 0.004) {
    const r = glow.r || 30;
    const sc = proto === 'panel' ? 1 : proto === 'iaRapida' ? 0.9 : 0.5;
    const energy = proto === 'dictado' ? 0.2 : glow.target >= 1 ? 0.45 : 0;
    // el muelle puede pasarse un poco de 1: brilla un instante de más, como un latido
    const k = Math.max(0, glow.k);
    if (proto === 'iaRapida' || proto === 'lectura' || proto === 'panel') {
      // IA rápida en todas sus formas (preguntar, pantalla, texto copiado, traductor): la misma luz
      // del panel de IA y del borrador, un 15 % más brillante
      // exactamente como la IA rápida compacta: allí la luz se pinta recortada a la forma de la isla
      // (solo por dentro del borde, sin halo por fuera). Aquí se recorta igual, a la tarjeta.
      ctx.save();
      ctx.beginPath(); ctx.roundRect(b.x, b.y, b.w, b.h, r); ctx.clip();
      // «Vista completa» del chat: la misma luz que el panel de IA compacto (también +15 %)
      M.H.draftGlow(ctx, b, r, t, proto === 'panel' ? k * QUICK_GLOW_BOOST : k * 0.78 * QUICK_GLOW_BOOST); // la misma intensidad que la compacta
      ctx.restore();
    } else {
    // como en el borrador: la luz por dentro del borde…
    const shape = () => { ctx.beginPath(); ctx.roundRect(b.x, b.y, b.w, b.h, r); };
    ctx.save();
    shape();
    ctx.clip();
    // la luz por dentro, sin pasarse: el color pulsa suave y no se riega fuera de la isla
    const inner = proto === 'iaRapida' ? k * 1.1 : k;
    M.H.assistantGlow(ctx, b, r, t, inner, proto === 'iaRapida' ? 0.72 : sc, proto === 'iaRapida' ? energy * 0.4 : energy);
    ctx.restore();
    // …y, mejor que el borrador, un halo suave que se escapa por fuera (como la luz del asistente del teléfono)
    ctx.save();
    shape();
    ctx.rect(b.x - 90, b.y - 90, b.w + 180, b.h + 180);
    ctx.clip('evenodd');
    M.H.assistantGlow(ctx, b, r, t, proto === 'iaRapida' || proto === 'panel' ? k * 0.14 : k * 0.45, sc, proto === 'iaRapida' ? energy * 0.4 : energy);
    ctx.restore();
    }
  }
  if (proto === 'iaRapida') placeQuickCat();
  if (proto === 'lectura') drawLectura(t, b);
  if (proto === 'permiso') {
    const d = isl.data;
    const ag = M.H.AGENTS[d.agent || 'Claude'] || M.H.AGENTS.Claude;
    M.H.kittenLaptop(ctx, b.x + b.w - 46, b.y + 34, 34, t, ag.c, 'pregunta');
  }
}

function trackFps(delta, ms) {
  fps.frames += 1;
  fps.worst = Math.max(fps.worst, delta);
  if (delta > Math.max(25, pace ? 1600 / pace : 0)) fps.jank += 1; // en calma los cuadros van más separados a propósito
  if (!fps.since) fps.since = ms;
  if (ms - fps.since >= 1000) {
    const n = Math.round((fps.frames * 1000) / (ms - fps.since));
    fps.text = `${n} fps · peor ${Math.round(fps.worst)} ms · tirones ${fps.jank}`;
    fps.frames = 0;
    fps.worst = 0;
    fps.since = ms;
  }
}

function drawFps() {
  const text = fps.text || 'midiendo…';
  ctx.save();
  ctx.font = '600 11px Inter, "Segoe UI", sans-serif';
  const w = ctx.measureText(text).width + 16;
  ctx.clearRect(6, 6, 260, 24);
  ctx.fillStyle = 'rgba(0,0,0,0.72)';
  M.H.rrect(ctx, 8, 8, w, 20, 10);
  ctx.fill();
  ctx.fillStyle = '#34D27B';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 16, 18.5);
  ctx.restore();
}

// -----------------------------------------------------------------------------
//  Clics: el lienzo dibuja los botones, el HTML hace el trabajo
// -----------------------------------------------------------------------------
function onClick(event) {
  if (mode === 'marco') {
    // la barra de arriba y el menú «Más» son del dibujo; el resto es la página de siempre. Los clics que esa
    // barra manda a los botones de verdad vuelven a pasar por aquí: sin esto se tomaban por otro clic en la
    // barra y se perdían (ni la lupa, ni los ajustes, ni la flecha de cerrar, ni Audífonos respondían)
    if (!byPointer(event) || onDialog(event)) return;
    const rect = island.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    if (!menuOpen() && y > 60) return;
    event.stopPropagation();
    event.preventDefault();
    const ph = panelHits('marco', ctx, isl, isl.data).find((h) => x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h);
    if (ph?.fn) ph.fn();
    apply();
    wake();
    return;
  }
  if (mode !== 'lienzo') return;
  // solo los clics de verdad sobre la isla: los .click() que hacemos nosotros sobre sus botones pasan sin tocar
  if (event.target !== island) return;
  const rect = island.getBoundingClientRect();
  const ks = domScale();
  const x = (event.clientX - rect.left) / ks;
  const y = (event.clientY - rect.top) / ks;
  if (proto.startsWith('panel')) {
    // dentro del panel, todo clic es nuestro: el HTML de debajo está escondido
    event.stopPropagation();
    event.preventDefault();
    const ph = panelHits(proto, ctx, isl, isl.data).find((h) => x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h);
    // otro clic que no cambia de pestaña: primero termina el cambio de pestaña pendiente
    if (ph && !/^(tab:|in:tile:)/.test(ph.key || '')) flushTab();
    if (ph) {
      if (ph.seek) seekFromHit(ph, x);
      else ph.fn(event);
    }
    apply();
    wake();
    return;
  }
  if (proto === 'permiso' || proto === 'iaRapida') {
    event.stopPropagation();
    event.preventDefault();
    const list = proto === 'permiso' ? isl.data.permRects || [] : isl.data.q?.rects || [];
    const r = list.find((h) => x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h);
    if (r && proto === 'permiso') { if (r.key === 'allow') isl.data.pressAt = isl.t; document.querySelector(`#decision ${PERM_BUTTON[r.key]}`)?.click(); }
    else if (r) quickHit(r.key);
    else if (proto === 'iaRapida') document.getElementById('ai-quick-input')?.focus();
    apply();
    wake();
    return;
  }
  // los botones de las actividades (✕, Abrir, Ver…), con un poco de margen: son pequeños
  const act = M.H.actButtons(proto, rect.width / ks, rect.height / ks, isl.data).find((r) => x >= r.x - 3 && x <= r.x + r.w + 3 && y >= r.y - 5 && y <= r.y + r.h + 5);
  // «¡Tiempo!»: tocarla en cualquier sitio la calla
  // y la respuesta de la IA, en cualquier sitio, la abre
  const pressed = act?.id || (proto === 'cuentaFin' ? 'done' : '') || (isAnswer(proto) ? 'open' : '');
  if (proto === 'climaAbierto' && pressed === 'racha') { // el renglón del commit: la racha entera, con sus semanas
    event.stopImmediatePropagation();
    event.preventDefault();
    restOpen = 'racha';
    apply();
    wake();
    return;
  }
  if (pressed && (proto.startsWith('pc') ? pressPc(pressed) : isScene(proto) ? pressScene(proto, pressed, isl.data, isl.t) : pressActivity(proto, pressed))) {
    event.stopImmediatePropagation();
    event.preventDefault();
    wake();
    return;
  }
  const hits = HITS[proto]?.(rect.width / ks, rect.height / ks) || [];
  const hit = hits.find((h) => Math.hypot(x - h.x, y - h.y) <= h.r + (h.pad || 0));
  if (hit) {
    // el clic es del botón: que el panel no se abra también (escucha en la misma isla)
    event.stopImmediatePropagation();
    event.preventDefault();
    if (hit.fn) hit.fn();
    else document.getElementById(hit.id)?.click();
    wake();
    return;
  }
  if (NO_OPEN.has(proto)) event.stopPropagation();
}

// La barra de la tarjeta de música: se toca o se arrastra para mover la canción (si la app lo deja).
// Mientras se arrastra, la isla no se abre ni se cierra y el clic de al soltar no cuenta.
function initScrub() {
  const at = (event) => { const r = island.getBoundingClientRect(), ks = domScale(); return { x: (event.clientX - r.left) / ks, y: (event.clientY - r.top) / ks }; };
  const fracAt = (p) => { const b = isl.data.tjBar; return b ? Math.max(0, Math.min(1, (p.x - b.x) / b.w)) : 0; };
  const onBar = (p) => { const b = isl.data.tjBar; return Boolean(b) && p.x >= b.x - 8 && p.x <= b.x + b.w + 8 && Math.abs(p.y - b.y) <= 11; };
  const canSeek = () => Boolean(state.media.canSeek) && state.media.duration > 0;
  const end = (event, commit) => {
    if (!scrub.on || (event && scrub.id !== null && event.pointerId !== scrub.id)) return;
    if (commit && event) scrub.frac = fracAt(at(event));
    scrub.on = false;
    try { if (event && island.hasPointerCapture?.(event.pointerId)) island.releasePointerCapture(event.pointerId); } catch {}
    scrub.id = null;
    delete island.dataset.scrubbing;
    scrub.eatClick = Date.now() + 350;
    if (commit && canSeek()) seekTo(scrub.frac * state.media.duration);
    wake();
  };
  // se escucha antes que nadie (ventana, fase de captura): ni el deslizar para cambiar de canción,
  // ni mantener pulsado, ni el salto de Michi, ni abrir el panel se enteran del arrastre
  window.addEventListener('pointerdown', (event) => {
    if (mode !== 'lienzo' || proto !== 'musicaAbierta' || event.button !== 0 || event.target !== island || !canSeek()) return;
    const p = at(event);
    if (!onBar(p)) return;
    event.stopPropagation();
    event.preventDefault();
    scrub.on = true; scrub.id = event.pointerId; scrub.frac = fracAt(p);
    try { island.setPointerCapture(event.pointerId); } catch {}
    island.dataset.scrubbing = 'true';
    wake();
  }, true);
  island.addEventListener('pointermove', (event) => {
    if (scrub.on && event.pointerId === scrub.id) { scrub.frac = fracAt(at(event)); wake(); return; }
    const over = mode === 'lienzo' && proto === 'musicaAbierta' && onBar(at(event));
    if (over !== scrub.over) { scrub.over = over; wake(); }
  });
  island.addEventListener('pointerleave', () => { if (scrub.over) { scrub.over = false; wake(); } });
  island.addEventListener('pointerup', (event) => end(event, true));
  island.addEventListener('pointercancel', (event) => end(event, false));
  island.addEventListener('lostpointercapture', (event) => end(event, false));
  window.addEventListener('click', (event) => {
    if (Date.now() >= scrub.eatClick || event.target !== island) return;
    event.stopPropagation();
    event.preventDefault();
  }, true);
}

export function initMichiLienzo() {
  island = document.getElementById('island');
  if (!M || !island || typeof document.createElement('canvas').getContext !== 'function') return;
  window.MICHI_REAL = true;
  canvas = document.createElement('canvas');
  canvas.className = 'michi-lienzo';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.append(canvas);
  // Sin «desynchronized»: en Windows, con la ventana transparente, ese modo muestra el lienzo
  // mientras se está dibujando (borrado a medias, la luz sin terminar, Michi que aparece y
  // desaparece) y se ve como un parpadeo. Con el modo normal cada cuadro sale completo.
  ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) return;
  isl = new M.Island({ cx: window.innerWidth / 2, top: 12 });
  isl.noEdge = true;
  isl.noCursor = true;
  try {
    showFps = new URLSearchParams(location.search).has('fps') || localStorage.getItem('michi-fps') === '1';
  } catch {
    showFps = false;
  }
  resize();
  window.addEventListener('resize', resize);
  window.notch?.onSmartCompactChange?.((active) => { smart.fullscreen = active; syncSmart(); });
  window.notch?.onSettingsChange?.(() => syncSmart());
  smartActive();
  // micrófono y cámara en uso: el punto aparece y sigue a la isla si cambia de tamaño
  const onPrivacy = (p) => {
    privacy.mic = Boolean(p?.mic);
    privacy.cam = Boolean(p?.cam);
    wake();
  };
  window.notch?.privacy?.getState?.().then(onPrivacy).catch(() => {});
  window.notch?.privacy?.onChange?.(onPrivacy);
  if (typeof ResizeObserver === 'function') new ResizeObserver(() => {
    if (mode !== 'lienzo') { const { width, height } = island.getBoundingClientRect(); seenBox = { width, height, r: radiusOf({ width, height }) }; }
    if (privacy.mic || privacy.cam) wake();
  }).observe(island);
  island.addEventListener('click', onClick, true);
  initScrub();
  // Focus, descargas, reuniones…: al dejar el puntero sobre la isla cerrada se abre con sus detalles; al salir, vuelve
  let liveOpen = 0, liveClose = 0;
  // con el puntero en un botón de la isla cerrada («Unirse») no se abre: el botón se movería justo al ir a pulsarlo
  const onButton = () => canOpen(proto) && !OPEN_SHAPES.has(proto) && M.H.actButtons(proto, isl.w.x, isl.h.x, isl.data)
    .some((r) => pointer.x >= r.x - 3 && pointer.x <= r.x + r.w + 3 && pointer.y >= r.y - 5 && pointer.y <= r.y + r.h + 5);
  const openLive = () => {
    liveOpen = 0;
    if (proto === 'reposo') {
      restOpen = restSpot();
      if (!restOpen) return;
    } else {
      if (!canOpen(proto)) return;
      if (onButton()) { liveOpen = setTimeout(openLive, 160); return; }
      hoverOpen = true;
    }
    apply();
    wake();
  };
  const armOpen = () => {
    if (!liveOpen && (proto === 'reposo' ? restHolds() : !hoverOpen && canOpen(proto))) liveOpen = setTimeout(openLive, 280);
  };
  const stayOpen = () => { clearTimeout(liveClose); liveClose = 0; };
  const closeSoon = () => {
    clearTimeout(liveOpen);
    liveOpen = 0;
    if ((hoverOpen || restOpen) && !liveClose) liveClose = setTimeout(() => { liveClose = 0; hoverOpen = false; restOpen = ''; apply(); wake(); }, 700);
  };
  // la isla en reposo deja pasar el ratón: si despierta con el puntero ya encima y quieto, nadie avisa de que entró
  const alreadyIn = () => {
    if (state.shape !== 'pill' || !state.pointerInside || liveOpen || restOpen) return;
    const r = island.getBoundingClientRect(), x = state.lastPointer.x - r.left, y = state.lastPointer.y - r.top;
    if (x < 0 || y < 0 || x > r.width || y > r.height) return;
    pointer.x = x; pointer.y = y;
    armOpen();
  };
  island.addEventListener('pointerenter', () => { stayOpen(); armOpen(); });
  // …y si la isla cambió con el puntero ya encima (se fue un aviso, llegó una reunión), al moverlo
  island.addEventListener('pointermove', armOpen);
  island.addEventListener('pointerleave', closeSoon);
  island.addEventListener('pointerdown', (event) => { if (mode === 'lienzo' && event.target === island && !proto.startsWith('panel')) { isl.tap(); wake(); } });
  // el puntero sobre la isla: los botones dibujados se aclaran al pasar y se hunden al presionar
  const track = (event, down) => {
    // con el buscador u otra ventana encima, los botones de detrás no se iluminan
    if (onDialog(event)) { setPointer(-1, -1, false, false); wake(); return; }
    const rect = island.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    pointer.x = x; pointer.y = y;
    setPointer(x, y, true, down);
    grabbable(x, y);
    wake();
  };
  // un archivo de la Bandeja dibujada se saca arrastrándolo: la isla solo se deja arrastrar encima de uno
  let grabbed = '';
  const grabbable = (x, y) => {
    const hit = proto === 'panelBandeja' && mode === 'lienzo' && !menuOpen() ? (isl.data.hits || []).find((h) => x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) : null;
    grabbed = hit?.drag || '';
    if (island.draggable !== Boolean(grabbed)) island.draggable = Boolean(grabbed);
  };
  island.addEventListener('dragstart', (event) => {
    if (event.target !== island) return;
    if (!grabbed) { event.preventDefault(); return; }
    dragFileOut(event, grabbed);
    setPointer(-1, -1, false, false); // al arrastrar no llega «pointerup»: que el archivo no se quede hundido
    wake();
  });
  island.addEventListener('pointermove', (event) => { track(event); smartActive(); });
  island.addEventListener('pointerdown', (event) => track(event, true));
  window.addEventListener('pointerup', (event) => track(event, false));
  island.addEventListener('pointerleave', () => { setPointer(-1, -1, false, false); wake(); });
  // Botones de HTML de la isla: «mi-hov» marca el que tiene el puntero encima (en Windows la
  // ventana deja pasar los clics y a veces :hover no se entera; así siempre se nota)
  let hovered = null;
  const markHover = (el) => {
    if (el === hovered) return;
    hovered?.classList.remove('mi-hov', 'mi-press');
    hovered = el;
    hovered?.classList.add('mi-hov');
  };
  document.addEventListener('pointermove', (event) => {
    const el = event.target instanceof Element ? event.target.closest('#stage :is(button, [role="button"], [role="tab"], [role="radio"], a, label.toggle, .chip):not(:disabled)') : null;
    markHover(el);
    if (restOpen && !island.contains(event.target)) closeSoon(); // …y si nadie avisó de que entró, tampoco de que salió
    // Barra inteligente: con el puntero acercándose ya vuelve a su tamaño (no espera a tocarla)
    if (smart.on && smart.idle) {
      const r = island.getBoundingClientRect();
      if (event.clientX > r.left - 70 && event.clientX < r.right + 70 && event.clientY < r.bottom + 60) smartActive();
    }
  }, { passive: true });
  document.addEventListener('pointerdown', () => hovered?.classList.add('mi-press'), { passive: true });
  window.addEventListener('pointerup', () => hovered?.classList.remove('mi-press'), { passive: true });
  document.addEventListener('pointerleave', () => { markHover(null); closeSoon(); });
  onShapeChange(() => { apply(); alreadyIn(); if (proto === 'avisoJuego' || proto.startsWith('pc')) wake(); });
  // lo copiado, la bandeja, sus fotos y lo que escribes en «Buscar»: con «reducir movimiento» la isla
  // no pinta sola, así que cada cambio pide su cuadro
  onTrayChange?.(() => wake());
  onClipsChange(() => wake());
  onSegmentChange(() => { apply(); wake(); });
  setRepaint(() => wake());
  island.addEventListener('input', () => wake());
  for (const ev of ['focusin', 'focusout']) island.addEventListener(ev, () => wake());
  // el modelo de los audífonos del repo (el mismo que usa el panel)
  const budsImg = new Image();
  budsImg.onload = () => M.H.setBuds(budsImg);
  budsImg.src = '../assets/airpods-pro-2.png';
  // cada audífono por separado (recortados de la misma foto) para los anillos de batería
  for (const side of ['left', 'right']) {
    const im = new Image();
    im.onload = () => M.H.setBuds(im, side);
    im.src = `../assets/airpods-pro-2-${side}.png`;
  }
  window.notch?.airpods?.onChange?.((next) => { buds = next; if (isMotionReduced()) wake(); });
  window.notch?.airpods?.getState?.().then((next) => { buds = next; }).catch(() => {});
  // Cosas que cambian sin cambiar la forma: el estado del dictado, la fase de la IA rápida, el saludo…
  const watch = new MutationObserver(() => { apply(); wake(); });
  const watchAttr = (el, attrs) => el && watch.observe(el, { attributes: true, attributeFilter: attrs });
  watchAttr(island, ['data-activity', 'data-quick-phase', 'data-cue', 'data-ai-expanded', 'data-ai-mode', 'data-calc-active', 'data-quick-provider', 'data-drop']);
  watchAttr(document.getElementById('voice-banner'), ['data-state']);
  watchAttr(document.getElementById('island-greeting'), ['hidden']);
  watchAttr(document.getElementById('drop'), ['data-state']);
  watchAttr(document.getElementById('alert'), ['data-kind', 'data-mode', 'data-tone', 'data-turn']);
  watchAttr(document.getElementById('ai'), ['data-chat-busy']);
  watchAttr(document.querySelector('.panel'), ['data-tab']);
  watchAttr(document.getElementById('ai'), ['data-chat-busy', 'data-mode']);
  watchAttr(document.getElementById('decision'), ['data-compact', 'data-kind']);
  watchAttr(document.getElementById('ai-translate-pane'), ['data-translating']);
  for (const id of ['ai-ocr-pane', 'ai-screen-preview-wrap', 'ai-input-app-chip', 'ai-input-response-wrap', 'ai-input-status']) watchAttr(document.getElementById(id), ['hidden']);
  for (const id of ['clip-detail', 'agenda-task-drawer', 'agenda-event-drawer', 'agenda-ical-drawer', 'airpods-panel', 'notices']) watchAttr(document.getElementById(id), ['hidden', 'data-open', 'aria-hidden']);
  window.addEventListener('michi:airpods-open', () => { apply(); wake(); });
  // Pantalla completa / modo juego: el reloj de animaciones se suspende y el lienzo también
  const root = document.documentElement;
  new MutationObserver(() => {
    suspended = root.dataset.animationSuspended === 'true';
    if (suspended) { cancelAnimationFrame(raf); clearTimeout(rest); raf = rest = 0; }
    wake();
  }).observe(root, { attributes: true, attributeFilter: ['data-animation-suspended'] });
  document.addEventListener('visibilitychange', () => wake());
  apply();
  wake();
}

/** Para pruebas y capturas: el estado del dibujo ahora mismo. */
export function getLienzoState() {
  const S = M.SHAPES?.[proto];
  // los botones dibujados (con su sitio en la ventana), para las pruebas de puntero
  const box = isl && S ? { x: isl.cx - S.w / 2, y: isl.top } : null;
  const hits = box ? (isl.data.hits || []).filter((h) => h.key).map((h) => ({ key: h.key, x: box.x + h.x, y: box.y + h.y, w: h.w, h: h.h })) : [];
  return { mode, proto, w: isl?.w.x, h: isl?.h.x, running: Boolean(raf || rest), calm: area.calm, hits, privacy: privacyBox(mode), privacyK: [privacy.m.k, privacy.c.k], quickCat: { ...quickCat } };
}

/** Vuelve a elegir qué se dibuja (cuando algo cambia por fuera de un clic). */
/**
 * La bienvenida sale a la vez que la isla se abre: va encima del dibujo, recortada en cada cuadro al
 * tamaño que lleva la isla, y lo de dentro aparece cuando ya hay sitio. Así Inicio no se llega a ver.
 */
export function followIsland(dialog) {
  if (!island || isMotionReduced()) return;
  follower = dialog;
  dialog.dataset.grows = 'now';
  placeFollower();
  wake();
  // al quedarse quieta la isla deja de pintar cuadros: el final no puede depender de ellos
  setTimeout(() => { if (follower === dialog) releaseFollower(); }, GROW_S * 1000 + 300);
}

/**
 * Una tarjeta tapa el panel: Inicio, que está debajo, no se asoma mientras la isla cambia de tamaño.
 * Al cerrarse, lo que se desvanece es la tarjeta (`canvas`, de w × h); al abrirse, sin `canvas`, no se pinta nada.
 */
export function veilIsland(canvas = null, w = 0, h = 0) {
  if (!isl) return;
  const image = canvas && Object.assign(document.createElement('canvas'), { width: canvas.width, height: canvas.height });
  image?.getContext('2d').drawImage(canvas, 0, 0);
  const veil = isl.veil = { image, w, h };
  setTimeout(() => { if (isl.veil === veil) isl.veil = null; }, 700);
  wake();
}

/** Ya es del tamaño del panel. Queda en 'done': sin la marca, volvería a correr su animación de entrada. */
function releaseFollower() {
  follower.dataset.grows = 'done';
  for (const name of ['--grow-clip', '--grow-cover', '--grow-in', '--grow-y', '--grow-scale']) follower.style.removeProperty(name);
  follower = null;
}

function placeFollower() {
  if (!follower) return;
  const opening = isl.state.startsWith('panel'), q = opening ? isl.t - isl.changedAt : 0;
  const { w, h } = M.SHAPES[opening ? isl.state : 'panelInicio'];
  const { smooth } = M.H, style = follower.style, soon = follower.dataset.soon === 'true';
  if (!follower.open || q > GROW_S || (mode !== 'lienzo' && opening)) { releaseFollower(); return; }
  const W = Math.min(w, isl.w.x), H = Math.min(h, isl.h.x), side = ((w - W) / 2).toFixed(1);
  style.setProperty('--grow-clip', `inset(0 ${side}px ${(h - H).toFixed(1)}px round ${Math.min(isl.r.x, H / 2).toFixed(1)}px)`);
  style.setProperty('--grow-cover', (soon ? 1 : Math.min(1, q / 0.09)).toFixed(3)); // ya desde el primer cuadro: si tarda, la isla no se ve vacía
  style.setProperty('--grow-in', (soon ? 0.45 + 0.55 * smooth(q / 0.14) : smooth((q - 0.14) / 0.26)).toFixed(3));
  style.setProperty('--grow-y', `${((isl.h.x - h) / 2).toFixed(1)}px`);
  // si se ve desde el principio, crece al paso de la isla: Michi nunca sale cortado por el borde
  style.setProperty('--grow-scale', (soon ? Math.min(1, W / w, Math.max(0.6, H / h)) : 0.94 + 0.06 * smooth(q / 0.45)).toFixed(4));
}

/** La isla del instalador llegó con Michi lavándose: la de la app sigue por ahí, no dormido. */
export function keepAwake() {
  isl.t = 82;
  isl.changedAt = isl.data.stateAt = 72;
}

export function refreshLienzo() {
  if (!isl) return;
  apply();
  wake();
}
