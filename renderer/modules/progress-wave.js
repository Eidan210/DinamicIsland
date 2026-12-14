// =============================================================================
//  renderer/modules/progress-wave.js — La ola de la parte ya escuchada
// -----------------------------------------------------------------------------
//  Una sola animación de compositor (translate) que desliza un periodo de la ola
//  en bucle. Sin bucles de fotogramas ni lecturas de geometría: en pausa, al
//  arrastrar o con la pestaña oculta se queda quieta donde estaba, y con
//  movimiento reducido no se mueve nunca. El aplanado de la ola lo hace el CSS.
// =============================================================================

export const WAVE_PERIOD_PX = 20;
export const WAVE_LOOP_MS = 1400;

export function createProgressWave(line) {
  let effect = null;
  function sync({ moving }) {
    if (!line || typeof line.animate !== 'function') return;
    if (!moving) {
      if (effect && effect.playState === 'running') effect.pause();
      return;
    }
    if (!effect) {
      effect = line.animate(
        [{ translate: '0 0' }, { translate: `${WAVE_PERIOD_PX}px 0` }],
        { duration: WAVE_LOOP_MS, iterations: Infinity, easing: 'linear' },
      );
    } else if (effect.playState !== 'running') {
      effect.play();
    }
  }
  function cancel() { effect?.cancel(); effect = null; }
  return { sync, cancel };
}
