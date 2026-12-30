// =============================================================================
//  main/ocr-paddle/engine.js — Lector preciso de «Copiar texto» (PaddleOCR v6)
// -----------------------------------------------------------------------------
//  Lee texto de una imagen de la pantalla en tu equipo, sin internet:
//    1. Detección (PP-OCRv6 small det): dónde hay renglones de texto.
//    2. Reconocimiento (PP-OCRv6 small rec): qué dice cada renglón.
//  Devuelve cada renglón con su caja y la caja de cada palabra (sacada de los
//  pasos del propio modelo), para elegir palabras sueltas en la pantalla.
//
//  La memoria se mantiene baja leyendo la pantalla por franjas (sin agrandar
//  la imagen) y con ONNX Runtime sin reservas de memoria. Corre en un proceso
//  aparte (worker.js) que se cierra al terminar.
// =============================================================================

'use strict';

const fs = require('node:fs');
const path = require('node:path');

// Ajustes de PaddleOCR (los mismos que usa RapidOCR por defecto)
const DET = { thresh: 0.3, boxThresh: 0.5, unclip: 1.6, minSize: 3 };
const REC = { height: 48, batch: 6, maxWidth: 3200 };
// La salida del reconocimiento pesa pasos × 18.710 letras posibles por renglón: los lotes de renglones
// largos se achican para que no pase de unos 48 MB.
const REC_OUT_BUDGET = 12_000_000;
// La pantalla se lee por franjas de este tamaño (en píxeles) para que la memoria no crezca
// con monitores grandes; las franjas se solapan para no cortar renglones.
const STRIP_PIXELS = 640 * 1024;
const STRIP_OVERLAP = 128;

let ort = null;
function runtime() {
  if (!ort) ort = require('onnxruntime-node');
  return ort;
}

function sessionOptions(threads) {
  return {
    executionProviders: ['cpu'],
    graphOptimizationLevel: 'all',
    intraOpNumThreads: threads,
    interOpNumThreads: 1,
    enableCpuMemArena: false,
    enableMemPattern: false,
  };
}

/**
 * Lee los metadatos de un modelo ONNX (ModelProto.metadata_props, campo 14) sin cargar protobuf.
 * El modelo de reconocimiento guarda ahí sus letras («character»), así no hace falta otro archivo.
 */
function onnxMetadata(file) {
  const buf = fs.readFileSync(file);
  const out = {};
  let i = 0;
  const varint = () => {
    let v = 0, mul = 1, b;
    do { b = buf[i++]; v += (b & 0x7f) * mul; mul *= 128; } while (b & 0x80);
    return v;
  };
  const entry = (start, end) => {
    let k = '', v = '';
    const save = i; i = start;
    while (i < end) {
      const tag = varint(), field = tag >> 3, len = varint();
      const str = buf.toString('utf8', i, i + len); i += len;
      if (field === 1) k = str; else if (field === 2) v = str;
    }
    i = save;
    if (k) out[k] = v;
  };
  while (i < buf.length) {
    const tag = varint(), field = tag >> 3, type = tag & 7;
    if (type === 0) varint();
    else if (type === 1) i += 8;
    else if (type === 5) i += 4;
    else if (type === 2) { const len = varint(); if (field === 14) entry(i, i + len); i += len; }
    else break;
  }
  return out;
}

/** Abre los dos modelos. modelDir: la carpeta con los .onnx. */
/**
 * Cuántos hilos usa el lector: en un PC de 8 hilos o más, todos menos dos (hasta 6), y así la pantalla
 * y Windows siempre tienen dónde correr; en uno más chico, hasta 4, como antes.
 */
function defaultThreads(cores = require('node:os').availableParallelism?.() || 2) {
  return cores >= 8 ? Math.min(6, cores - 2) : Math.max(1, Math.min(4, cores));
}

async function createEngine({ modelDir, keysFile, threads } = {}) {
  const { InferenceSession } = runtime();
  const n = Math.max(1, Math.min(6, threads || defaultThreads()));
  const det = await InferenceSession.create(path.join(modelDir, 'PP-OCRv6_det_small.onnx'), sessionOptions(n));
  const rec = await InferenceSession.create(path.join(modelDir, 'PP-OCRv6_rec_small.onnx'), sessionOptions(n));
  const recFile = path.join(modelDir, 'PP-OCRv6_rec_small.onnx');
  const keys = String(keysFile ? fs.readFileSync(keysFile, 'utf8') : onnxMetadata(recFile).character || '').split('\n');
  if (keys[keys.length - 1] === '') keys.pop();
  if (keys.length < 100) throw new Error('El modelo de reconocimiento no trae su lista de letras.');
  // CTC: el 0 es «nada», luego el diccionario y al final el espacio
  const chars = ['', ...keys, ' '];
  return {
    read: (image, options) => readImage({ det, rec, chars }, image, options),
    release: async () => { await det.release?.(); await rec.release?.(); },
  };
}

// ---------- imagen ----------
// image: { data: Uint8Array BGRA o RGBA, width, height, format: 'bgra' | 'rgba' }
function channelOrder(format) { return format === 'rgba' ? [0, 1, 2] : [2, 1, 0]; }

/** Tensor de detección (1×3×H×W, normalizado) de una franja, con relleno a múltiplo de 32. */
function detTensor(image, y0, h) {
  const { width: W, data } = image;
  const [ri, gi, bi] = channelOrder(image.format);
  const tw = Math.ceil(W / 32) * 32, th = Math.ceil(h / 32) * 32;
  const out = new Float32Array(3 * tw * th);
  const plane = tw * th;
  for (let y = 0; y < h; y++) {
    let src = ((y0 + y) * W) * 4, dst = y * tw;
    for (let x = 0; x < W; x++, src += 4, dst++) {
      out[dst] = data[src + ri] / 127.5 - 1;
      out[plane + dst] = data[src + gi] / 127.5 - 1;
      out[2 * plane + dst] = data[src + bi] / 127.5 - 1;
    }
  }
  return { tensor: out, tw, th };
}

/** Cajas de renglón a partir del mapa de probabilidad (DB): zonas conectadas, recta y ampliada. */
function boxesFromMap(prob, tw, th, w, h) {
  const n = tw * th;
  const mask = new Uint8Array(n);
  for (let i = 0; i < n; i++) mask[i] = prob[i] > DET.thresh ? 1 : 0;
  // dilatación 2×2, como PaddleOCR
  for (let y = th - 1; y >= 0; y--) for (let x = tw - 1; x >= 0; x--) {
    const i = y * tw + x;
    if (mask[i]) continue;
    if ((x > 0 && mask[i - 1] === 1) || (y > 0 && mask[i - tw] === 1) || (x > 0 && y > 0 && mask[i - tw - 1] === 1)) mask[i] = 2;
  }
  const seen = new Uint8Array(n), stack = new Int32Array(n), boxes = [];
  for (let s = 0; s < n; s++) {
    if (!mask[s] || seen[s]) continue;
    let top = 0, x0 = tw, y0 = th, x1 = -1, y1 = -1, count = 0;
    stack[top++] = s; seen[s] = 1;
    while (top) {
      const i = stack[--top], x = i % tw, y = (i - x) / tw;
      count++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      const nb = [i - 1, i + 1, i - tw, i + tw];
      for (let k = 0; k < 4; k++) {
        const j = nb[k];
        if (j < 0 || j >= n || seen[j] || !mask[j]) continue;
        if ((k === 0 && x === 0) || (k === 1 && x === tw - 1)) continue;
        seen[j] = 1; stack[top++] = j;
      }
    }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    if (Math.min(bw, bh) < DET.minSize) continue;
    // puntuación: media de la probabilidad dentro de la caja
    let sum = 0;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) sum += prob[y * tw + x];
    if (sum / (bw * bh) < DET.boxThresh) continue;
    // ampliar (la red marca el renglón un poco encogido)
    const d = (bw * bh * DET.unclip) / (2 * (bw + bh));
    const bx0 = Math.max(0, x0 - d), by0 = Math.max(0, y0 - d), bx1 = Math.min(w, x1 + 1 + d), by1 = Math.min(h, y1 + 1 + d);
    if (bx1 - bx0 <= 3 || by1 - by0 <= 3) continue;
    boxes.push({ x0: bx0, y0: by0, x1: bx1, y1: by1 });
  }
  return boxes;
}

async function detect(det, image, region, stripPixels = STRIP_PIXELS, onStrip = null) {
  const W = image.width;
  const total = region ? region.y1 - region.y0 : image.height;
  const start = region ? region.y0 : 0;
  const stripH = Math.max(256, Math.min(total, Math.floor(stripPixels / Math.max(1, W) / 32) * 32));
  const kept = [];
  for (let y = start; y < start + total; y += stripH - STRIP_OVERLAP) {
    const h = Math.min(stripH, start + total - y);
    const { tensor, tw, th } = detTensor(image, y, h);
    const { Tensor } = runtime();
    const res = await det.run({ [det.inputNames[0]]: new Tensor('float32', tensor, [1, 3, th, tw]) });
    const prob = res[det.outputNames[0]].data;
    const first = y === start, last = y + h >= start + total;
    const fresh = [];
    for (const b of boxesFromMap(prob, tw, th, W, h)) {
      // un renglón cortado por el borde de la franja lo lee entero la franja vecina
      if ((!first && b.y0 <= 2) || (!last && b.y1 >= h - 2)) continue;
      const box = { x0: b.x0, y0: b.y0 + y, x1: b.x1, y1: b.y1 + y };
      // en el solape el mismo renglón sale dos veces: se queda el primero
      if (dedupe([...kept, ...fresh, box]).length <= kept.length + fresh.length) continue;
      fresh.push(box);
    }
    kept.push(...fresh);
    // cada franja se reconoce en cuanto está: los renglones se iluminan de arriba abajo mientras lee.
    // También sin renglones: la pantalla de «Copiar texto» sabe hasta dónde va leído (la luz que baja)
    if (onStrip) await onStrip(fresh, (y + h - start) / Math.max(1, total));
    if (last) break;
  }
  return kept;
}

/** En el solape de dos franjas el mismo renglón sale dos veces: se queda la caja más grande. */
function dedupe(boxes) {
  const area = (b) => (b.x1 - b.x0) * (b.y1 - b.y0);
  const sorted = boxes.slice().sort((a, b) => area(b) - area(a));
  const out = [];
  for (const b of sorted) {
    const dup = out.some(o => {
      const ix = Math.min(o.x1, b.x1) - Math.max(o.x0, b.x0), iy = Math.min(o.y1, b.y1) - Math.max(o.y0, b.y0);
      return ix > 0 && iy > 0 && ix * iy > 0.6 * area(b);
    });
    if (!dup) out.push(b);
  }
  return out;
}

// ---------- reconocimiento ----------
function cropResized(image, box, outW, outH, tensor, offset, stride) {
  // recorte bilineal de la caja a outW×outH, normalizado, en el tensor (C×H×stride)
  const { width: W, height: H, data } = image;
  const [ri, gi, bi] = channelOrder(image.format);
  const plane = outH * stride;
  const sx = (box.x1 - box.x0) / outW, sy = (box.y1 - box.y0) / outH;
  for (let y = 0; y < outH; y++) {
    const fy = Math.min(H - 1, Math.max(0, box.y0 + (y + 0.5) * sy - 0.5));
    const y0 = Math.floor(fy), y1 = Math.min(H - 1, y0 + 1), wy = fy - y0;
    for (let x = 0; x < outW; x++) {
      const fx = Math.min(W - 1, Math.max(0, box.x0 + (x + 0.5) * sx - 0.5));
      const x0 = Math.floor(fx), x1 = Math.min(W - 1, x0 + 1), wx = fx - x0;
      const a = (y0 * W + x0) * 4, b = (y0 * W + x1) * 4, c = (y1 * W + x0) * 4, e = (y1 * W + x1) * 4;
      const dst = offset + y * stride + x;
      for (let k = 0; k < 3; k++) {
        const ch = k === 0 ? ri : k === 1 ? gi : bi;
        const v = (data[a + ch] * (1 - wx) + data[b + ch] * wx) * (1 - wy) + (data[c + ch] * (1 - wx) + data[e + ch] * wx) * wy;
        tensor[dst + k * plane] = v / 127.5 - 1;
      }
    }
  }
}

function decode(logits, steps, classes, item, chars, scaleX) {
  // CTC: lo más probable en cada paso, sin repetir y sin «nada»; cada letra recuerda en qué pasos salió
  const letters = [];
  let prev = 0, conf = 0;
  for (let t = 0; t < steps; t++) {
    let best = 0, bestV = -Infinity;
    const base = (item * steps + t) * classes;
    for (let c = 0; c < classes; c++) { const v = logits[base + c]; if (v > bestV) { bestV = v; best = c; } }
    if (best !== 0 && best !== prev) { letters.push({ ch: chars[best] || '', t0: t, t1: t }); conf += bestV; }
    else if (best !== 0 && best === prev && letters.length) letters[letters.length - 1].t1 = t;
    prev = best;
  }
  return { letters, conf: letters.length ? conf / letters.length : 0, stepWidth: scaleX };
}

async function recognize(rec, image, boxes, chars) {
  const { Tensor } = runtime();
  const H = REC.height;
  const order = boxes.map((b, i) => ({ i, ratio: (b.x1 - b.x0) / Math.max(1, b.y1 - b.y0) })).sort((a, b) => a.ratio - b.ratio);
  const out = new Array(boxes.length);
  for (let s = 0; s < order.length;) {
    // ordenados de más corto a más largo: el último del lote manda el ancho
    let count = 1;
    while (count < REC.batch && s + count < order.length) {
      const w = Math.min(REC.maxWidth, Math.ceil(H * Math.max(320 / H, order[s + count].ratio)));
      if ((count + 1) * (w / 8) * chars.length > REC_OUT_BUDGET) break;
      count++;
    }
    const group = order.slice(s, s + count);
    s += count;
    const maxRatio = Math.max(320 / H, ...group.map(g => g.ratio));
    const width = Math.min(REC.maxWidth, Math.ceil(H * maxRatio));
    const tensor = new Float32Array(group.length * 3 * H * width); // el relleno queda en 0 (gris medio), como PaddleOCR
    const widths = group.map((g, k) => {
      const w = Math.max(1, Math.min(width, Math.ceil(H * g.ratio)));
      cropResized(image, boxes[g.i], w, H, tensor, k * 3 * H * width, width);
      return w;
    });
    const res = await rec.run({ [rec.inputNames[0]]: new Tensor('float32', tensor, [group.length, 3, H, width]) });
    const o = res[rec.outputNames[0]];
    const [, steps, classes] = o.dims;
    group.forEach((g, k) => {
      const box = boxes[g.i];
      // cada paso del modelo equivale a width/steps píxeles de la imagen escalada
      const pxPerStep = width / steps * ((box.x1 - box.x0) / widths[k]);
      out[g.i] = decode(o.data, steps, classes, k, chars, pxPerStep);
    });
  }
  return out;
}

/** Renglón → texto, confianza y cajas de cada palabra (según los pasos del modelo). */
function toLine(box, r) {
  const text = r.letters.map(l => l.ch).join('').replace(/\s+/g, ' ').trim();
  const words = [];
  let cur = null;
  for (const l of r.letters) {
    if (l.ch === ' ') { cur = null; continue; }
    const lx0 = box.x0 + l.t0 * r.stepWidth, lx1 = box.x0 + (l.t1 + 1) * r.stepWidth;
    if (!cur) { cur = { text: '', x0: lx0, x1: lx1, y0: box.y0, y1: box.y1 }; words.push(cur); }
    cur.text += l.ch; cur.x1 = Math.max(cur.x1, lx1);
  }
  // los bordes de las palabras se reparten entre la primera y la última letra
  if (words.length) { words[0].x0 = Math.min(words[0].x0, box.x0 + 2); words[words.length - 1].x1 = Math.max(words[words.length - 1].x1, Math.min(box.x1, words[words.length - 1].x1 + r.stepWidth * 2)); }
  return { text, conf: r.conf, x0: box.x0, y0: box.y0, x1: box.x1, y1: box.y1, words };
}

/**
 * Lee la imagen entera o una zona. options.region: { x0, y0, x1, y1 } en píxeles.
 * Devuelve { lines: [...], ms } con las cajas en píxeles de la imagen.
 */
async function readImage({ det, rec, chars }, image, options = {}) {
  const t0 = Date.now();
  let region = options.region || null;
  let img = image;
  if (region) {
    // una zona: se recorta antes, para no leer el resto
    const rx0 = Math.max(0, Math.floor(region.x0)), ry0 = Math.max(0, Math.floor(region.y0));
    const rx1 = Math.min(image.width, Math.ceil(region.x1)), ry1 = Math.min(image.height, Math.ceil(region.y1));
    const w = rx1 - rx0, h = ry1 - ry0;
    if (w < 4 || h < 4) return { lines: [], ms: 0 };
    const data = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) data.set(image.data.subarray(((ry0 + y) * image.width + rx0) * 4, ((ry0 + y) * image.width + rx1) * 4), y * w * 4);
    // un margen del color del borde, para que no se coman las letras pegadas al borde
    img = padImage({ data, width: w, height: h, format: image.format }, 16);
    region = { dx: rx0 - 16, dy: ry0 - 16 };
  }
  const lines = [];
  let recMs = 0;
  const onStrip = async (boxes, done) => {
    if (!boxes.length) { if (options.onPartial) options.onPartial([], { done }); return; }
    const tr = Date.now();
    const results = await recognize(rec, img, boxes, chars);
    recMs += Date.now() - tr;
    const fresh = [];
    boxes.forEach((b, i) => {
      const line = toLine(b, results[i]);
      if (!line.text || line.conf < (options.minConf ?? 0.5)) return;
      if (region) {
        for (const o of [line, ...line.words]) { o.x0 += region.dx; o.x1 += region.dx; o.y0 += region.dy; o.y1 += region.dy; }
      }
      fresh.push(line);
    });
    lines.push(...fresh);
    if (options.onPartial) options.onPartial(fresh, { done });
  };
  await detect(det, img, null, options.stripPixels, onStrip);
  lines.sort((a, b) => (a.y0 - b.y0) || (a.x0 - b.x0));
  const ms = Date.now() - t0;
  return { lines, ms, timing: { det: ms - recMs, rec: recMs } };
}

function padImage(image, pad) {
  const { width: w, height: h, data } = image;
  let r = 0, g = 0, b = 0, n = 0;
  const add = (x, y) => { const i = (y * w + x) * 4; r += data[i]; g += data[i + 1]; b += data[i + 2]; n++; };
  for (let x = 0; x < w; x++) { add(x, 0); add(x, h - 1); }
  for (let y = 0; y < h; y++) { add(0, y); add(w - 1, y); }
  const W = w + pad * 2, H = h + pad * 2, out = new Uint8Array(W * H * 4);
  const fill = [r / n, g / n, b / n, 255].map(Math.round);
  for (let i = 0; i < out.length; i += 4) { out[i] = fill[0]; out[i + 1] = fill[1]; out[i + 2] = fill[2]; out[i + 3] = 255; }
  for (let y = 0; y < h; y++) out.set(data.subarray(y * w * 4, (y + 1) * w * 4), ((y + pad) * W + pad) * 4);
  return { data: out, width: W, height: H, format: image.format };
}

module.exports = { createEngine, defaultThreads, onnxMetadata, dedupe, boxesFromMap, decode, toLine, padImage, STRIP_PIXELS, STRIP_OVERLAP };
