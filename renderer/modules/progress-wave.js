// =============================================================================
//  renderer/modules/progress-wave.js — La ola de la parte ya escuchada
// -----------------------------------------------------------------------------
//  Una animación de compositor (translate) por capa que desliza un periodo de la
//  ola en bucle; la capa de detrás va más lenta para dar profundidad. Sin bucles de fotogramas ni lecturas de geometría: en pausa, al
//  arrastrar o con la pestaña oculta se queda quieta donde estaba, y con
//  movimiento reducido no se mueve nunca. El aplanado de la ola lo hace el CSS.
// =============================================================================

export const WAVE_PERIOD_PX = 24;
export const WAVE_LOOP_MS = 2600;
export const WAVE_BACK = { period: 36, ms: 4200 };

export function createProgressWave(line, { period = WAVE_PERIOD_PX, ms = WAVE_LOOP_MS } = {}) {
  let effect = null;
  function sync({ moving }) {
    if (!line || typeof line.animate !== 'function') return;
    if (!moving) {
      if (effect && effect.playState === 'running') effect.pause();
      return;
    }
    if (!effect) {
      effect = line.animate(
        [{ translate: '0 0' }, { translate: `${period}px 0` }],
        { duration: ms, iterations: Infinity, easing: 'linear' },
      );
    } else if (effect.playState !== 'running') {
      effect.play();
    }
  }
  function cancel() { effect?.cancel(); effect = null; }
  return { sync, cancel };
}
