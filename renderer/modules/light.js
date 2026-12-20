// =============================================================================
//  renderer/modules/light.js — Motor de luz («Light Engine» — Fase 10)
// -----------------------------------------------------------------------------
//  La isla «emite luz»: cada evento del sistema tiene su color, su animación en
//  el contorno y un reflejo suave por dentro del borde inferior.
//
//  Prioridades (de más a menos):
//    1. crítica: Claude pide permiso
//    2. alta:    Claude terminó, Focus terminado, agua o tarea urgente
//    3. media:   cargador, batería baja, portapapeles (copiar/cortar/pegar), volumen
//    4. ambiente: música sonando, IA trabajando
//
//  API unificada:
//    playLight(efecto, { color, prioridad, duracionMs, derrame, progreso, direccion })
//    stopLight(id)
//    testLight(nombreEvento)
// =============================================================================

import { $, animate, cssEasing, getMotionScale, isMotionReduced } from './utils.js';
import { runOnBeat, runOnFrames, stopOnBeat } from './beat.js';
import { state } from './state.js';
import { initLightOutline } from './light-outline.js';

// ¿La isla cerrada la pinta el lienzo del borrador (michi-lienzo.js)? Entonces su HTML no se ve.
const islandOnCanvas = () => typeof document !== 'undefined' && document.getElementById?.('island')?.dataset?.michiCanvas === 'on';

const PRIORITIES = {
  critical: 1,
  high: 2,
  medium: 3,
  ambient: 4,
};

let lightEl = null;
let spillEl = null;
let sweepEl = null;
let fillEl = null;
let haloEl = null; // halo de escucha (F1): dentro del contorno, sigue el nivel del micrófono
let haloCoreEl = null;
let spillRimEl = null;
let auraReveal = null;
let spillField = null;
let voiceField = null;
let flowTime = 0;
let flowLastFrame = 0;
let flowScale = 1;
let fullscreenHidden = false;
let paused = false;
let agentSweepTimer = null; // barrido opcional (F2) mientras un agente trabaja

let currentLight = null; // { id, name, effect, priority, priorityNum, color, timer }
const ambientLights = new Map(); // las actividades siguen vivas debajo de un aviso prioritario
let nextLightId = 1;

/**
 * Inicializa el motor de luz conectando con los elementos del DOM.
 */
export function initLight() {
  lightEl = $('island-light');
  spillEl = $('island-spill');
  sweepEl = lightEl ? lightEl.querySelector('.light-sweep') : null;
  fillEl = lightEl ? lightEl.querySelector('.light-fill') : null;
  initLightOutline(lightEl, $('island'));
  haloEl = $('island-halo');
  haloCoreEl = haloEl ? haloEl.querySelector('.halo-core') : null;
  spillRimEl = spillEl?.querySelector?.('.spill-rim') || null;
  spillField = readAuraField(spillEl);
  voiceField = readAuraField(haloEl);

  document.addEventListener?.('visibilitychange', refreshLightMotion);
  if (typeof MutationObserver !== 'undefined' && document.documentElement) {
    new MutationObserver(refreshLightMotion).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-reduce-motion'],
    });
  }
  if (typeof window !== 'undefined') {
    window.notch?.onFullscreenChange?.((hidden) => {
      fullscreenHidden = hidden;
      refreshLightMotion();
    });
    window.notch?.onPausedChange?.((value) => {
      paused = value;
      refreshLightMotion();
    });
  }

  applyLightSettings();
}

function canShowAiBottomLight() {
  if (state.shape) return state.shape === 'ai-input';
  return !state.isExpanded && state.aiQuickOpen === true;
}

function canShowVoiceBottomLight() {
  if (state.shape) return state.shape === 'voice';
  return !state.isExpanded && Boolean(state.voice?.status && state.voice.status !== 'idle');
}

export function syncBottomLightState() {
  if (state.settings?.light === false) {
    stopListenHalo();
    syncBottomSpill({ active: false });
    return;
  }
  if (canShowVoiceBottomLight()) {
    const voiceStatus = state.voice?.status;
    if (voiceStatus === 'recording') {
      if (haloEl?.dataset.active === 'true' && haloEl?.dataset.phase === 'listening') {
        syncBottomSpill({ active: true, mode: 'voice-listening', provider: 'voice', level: 0.55, colorA: '#70f5cb', colorB: '#67d8e8' });
        refreshLightMotion();
      } else {
        startListenHalo();
      }
    } else if (voiceStatus === 'transcribing') {
      showVoiceLight('processing');
    } else if (voiceStatus === 'done' || voiceStatus === 'transcribed') {
      showVoiceLight('ready');
    } else if (voiceStatus === 'error') {
      showVoiceLight('error');
    }
    if (state.settings?.lightSpill === false) syncBottomSpill({ active: false });
    return;
  }
  if (canShowAiBottomLight()) {
    const phase = state.quickPhase || document.getElementById('ai-input-view')?.dataset?.phase || (state.chat?.busy ? 'working' : 'idle');
    syncQuickAiLight(state.quickProvider || state.chat?.provider || 'gemini', phase);
    if (state.settings?.lightSpill === false) syncBottomSpill({ active: false });
    return;
  }
  stopOnBeat('listen-halo');
  voiceField?.pulse?.cancel();
  if (haloEl) {
    haloEl.dataset.active = 'false';
    haloEl.dataset.phase = '';
  }
  syncBottomSpill({ active: false });
  refreshLightMotion();
}

/**
 * Aplica los ajustes de configuración (intensidad, derrame).
 */
export function applyLightSettings() {
  const intensity = (state.settings && Number(state.settings.lightIntensity)) || 100;
  const factor = Math.min(1.4, Math.max(0.6, intensity / 100));
  if (lightEl) lightEl.style.setProperty('--light-intensity', String(factor));
  if (spillEl) spillEl.style.setProperty('--light-intensity', String(factor));
  if (haloEl) haloEl.style.setProperty('--light-intensity', String(factor));
  const spillBottom = typeof document !== 'undefined' ? document.getElementById('island-bottom-spill') : null;
  if (spillBottom) spillBottom.style.setProperty('--spill-intensity', factor.toFixed(2));
  if (document.documentElement) document.documentElement.dataset.lightEnabled = String(state.settings?.light !== false);
  if (state.settings?.light === false) {
    ambientLights.clear();
    stopLight();
    stopListenHalo();
    syncBottomSpill({ active: false });
  } else {
    if (spillEl && currentLight) {
      spillEl.dataset.active = String(currentLight.spill && state.settings?.lightSpill !== false);
    }
    syncBottomLightState();
  }
  if (state.settings?.light !== false && !currentLight) {
    if (state.ai?.pending?.length) testLight('permission');
    else if (state.ai?.sessions?.some((session) => session.status === 'working')) testLight('agentWorking');
    else if (state.settings?.musicActivity && state.media?.status === 'playing') testLight('music');
  }
  refreshLightMotion();
}

/** Cambia el color de la luz inferior sin reiniciar el efecto en cada aviso. */
function syncAura(name, color, enabled) {
  const scene = name === 'music' ? 'music' : name === 'volume' ? 'volume'
    : ['agentWorking', 'aiWorking'].includes(name) ? 'agent' : 'notice';
  lightEl.dataset.scene = scene;
  spillEl.dataset.scene = scene;
  spillEl.style.setProperty('--spill-color', color);
  if (scene === 'agent') {
    lightEl.style.setProperty('--agent-color', color);
    spillEl.style.setProperty('--agent-color', color);
    $('stage')?.style?.setProperty('--agent-color', color);
  } else {
    $('stage')?.style?.removeProperty('--agent-color');
  }
  spillEl.dataset.active = String(enabled);
  refreshLightMotion();
}

function revealAura() {
  auraReveal?.cancel();
  if (!spillRimEl || spillEl?.dataset.active !== 'true' || lightSuspended()) return;
  auraReveal = animate(spillRimEl, [
    { opacity: 0, transform: 'scaleX(.58)', easing: cssEasing('--spring-smooth') },
    { opacity: 1, transform: 'scaleX(1)', offset: .48 },
    {},
  ], { duration: 700 * flowScale, easing: 'ease-out' });
  if (['agentDone', 'claudeDone', 'autoApproved', 'focusDone'].includes(currentLight?.name)) rippleAura(spillField);
}

function lightSuspended() {
  return Boolean(document.hidden || fullscreenHidden || paused);
}

/** La IA ocupa la isla principal; la música espera hasta que termine. */
function preferredAmbient() {
  return ambientLights.get('agentWorking') || ambientLights.get('aiWorking')
    || ambientLights.get('music') || [...ambientLights.values()].at(-1);
}

function refreshLightMotion() {
  if (!document.documentElement) return;
  const suspended = lightSuspended();
  const stage = $('stage');
  if (stage) stage.dataset.lightSuspended = String(suspended);
  if (suspended || isMotionReduced()) {
    auraReveal?.cancel();
    spillField?.pulse?.cancel();
    voiceField?.pulse?.cancel();
  }
  flowScale = Math.max(0.1, getMotionScale());
  if (haloEl?.dataset.phase === 'listening' && haloEl.dataset.active === 'true') updateListenAnimation();
  refreshSceneFlow();
}

/** Capas de luz ya dibujadas: durante la actividad solo cambian transform/opacity. */
function readAuraField(element) {
  return {
    lobes: [...(element?.querySelectorAll?.('.aura-lobe') || [])],
    filament: element?.querySelector?.('.aura-filament'),
    ripple: element?.querySelector?.('.aura-ripple'),
    pulse: null,
  };
}

function advanceFlow(now) {
  if (flowLastFrame) flowTime += Math.min(100, now - flowLastFrame) / (1000 * flowScale);
  flowLastFrame = now;
  return flowTime;
}

function drawAuraField(field, time, energy, glint = true) {
  if (!field) return;
  field.lobes.forEach((lobe, index) => {
    const phase = time * (0.65 + index * 0.13) + index * 2.1;
    const x = Math.sin(phase) * (10 + energy * 13);
    const y = Math.cos(phase * 0.8) * 2;
    const spread = 0.82 + energy * 0.55 + Math.sin(phase * 0.7) * 0.08;
    lobe.style.transform = `translate3d(${x.toFixed(2)}%, ${y.toFixed(2)}px, 0) scale(${spread.toFixed(3)}, ${(0.85 + energy * 0.3).toFixed(3)})`;
    lobe.style.opacity = (0.3 + energy * (index === 1 ? 0.65 : 0.5)).toFixed(3);
  });
  if (field.filament) {
    field.filament.style.transform = `translate3d(${(Math.sin(time * 0.85) * 160).toFixed(2)}%, 0, 0) scaleX(${(0.7 + energy * 0.5).toFixed(3)})`;
    field.filament.style.opacity = glint ? (0.3 + energy * 0.7).toFixed(3) : '0';
  }
}

function refreshSceneFlow() {
  const voiceActive = haloEl?.dataset.active === 'true';
  const processing = voiceActive && haloEl.dataset.phase === 'processing';
  const name = currentLight?.name;
  const ambient = !voiceActive && spillEl?.dataset.active === 'true' && ['agentWorking', 'aiWorking', 'volume'].includes(name);
  if ((!processing && !ambient) || lightSuspended() || isMotionReduced() || state.settings?.light === false) {
    stopOnBeat('scene-aura');
    return;
  }
  runOnBeat('scene-aura', () => {
    const time = advanceFlow(performance.now());
    const energy = processing ? 0.5 + Math.sin(time * 1.8) * 0.12
      : name === 'volume' ? 0.25 + state.volume.level * 0.6
      : 0.52 + Math.sin(time * 1.1) * 0.1 + Math.sin(time * 2.3) * 0.04;
    drawAuraField(processing ? voiceField : spillField, time, energy,
      processing || name === 'volume' || state.settings.agentSweep === true);
  }, { onStop: () => { flowLastFrame = 0; } });
}

function rippleAura(field) {
  field?.pulse?.cancel();
  if (!field?.ripple || typeof field.ripple.animate !== 'function' || lightSuspended()) return;
  field.pulse = animate(field.ripple, [
    { opacity: 0, transform: 'translateY(-5px) scale(0.35, 0.4)' },
    { opacity: 0.75, transform: 'translateY(1px) scale(0.75, 0.65)', offset: 0.25 },
    { opacity: 0, transform: 'translateY(12px) scale(1.08, 0.9)' },
  ], { duration: 1200 * flowScale, easing: 'ease-out' });
}

/**
 * Reproduce un efecto de luz en la isla.
 * @param {string} effect 'border' | 'breathe' | 'sweep' | 'fill'
 * @param {object} [options]
 * @returns {number|null} ID del efecto o null si fue ignorado por prioridad
 */
export function playLight(effect, options = {}) {
  if (state.settings && state.settings.light === false) return null;
  if (!lightEl || !spillEl) return null;

  const priorityName = options.priority || 'medium';
  const priorityNum = PRIORITIES[priorityName] ?? PRIORITIES.medium;
  const color = options.color || '#3dff8f';
  const durationMs = options.durationMs ?? 1500;
  const spillAllowed = (state.settings && state.settings.lightSpill !== false) && (options.spill !== false);
  const progress = options.progress ?? 100;
  const direction = options.direction || 'ltr';
  const name = options.name || effect;

  if (priorityNum === PRIORITIES.ambient) {
    ambientLights.set(name, { name, effect, color, priority: priorityName, breaths: Number(options.breaths) || 0, spill: options.spill !== false });
    if (currentLight?.priorityNum === PRIORITIES.ambient && preferredAmbient()?.name !== name) return null;
  }

  // Si hay un efecto activo:
  if (currentLight) {
    // Si llega el mismo evento seguido (ej. 5 Ctrl+C en 1s), reiniciamos su temporizador sin parpadear
    if (currentLight.name === name) {
      clearTimeout(currentLight.timer);
      if (Number.isFinite(durationMs) && durationMs > 0) {
        currentLight.timer = setTimeout(() => stopLight(currentLight.id), durationMs);
      }
      currentLight.spill = options.spill !== false;
      currentLight.color = color;
      lightEl.style.setProperty('--light-color', color);
      $('stage')?.style?.setProperty('--light-color', color);
      lightEl.style.setProperty('--light-progress', `${progress}%`);
      syncAura(name, color, spillAllowed);
      return currentLight.id;
    }

    // Si el activo tiene mayor prioridad que el nuevo (número menor = más prioridad), se ignora el nuevo
    if (currentLight.priorityNum < priorityNum) {
      return null;
    }

    clearTimeout(currentLight.timer);
  }

  const id = nextLightId++;
  const effectRecord = {
    id,
    name,
    effect,
    priority: priorityName,
    priorityNum,
    color,
    breaths: Number(options.breaths) || 0,
    spill: options.spill !== false,
    timer: null,
  };

  currentLight = effectRecord;

  // Aplicar variables y estados CSS
  lightEl.style.setProperty('--light-color', color);
  $('stage')?.style?.setProperty('--light-color', color);
  lightEl.style.setProperty('--light-progress', `${progress}%`);
  lightEl.dataset.effect = effect;
  lightEl.dataset.direction = direction;
  lightEl.dataset.active = 'true';
  // Regla de consumo: unas pocas respiraciones y luego quieto. N respiraciones = 2N-1
  // medios ciclos (empieza bajo y acaba en la intensidad plena, sin salto).
  lightEl.dataset.breaths = effectRecord.breaths > 0 ? String(effectRecord.breaths) : '';
  if (effectRecord.breaths > 0) lightEl.style.setProperty('--breath-halves', String(2 * effectRecord.breaths - 1));
  if (effect === 'agent') scheduleAgentSweep();
  else clearAgentSweep();
  if (effect === 'music') syncMusicLight(); // también al volver tras un aviso de más prioridad

  syncAura(name, color, spillAllowed);
  revealAura();

  // Si tiene duración finita, programamos el cierre
  if (Number.isFinite(durationMs) && durationMs > 0) {
    effectRecord.timer = setTimeout(() => {
      stopLight(id);
    }, durationMs);
  }

  return id;
}

/**
 * Detiene un efecto de luz específico o el actual.
 * @param {number} [id] ID del efecto a detener (si se omite, detiene el actual)
 */
export function stopLight(id) {
  if (!currentLight) return;
  if (id && currentLight.id !== id) return;

  clearTimeout(currentLight.timer);
  if (currentLight.priorityNum === PRIORITIES.ambient) ambientLights.delete(currentLight.name);
  currentLight = null;
  clearAgentSweep();
  auraReveal?.cancel();
  spillField?.pulse?.cancel();

  // Tras varios avisos anidados, vuelve la actividad que sigue viva.
  const ambient = preferredAmbient();
  if (ambient) {
    playLight(ambient.effect, {
      name: ambient.name,
      color: ambient.color,
      priority: ambient.priority,
      breaths: ambient.breaths,
      spill: ambient.spill,
      durationMs: Infinity,
    });
    return;
  }

  // Apagar elementos visuales
  if (lightEl) {
    lightEl.dataset.active = 'false';
    lightEl.dataset.effect = '';
  }
  $('stage')?.style?.removeProperty('--light-color');
  $('stage')?.style?.removeProperty('--agent-color');
  if (spillEl) {
    spillEl.dataset.active = 'false';
  }
  refreshLightMotion();
}

/**
 * Catálogo de eventos del documento con sus colores y animaciones exactas.
 */
export const LIGHT_EVENTS = {
  permission: {
    effect: 'breathe',
    color: '#F59E0B',
    priority: 'critical',
    durationMs: Infinity,
    breaths: 4, // 4 respiraciones y se queda fijo hasta que respondas
    spill: true,
  },
  autoApproved: {
    effect: 'border',
    color: '#22C55E',
    priority: 'high',
    durationMs: 900,
    spill: false,
  },
  claudeDone: {
    effect: 'sweep',
    color: '#2DD4BF',
    priority: 'high',
    durationMs: 1500,
    spill: true,
  },
  aiWorking: {
    effect: 'breathe',
    color: '#669dff',
    priority: 'ambient',
    durationMs: Infinity,
    breaths: 3,
    spill: true,
  },
  // La paleta se resuelve según el proveedor al activar el evento.
  agentWorking: {
    effect: 'agent',
    color: '#e99560',
    priority: 'ambient',
    durationMs: Infinity,
    spill: true,
  },
  // F2: al terminar, borde verde agua + un barrido y se apaga (~1,2 s)
  agentDone: {
    effect: 'finish',
    color: '#2DD4BF',
    priority: 'high',
    durationMs: 1200,
    spill: true,
  },
  chargerConnected: {
    effect: 'fill',
    color: '#22C55E',
    priority: 'medium',
    durationMs: 2500,
    progress: 100,
    spill: true,
  },
  chargerDisconnected: {
    effect: 'fill',
    color: '#ffc94d',
    priority: 'medium',
    durationMs: 2000,
    progress: 80,
    spill: false,
  },
  batteryLow: {
    effect: 'breathe',
    color: '#F43F5E',
    priority: 'medium',
    durationMs: 5000,
    spill: true,
  },
  shiftCaps: {
    effect: 'border',
    color: '#ffffff',
    priority: 'medium',
    durationMs: 300,
    spill: false,
  },
  copy: {
    effect: 'sweep',
    color: '#3B82F6',
    priority: 'medium',
    durationMs: 700,
    direction: 'ltr',
    spill: false,
  },
  cut: {
    effect: 'border',
    color: '#FB7185',
    priority: 'medium',
    durationMs: 800,
    spill: true,
  },
  paste: {
    effect: 'sweep',
    color: '#E5E7EB',
    priority: 'medium',
    durationMs: 700,
    direction: 'rtl',
    spill: false,
  },
  volume: {
    effect: 'fill',
    color: '#b9efff',
    priority: 'medium',
    durationMs: 1200,
    progress: 70,
    spill: true,
  },
  focusDone: {
    effect: 'sweep',
    color: '#22C55E',
    priority: 'high',
    durationMs: 1500,
    spill: true,
  },
  waterReminder: {
    effect: 'breathe',
    color: '#38BDF8',
    priority: 'high',
    durationMs: 3000,
    spill: true,
  },
  urgentTask: {
    effect: 'border',
    color: '#F43F5E',
    priority: 'high',
    durationMs: 1500,
    spill: true,
  },
  celebrateWater: {
    effect: 'sweep',
    color: '#06B6D4',
    priority: 'high',
    durationMs: 2000,
    spill: true,
  },
  music: {
    effect: 'music',
    color: 'var(--music-accent, #3dff8f)',
    priority: 'ambient',
    durationMs: Infinity,
    spill: true,
  },
};

/**
 * Permite probar visualmente cualquier evento de la tabla de la Fase 10.
 * @param {string} eventName
 */
export function syncBottomSpill({ active = false, mode = '', provider = '', level = 0, colorA = '', colorB = '' } = {}) {
  const spillBottom = typeof document !== 'undefined' ? document.getElementById('island-bottom-spill') : null;
  if (!spillBottom) return;
  const enabled = Boolean(active) && state.settings?.light !== false && state.settings?.lightSpill !== false;
  spillBottom.dataset.active = enabled ? 'true' : 'false';
  spillBottom.dataset.mode = enabled ? mode : '';
  spillBottom.dataset.provider = enabled ? provider : '';
  if (colorA) spillBottom.style.setProperty('--spill-a', colorA);
  if (colorB) spillBottom.style.setProperty('--spill-b', colorB);
  const clampedLevel = Math.max(0, Math.min(1, Number(level) || 0));
  spillBottom.style.setProperty('--spill-level', clampedLevel.toFixed(3));
  const boost = state.settings?.lightIntensity ? Math.max(0.4, Math.min(2, state.settings.lightIntensity / 100)) : 1;
  spillBottom.style.setProperty('--spill-intensity', boost.toFixed(2));
}

export function syncQuickAiLight(provider = 'gemini', phase = 'idle') {
  const palettes = {
    gemini: ['#669dff', '#8cb6ff'],
    claude: ['#e99560', '#f5b07a'],
    chatgpt: ['#52cfb2', '#a2edcf'],
    local: ['#a0a6fd', '#c2cbff'],
    both: ['#669dff', '#e99560'],
  };
  const p = Object.hasOwn(palettes, provider) ? provider : 'gemini';
  const isError = phase === 'error';
  const [a, b] = isError ? ['#fb9baf', '#ed91af'] : palettes[p];
  const level = phase === 'working' ? 0.92 : phase === 'writing' ? 0.78 : phase === 'done' ? 0.56 : isError ? 0.62 : 0.44;
  const active = canShowAiBottomLight();
  if (!active && canShowVoiceBottomLight()) return;
  syncBottomSpill({
    active,
    mode: `ai-${phase}`,
    provider: p,
    level,
    colorA: a,
    colorB: b,
  });
  if (haloEl && haloCoreEl) {
    if (active && state.settings?.light !== false) {
      haloEl.style.setProperty('--voice-light-color', a);
      haloEl.style.setProperty('--voice-light-side', b);
      haloEl.dataset.phase = isError ? 'error' : phase === 'working' || phase === 'writing' ? 'processing' : phase === 'done' ? 'ready' : 'listening';
      haloEl.dataset.aiPhase = phase;
      haloEl.dataset.active = 'true';
      haloCoreEl.style.opacity = phase === 'working' ? '0.86' : phase === 'writing' ? '0.74' : phase === 'done' ? '0.52' : '0.48';
      haloCoreEl.style.scale = '1';
      refreshLightMotion();
    } else if (!canShowVoiceBottomLight()) {
      haloEl.dataset.active = 'false';
      haloEl.dataset.phase = '';
      delete haloEl.dataset.aiPhase;
      haloEl.style.removeProperty('--voice-light-color');
      haloEl.style.removeProperty('--voice-light-side');
    }
  }
}

export function testLight(eventName) {
  const conf = LIGHT_EVENTS[eventName];
  if (!conf) {
    console.warn(`[light] Evento de luz no reconocido: ${eventName}`);
    return null;
  }
  const options = { ...conf, name: eventName };
  if (eventName === 'agentWorking' || eventName === 'aiWorking') {
    const source = eventName === 'agentWorking'
      ? state.ai?.sessions?.find(session => session.status === 'working')?.source || 'claude'
      : (state.shape === 'ai-input' ? (state.quickProvider || state.chat?.provider) : state.chat?.provider);
    const colors = { claude: '#e99560', both: '#a98bff', chatgpt: '#52cfb2', local: '#a0a6fd' };
    options.color = colors[source] || '#669dff';
  }
  return playLight(conf.effect, options);
}

/**
 * Devuelve el estado actual de la luz activa.
 */
export function getCurrentLight() {
  return currentLight ? { ...currentLight } : null;
}

// -----------------------------------------------------------------------------
// Música: el anillo toma los colores de la carátula. La barra de reproducción
// vive en song-progress.js y funciona también con la iluminación apagada.
// -----------------------------------------------------------------------------

/** Pulso del anillo al cambiar de canción. */
export function syncMusicLight({ trackChanged = false } = {}) {
  if (!lightEl || currentLight?.effect !== 'music') return;
  // Un pulso al cambiar de canción: el anillo se enciende y se calma
  const edge = lightEl.querySelector('.light-outline');
  if (trackChanged && typeof edge?.animate === 'function') animate(edge, [
    { opacity: .5 }, { opacity: 1, offset: .24 }, {},
  ], { duration: 650 * flowScale, easing: 'ease-out' });
  if (trackChanged && currentLight?.name === 'music') revealAura();
}

/** Quita un efecto por nombre, esté activo o guardado como ambiente a restaurar. */
export function stopLightByName(name) {
  ambientLights.delete(name);
  if (currentLight && currentLight.name === name) stopLight();
}

// -----------------------------------------------------------------------------
// F2 · Barrido opcional cada ~15 s mientras trabaja un agente (ajuste "agentSweep").
// Un solo temporizador encadenado; solo existe mientras el efecto 'agent' está activo.
// -----------------------------------------------------------------------------
const AGENT_SWEEP_EVERY_MS = 15000;
const AGENT_SWEEP_DURATION_MS = 1300;

function scheduleAgentSweep() {
  clearAgentSweep();
  if (!(state.settings && state.settings.agentSweep === true) || isMotionReduced()) return;
  agentSweepTimer = setTimeout(() => {
    if (!lightEl || !currentLight || currentLight.effect !== 'agent') return;
    lightEl.dataset.sweep = 'true';
    agentSweepTimer = setTimeout(() => {
      if (lightEl) delete lightEl.dataset.sweep;
      if (currentLight && currentLight.effect === 'agent') scheduleAgentSweep();
    }, AGENT_SWEEP_DURATION_MS);
  }, AGENT_SWEEP_EVERY_MS);
}

function clearAgentSweep() {
  clearTimeout(agentSweepTimer);
  agentSweepTimer = null;
  if (lightEl) delete lightEl.dataset.sweep;
}

// -----------------------------------------------------------------------------
// F1 · Dictado: menta al escuchar, violeta al procesar y menta al quedar listo.
// voice.js llama a startListenHalo() al empezar a grabar, setListenLevel() con cada
// nivel (~10 por segundo) y stopListenHalo() al terminar. Solo corre mientras se graba
// y solo anima opacity y scale de una capa ya dibujada.
// -----------------------------------------------------------------------------
const HALO_ATTACK_MS = 60; // sube rápido...
const HALO_RELEASE_MS = 220; // ...y baja despacio
let haloTarget = 0;
let haloLevel = 0;
let haloLastFrame = 0;

export function startListenHalo() {
  if (!haloEl || !haloCoreEl || (state.settings && state.settings.light === false) || !canShowVoiceBottomLight()) {
    if (!canShowAiBottomLight()) syncBottomSpill({ active: false });
    return;
  }
  haloEl.style.removeProperty('--voice-light-color');
  haloEl.style.removeProperty('--voice-light-side');
  haloEl.dataset.active = 'true';
  haloEl.dataset.phase = 'listening';
  haloTarget = 0;
  haloLevel = 0;
  syncBottomSpill({
    active: true,
    mode: 'voice-listening',
    provider: 'voice',
    level: 0.45,
    colorA: '#70f5cb',
    colorB: '#67d8e8',
  });
  refreshLightMotion();
}

function updateListenAnimation() {
  if (lightSuspended() || isMotionReduced()) {
    stopOnBeat('listen-halo');
    haloCoreEl.style.opacity = '0.55'; // sin animaciones: halo fijo
    haloCoreEl.style.scale = '1';
    const spillBottom = typeof document !== 'undefined' ? document.getElementById('island-bottom-spill') : null;
    if (spillBottom) spillBottom.style.setProperty('--spill-level', '0.500');
    return;
  }
  haloLastFrame = performance.now();
  runOnFrames('listen-halo', (now) => {
    const dt = now - haloLastFrame;
    haloLastFrame = now;
    const tau = haloTarget > haloLevel ? HALO_ATTACK_MS : HALO_RELEASE_MS;
    haloLevel += (haloTarget - haloLevel) * (1 - Math.exp(-dt / tau));
    // El halo de HTML ya no se ve: las luces de la voz las pinta el lienzo (michi-lienzo.js)
    if (islandOnCanvas() || (typeof document !== 'undefined' && document.getElementById?.('island')?.dataset?.michiDraw)) return;
    haloCoreEl.style.opacity = String(0.28 + 0.72 * haloLevel);
    haloCoreEl.style.scale = String(0.94 + 0.08 * haloLevel);
    const spillBottom = typeof document !== 'undefined' ? document.getElementById('island-bottom-spill') : null;
    if (spillBottom) spillBottom.style.setProperty('--spill-level', Math.min(1, 0.42 + 0.58 * haloLevel).toFixed(3));
    drawAuraField(voiceField, advanceFlow(now), haloLevel);
  }, { onStop: () => { flowLastFrame = 0; } });
}

/** level: 0 (silencio) a 1 (voz fuerte). El habla normal llega baja, así que se amplifica. */
export function setListenLevel(level) {
  haloTarget = Math.min(1, Math.max(0, (Number(level) || 0) * 1.6));
}

export function stopListenHalo() {
  stopOnBeat('listen-halo');
  haloTarget = 0;
  voiceField?.pulse?.cancel();
  if (haloEl) {
    haloEl.dataset.active = 'false'; // se apaga con el fundido de 300 ms del CSS
    haloEl.dataset.phase = '';
  }
  if (canShowAiBottomLight()) {
    const phase = state.quickPhase || document.getElementById('ai-input-view')?.dataset?.phase || (state.chat?.busy ? 'working' : 'idle');
    syncQuickAiLight(state.quickProvider || state.chat?.provider || 'gemini', phase);
  } else {
    syncBottomSpill({ active: false });
  }
  refreshLightMotion();
}

/** La transcripción comparte el reloj de la luz; el resultado emite un solo pulso. */
export function showVoiceLight(phase) {
  if (!haloEl || !haloCoreEl || state.settings?.light === false || !canShowVoiceBottomLight()) {
    if (!canShowAiBottomLight()) syncBottomSpill({ active: false });
    if (haloEl && !canShowAiBottomLight()) {
      haloEl.dataset.active = 'false';
      haloEl.dataset.phase = '';
    }
    return;
  }
  stopOnBeat('listen-halo');
  haloEl.style.removeProperty('--voice-light-color');
  haloEl.style.removeProperty('--voice-light-side');
  haloEl.dataset.phase = phase;
  haloEl.dataset.active = 'true';
  haloCoreEl.style.opacity = '0.72';
  haloCoreEl.style.scale = '1';
  const palette = {
    listening: ['#70f5cb', '#67d8e8', 0.64],
    processing: ['#8fb4ff', '#b79eff', 0.68],
    ready: ['#70f5cb', '#a2f6d9', 0.56],
    error: ['#ff7b72', '#ff9b75', 0.54],
  }[phase] || ['#70f5cb', '#67d8e8', 0.58];
  syncBottomSpill({
    active: true,
    mode: `voice-${phase}`,
    provider: 'voice',
    level: palette[2],
    colorA: palette[0],
    colorB: palette[1],
  });
  refreshLightMotion();
  if (phase === 'ready') rippleAura(voiceField);
}
