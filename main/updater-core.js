// =============================================================================
//  main/updater-core.js — Piezas de las actualizaciones que no usan Electron
// -----------------------------------------------------------------------------
//  latest.yml lo escribe scripts/stage-update.cjs al compilar. Solo leemos las
//  claves que escribimos nosotros (version, path, sha512, size, signature,
//  releaseDate), así que basta un lector de "clave: valor" sencillo.
// =============================================================================

'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');

const installerPattern = /^(?:Michi|Notch)-Setup-\d+\.\d+\.\d+(?:-[a-z]+\.\d+)?-x64\.exe$/;

function unquote(value) {
  const text = value.trim();
  if ((text.startsWith("'") && text.endsWith("'")) || (text.startsWith('"') && text.endsWith('"'))) return text.slice(1, -1);
  return text;
}

/** Lee latest.yml. Devuelve { version, path, sha512, size, signature, releaseDate } o null. */
function parseManifest(text) {
  if (typeof text !== 'string' || text.length > 16_384) return null;
  const data = {};
  for (const line of text.split(/\r?\n/)) {
    const match = /^([a-zA-Z0-9]+):\s*(.*)$/.exec(line);
    if (match && !Object.hasOwn(data, match[1])) data[match[1]] = unquote(match[2]);
  }
  const size = Number(data.size);
  if (!parseVersion(data.version) || !installerPattern.test(data.path || '')
    || !/^[A-Za-z0-9+/]{86}==$/.test(data.sha512 || '') || !Number.isSafeInteger(size) || size <= 0 || size > 2_000_000_000) return null;
  return {
    version: data.version, path: data.path, sha512: data.sha512, size,
    signature: data.signature || '', releaseDate: data.releaseDate || '',
  };
}

function writeManifest({ version, path, sha512, size, signature, releaseDate }) {
  return [
    'version: ' + version,
    'path: ' + path,
    'sha512: ' + sha512,
    'size: ' + size,
    "releaseDate: '" + releaseDate + "'",
    'signature: ' + signature,
    '',
  ].join('\n');
}

function parseVersion(text) {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([a-z]+)\.(\d+))?$/.exec(typeof text === 'string' ? text : '');
  if (!match) return null;
  return { core: [Number(match[1]), Number(match[2]), Number(match[3])], tag: match[4] || null, build: match[5] ? Number(match[5]) : null };
}

/** <0 si a es más vieja que b, 0 si iguales, >0 si a es más nueva. Una beta va antes que su versión final. */
function compareVersions(a, b) {
  const left = parseVersion(a);
  const right = parseVersion(b);
  if (!left || !right) return 0;
  for (let index = 0; index < 3; index++) {
    if (left.core[index] !== right.core[index]) return left.core[index] - right.core[index];
  }
  if (!left.tag && !right.tag) return 0;
  if (!left.tag) return 1;
  if (!right.tag) return -1;
  if (left.tag !== right.tag) return left.tag < right.tag ? -1 : 1;
  return left.build - right.build;
}

/** sha512 en base64 de un archivo (el formato de latest.yml). */
function fileSha512(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha512');
    fs.createReadStream(file).on('error', reject).on('data', chunk => hash.update(chunk)).on('end', () => resolve(hash.digest('base64')));
  });
}

/** Une la dirección base con el archivo y exige que se quede en el mismo origen. */
function assetUrl(base, file) {
  if (file !== 'latest.yml' && !installerPattern.test(file)) throw new Error('Archivo de actualización no válido.');
  const root = new URL(base.endsWith('/') ? base : base + '/');
  const url = new URL(encodeURIComponent(file), root);
  if (url.origin !== root.origin || !url.pathname.startsWith(root.pathname)) throw new Error('Dirección de actualización no válida.');
  return url;
}

/** Solo HTTPS, salvo un servidor local de pruebas. */
function validBaseUrl(text) {
  try {
    const url = new URL(text);
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    return (url.protocol === 'https:' || (local && url.protocol === 'http:')) && !url.username && !url.password && !url.search && !url.hash;
  } catch { return false; }
}

module.exports = { parseManifest, writeManifest, parseVersion, compareVersions, fileSha512, assetUrl, validBaseUrl, installerPattern };
