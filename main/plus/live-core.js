// =============================================================================
//  main/plus/live-core.js — Actividades en vivo (Premium), la lógica
// -----------------------------------------------------------------------------
//  Descargas del navegador (los archivos a medias de Descargas: .crdownload de
//  Chrome, Edge y Brave; .part de Firefox) y lo que mandan tus scripts con
//  «michi-actividad» (compilaciones, copias con robocopy…).
//  Ningún navegador cuenta a otras apps cuánto pesa lo que baja: de una descarga
//  se sabe lo que lleva y su velocidad, no el porcentaje.
//  Sin Electron: lo prueban test/plus-tanda3.test.js y test/actividades-vivo.test.js.
// =============================================================================

'use strict';

const PARTIAL = /\.(crdownload|part|partial|download|opdownload)$/i;
const STATES = new Set(['running', 'done', 'error']);

function isPartial(name) {
  return PARTIAL.test(String(name || '')) && !String(name).startsWith('.');
}

/** «informe.pdf.crdownload» → «informe.pdf»; «Unconfirmed 1234.crdownload» → «». */
function finalName(name) {
  const base = plainName(name);
  if (/^Unconfirmed \d+$/i.test(base) || /^[A-Za-z0-9]{6,}$/.test(base) && !base.includes('.')) return '';
  // Firefox mete ocho letras al azar delante de la extensión: «informe.wqkIFa4X.pdf.part»
  const firefox = /\.part$/i.test(String(name)) && /^(.+)\.([\w-]{8})(\.[A-Za-z0-9]{1,8})$/.exec(base);
  return firefox && /[a-z]/.test(firefox[2]) && /[A-Z0-9]/.test(firefox[2]) ? firefox[1] + firefox[3] : base;
}

/** El nombre sin la extensión de «a medias», tal cual está en la carpeta. */
function plainName(name) {
  return String(name || '').replace(PARTIAL, '');
}

// Un archivo a medias que no crece no es una descarga en marcha: está en pausa o se quedó de otro día.
const YOUNG_MS = 5000;
const IDLE_MS = 20000;

/** ¿Está bajando? Se le da un momento al verlo por primera vez, y un margen si la red se corta. */
function isDownloading(entry, now) {
  return now - entry.startedAt < YOUNG_MS || (Number.isFinite(entry.movedAt) && now - entry.movedAt < IDLE_MS);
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
    amount: formatBytes(entry.size),
    ...(Number.isFinite(entry.startedAt) ? { startedAt: entry.startedAt } : {}),
    // La isla no enseña lo que no ha crecido ni una vez desde que se mira (sobras de otro día)
    ...(entry.hidden || (entry.state === 'running' && !Number.isFinite(entry.movedAt)) ? { hidden: true } : {}),
  };
}

/**
 * Chrome baja los programas como «Unconfirmed 1234.crdownload» y solo al final les pone su nombre.
 * El archivo que acaba de aparecer y pesa al menos lo que llevaba la descarga es el suyo.
 * @param {{ name: string, size: number }[]} fresh  los que no estaban cuando empezó
 */
function finishedFile(size, fresh) {
  const fits = (fresh || []).filter(file => file && Number.isFinite(file.size) && file.size > 0 && file.size >= (size || 0));
  return fits.sort((a, b) => a.size - b.size)[0] || null;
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

const COPY_TOOLS = /^(?:robocopy|xcopy|copy|copy-item|cp|rsync|scp|teracopy|fastcopy)(?:\.(?:exe|cmd|bat))?$/i;

/** ¿Copia archivos? Lo dice el programa (robocopy, xcopy, copy…) o el nombre que le pusiste («Copiar fotos»). */
function isCopy(command, title = '') {
  const first = /^\s*(?:"([^"]+)"|(\S+))/.exec(String(command || ''));
  if (first && COPY_TOOLS.test((first[1] || first[2]).split(/[\\/]/).pop())) return true;
  return /^copi(?:a|as|ar|ando)(?:\s|$)/i.test(String(title).trim());
}

/** Una copia lanzada sin ponerle nombre: «robocopy "C:\\Mis fotos" D:\\b» → «Copiar Mis fotos». */
function copyTitle(command) {
  const words = [...String(command || '').matchAll(/"([^"]+)"|(\S+)/g)].map(match => match[1] || match[2]);
  const name = String(words[1] || '').split(/[\\/]/).filter(Boolean).pop() || '';
  return /^[^*?]{2,60}$/.test(name) && !/^[A-Za-z]:$/.test(name) ? `Copiar ${name}` : 'Copiar archivos';
}

const count = value => (Number.isSafeInteger(value) && value >= 0 ? value : null);

/** Cuánto va una copia: por tamaño si se sabe (un vídeo pesa más que cien fotos) y, si no, por archivos. */
function copyProgress({ files, filesTotal, bytes, bytesTotal } = {}) {
  if (bytesTotal > 0 && bytes != null) return Math.max(0, Math.min(1, bytes / bytesTotal));
  if (filesTotal > 0 && files != null) return Math.max(0, Math.min(1, files / filesTotal));
  return null;
}

/** «12 de 34 archivos», «1 archivo» o nada si aún no se sabe. */
function copyCount({ files, filesTotal } = {}) {
  if (files == null) return '';
  if (filesTotal > 0) return `${Math.min(files, filesTotal)} de ${filesTotal} ${filesTotal === 1 ? 'archivo' : 'archivos'}`;
  return files > 0 ? `${files} ${files === 1 ? 'archivo' : 'archivos'}` : '';
}

/** Desde cuándo se mide el avance. Si el porcentaje vuelve a empezar (otra etapa), se mide de nuevo. */
function trackProgress(previous, progress, now) {
  if (!Number.isFinite(progress)) return null;
  if (!previous || progress < previous.value - 0.02) return { from: progress, at: now, value: progress };
  return { ...previous, value: Math.max(previous.value, progress) };
}

/** Lo que falta a este ritmo, en ms (null: todavía no se puede decir). */
function remainingMs(track, now) {
  if (!track || track.value >= 1) return null;
  const done = track.value - track.from;
  const took = now - track.at;
  if (took < 4000 || done < 0.02) return null;
  return (took * (1 - track.value)) / done;
}

/** «queda 1 min», «quedan 12 min», «quedan 20 s», «queda 1 h 5 min». */
function remainingText(ms) {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return '';
  const secs = Math.ceil(ms / 1000);
  if (secs <= 5) return 'casi listo';
  if (secs < 55) return `quedan ${Math.ceil(secs / 5) * 5} s`;
  const mins = Math.max(1, Math.round(secs / 60));
  if (mins < 60) return mins === 1 ? 'queda 1 min' : `quedan ${mins} min`;
  const hours = Math.floor(mins / 60);
  return `${hours === 1 ? 'queda' : 'quedan'} ${hours} h${mins % 60 ? ` ${mins % 60} min` : ''}`;
}

/** Lo que hace falta para cancelar un comando o volver a su terminal. No sale del proceso principal. */
function cleanSource(body) {
  const pid = Number(body?.pid);
  return Number.isSafeInteger(pid) && pid > 0 ? { pid } : null;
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
  const command = text(body.command, 200);
  const copy = isCopy(command, title);
  const amounts = { files: count(body.files), filesTotal: count(body.filesTotal), bytes: count(body.bytes), bytesTotal: count(body.bytesTotal) };
  const given = body.progress == null || body.progress === '' ? null : Number(body.progress);
  // robocopy dice el porcentaje de cada archivo, no el de toda la copia: solo valen sus cuentas
  const progress = Number.isFinite(given) ? given : amounts.files != null ? copyProgress(amounts) : percentOf(line);
  const code = Number.isInteger(body.code) ? body.code : null;
  const counted = copyCount(amounts);
  return {
    id: `task:${id}`, kind: 'task', title: copy && title === text(command, 80) ? copyTitle(command) : title, state, line,
    detail: text(body.detail, 80) || (state === 'done' ? 'Terminó' : state === 'error' ? `Falló${code != null ? ` (código ${code})` : ''}` : counted || line || 'En marcha'),
    progress: Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : null,
    ...(copy ? { copy: true } : {}),
    ...(command ? { command } : {}),
    ...(counted ? { amount: counted } : {}),
  };
}

/** El aviso de la isla al terminar. */
function finishNotice(view) {
  const took = view.kind === 'task' ? (Number.isFinite(view.elapsedMs) ? ` · ${formatDuration(view.elapsedMs)}` : '') : view.amount ? ` · ${view.amount}` : '';
  if (view.state === 'done') return { tone: 'success', title: view.kind === 'download' ? 'Descarga lista' : 'Terminó', text: view.title + took };
  if (view.state === 'error') return { tone: 'danger', title: view.kind === 'download' ? 'La descarga se canceló' : 'Falló', text: view.title + took + (view.line ? ` · ${view.line}` : '') };
  return null;
}

module.exports = {
  isPartial, finalName, plainName, isDownloading, formatBytes, nextSpeed, downloadView, finishedFile, cleanLine, percentOf, formatDuration,
  isCopy, copyTitle, copyProgress, copyCount, trackProgress, remainingMs, remainingText, cleanSource, cleanReport, finishNotice,
};
