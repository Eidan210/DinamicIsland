// =============================================================================
//  main/ocr-select-core.js — Cuentas de la pantalla de «Copiar texto»
// -----------------------------------------------------------------------------
//  Sin Electron, para poder probarlo: pasa los renglones del lector a puntos de
//  pantalla, numera palabras, arma los bloques (párrafo, tabla, código) y, con
//  las palabras elegidas, rehace el texto en orden de lectura.
// =============================================================================

'use strict';

const { blocks, rebuild } = require('./ocr-layout');

const round = (v) => Math.round(v * 10) / 10;

/**
 * Renglones del lector (en píxeles de la imagen) → palabras y bloques en puntos de pantalla.
 * scale: píxeles por punto (el escalado de Windows de ese monitor).
 */
function prepare(lines, scale = 1) {
  const s = scale > 0 ? scale : 1;
  const words = [];
  const outLines = [];
  // Una caja muy alta con una o dos letras es ruido del detector (un borde, una sombra), no texto.
  const hs = (lines || []).map(l => l.y1 - l.y0).sort((a, b) => a - b);
  const mh = hs.length ? hs[hs.length >> 1] : 0;
  const clean = (lines || []).filter(l => !(mh && l.y1 - l.y0 > 2.5 * mh && String(l.text || '').trim().length <= 3));
  clean.forEach((line, li) => {
    const ws = Array.isArray(line.words) && line.words.length ? line.words : [{ text: line.text, x0: line.x0, x1: line.x1 }];
    const ids = [];
    for (const w of ws) {
      if (!String(w.text || '').trim()) continue;
      ids.push(words.length);
      words.push({ id: words.length, line: li, text: w.text, x0: round(w.x0 / s), x1: round(w.x1 / s), y0: round(line.y0 / s), y1: round(line.y1 / s) });
    }
    outLines.push({ id: li, text: line.text, words: ids, x0: round(line.x0 / s), y0: round(line.y0 / s), x1: round(line.x1 / s), y1: round(line.y1 / s) });
  });
  const items = outLines.map(l => ({ text: l.text, x0: l.x0, y0: l.y0, x1: l.x1, y1: l.y1, id: l.id }));
  const groups = blocks(items, { padded: true }).map((b, i) => {
    const lineIds = b.items.map(it => it.id);
    const wordIds = lineIds.flatMap(id => outLines[id].words);
    const hull = lineIds.reduce((h, id) => {
      const l = outLines[id];
      return { x0: Math.min(h.x0, l.x0), y0: Math.min(h.y0, l.y0), x1: Math.max(h.x1, l.x1), y1: Math.max(h.y1, l.y1) };
    }, { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
    return { id: i, kind: b.kind, lines: lineIds, words: wordIds, ...hull };
  });
  for (const b of groups) for (const id of b.words) words[id].block = b.id;
  return { words, lines: outLines, blocks: groups };
}

/** Palabras elegidas → texto en orden de lectura (con párrafos, tablas y sangría). */
function textFor(prepared, wordIds) {
  if (!prepared || !Array.isArray(wordIds) || !wordIds.length) return '';
  const chosen = new Set(wordIds.filter(id => Number.isInteger(id) && prepared.words[id]));
  if (!chosen.size) return '';
  const items = [];
  for (const line of prepared.lines) {
    const ws = line.words.filter(id => chosen.has(id)).map(id => prepared.words[id]);
    if (!ws.length) continue;
    const whole = ws.length === line.words.length;
    items.push({
      // un renglón entero conserva sus espacios; uno a medias, las palabras elegidas
      text: whole ? line.text : ws.map(w => w.text).join(' '),
      x0: whole ? line.x0 : ws[0].x0, x1: whole ? line.x1 : ws[ws.length - 1].x1,
      y0: line.y0, y1: line.y1,
    });
  }
  return rebuild(items, { padded: true });
}

/** Palabras con el centro dentro de un recuadro (en puntos). */
function wordsInRect(prepared, rect) {
  if (!prepared || !rect) return [];
  const x0 = Math.min(rect.x0, rect.x1), x1 = Math.max(rect.x0, rect.x1);
  const y0 = Math.min(rect.y0, rect.y1), y1 = Math.max(rect.y0, rect.y1);
  return prepared.words.filter(w => {
    const cx = (w.x0 + w.x1) / 2, cy = (w.y0 + w.y1) / 2;
    return cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1;
  }).map(w => w.id);
}

/** Palabras entre dos (incluidas) siguiendo el orden de lectura de los bloques. */
function wordsBetween(prepared, a, b) {
  if (!prepared || !prepared.words[a] || !prepared.words[b]) return [];
  const order = prepared.blocks.flatMap(bl => bl.words);
  const ia = order.indexOf(a), ib = order.indexOf(b);
  if (ia < 0 || ib < 0) return [];
  return order.slice(Math.min(ia, ib), Math.max(ia, ib) + 1);
}

/** Texto de varios monitores: de izquierda a derecha, separados por una línea en blanco. */
function joinDisplays(parts) {
  return parts
    .filter(p => p && p.text && p.text.trim())
    .sort((a, b) => (a.x - b.x) || (a.y - b.y))
    .map(p => p.text.trim())
    .join('\n\n');
}

/**
 * La captura que viaja a la isla: el recuadro de lo elegido (o de la zona, si no había texto) con un
 * margen, y cada renglón elegido con su caja dentro de la captura (de 0 a 1), para la vista completa.
 * size: { width, height } de la pantalla en puntos. Devuelve null si no hay nada que recortar.
 */
const MAX_CAPTURE_LINES = 40;
function captureFor(prepared, wordIds, zone, size, pad = 14) {
  const W = size && size.width > 0 ? size.width : 0;
  const H = size && size.height > 0 ? size.height : 0;
  if (!W || !H) return null;
  const chosen = new Set((Array.isArray(wordIds) ? wordIds : []).filter(id => Number.isInteger(id) && prepared && prepared.words[id]));
  let hull = null;
  const lines = [];
  if (chosen.size && prepared) {
    for (const line of prepared.lines) {
      const ws = line.words.filter(id => chosen.has(id)).map(id => prepared.words[id]);
      if (!ws.length) continue;
      const whole = ws.length === line.words.length;
      const box = { x0: whole ? line.x0 : ws[0].x0, x1: whole ? line.x1 : ws[ws.length - 1].x1, y0: line.y0, y1: line.y1 };
      hull = hull ? { x0: Math.min(hull.x0, box.x0), y0: Math.min(hull.y0, box.y0), x1: Math.max(hull.x1, box.x1), y1: Math.max(hull.y1, box.y1) } : { ...box };
      lines.push({ t: whole ? line.text : ws.map(w => w.text).join(' '), box });
    }
  } else if (zone && [zone.x0, zone.y0, zone.x1, zone.y1].every(Number.isFinite)) {
    hull = { x0: Math.min(zone.x0, zone.x1), y0: Math.min(zone.y0, zone.y1), x1: Math.max(zone.x0, zone.x1), y1: Math.max(zone.y0, zone.y1) };
    pad = 0;
  }
  if (!hull) return null;
  const x0 = Math.max(0, Math.floor(hull.x0 - pad)), y0 = Math.max(0, Math.floor(hull.y0 - pad));
  const x1 = Math.min(W, Math.ceil(hull.x1 + pad)), y1 = Math.min(H, Math.ceil(hull.y1 + pad));
  const w = x1 - x0, h = y1 - y0;
  if (w < 8 || h < 8) return null;
  const f = (v) => Math.round(v * 10000) / 10000;
  return {
    rect: { x: x0, y: y0, width: w, height: h },
    lines: lines.slice(0, MAX_CAPTURE_LINES).map(l => ({
      t: String(l.t || '').slice(0, 400),
      x: f((l.box.x0 - x0) / w), y: f((l.box.y0 - y0) / h), w: f((l.box.x1 - l.box.x0) / w), h: f((l.box.y1 - l.box.y0) / h),
    })),
  };
}

module.exports = { prepare, textFor, wordsInRect, wordsBetween, joinDisplays, captureFor };
