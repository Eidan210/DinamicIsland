'use strict';
// Dibuja el cursor de «Usar mi PC» y lo guarda en helpers/WinHelper/ai-cursor.bin (va dentro de WinHelper.exe).
// Solo hace falta si cambias el dibujo:
//   npm install --no-save @napi-rs/canvas
//   node scripts/cursor-ia.cjs            (con --ver, además deja una hoja en out/cursor-ia.png para mirarlo)
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { createCanvas } = require('@napi-rs/canvas');

const DIP = 40, HOT = 4; // lo mismo que AiCursor.cs
const SIZES = [40, 50, 60, 70, 80, 100, 120, 160]; // 100 %, 125 %, 150 %, 175 %, 200 %, 250 %, 300 % y 400 %
// de blanca a colores (0-2), entera (3) y apretada al hacer clic (4-5)
const FRAMES = [{ k: 0.2 }, { k: 0.5 }, { k: 0.82 }, { k: 1 }, { k: 1, press: 0.93 }, { k: 1, press: 0.86 }];

function arrow(c) {
  c.beginPath();
  [[0, 0], [0, 20], [4.7, 15.8], [7.9, 23.2], [11.2, 21.8], [8, 14.6], [14.4, 14.6]].forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.closePath();
}

function draw(side, { k, press = 1 }) {
  const canvas = createCanvas(side, side), c = canvas.getContext('2d'), z = side / DIP, s = (1 + 0.22 * k) * press;
  c.scale(z, z); c.translate(HOT, HOT); c.scale(s, s);
  c.lineJoin = 'round';
  c.shadowColor = 'rgba(0,0,0,0.38)'; c.shadowBlur = 3.4 * z; c.shadowOffsetY = 1.4 * z;
  arrow(c); c.fillStyle = '#fff'; c.fill();
  c.shadowColor = 'transparent';
  if (k < 1) { c.globalAlpha = 1 - k; c.lineWidth = 1.2; c.strokeStyle = '#111'; c.stroke(); }
  c.globalAlpha = k;
  const g = c.createLinearGradient(0, 0, 13, 22);
  g.addColorStop(0, '#FFA45C'); g.addColorStop(0.5, '#FF6A7E'); g.addColorStop(1, '#A66BFF');
  arrow(c); c.fillStyle = g; c.fill();
  c.lineWidth = 1.9; c.strokeStyle = '#fff'; c.stroke();
  return canvas;
}

const int = (n) => { const b = Buffer.alloc(4); b.writeInt32LE(n); return b; };
const parts = [int(SIZES.length), int(FRAMES.length)];
const sheet = createCanvas(FRAMES.length * 170, SIZES.length * 170), look = sheet.getContext('2d');
look.fillStyle = '#5b6b8c'; look.fillRect(0, 0, sheet.width, sheet.height);
SIZES.forEach((side, row) => {
  parts.push(int(side));
  FRAMES.forEach((frame, col) => {
    const canvas = draw(side, frame), { data } = canvas.getContext('2d').getImageData(0, 0, side, side), out = Buffer.alloc(data.length);
    for (let i = 0; i < data.length; i += 4) { out[i] = data[i + 2]; out[i + 1] = data[i + 1]; out[i + 2] = data[i]; out[i + 3] = data[i + 3]; }
    parts.push(out);
    look.drawImage(canvas, col * 170 + 5, row * 170 + 5);
  });
});
const root = path.join(__dirname, '..');
const file = path.join(root, 'helpers', 'WinHelper', 'ai-cursor.bin');
fs.writeFileSync(file, zlib.gzipSync(Buffer.concat(parts), { level: 9 }));
console.log(`${path.relative(root, file)}: ${Math.round(fs.statSync(file).size / 1024)} KB`);
if (process.argv.includes('--ver')) {
  fs.mkdirSync(path.join(root, 'out'), { recursive: true });
  fs.writeFileSync(path.join(root, 'out', 'cursor-ia.png'), sheet.toBuffer('image/png'));
}
