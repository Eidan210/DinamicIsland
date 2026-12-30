// =============================================================================
//  renderer/modules/utils.js — Pequeñas utilidades que usan todos los módulos
// =============================================================================

// Curvas de animación calibradas estilo Apple / Cou Cou (EDO Spring(0.4, 0.8) 510ms y Spring(0.3, 0.8) 380ms).
export const SPRING = 'linear(0, 0.0245, 0.0862, 0.1705, 0.2666, 0.3663, 0.4638, 0.5554, 0.6387, 0.7125, 0.7763, 0.8304, 0.8753, 0.9118, 0.941, 0.9637, 0.9809, 0.9936, 1.0026, 1.0087, 1.0124, 1.0144, 1.0151, 1.0149, 1.0141, 1.0129, 1.0115, 1.0099, 1.0085, 1.007, 1.0057, 1.0046, 1.0036, 1.0027, 1)';
export const SPRING_POP = 'linear(0, 0.0398, 0.1347, 0.2565, 0.3858, 0.5101, 0.6224, 0.7189, 0.7987, 0.8624, 0.9115, 0.9482, 0.9744, 0.9924, 1.004, 1.0108, 1.0141, 1.0152, 1.0147, 1.0133, 1.0115, 1.0095, 1.0076, 1.0059, 1.0044, 1.0032, 1)';

const motionDefaults = new WeakMap();
const activeEffects = new Set();

function readMotionToken(name) {
  const root = document.documentElement;
  // Los valores de la hoja son constantes. Un ajuste de depuración en línea
  // puede cambiar al vuelo y conserva la resolución de variables de CSS.
  if (root.style?.getPropertyValue?.(name)) return getComputedStyle(root).getPropertyValue(name).trim();
  let defaults = motionDefaults.get(root);
  if (!defaults) motionDefaults.set(root, defaults = new Map());
  if (!defaults.has(name)) defaults.set(name, getComputedStyle(root).getPropertyValue(name).trim());
  return defaults.get(name);
}

function resolveCssEasing(nameOrValue, depth = 0, visited = new Set()) {
  const raw = typeof nameOrValue === 'string' ? nameOrValue.trim() : '';
  if (!raw) return '';
  let value = raw;
  if (raw.startsWith('--')) {
    if (visited.has(raw) || depth >= 8) return '';
    visited.add(raw);
    value = readMotionToken(raw);
    if (!value) return '';
  }
  if (value.startsWith('var(--')) {
    if (depth >= 8 || !value.endsWith(')')) return '';
    const inner = value.slice(4, -1);
    const comma = inner.indexOf(',');
    const ref = (comma === -1 ? inner : inner.slice(0, comma)).trim();
    const fallback = comma === -1 ? '' : inner.slice(comma + 1).trim();
    const resolved = resolveCssEasing(ref, depth + 1, visited);
    if (resolved) return resolved;
    if (!fallback) return '';
    return fallback.startsWith('var(--')
      ? resolveCssEasing(fallback, depth + 1, visited)
      : fallback;
  }
  return value;
}

/**
 * Una curva de muelle de motion-tokens.css (p. ej. '--spring-island-open'), para usarla en
 * animate(). Son curvas linear() largas: así solo están escritas en un sitio.
 */
export function cssEasing(name) {
  return resolveCssEasing(name) || SPRING;
}

/**
 * ¿Hay que animar? Lo decide el ajuste "animations" (motion.js lo pone en
 * <html data-reduce-motion>): por defecto se anima siempre, aunque Windows
 * tenga apagados los "Efectos de animación".
 */
export function isMotionReduced() {
  const dataset = document.documentElement.dataset;
  return dataset?.reduceMotion === 'true' || dataset?.animations === 'off';
}

/**
 * Devuelve el factor de escala de movimiento actual (--motion-scale).
 * 1 = normal, 4 = cámara lenta, 0 = animaciones reducidas o apagadas.
 */
export function getMotionScale() {
  if (typeof document === 'undefined') return 1;
  if (isMotionReduced() || document.hidden || document.documentElement.dataset?.animationSuspended === 'true') return 0;
  const val = parseFloat(readMotionToken('--motion-scale'));
  return Number.isFinite(val) ? val : 1;
}

/** Atajo para buscar un elemento por su id. */
export const $ = (id) => document.getElementById(id);

export function bindSegmentKeys(buttons, activate) {
  buttons.forEach((button, index) => {
    button.addEventListener('keydown', (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      let next;
      if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = buttons.length - 1;
      else if (event.key === 'ArrowRight') next = (index + 1) % buttons.length;
      else if (event.key === 'ArrowLeft') next = (index - 1 + buttons.length) % buttons.length;
      else return;
      event.preventDefault();
      event.stopPropagation();
      activate(buttons[next]);
      buttons[next].focus({ preventScroll: true });
    });
  });
}

export function syncSegmentTabs(buttons, name) {
  buttons.forEach((button) => {
    const active = button.dataset.segment === name;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-selected', String(active));
    button.tabIndex = active ? 0 : -1;
    const target = $(button.getAttribute('aria-controls'));
    if (!target) return;
    target.inert = !active;
    target.setAttribute('aria-hidden', String(!active));
  });
}

/**
 * Lanza una animación con la Web Animations API (como un @keyframes de CSS,
 * pero desde JS). No hace nada si las animaciones están desactivadas.
 * @returns {Animation | null}
 */
export function animate(element, keyframes, options) {
  if (!element || !getMotionScale()) return null;
  const effect = element.animate(keyframes, options);
  if (effect?.addEventListener) {
    activeEffects.add(effect);
    const remove = () => activeEffects.delete(effect);
    effect.addEventListener('finish', remove, { once: true });
    effect.addEventListener('cancel', remove, { once: true });
  }
  return effect;
}

/** Asienta los gestos en curso al ocultar la app o apagar el movimiento. */
export function finishMotion() {
  for (const effect of [...activeEffects]) {
    if (effect.playState === 'running' || effect.pending) {
      try { effect.finish(); }
      catch { try { effect.cancel(); } catch {} }
    }
  }
  activeEffects.clear();
}

/** Un efecto por elemento. Cambiar de vista libera todas las piezas del grupo. */
export function createMotionGroup() {
  const effects = new Map();
  return {
    play(element, keyframes, options) {
      effects.get(element)?.cancel();
      const effect = animate(element, keyframes, options);
      if (!effect) return;
      effects.set(element, effect);
      effect.onfinish = effect.oncancel = () => {
        if (effects.get(element) === effect) effects.delete(element);
      };
    },
    cancel() {
      for (const effect of effects.values()) effect.cancel();
      effects.clear();
    },
  };
}

/** Cambia el texto solo si es distinto (cada cambio obliga a redibujar). */
export function setText(element, text) {
  if (element.textContent !== text) element.textContent = text;
}

/**
 * Cambia un texto con números haciendo "rodar" los caracteres que cambian,
 * como los temporizadores del iPhone ("24:59" → "24:58": solo rueda el 9→8).
 * countDown: true → ruedan hacia abajo (para cuentas atrás o cuando baja).
 * Si cambia la longitud (p. ej. "25:00" → "¡Listo!"), se cambia sin más.
 * Usa SIEMPRE esta función para ese elemento (recuerda el texto anterior).
 */
export function setRollingText(element, text, { countDown, align = 'right' } = {}) {
  const previous = element.dataset.rollText;
  if (previous === text) return;
  element.dataset.rollText = text;
  const before = [...(previous ?? '')];
  const after = [...text];
  if (previous === undefined || isMotionReduced()) {
    element.textContent = text;
    return;
  }

  let isDown = countDown;
  if (isDown === undefined) {
    const numPrev = parseFloat(previous.replace(/[^\d.-]/g, ''));
    const numNext = parseFloat(text.replace(/[^\d.-]/g, ''));
    if (!Number.isNaN(numPrev) && !Number.isNaN(numNext)) {
      isDown = numNext < numPrev;
    } else {
      isDown = false;
    }
  }

  const hasDigits = /\d/.test(text) && /\d/.test(previous);
  if (before.length !== after.length && (!hasDigits || align !== 'right')) {
    element.textContent = text;
    return;
  }

  const offset = before.length - after.length;
  element.replaceChildren(
    ...after.map((char, index) => {
      const beforeIndex = index + offset;
      const prevChar = beforeIndex >= 0 && beforeIndex < before.length ? before[beforeIndex] : undefined;
      if (char === prevChar) return char;
      const span = document.createElement('span');
      span.className = isDown ? 'roll-down' : 'roll-up';
      span.textContent = char;
      return span;
    })
  );
}

/**
 * Crea un rodillo numérico reutilizable (estilo cuentakilómetros) para reloj,
 * porcentajes y temporizadores.
 */
export function createNumberRoller(element, options = {}) {
  if (element) element.style.fontVariantNumeric = 'tabular-nums';
  return {
    set(value, opt = {}) {
      setRollingText(element, String(value), { ...options, ...opt });
    },
    getElement() {
      return element;
    },
  };
}

/** 1499000 ms → "24:59" (cuenta atrás del Pomodoro) */
export function formatCountdown(ms) {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/** 83.4 s → "1:23"; 3725 s → "1:02:05" (tiempos de canciones) */
export function formatTime(totalSeconds) {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = String(seconds % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/** plural(1, 'sesión', 'sesiones') → "1 sesión" */
export function plural(count, singular, pluralWord) {
  return `${count} ${count === 1 ? singular : pluralWord}`;
}

export function capitalize(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Para una fila que se desplaza a los lados: marca si hay más contenido a la
 * izquierda (data-more-before) o a la derecha (data-more-after), y el CSS
 * difumina ese borde. Devuelve la función que lo revisa (llámala al redibujar).
 */
export function trackScrollEdges(element) {
  const update = () => {
    const max = element.scrollWidth - element.clientWidth;
    element.dataset.moreBefore = String(element.scrollLeft > 2);
    element.dataset.moreAfter = String(element.scrollLeft < max - 2);
  };
  element.addEventListener('scroll', update, { passive: true });
  return update;
}

/** "Control+Alt+3" → "Ctrl+Alt+3" (atajos de settings.json, más cortos para leer). */
export function prettyAccelerator(accelerator) {
  return String(accelerator).replace(/\b(CommandOrControl|CmdOrCtrl|Control)\b/gi, 'Ctrl');
}

/** Resume ids de modelo: "claude-sonnet-4-6[1m]" → "Sonnet 4.6", "gemini-3.8-flash-high" → "Gemini 3.8 Flash". */
export function shortModel(raw) {
  const text = String(raw || '').trim();
  if (!text || text === 'auto') return '';
  const clean = text.replace(/\[.*?\]/g, '').replace(/-\d{8}$/, '');
  const claude = /^claude-(opus|sonnet|haiku|fable)-(\d+)(?:-(\d+))?/i.exec(clean);
  if (claude) {
    const name = capitalize(claude[1].toLowerCase());
    const ver = claude[3] ? `${claude[2]}.${claude[3]}` : claude[2];
    return `${name} ${ver}`;
  }
  const gemini = /^gemini-(.+)$/i.exec(clean);
  if (gemini) {
      const named = /^(?:4-)?(hydrogen|helium|neon|carbon)-(low|medium|high|xhigh)$/i.exec(gemini[1]);
      if (named) return `${capitalize(named[1].toLowerCase())} · ${{ low: 'rápido', medium: 'equilibrado', high: 'alto', xhigh: 'a fondo' }[named[2].toLowerCase()]}`;
    // el último trozo "high/medium/low" es el nivel de esfuerzo, no parte del nombre
    const parts = gemini[1].split('-').filter((w, i, all) => !(i === all.length - 1 && all.length > 1 && /^(low|medium|high|xhigh)$/i.test(w)));
    return `Gemini ${parts.map(capitalize).join(' ')}`;
  }
  return clean;
}
