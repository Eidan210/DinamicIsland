// =============================================================================
//  main/diag-log.js — registro corto para diagnosticar (micrófono, Hey Michi…)
// -----------------------------------------------------------------------------
//  Guarda en <datos de Michi>/logs/michi.log los avisos del ayudante de Windows
//  y los errores de voz. No guarda lo que dices ni lo que escribes: solo qué
//  parte falló. El archivo no pasa de ~512 KB (al llenarse se guarda como .old).
// =============================================================================

'use strict';

const fs = require('node:fs');
const path = require('node:path');

const MAX_BYTES = 512 * 1024;
let file = '';

function logFile() {
  if (file) return file;
  try {
    const { app } = require('electron');
    file = path.join(app.getPath('userData'), 'logs', 'michi.log');
  } catch {
    file = '';
  }
  return file;
}

/** Añade una línea con la hora: diag('voz', 'texto'). Nunca lanza errores. */
function diag(area, text) {
  const target = logFile();
  if (!target) return;
  try {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    try { if (fs.statSync(target).size > MAX_BYTES) fs.renameSync(target, `${target}.old`); } catch {}
    const line = `${new Date().toISOString()} [${area}] ${String(text).replace(/\s+/g, ' ').trim().slice(0, 600)}\n`;
    fs.appendFileSync(target, line, 'utf8');
  } catch {}
}

module.exports = { diag, logFile };
