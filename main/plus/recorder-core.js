// =============================================================================
//  main/plus/recorder-core.js — Grabador de pantalla (Premium): lo que no es Electron
// =============================================================================

'use strict';

const MAX_BYTES = 4 * 1024 ** 3; // 4 GB por grabación
const ARM_MS = 15 * 1000; // la puerta para capturar se cierra sola

const pad = (n) => String(n).padStart(2, '0');

/** «Grabación 2026-12-12 00-30-12.webm» (sin dos puntos: Windows no los admite). */
function fileName(date = new Date()) {
  return `Grabación ${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}.webm`;
}

/** 75 s → «1:15»; 3 725 s → «1:02:05». */
function formatElapsed(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

const MIMES = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
function pickMime(isSupported) {
  return MIMES.find((type) => { try { return isSupported(type); } catch { return false; } }) || 'video/webm';
}

function sizeText(bytes) {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1).replace('.', ',')} GB`;
  return `${Math.max(1, Math.round(bytes / 1e6))} MB`;
}

function savedMessage(name, ms, bytes) {
  return { title: 'Grabación guardada', text: `${name} · ${formatElapsed(ms)} · ${sizeText(bytes)}, en la carpeta Vídeos\\Michi` };
}

module.exports = { MAX_BYTES, ARM_MS, fileName, formatElapsed, pickMime, sizeText, savedMessage };
