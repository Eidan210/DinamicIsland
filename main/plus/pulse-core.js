// =============================================================================
//  main/plus/pulse-core.js — La isla al ritmo de la música: reglas sin Electron
// -----------------------------------------------------------------------------
//  El WinHelper (MusicPulseModule.cs) resume lo que suena en cuatro bandas, un
//  nivel y un golpe de graves. Aquí decidimos cuándo hay que escuchar y
//  limpiamos lo que llega antes de pasárselo a la isla.
// =============================================================================

'use strict';

const BANDS = 4;

const unit = value => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(1, Math.max(0, Math.round(number * 1000) / 1000)) : 0;
};

/** Un cuadro del helper → { bands:[4], level, beat } o null si no sirve. */
function cleanFrame(message) {
  if (!message || typeof message !== 'object' || !Array.isArray(message.bands)) return null;
  const bands = Array.from({ length: BANDS }, (_, index) => unit(message.bands[index]));
  return { bands, level: unit(message.level), beat: message.beat === true };
}

/** ¿Hay que escuchar? Solo Premium, en Windows, con el ajuste encendido y la isla pidiéndolo. */
function shouldListen({ wanted, premium, enabled, platform, helperReady }) {
  return Boolean(wanted && premium && enabled && platform === 'win32' && helperReady);
}

module.exports = { BANDS, cleanFrame, shouldListen };
