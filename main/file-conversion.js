'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { dialog } = require('electron');
const { state } = require('./state');

const MAX_INPUT = 32 * 1024 * 1024;
const MAX_OUTPUT = 80 * 1024 * 1024;
const INPUT_TYPES = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  avif: 'image/avif',
  bmp: 'image/bmp',
  gif: 'image/gif',
};
const OUTPUT_LABELS = { png: 'PNG', jpg: 'JPG', webp: 'WebP', pdf: 'PDF' };

function extension(name) {
  return path.extname(name).slice(1).toLowerCase();
}

function conversionFormats(name) {
  const source = extension(name);
  if (!Object.hasOwn(INPUT_TYPES, source)) return [];
  return Object.keys(OUTPUT_LABELS).filter((format) => format !== (source === 'jpeg' ? 'jpg' : source));
}

async function readConversion(item, format) {
  if (!item) return { ok: false, error: 'missing' };
  if (!conversionFormats(item.name).includes(format)) return { ok: false, error: 'format' };
  let file;
  try {
    file = await fs.open(item.path, 'r');
    const stat = await file.stat();
    if (!stat.isFile()) return { ok: false, error: 'format' };
    if (stat.size > MAX_INPUT) return { ok: false, error: 'size' };
    const bytes = new Uint8Array(stat.size);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) return { ok: false, error: 'changed' };
      offset += bytesRead;
    }
    const after = await file.stat();
    if (after.mtimeMs !== stat.mtimeMs || after.size !== stat.size) return { ok: false, error: 'changed' };
    return { ok: true, bytes, mime: INPUT_TYPES[extension(item.name)] };
  } catch {
    return { ok: false, error: 'read' };
  } finally {
    await file?.close().catch(() => {});
  }
}

function matchesFormat(bytes, format) {
  const head = bytes.subarray(0, 12);
  if (format === 'png') return head.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (format === 'jpg') return head[0] === 255 && head[1] === 216 && head[2] === 255;
  if (format === 'webp') return head.toString('ascii', 0, 4) === 'RIFF' && head.toString('ascii', 8, 12) === 'WEBP';
  return format === 'pdf' && head.toString('ascii', 0, 5) === '%PDF-';
}

async function isOriginal(source, destination) {
  const [a, b] = await Promise.all([
    fs.stat(source).catch(() => null),
    fs.stat(destination).catch(() => null),
  ]);
  const samePath = process.platform === 'win32'
    ? path.resolve(source).toLowerCase() === path.resolve(destination).toLowerCase()
    : path.resolve(source) === path.resolve(destination);
  return samePath || Boolean(a && b && a.ino && a.ino === b.ino && a.dev === b.dev);
}

async function saveConversion(item, format, bytes) {
  if (!item) return { ok: false, error: 'missing' };
  if (!conversionFormats(item.name).includes(format)) return { ok: false, error: 'format' };
  if (!(bytes instanceof Uint8Array) || !bytes.byteLength || bytes.byteLength > MAX_OUTPUT) return { ok: false, error: 'output' };
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (!matchesFormat(buffer, format)) return { ok: false, error: 'output' };
  const { win } = state;
  if (!win || win.isDestroyed() || state.dialogOpen) return { ok: false, error: 'busy' };

  let temporary;
  state.dialogOpen = true;
  try {
    const stem = path.basename(item.name, path.extname(item.name));
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      title: 'Guardar archivo convertido',
      defaultPath: path.join(path.dirname(item.path), `${stem}.${format}`),
      buttonLabel: 'Guardar',
      filters: [{ name: OUTPUT_LABELS[format], extensions: [format] }],
    });
    if (canceled || !filePath) return { ok: false, canceled: true };
    if (await isOriginal(item.path, filePath)) return { ok: false, error: 'original' };
    if (extension(filePath) !== format) return { ok: false, error: 'extension' };
    temporary = path.join(path.dirname(filePath), `.notch-${randomUUID()}.tmp`);
    await fs.writeFile(temporary, buffer, { flag: 'wx' });
    await fs.rename(temporary, filePath);
    temporary = null;
    return { ok: true, name: path.basename(filePath) };
  } catch {
    return { ok: false, error: 'write' };
  } finally {
    if (temporary) await fs.unlink(temporary).catch(() => {});
    state.dialogOpen = false;
    if (!win.isDestroyed() && state.isExpanded) win.focus();
  }
}

module.exports = { conversionFormats, readConversion, saveConversion };
