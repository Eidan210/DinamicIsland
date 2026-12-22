// =============================================================================
//  renderer/modules/timbre.js — El timbre de los temporizadores y las alarmas
// -----------------------------------------------------------------------------
//  Tres notas de campanita, hechas con WebAudio (sin archivos de sonido), que se
//  repiten al mismo compás que la vibración de la isla. Empieza flojito y sube.
//  Se programa por tandas en el reloj del audio y cada tanda avisa al acabar: los
//  setTimeout de una página que no se ve van frenados y el timbre se cortaría.
//  Al callar se cierra el audio del todo: en reposo no queda nada encendido.
// =============================================================================

/** Un compás (s): lo que tarda en repetirse el timbre y la vibración (michi-lienzo.js). */
export const BEAT = 1.6;
const BEATS = 4; // compases por tanda
const NOTES = [[0, 1046.5], [0.14, 1318.5], [0.28, 1568]]; // do, mi, sol
const TONES = [[1, 1], [2, 0.2], [3, 0.05]]; // la nota y sus armónicos: suena a campana y no a pitido
const SOFT = 0.1;
const LOUD = 0.3;
const RISE = 10; // compases hasta el volumen final

export function createChime(AudioClass = window.AudioContext) {
  let ctx = null;
  let master = null;
  let beat = 0;
  let nextAt = 0;
  let muted = false;

  function note(at, frequency, volume) {
    const env = ctx.createGain();
    env.connect(master);
    env.gain.setValueAtTime(0.0001, at);
    env.gain.exponentialRampToValueAtTime(volume, at + 0.006);
    env.gain.exponentialRampToValueAtTime(0.0001, at + 0.95);
    let last = null;
    for (const [times, level] of TONES) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = frequency * times;
      gain.gain.value = level;
      osc.connect(gain).connect(env);
      osc.start(at);
      osc.stop(at + 1);
      last = osc;
    }
    return last;
  }

  /** Programa una tanda; al apagarse su última nota se programa la siguiente (aún queda más de medio compás). */
  function batch() {
    const mine = ctx;
    let last = null;
    for (let i = 0; i < BEATS; i++, beat++) {
      const at = nextAt + i * BEAT;
      const volume = SOFT + (LOUD - SOFT) * Math.min(1, beat / RISE);
      for (const [delay, frequency] of NOTES) last = note(at + delay, frequency, volume);
    }
    nextAt += BEATS * BEAT;
    last.onended = () => { if (ctx === mine) batch(); };
  }

  function start() {
    if (ctx || typeof AudioClass !== 'function') return;
    try {
      ctx = new AudioClass({ latencyHint: 'playback' });
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 1;
      master.connect(ctx.destination);
      void ctx.resume?.();
      beat = 0;
      nextAt = ctx.currentTime + 0.05;
      batch();
    } catch (error) {
      console.warn('No se pudo hacer sonar el temporizador.', error);
      stop();
    }
  }

  function stop() {
    if (!ctx) return;
    const closing = ctx;
    ctx = null;
    // un respiro para que no haga «clic» al cortarse
    try { master.gain.setTargetAtTime(0, closing.currentTime, 0.03); } catch {}
    setTimeout(() => { void closing.close?.().catch?.(() => {}); }, 160);
  }

  /** Calla un momento sin perder el compás: mientras hablas (dictado, «Hey Michi») el micrófono no lo oye. */
  function mute(value) {
    muted = Boolean(value);
    if (ctx) master.gain.setTargetAtTime(muted ? 0 : 1, ctx.currentTime, 0.04);
  }

  return { start, stop, mute, get playing() { return Boolean(ctx); } };
}
