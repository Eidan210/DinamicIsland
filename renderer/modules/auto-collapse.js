// =============================================================================
//  renderer/modules/auto-collapse.js — El panel se cierra solo si no lo usas
// -----------------------------------------------------------------------------
//  Con el panel abierto, cada movimiento, clic, tecla o rueda dentro de la
//  ventana cuenta como uso. Tras `autoCollapseSeconds` sin uso (60 s por
//  defecto, 0 = nunca) el panel se repliega. En los últimos 10 s aparece una
//  línea fina abajo que se va acortando: cualquier uso la quita y reinicia la
//  cuenta.
//
//  No se cierra mientras esperas una decisión de permiso, escribes en un campo,
//  hay un diálogo abierto, arrastras archivos, dictas o el puntero está sobre
//  la isla.
//
//  Coste: un solo temporizador. Los eventos solo apuntan la hora del último
//  uso; el temporizador comprueba esa hora cuando vence y se vuelve a armar.
// =============================================================================

export const WARNING_MS = 10_000;

/**
 * Lógica pura, con reloj y temporizadores inyectados para poder probarla.
 * @param {object} deps
 * @param {() => number} deps.now
 * @param {(fn: () => void, ms: number) => any} deps.setTimer
 * @param {(id: any) => void} deps.clearTimer
 * @param {() => number} deps.getSeconds   segundos sin uso hasta cerrar (0 = nunca)
 * @param {() => boolean} deps.isBusy       ¿hay algo que impide cerrar ahora?
 * @param {(remainingMs: number) => void} deps.warn  muestra la línea de aviso
 * @param {() => void} deps.clearWarning
 * @param {() => void} deps.collapse
 */
export function createAutoCollapse({ now, setTimer, clearTimer, getSeconds, isBusy, warn, clearWarning, collapse }) {
  let timer = null;
  let lastUse = 0;
  let open = false;
  let warning = false;

  const limitMs = () => Math.max(0, Number(getSeconds()) || 0) * 1000;

  function hideWarning() {
    if (!warning) return;
    warning = false;
    clearWarning();
  }

  function arm(at) {
    if (timer !== null) clearTimer(timer);
    timer = setTimer(check, Math.max(0, at - now()));
  }

  function check() {
    timer = null;
    if (!open) return;
    const limit = limitMs();
    if (!limit) {
      hideWarning();
      return;
    }
    const time = now();
    if (isBusy()) {
      lastUse = time;
      hideWarning();
      arm(time + limit - Math.min(WARNING_MS, limit));
      return;
    }
    const warnAt = lastUse + limit - Math.min(WARNING_MS, limit);
    const closeAt = lastUse + limit;
    if (time < warnAt) {
      hideWarning();
      arm(warnAt);
    } else if (time < closeAt) {
      if (!warning) {
        warning = true;
        warn(closeAt - time);
      }
      arm(closeAt);
    } else {
      hideWarning();
      open = false;
      collapse();
    }
  }

  return {
    /** El panel se acaba de abrir (o cambió el ajuste con el panel abierto). */
    start() {
      open = true;
      lastUse = now();
      hideWarning();
      const limit = limitMs();
      if (!limit) {
        if (timer !== null) clearTimer(timer);
        timer = null;
        return;
      }
      arm(lastUse + limit - Math.min(WARNING_MS, limit));
    },
    /** El panel se cerró: no queda nada pendiente. */
    stop() {
      open = false;
      if (timer !== null) clearTimer(timer);
      timer = null;
      hideWarning();
    },
    /** Uso del panel. Barato: se llama en cada movimiento del ratón. */
    touch() {
      if (!open) return;
      lastUse = now();
      if (warning) {
        hideWarning();
        arm(lastUse + limitMs() - Math.min(WARNING_MS, limitMs()));
      }
    },
    isWarning: () => warning,
  };
}

/** ¿Hay un campo de texto con el foco dentro del panel? */
function isTypingIn(root) {
  const active = root?.ownerDocument?.activeElement;
  if (!(active instanceof HTMLElement) || !root.contains(active)) return false;
  return active.isContentEditable || active.matches('textarea, input:not([type="button"], [type="checkbox"], [type="radio"], [type="range"]), select');
}

/**
 * Conecta la lógica con la isla real.
 * @param {object} options
 * @param {HTMLElement} options.island
 * @param {object} options.state
 * @param {(listener: (expanded: boolean) => void) => void} options.onPanelChange
 * @param {() => void} options.collapse
 */
export function initAutoCollapse({ island, state, onPanelChange, collapse }) {
  if (!island) return null;
  const doc = island.ownerDocument;
  const line = doc.createElement('span');
  line.className = 'collapse-countdown';
  line.setAttribute('aria-hidden', 'true');
  island.append(line);

  const controller = createAutoCollapse({
    now: () => performance.now(),
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: id => clearTimeout(id),
    getSeconds: () => state.settings?.autoCollapseSeconds ?? 60,
    isBusy: () => Boolean(
      state.dialogOpen
      || state.chat?.busy // la IA piensa o responde: el rato sin uso cuenta desde que termina
      || state.fileDrag
      || island.dataset.decision === 'true'
      || ['recording', 'listening', 'transcribing'].includes(state.voice?.status)
      || island.matches(':hover')
      || doc.querySelector('dialog[open], [popover]:popover-open')
      || isTypingIn(island)
    ),
    warn: remaining => {
      line.style.setProperty('--collapse-remaining', `${Math.round(remaining)}ms`);
      island.dataset.autoCollapse = 'soon';
    },
    clearWarning: () => {
      delete island.dataset.autoCollapse;
    },
    collapse,
  });

  const touch = () => controller.touch();
  for (const type of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'focusin']) {
    doc.addEventListener(type, touch, { passive: true, capture: true });
  }
  onPanelChange(expanded => (expanded ? controller.start() : controller.stop()));
  return controller;
}
