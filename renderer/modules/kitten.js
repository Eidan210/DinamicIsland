// La misma ilustración del archivo del usuario, con piezas articuladas y el reloj de la isla.
import { KITTEN_PALETTE, KITTEN_POSES } from '../mascots/kitten-data.js';
import { buildAccessory } from './shop-look.js';

const NS = 'http://www.w3.org/2000/svg';
const POSE_NAMES = { sentado: 'sit', saludando: 'wave', acostado: 'loaf', durmiendo: 'sleep', caminando_1: 'walk-1', caminando_2: 'walk-2', caminando_3: 'walk-3', caminando_4: 'walk-4' };

// La banda descansa sobre la frente, con la misma referencia anatómica en cada pose.
const HEAD_SEATS = {
  sentado: [14.5, 3.4], saludando: [14.5, 3.4],
  caminando_1: [20.5, 4.4], caminando_2: [20.5, 3.4],
  caminando_3: [20.5, 4.4], caminando_4: [20.5, 3.4],
  acostado: [18.5, 8.4], durmiendo: [20, 10.4],
};

function node(doc, name, attrs = {}) {
  const el = doc.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
  return el;
}

/** Gorros propios del gato. La banda y la tela comparten coordenadas y apoyo. */
function makeHat(doc, pose, costume) {
  const [x, y] = HEAD_SEATS[pose] || HEAD_SEATS.sentado;
  const hat = node(doc, 'g', { class: `kitten-hat kitten-hat-${costume}`, transform: `translate(${x} ${y})` });
  if (costume === 'christmas') {
    hat.appendChild(node(doc, 'path', { class: 'kitten-cap-fabric', d: 'M6 0H-5V-2H-4V-3H-2V-4H0V-5H4V-4H6V-3H7V-2H6Z' }));
    hat.appendChild(node(doc, 'path', { class: 'kitten-cap-fold', d: 'M4-4H6V-3H7V-2H6V0H5V-2H4ZM4-4H3V-5H4Z' }));
    hat.appendChild(node(doc, 'path', { class: 'kitten-hat-brim kitten-cap-band', d: 'M-5-.2H5.6V.3H6.1V1.4H5.6V1.9H-5V1.4H-5.5V.3H-5Z' }));
    hat.appendChild(node(doc, 'path', { class: 'kitten-cap-pom', d: 'M6.6-2.4H7.9L8.6-1.7V-.5L7.9.2H6.6L5.9-.5V-1.7Z' }));
    hat.appendChild(node(doc, 'path', { class: 'kitten-cap-stitch', d: 'M-3.6 1.1h.9M-.6 1.1h.9M2.4 1.1h.9M6.9-1.1h.7' }));
  } else {
    hat.appendChild(node(doc, 'path', { class: 'kitten-witch-crown', d: 'M-4 .3-1.8-2.8.4-4.1 2.4-3.1 1.4-2.8 3.8.3Z' }));
    hat.appendChild(node(doc, 'path', { class: 'kitten-witch-fold', d: 'M.4-4.1 2.4-3.1 1.4-2.8 3.8.3H.6L-.2-2.7Z' }));
    hat.appendChild(node(doc, 'path', { class: 'kitten-witch-ribbon', d: 'M-3.2-.7H3V.4H-3.2Z' }));
    hat.appendChild(node(doc, 'path', { class: 'kitten-hat-brim kitten-witch-brim', d: 'M-6 .2H5.5V1.6H-6Z' }));
    hat.appendChild(node(doc, 'rect', { class: 'kitten-witch-buckle', x: '-.8', y: '-.65', width: '1.5', height: '1.2', rx: '.15' }));
  }
  return hat;
}

/** Accesorio de la tienda sobre la frente, con el mismo apoyo que los gorros. */
function makeStoreAccessory(doc, pose, accessory) {
  const group = buildAccessory(doc, accessory);
  if (!group) return null;
  const [x, y] = HEAD_SEATS[pose] || HEAD_SEATS.sentado;
  group.setAttribute('transform', `translate(${x} ${y})`);
  return group;
}

let storeAccessory = null;

/** Pone o quita (null) el accesorio comprado en todas las poses ya dibujadas. */
export function setKittenAccessory(accessory) {
  // Solo se guarda si todas sus figuras pasan la revisión de shop-look.js.
  storeAccessory = accessory && buildAccessory(document, accessory) ? accessory : null;
  const host = document.getElementById('clawd');
  if (!host) return;
  host.querySelectorAll('.kitten-hat-store').forEach(node => node.remove());
  host.querySelectorAll('.kitten-art .kitten-pose').forEach(sprite => {
    const piece = storeAccessory && makeStoreAccessory(document, sprite.dataset.pose, storeAccessory);
    if (piece) sprite.querySelector('.kitten-head').appendChild(piece);
  });
  host.dataset.storeAccessory = storeAccessory ? 'on' : '';
}

function makeHeadphones(doc) {
  const headphones = node(doc, 'g', { class: 'kitten-headphones' });
  headphones.appendChild(node(doc, 'path', { class: 'kitten-headphone-band', d: 'M8 6V4.7C8-.2 21-.2 21 4.7V6' }));
  headphones.appendChild(node(doc, 'path', { class: 'kitten-headphone-cushion', d: 'M9.1 4.5C9.1 1.1 19.9 1.1 19.9 4.5' }));
  for (const x of [7, 20.1]) {
    headphones.appendChild(node(doc, 'rect', { class: 'kitten-headphone-pad', x, y: '5.6', width: '3', height: '4.2', rx: '1' }));
    headphones.appendChild(node(doc, 'rect', { class: 'kitten-headphone-shell', x: x + .3, y: '6.2', width: '2.4', height: '3', rx: '.65' }));
  }
  headphones.appendChild(node(doc, 'path', { class: 'kitten-headphone-detail', d: 'M7.9 6.9v1.3m13.2-1.3v1.3' }));
  headphones.appendChild(node(doc, 'circle', { class: 'kitten-headphone-led', cx: '21.8', cy: '8.8', r: '.3' }));
  return headphones;
}

/** Lo que Michi lleva en las animaciones nuevas: gafas para leer, un ratón para usar el PC y ondas al escuchar. */
function makeGlasses(doc) {
  const glasses = node(doc, 'g', { class: 'kitten-glasses' });
  glasses.appendChild(node(doc, 'rect', { class: 'kitten-glasses-lens', x: '9.4', y: '6.1', width: '4.2', height: '3', rx: '1' }));
  glasses.appendChild(node(doc, 'rect', { class: 'kitten-glasses-lens', x: '15.4', y: '6.1', width: '4.2', height: '3', rx: '1' }));
  glasses.appendChild(node(doc, 'path', { class: 'kitten-glasses-bridge', d: 'M13.6 7.3h1.8' }));
  return glasses;
}

function makeListenWaves(doc) {
  const waves = node(doc, 'g', { class: 'kitten-listen' });
  waves.appendChild(node(doc, 'path', { class: 'kitten-listen-wave kitten-listen-wave-1', d: 'M5.4 4.4a3 3 0 0 0 0 4.2' }));
  waves.appendChild(node(doc, 'path', { class: 'kitten-listen-wave kitten-listen-wave-2', d: 'M3.6 3a5.4 5.4 0 0 0 0 7' }));
  return waves;
}

function makeMouse(doc) {
  const mouse = node(doc, 'g', { class: 'kitten-mouse' });
  mouse.appendChild(node(doc, 'path', { class: 'kitten-mouse-cord', d: 'M26.2 13.6c0-2 1.6-2 1.6-4' }));
  mouse.appendChild(node(doc, 'rect', { class: 'kitten-mouse-body', x: '24.6', y: '13.4', width: '3.4', height: '4.8', rx: '1.7' }));
  mouse.appendChild(node(doc, 'path', { class: 'kitten-mouse-split', d: 'M26.3 13.6v1.6' }));
  return mouse;
}

function makeWorkspace(doc) {
  const workspace = node(doc, 'g', { class: 'kitten-workspace', 'aria-hidden': 'true' });
  // Todo el equipo comparte el encuadre del gato, también con la isla cerrada.
  function monitor(className, x, width) {
    const screen = node(doc, 'g', { class: `kitten-monitor ${className}` });
    screen.appendChild(node(doc, 'path', { class: 'kitten-monitor-stand', d: `M${x + width / 2} 4.6v2.8m-2 0h4` }));
    screen.appendChild(node(doc, 'rect', { class: 'kitten-monitor-frame', x, y: '-5.7', width, height: '10.6', rx: '.7' }));
    screen.appendChild(node(doc, 'rect', { class: 'kitten-monitor-glass', x: x + .7, y: '-5', width: width - 1.4, height: '8.7', rx: '.2' }));
    screen.appendChild(node(doc, 'path', { class: 'kitten-monitor-toolbar', d: `M${x + .7}-5h${width - 1.4}v1.3H${x + .7}Z` }));
    for (let i = 0; i < 3; i++) screen.appendChild(node(doc, 'circle', { class: `kitten-monitor-dot kitten-monitor-dot-${i}`, cx: x + 1.5 + i * .9, cy: '-4.35', r: '.23' }));
    for (let i = 0; i < 3; i++) screen.appendChild(node(doc, 'path', { class: `kitten-code kitten-code-${i}`, d: `M${x + 1.6 + (i % 2) * .8} ${-2.3 + i * 1.6}h${(width - 4) * [.8, .58, 1][i]}` }));
    screen.appendChild(node(doc, 'path', { class: 'kitten-terminal', d: `m${x + 1.5} 2.6.7.5-.7.5m1.8-.1h1` }));
    screen.appendChild(node(doc, 'rect', { class: 'kitten-monitor-led', x: x + width - 1.5, y: '4.1', width: '.6', height: '.3', rx: '.1' }));
    workspace.appendChild(screen);
  }
  monitor('kitten-monitor-main', 21, 14.5);
  monitor('kitten-monitor-left', 20, 8.2);
  monitor('kitten-monitor-right', 29, 8.2);
  workspace.appendChild(node(doc, 'path', { class: 'kitten-desk-legs', d: 'M.5 8v3m36-3v3' }));
  workspace.appendChild(node(doc, 'rect', { class: 'kitten-desk-top', x: '-1', y: '7.4', width: '39', height: '.7', rx: '.3' }));
  const keyboard = node(doc, 'g', { class: 'kitten-keyboard' });
  keyboard.appendChild(node(doc, 'path', { class: 'kitten-keyboard-base', d: 'M3 6.2h11.5l1 1.2H2Z' }));
  keyboard.appendChild(node(doc, 'path', { class: 'kitten-keyboard-keys', d: 'M4.1 6.6h1m1.1 0h1m1.1 0h1m1.1 0h1m1.1 0h1' }));
  workspace.appendChild(keyboard);
  const paper = node(doc, 'g', { class: 'kitten-work-paper' });
  paper.appendChild(node(doc, 'path', { class: 'kitten-paper-page', d: 'M18 1.8h7l1.3 5.6h-7Z' }));
  paper.appendChild(node(doc, 'path', { class: 'kitten-paper-lines', d: 'M19.4 3.2h4m-3.7 1.4h3.6m-3.3 1.3h2.4' }));
  paper.appendChild(node(doc, 'path', { class: 'kitten-paper-pencil', d: 'm17 5.8 4.3-2.1' }));
  workspace.appendChild(paper);
  const thought = node(doc, 'g', { class: 'kitten-work-thought' });
  for (let i = 0; i < 3; i++) thought.appendChild(node(doc, 'circle', { class: `kitten-thought-dot kitten-thought-dot-${i + 1}`, cx: 19.4 + i * 1.5, cy: '-8', r: '.45' }));
  workspace.appendChild(thought);
  workspace.appendChild(node(doc, 'path', { class: 'kitten-work-check', d: 'm28-.1 1.5 1.5 3-3' }));
  return workspace;
}

/** Agrupa los píxeles de cada pieza en trazos fijos: ningún canvas ni bucle adicional. */
function makePose(doc, pose, articulated = true) {
  const rows = KITTEN_POSES[pose] || KITTEN_POSES.sentado;
  const front = pose === 'sentado' || pose === 'saludando';
  const group = node(doc, 'g', { class: `kitten-pose kitten-pose-${POSE_NAMES[pose] || 'sit'}`, 'data-pose': pose });
  const head = node(doc, 'g', { class: 'kitten-head' });
  const parts = new Map();
  for (const [name, classes] of [
    ['tail', 'kitten-tail'], ['chest', 'kitten-chest'], ['head', 'kitten-face'],
    ['ear-l', 'kitten-ear kitten-ear-l'], ['ear-r', 'kitten-ear kitten-ear-r'],
    ['paw-l', 'kitten-paw kitten-paw-l clawd-arm clawd-arm-l'],
    ['paw-r', 'kitten-paw kitten-paw-r clawd-arm clawd-arm-r'],
    ['greeting', 'kitten-greeting-paw'],
    ['foot-l', 'kitten-foot leg-a'], ['foot-r', 'kitten-foot leg-b'],
  ]) {
    const part = node(doc, 'g', { class: classes });
    parts.set(name, part);
    (['head', 'ear-l', 'ear-r'].includes(name) ? head : group).appendChild(part);
  }
  group.appendChild(head);
  const eyes = node(doc, 'g', { class: 'kitten-eyes' });
  const open = node(doc, 'g', { class: 'kitten-eye kitten-eye-open' });
  eyes.appendChild(open);
  head.appendChild(eyes);
  const eyePixels = [];
  rows.forEach((row, y) => [...row].forEach((token, x) => { if (token === 'E') eyePixels.push({ x, y }); }));
  const eyeHighlight = (x, y) => rows[y][x] === 'L' && eyePixels.some(p => Math.abs(p.x - x) <= 1 && Math.abs(p.y - y) <= 1);
  const partFor = (x, y) => {
    if (pose === 'saludando' && y >= 7 && y <= 12 && x >= 20) return 'greeting';
    if (!articulated) return 'chest';
    if (front && x >= 21 && y >= 11) return 'tail';
    if (front && y <= 4 && x <= 12) return 'ear-l';
    if (front && y <= 4 && x >= 17) return 'ear-r';
    if (y <= 11) return 'head';
    if (front && y >= 13 && y <= 16 && x >= 9 && x <= 12) return 'paw-l';
    if (front && y >= 13 && y <= 16 && x >= 17 && x <= 20) return 'paw-r';
    if (front && y >= 17 && x >= 11 && x <= 15) return 'foot-l';
    if (front && y >= 17 && x >= 16 && x <= 19) return 'foot-r';
    return 'chest';
  };
  const paths = new Map();
  function pixel(part, color, x, y) {
    const key = `${part}:${color}`;
    paths.set(key, (paths.get(key) || '') + `M${x} ${y}h1v1h-1Z`);
  }
  rows.forEach((row, y) => [...row].forEach((token, x) => {
    if (token === '.' || token === 'Z') return; // las z usan el reloj y las piezas originales
    const eye = token === 'E' || eyeHighlight(x, y);
    const part = partFor(x, y);
    // Los flancos pertenecen también al torso. Su silueta queda debajo de las
    // patitas para conservar la barriga cuando las levantan o giran al bailar.
    // En reposo ambas capas coinciden píxel a píxel con el dibujo original.
    if (part === 'paw-l' || part === 'paw-r') pixel('chest', token, x, y);
    // Un cuello de dos píxeles bajo la cabeza articulada evita abrir un hueco
    // al cabecear. En reposo coincide exactamente con los píxeles originales.
    if (front && part === 'head' && y >= 10) pixel('chest', token, x, y);
    pixel(part, eye ? 'B' : token, x, y);
    if (eye) pixel('eye', token, x, y);
  }));
  for (const [key, d] of paths) {
    const [part, color] = key.split(':');
    (part === 'eye' ? open : parts.get(part)).appendChild(node(doc, 'path', {
      d, fill: color === 'E' ? '#3a302c' : KITTEN_PALETTE[color],
    }));
  }
  if (articulated && eyePixels.length) {
    const xs = [...new Set(eyePixels.map(p => p.x))].sort((a, b) => a - b);
    const clusters = [];
    for (const x of xs) {
      if (!clusters.length || x - clusters.at(-1).at(-1) > 2) clusters.push([]);
      clusters.at(-1).push(x);
    }
    for (const expression of ['happy', 'closed', 'angry', 'dizzy', 'tired']) {
      const face = node(doc, 'g', { class: `kitten-eye kitten-eye-${expression}` });
      clusters.forEach((cluster, index) => {
        const points = eyePixels.filter(p => cluster.includes(p.x));
        const x = Math.min(...cluster), y = Math.max(...points.map(p => p.y));
        const w = Math.max(2, Math.max(...cluster) - x + 1);
        let d = `M${x} ${y}h${w}v1h-${w}Z`;
        if (expression === 'happy') d = `M${x - 1} ${y}h1v-1h${w}v1h1v1h-1v-1h-${w}v1h-1Z`;
        if (expression === 'angry') d = index ? `M${x} ${y - 1}h1v-1h${w - 1}v1h-1v1h-${w - 1}Z` : `M${x} ${y - 2}h1v1h${w - 1}v1h-${w - 1}v-1h-1Z`;
        if (expression === 'dizzy') d = `M${x - 1} ${y - 2}h1v1h1v-1h1v1h-1v1h1v1h-1v-1h-1v1h-1v-1h1v-1h-1Z`;
        face.appendChild(node(doc, 'path', { d, fill: expression === 'angry' ? '#aa4050' : KITTEN_PALETTE.K }));
      });
      eyes.appendChild(face);
    }
    // Rubor propio sobre los mofletes rosados del dibujo: oculto en reposo, así
    // la ilustración original queda intacta píxel a píxel hasta que hay mimos.
    if (front) {
      const eyeY = Math.max(...eyePixels.map(p => p.y));
      rows.forEach((row, y) => [...row].forEach((token, x) => {
        if (token !== 'P' || y <= eyeY || y > eyeY + 2) return;
        head.insertBefore(node(doc, 'rect', { class: 'kitten-blush', x: x - .45, y: y + .05, width: '1.9', height: '.9', rx: '.42', fill: KITTEN_PALETTE.N }), eyes);
      }));
    }
    // Ojos oscuros con iris de estado y brillo pequeño: se leen sobre el pelaje blanco.
    for (const cluster of clusters) {
      const points = eyePixels.filter(p => cluster.includes(p.x));
      const x = Math.min(...cluster), y = Math.max(...points.map(p => p.y));
      open.appendChild(node(doc, 'rect', { class: 'kitten-iris', x: x + .25, y: y + .3, width: '.9', height: '.65', rx: '.15', fill: 'var(--kitten-eye, #4ade80)' }));
      open.appendChild(node(doc, 'rect', { class: 'kitten-eye-shine', x: x + .85, y: y - .6, width: '.55', height: '.55', fill: '#fff' }));
    }
  }
  return group;
}

export function createKittenPreview(doc = document, pose = 'sentado', { costume = 'none', accessory = null } = {}) {
  const svg = node(doc, 'svg', { viewBox: '6 -1 23 21', 'aria-hidden': 'true', class: 'kitten-preview', 'shape-rendering': 'crispEdges' });
  const art = makePose(doc, pose, false);
  if (costume === 'auto') {
    const now = new Date(), month = now.getMonth() + 1, day = now.getDate();
    costume = month === 10 && day >= 24 ? 'halloween' : month === 12 && day >= 20 && day <= 26 ? 'christmas' : 'none';
  }
  const piece = accessory && makeStoreAccessory(doc, pose, accessory);
  if (piece) art.querySelector('.kitten-head').appendChild(piece);
  else if (costume === 'christmas' || costume === 'halloween') art.querySelector('.kitten-head').appendChild(makeHat(doc, pose, costume));
  svg.appendChild(art);
  return svg;
}

export function ensureKittenPoses(...poses) {
  const host = document.getElementById('clawd');
  const art = host?.querySelector('.kitten-art');
  if (!art) return;
  for (const pose of poses) {
    if (art.querySelector(`[data-pose="${pose}"]`)) continue;
    const front = pose === 'sentado' || pose === 'saludando';
    const sprite = makePose(document, pose);
    const head = sprite.querySelector('.kitten-head');
    head.appendChild(makeHat(document, pose, 'christmas'));
    head.appendChild(makeHat(document, pose, 'halloween'));
    const piece = storeAccessory && makeStoreAccessory(document, pose, storeAccessory);
    if (piece) head.appendChild(piece);
    if (front) {
      head.appendChild(makeHeadphones(document));
      head.appendChild(makeGlasses(document));
      head.appendChild(makeListenWaves(document));
      sprite.appendChild(makeMouse(document));
      const mask = host.querySelector('.clawd-body > .clawd-anonymous')?.cloneNode(true);
      if (mask) {
        mask.setAttribute('class', 'kitten-mask');
        head.appendChild(mask);
      }
    }
    art.appendChild(sprite);
  }
}

export function initKitten() {
  const host = document.getElementById('clawd');
  const body = host?.querySelector('.clawd-body');
  if (!body || body.querySelector('.kitten-art')) return;
  const all = host.querySelector('.clawd-all');
  all.insertBefore(makeWorkspace(document), body.nextSibling);
  const art = node(document, 'g', { class: 'kitten-art', 'aria-hidden': 'true', transform: 'translate(-5.5 -9)' });
  body.insertBefore(art, body.querySelector('.clawd-anonymous'));
  ensureKittenPoses('sentado', 'saludando');
}
