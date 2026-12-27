// =============================================================================
//  main/relevo.js — El relevo con el instalador
// -----------------------------------------------------------------------------
//  Al terminar de instalar, el instalador deja su isla puesta en su sitio y abre
//  Michi con --relevo=<clave>. Michi avisa cuando la suya ya está lista (.lista),
//  espera a que le den paso (.ya) y solo entonces se muestra: en la pantalla
//  parece siempre la misma isla. Del otro lado está installer/Relevo.cs.
//  Son dos archivos vacíos en la carpeta temporal; si algo falla, Michi se
//  muestra igual a los pocos segundos.
// =============================================================================

'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const LOOK_MS = 40;
const GIVE_UP_MS = 5000; // la animación del instalador dura unos 3 segundos

let waiting = false;
let relayed = false;

/** La ruta de los dos archivos, o null si Michi no lo abrió el instalador. */
function relayFile(argv = process.argv) {
  const key = argv.map((arg) => /^--relevo=([0-9a-f]{32})$/.exec(arg)?.[1]).find(Boolean);
  return key ? path.join(os.tmpdir(), `michi-relevo-${key}`) : null;
}

function announce(file) {
  try { fs.writeFileSync(`${file}.lista`, ''); return true; } catch { return false; }
}

/** Llama a `show` cuando toca mostrarse: enseguida, o cuando el instalador da paso. */
function whenRelayed(show, { argv, now = Date.now } = {}) {
  const file = relayFile(argv);
  if (!file || !announce(file)) { show(); return; }
  waiting = true;
  const start = now();
  const timer = setInterval(() => {
    if (!fs.existsSync(`${file}.ya`) && now() - start < GIVE_UP_MS) return;
    clearInterval(timer);
    waiting = false;
    relayed = true;
    show();
  }, LOOK_MS);
}

/** Michi ya estaba abierto: el instalador no tiene a quién esperar y quita su isla. */
function skipRelay() {
  const file = relayFile();
  if (file) announce(file);
}

module.exports = { relayFile, whenRelayed, skipRelay, isWaiting: () => waiting, wasRelayed: () => relayed };
