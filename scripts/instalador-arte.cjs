// =============================================================================
//  scripts/instalador-arte.cjs — Los dibujos que el instalador lleva ya hechos
// -----------------------------------------------------------------------------
//  npm run installer:art
//  Pinta con el mismo dibujo de la app (renderer/vendor/michi-isla.js y
//  michi-gatito.js) y guarda:
//    installer/recursos/muestras.bin  las cuatro islas que salen de la caja
//    installer/recursos/michi.txt     las poses del gatito, en letras
//    assets/icon.png                  el icono: la cara de Michi
//  Solo hace falta volver a correrlo si cambia el dibujo de la isla o el gatito.
// =============================================================================

'use strict';

const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const root = path.resolve(__dirname, '..');
const out = path.join(root, 'installer', 'recursos');
// los mismos nombres y el mismo orden que Muestras en installer/Caja.cs
const SAMPLES = [['musicaAbierta', 2.35], ['focoVivo', 2.35], ['iaRapida', 4], ['dictado', 2.35]];
const SCALE = 1.5;
const POSES = ['sentado', 'saludando', 'acostado', 'durmiendo', 'caminando_1', 'caminando_2', 'caminando_3', 'caminando_4'];

/** Corre dentro de la página: pinta cada cuadro (30 por segundo, a SCALE veces su tamaño) sobre negro. */
async function paintSamples(samples, scale) {
  await document.fonts.load('600 16px Inter');
  await document.fonts.ready;
  const M = window.MichiIsla;
  M.SHAPES.gota = { w: 22, h: 22, r: 11 };
  const result = [];
  const toBase64 = (bytes) => { let text = ''; for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768)); return btoa(text); };
  for (const [state, length] of samples) {
    const { w, h } = M.SHAPES[state];
    const canvas = document.createElement('canvas');
    canvas.width = w * scale;
    canvas.height = h * scale;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const island = new M.Island({ top: 0 });
    island.cx = 0;
    const data = island.data;
    const frames = [];
    let end = null;
    // el mismo reloj que Caja.PasoMuestra: 60 pasos por segundo, se guarda uno de cada dos
    for (let step = 1; end === null || step <= end; step++) {
      const before = (step - 1) / 60, t = step / 60, at = (x) => before < x && t >= x;
      island.step(1 / 60);
      if (island.state === 'musicaAbierta') data.songPos = 84 + t;
      if (island.state === 'focoVivo') { data.liveT = t - 0.34; data.timerLeft = 1452 - t; data.timerFrac = 0.62 - t * 0.0007; }
      if (at(0.10)) { island.state = 'gota'; island.prev = null; island.snap(22, 22, 11); }
      if (at(0.34)) { island.set(state); data.qaAt = island.t - 0.6; }
      if (end === null && t > length) { island.set('gota'); end = step + 14; } // al cerrarse, lo que había se va en 0,2 s
      if (step % 2) continue;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(scale, 0, 0, scale, w * scale / 2, 0);
      island.draw(ctx);
      frames.push(toBase64(ctx.getImageData(0, 0, canvas.width, canvas.height).data));
    }
    result.push({ w, h, wide: canvas.width, high: canvas.height, frames });
  }
  return result;
}

/** El icono: la cabeza de Michi sobre la isla negra, con una luz cálida detrás. */
function paintIcon() {
  const size = 512, k = size / 256, canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.scale(k, k);
  ctx.translate(8, 8); // un respiro alrededor, como el icono anterior
  ctx.scale(240 / 256, 240 / 256);
  window.MichiIsla.squirclePath(ctx, 0, 0, 256, 256, 60, 0.6);
  ctx.clip();
  let shade = ctx.createLinearGradient(0, 0, 0, 256);
  shade.addColorStop(0, '#26262c');
  shade.addColorStop(1, '#050506');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, 256, 256);
  shade = ctx.createRadialGradient(128, 150, 0, 128, 150, 130);
  shade.addColorStop(0, 'rgba(255,154,60,0.55)');
  shade.addColorStop(1, 'rgba(255,154,60,0)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, 256, 256);
  const { palette, poses } = window.MichiKitten, px = 13;
  poses.sentado.slice(0, 12).forEach((row, y) => [...row].forEach((letter, x) => {
    if (letter === '.' || x > 21) return; // sin la punta de la cola
    ctx.fillStyle = letter === 'E' ? '#2a1f1c' : palette[letter];
    ctx.fillRect(128 - 15 * px + x * px, 52 + y * px, px + 0.5, px + 0.5);
  }));
  return canvas.toDataURL('image/png').split(',')[1];
}

/**
 * muestras.bin: 'MUE2', cuántas; por cada una ancho, alto, píxeles de ancho y de alto, cuadros y cuántos bytes ocupa;
 * luego los bytes de cada una, comprimidos de corrido. Un cuadro es el rectángulo que cambia (x, y, ancho, alto) y cuánto
 * cambia cada azul, verde y rojo respecto al cuadro anterior. Así el instalador lo pinta con sumas, sin abrir imágenes.
 */
function pack(samples) {
  const int = (...values) => { const bytes = Buffer.alloc(4 * values.length); values.forEach((value, i) => bytes.writeInt32LE(value, i * 4)); return bytes; };
  const heads = [], bodies = [];
  for (const { w, h, wide, high, frames } of samples) {
    let before = Buffer.alloc(wide * high * 4);
    const parts = [];
    for (const frame of frames) {
      const now = Buffer.from(frame, 'base64');
      let x0 = wide, y0 = high, x1 = 0, y1 = 0;
      for (let y = 0, i = 0; y < high; y++) for (let x = 0; x < wide; x++, i += 4) {
        if (now[i] === before[i] && now[i + 1] === before[i + 1] && now[i + 2] === before[i + 2]) continue;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1);
      }
      if (!x1) x0 = y0 = 0;
      const width = x1 - x0, height = y1 - y0, change = Buffer.alloc(width * height * 3);
      for (let plane = 0, k = 0; plane < 3; plane++) for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const i = (y * wide + x) * 4 + 2 - plane;
        change[k++] = now[i] - before[i];
      }
      parts.push(int(x0, y0, width, height), change);
      before = now;
    }
    const body = zlib.deflateRawSync(Buffer.concat(parts), { level: 9, memLevel: 9 });
    heads.push(int(w, h, wide, high, frames.length, body.length));
    bodies.push(body);
  }
  return Buffer.concat([Buffer.from('MUE2'), int(samples.length), ...heads, ...bodies]);
}

async function main() {
  await app.whenReady();
  const page = new BrowserWindow({ show: false, webPreferences: { contextIsolation: false, sandbox: true } });
  await page.loadURL('about:blank');
  const run = (code) => page.webContents.executeJavaScript(code);
  const font = fs.readFileSync(path.join(root, 'assets', 'fonts', 'InterVariable.woff2')).toString('base64');
  await run(`{ const f = new FontFace('Inter', 'url(data:font/woff2;base64,${font})', { weight: '100 900' }); document.fonts.add(f); f.load(); } 0`);
  for (const file of ['michi-gatito.js', 'michi-isla.js']) await run(`${fs.readFileSync(path.join(root, 'renderer', 'vendor', file), 'utf8')}\n0`);
  fs.mkdirSync(out, { recursive: true });
  const samples = pack(await run(`(${paintSamples})(${JSON.stringify(SAMPLES)}, ${SCALE})`));
  fs.writeFileSync(path.join(out, 'muestras.bin'), samples);
  const kitten = require(path.join(root, 'renderer', 'vendor', 'michi-gatito.js'));
  fs.writeFileSync(path.join(out, 'michi.txt'), POSES.map((pose) => `${pose}\n${kitten.poses[pose].join('\n')}\n`).join(''));
  fs.writeFileSync(path.join(root, 'assets', 'icon.png'), Buffer.from(await run(`(${paintIcon})()`), 'base64'));
  console.log(`muestras.bin: ${(samples.length / 1048576).toFixed(2)} MB`);
}

main().then(() => app.exit(0), (error) => { console.error(error); app.exit(1); });
