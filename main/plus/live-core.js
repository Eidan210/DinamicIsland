// =============================================================================
//  main/plus/live-core.js — Actividades en vivo (Premium), la lógica
// -----------------------------------------------------------------------------
//  Descargas del navegador (los archivos a medias de Descargas: .crdownload de
//  Chrome, Edge y Brave; .part de Firefox) y lo que mandan tus scripts con
//  «michi-actividad» (compilaciones, copias con robocopy…).
//  Sin Electron: lo prueba test/plus-tanda3.test.js.
// =============================================================================

'use strict';

const PARTIAL = /\.(crdownload|part|partial|download|opdownload)$/i;
const STATES = new Set(['running', 'done', 'error']);

function isPartial(name) {
  return PARTIAL.test(String(name || '')) && !String(name).startsWith('.');
}

/** «informe.pdf.crdownload» → «informe.pdf»; «Unconfirmed 1234.crdownload» → «». */
function finalName(name) {
  const base = String(name || '').replace(PARTIAL, '');
  return /^Unconfirmed \d+$/i.test(base) || /^[A-Za-z0-9]{6,}$/.test(base) && !base.includes('.') ? '' : base;
}

function formatBytes(bytes) {
  const value = Number(bytes);
  if (!(value >= 0)) return '';
  if (value < 1024 * 1024) return `${Math.max(1, Math.round(value / 1024))} KB`;
  const comma = text => text.replace('.', ',');
  if (value < 1024 ** 3) return `${comma((value / 1024 ** 2).toFixed(value < 10 * 1024 ** 2 ? 1 : 0))} MB`;
  return `${comma((value / 1024 ** 3).toFixed(2))} GB`;
}

/** Velocidad suavizada entre dos lecturas del tamaño. */
function nextSpeed(previousSpeed, previousSize, size, elapsedMs) {
  if (!(elapsedMs > 0) || !(size >= previousSize)) return previousSpeed || 0;
  const instant = ((size - previousSize) * 1000) / elapsedMs;
  return previousSpeed ? previousSpeed * 0.6 + instant * 0.4 : instant;
}

function downloadView(entry) {
  const name = entry.title || 'Descarga';
  const speed = entry.speed > 1024 ? ` · ${formatBytes(entry.speed)}/s` : '';
  return {
    id: entry.id, kind: 'download', title: name, state: entry.state,
    detail: entry.state === 'done' ? `Lista · ${formatBytes(entry.size)}` : entry.state === 'error' ? 'Se canceló' : `${formatBytes(entry.size)}${speed}`,
    progress: null,
  };
}

const text = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

const ANSI = /\u001b\[[0-9;?]*[ -\/]*[@-~]/g;

/** La última línea de la terminal, sin colores ni caracteres raros. */
function cleanLine(line) {
  return text(String(line ?? '').replace(ANSI, ''), 120);
}

/** «Descargando… 42%» → 0.42 (el último porcentaje de la línea). */
function percentOf(line) {
  const values = [...String(line || '').matchAll(/(\d{1,3}(?:[.,]\d+)?)\s?%/g)]
    .map(match => Number(match[1].replace(',', '.')))
    .filter(value => value >= 0 && value <= 100);
  return values.length ? values[values.length - 1] / 100 : null;
}

/** «2 min 05 s», «45 s», «1 h 03 min». */
function formatDuration(ms) {
  const secs = Math.max(0, Math.round(Number(ms) / 1000) || 0);
  if (secs < 60) return `${secs} s`;
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins} min ${String(secs % 60).padStart(2, '0')} s`;
  return `${Math.floor(mins / 60)} h ${String(mins % 60).padStart(2, '0')} min`;
}

/** Lo que manda «michi-actividad» (o cualquier script) a POST /activity. */
function cleanReport(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const id = text(body.id, 40);
  if (!/^[\w.-]{1,40}$/.test(id)) return null;
  const title = text(body.title, 80);
  if (!title) return null;
  const state = STATES.has(body.state) ? body.state : 'running';
  const line = cleanLine(body.line);
  const given = body.progress == null || body.progress === '' ? null : Number(body.progress);
  const progress = Number.isFinite(given) ? given : percentOf(line);
  const code = Number.isInteger(body.code) ? body.code : null;
  return {
    id: `task:${id}`, kind: 'task', title, state, line,
    detail: text(body.detail, 80) || (state === 'done' ? 'Terminó' : state === 'error' ? `Falló${code != null ? ` (código ${code})` : ''}` : line || 'En marcha'),
    progress: Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : null,
  };
}

/** El aviso de la isla al terminar. */
function finishNotice(view) {
  const took = view.kind === 'task' && Number.isFinite(view.elapsedMs) ? ` · ${formatDuration(view.elapsedMs)}` : '';
  if (view.state === 'done') return { tone: 'success', title: view.kind === 'download' ? 'Descarga lista' : 'Terminó', text: view.title + took };
  if (view.state === 'error') return { tone: 'danger', title: view.kind === 'download' ? 'La descarga se canceló' : 'Falló', text: view.title + took + (view.line ? ` · ${view.line}` : '') };
  return null;
}

module.exports = { isPartial, finalName, formatBytes, nextSpeed, downloadView, cleanLine, percentOf, formatDuration, cleanReport, finishNotice };
