// =============================================================================
//  main/speech-models.js — Modelos de voz: qué son, dónde están y su descarga
// -----------------------------------------------------------------------------
//  • parakeet: el dictado preciso (Parakeet TDT 0.6B v3 de NVIDIA, CC-BY-4.0).
//  • kws: el que reconoce «Hey Michi» sin internet.
//  Los dos vienen de las versiones públicas de sherpa-onnx en GitHub. La
//  descarga se comprueba con su huella SHA-256 (los carga código nativo) y se
//  descomprime aparte: la carpeta final solo aparece cuando está completa, así
//  que apagar el equipo a medias nunca deja un modelo roto.
// =============================================================================

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');

const HOSTS = new Set(['github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com']);
const RELEASES = 'https://github.com/k2-fsa/sherpa-onnx/releases/download';
const MAX_REDIRECTS = 5;

const PARAKEET = 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8';
const KWS = 'sherpa-onnx-kws-zipformer-zh-en-3M-2025-12-20';

const MODELS = Object.freeze({
  parakeet: Object.freeze({
    folder: PARAKEET,
    url: `${RELEASES}/asr-models/${PARAKEET}.tar.bz2`,
    sha256: 'a2bc508667e1016024d4a335627c1f3d866a0b9e70a2279fed299b18e756e3d1',
    bytes: 488_251_891,
    unpackedBytes: 672_000_000,
    // nombre y tamaño mínimo: con un archivo a medias el motor nativo se cae
    files: Object.freeze([['encoder.int8.onnx', 600_000_000], ['decoder.int8.onnx', 10_000_000], ['joiner.int8.onnx', 5_000_000], ['tokens.txt', 50_000]]),
  }),
  kws: Object.freeze({
    folder: KWS,
    url: `${RELEASES}/kws-models/${KWS}.tar.bz2`,
    sha256: '68447f4fbc67e70eee3a93961f36e81e98f47aef73ce7e7ca00885c6cd3616a6',
    bytes: 32_885_699,
    unpackedBytes: 40_000_000,
    files: Object.freeze([
      ['encoder-epoch-13-avg-2-chunk-16-left-64.int8.onnx', 4_000_000],
      ['decoder-epoch-13-avg-2-chunk-16-left-64.onnx', 600_000],
      ['joiner-epoch-13-avg-2-chunk-16-left-64.int8.onnx', 60_000],
      ['tokens.txt', 1_000],
    ]),
  }),
});

/** Idiomas que entiende Parakeet v3 (los demás siguen con Whisper). */
const PARAKEET_LANGUAGES = new Set(['bg', 'hr', 'cs', 'da', 'nl', 'en', 'et', 'fi', 'fr', 'de', 'el', 'hu', 'it', 'lv', 'lt', 'mt', 'pl', 'pt', 'ro', 'sk', 'sl', 'es', 'sv', 'ru', 'uk']);

function speaksLanguage(language) {
  const code = String(language || 'es').trim().toLowerCase().split(/[-_]/)[0];
  return code === 'auto' || PARAKEET_LANGUAGES.has(code);
}

/** ¿Está el modelo entero en esa carpeta? */
function isComplete(model, folder) {
  if (!folder) return false;
  try {
    return model.files.every(([name, min]) => fs.statSync(path.join(folder, name)).size >= min);
  } catch {
    return false;
  }
}

/** Baja `url` a `file` y devuelve su SHA-256. Solo HTTPS y solo desde GitHub, también al redirigir. */
function fetchTo(url, file, { maxBytes, onProgress = () => {}, onRequest = () => {} } = {}, redirects = 0) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || !HOSTS.has(parsed.hostname)) return reject(new Error('Dirección de descarga no permitida.'));
    const request = https.get(parsed, { timeout: 30_000 }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects < MAX_REDIRECTS) {
        res.resume();
        return fetchTo(new URL(res.headers.location, parsed).href, file, { maxBytes, onProgress, onRequest }, redirects + 1).then(resolve, reject);
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error(`La descarga respondió ${res.statusCode}.`)); }
      const total = Number(res.headers['content-length'] || 0);
      const hash = crypto.createHash('sha256');
      const out = fs.createWriteStream(file);
      let done = 0;
      const fail = (error) => { request.destroy(); out.destroy(); reject(error); };
      res.on('data', (chunk) => {
        done += chunk.length;
        if (maxBytes && done > maxBytes) return fail(new Error('El archivo es más grande de lo esperado.'));
        hash.update(chunk);
        onProgress(done, total);
      });
      res.on('error', fail);
      res.on('aborted', () => fail(new Error('La descarga se cortó.')));
      out.on('error', fail);
      out.on('finish', () => out.close(() => resolve(hash.digest('hex'))));
      res.pipe(out);
    });
    request.on('timeout', () => request.destroy(new Error('La descarga tardó demasiado.')));
    request.on('error', reject);
    onRequest(request);
  });
}

/** El tar de Windows (abre .tar.bz2). Con la ruta completa: el de Git, si está antes en el PATH, no entiende «C:\». */
function tarCommand() {
  return process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
}

function extract(archive, folder) {
  return new Promise((resolve, reject) => {
    execFile(tarCommand(), ['-xjf', archive, '-C', folder], { windowsHide: true, timeout: 20 * 60_000 },
      (error) => (error ? reject(new Error('No se pudo descomprimir el modelo.')) : resolve()));
  });
}

async function freeBytes(folder) {
  try {
    const info = await fs.promises.statfs(folder);
    return Number(info.bavail) * Number(info.bsize);
  } catch {
    return Infinity; // si no se puede saber, no se bloquea la descarga
  }
}

const gigas = (bytes) => (bytes / 1e9).toFixed(1).replace('.', ',');

/**
 * Descarga, comprueba y deja el modelo en `base/<carpeta>`. Avisa con
 * onProgress({ phase: 'download' | 'extract', percent }).
 */
async function install(model, base, { onProgress = () => {}, onRequest = () => {}, download = fetchTo } = {}) {
  const target = path.join(base, model.folder);
  if (isComplete(model, target)) return target;
  await fs.promises.mkdir(base, { recursive: true });
  const archive = path.join(base, `${model.folder}.tar.bz2.part`);
  const temp = path.join(base, `.${model.folder}.tmp`);
  const clean = async () => {
    await fs.promises.rm(archive, { force: true }).catch(() => {});
    await fs.promises.rm(temp, { recursive: true, force: true }).catch(() => {});
  };
  try {
    await clean();
    const needed = model.bytes + model.unpackedBytes + 100_000_000;
    const free = await freeBytes(base);
    if (free < needed) throw new Error(`Hacen falta ${gigas(needed)} GB libres en el disco y quedan ${gigas(free)}.`);

    let last = -1;
    const hash = await download(model.url, archive, {
      maxBytes: model.bytes,
      onRequest,
      onProgress: (done) => {
        const percent = Math.min(100, Math.floor(done * 100 / model.bytes));
        if (percent !== last) { last = percent; onProgress({ phase: 'download', percent }); }
      },
    });
    if (hash !== model.sha256) throw new Error('El archivo llegó dañado o no es el esperado. Vuelve a intentarlo.');

    onProgress({ phase: 'extract', percent: 100 });
    await fs.promises.mkdir(temp, { recursive: true });
    await extract(archive, temp);
    const unpacked = path.join(temp, model.folder);
    if (!isComplete(model, unpacked)) throw new Error('El archivo descargado no trae el modelo esperado.');
    // Fuera lo que no se usa (audios de ejemplo y versiones más pesadas); quedan la licencia y el LÉEME.
    const keep = new Set(model.files.map(([name]) => name));
    for (const entry of await fs.promises.readdir(unpacked)) {
      if (!keep.has(entry) && !/^(?:readme|license)/i.test(entry)) await fs.promises.rm(path.join(unpacked, entry), { recursive: true, force: true });
    }
    await fs.promises.rm(target, { recursive: true, force: true }); // restos de una copia incompleta
    await fs.promises.rename(unpacked, target);
    return target;
  } finally {
    await clean();
  }
}

module.exports = { MODELS, isComplete, speaksLanguage, install, tarCommand, _internal: { fetchTo } };
