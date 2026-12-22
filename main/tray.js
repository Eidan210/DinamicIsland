// =============================================================================
//  main/tray.js — La bandeja de archivos (página Portapapeles)
// -----------------------------------------------------------------------------
//  Sueltas archivos sobre la isla y se quedan en la bandeja hasta que los
//  arrastres a otro sitio (el escritorio, una carpeta, un correo, WhatsApp...).
//    • Se guardan como REFERENCIAS: la ruta de cada archivo, nunca una copia.
//      Si lo mueves o lo borras, la bandeja lo marca como "no está".
//    • La lista de rutas vive en tu carpeta de datos (bandeja.json), para que
//      siga ahí al reiniciar. Nada sale de tu PC.
//    • Al sacarlos se COPIAN (nunca se mueven): el original sigue en su sitio.
//    • La página nunca recibe las rutas: solo el nombre, el tamaño y el icono.
//      Para arrastrar uno pide su número y aquí empieza el arrastre de verdad
//      (webContents.startDrag).
//    • Lo que no es un archivo tuyo (una imagen arrastrada desde el navegador, un
//      adjunto de un correo) llega en la carpeta temporal de Windows, con otro
//      nombre, y desaparece solo. De eso, y solo de eso, se guarda una copia
//      (carpeta «bandeja» de los datos de Michi) hasta que lo quites.
// =============================================================================

'use strict';

const { app, dialog, nativeImage, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { ROOT_DIR, state } = require('./state');
const { sendToRenderer } = require('./bridge');
const { stripBom } = require('./config');
const { conversionFormats } = require('./file-conversion');
const thumbs = require('./thumbs');

const MAX_ITEMS = 24;
const MAX_PATH_CHARS = 4096;
const MAX_FILE_BYTES = 256 * 1024; // bandeja.json: solo rutas, nunca debería pesar tanto
const MAX_COPY_BYTES = 200 * 1024 * 1024; // lo más grande que se copia de la carpeta temporal
const DRAG_ICON_SIZE = 64;
const ICON_BATCH = 3;
const iconQueue = new Map();
let loadingIcons = false;
let mutations = Promise.resolve();

const tray = {
  items: [], // de la más nueva a la más vieja (ver describe())
  loading: null, // la primera lectura de bandeja.json (una promesa)
  saveQueue: Promise.resolve(),
  nextId: 1,
};

function getTrayPath() {
  const base = app?.getPath ? app.getPath('userData') : path.join(process.env.APPDATA || process.cwd(), 'Notch');
  return path.join(base, 'bandeja.json');
}

/** En Windows, "C:\Fotos" y "c:\fotos" son la misma carpeta. */
function keyOf(filePath) {
  return process.platform === 'win32' ? filePath.toLowerCase() : filePath;
}

/** Una ruta que nos sirve (absoluta, sin caracteres raros), o ''. */
function cleanPath(value) {
  if (typeof value !== 'string' || !value || value.length > MAX_PATH_CHARS || value.includes('\0')) return '';
  if (!path.isAbsolute(value)) return '';
  return path.resolve(value);
}

// -----------------------------------------------------------------------------
// Cada archivo: datos e icono
// -----------------------------------------------------------------------------

// Las carpetas de siempre, con el nombre que ves en el Explorador
// (en el disco se llaman Downloads, Desktop...).
const KNOWN_FOLDERS = [
  ['downloads', 'Descargas'],
  ['desktop', 'Escritorio'],
  ['documents', 'Documentos'],
  ['pictures', 'Imágenes'],
  ['videos', 'Vídeos'],
  ['music', 'Música'],
  ['home', 'Tu carpeta'],
];

/** "C:\Users\Eidan\Downloads" → "Descargas"; cualquier otra, su nombre. */
function folderName(dir) {
  if (keyOf(dir) === keyOf(copiesDir())) return 'Copia de Michi';
  for (const [name, label] of KNOWN_FOLDERS) {
    try {
      if (keyOf(app.getPath(name)) === keyOf(dir)) return label;
    } catch {
      // esa carpeta no existe en este sistema
    }
  }
  return path.basename(dir) || dir;
}

/** Lee los metadatos para que el archivo pueda usarse antes de obtener su miniatura. */
async function describe(filePath, addedAt) {
  const item = {
    id: String(tray.nextId++),
    path: filePath,
    name: path.basename(filePath) || filePath,
    folder: folderName(path.dirname(filePath)),
    size: 0,
    isDir: false,
    addedAt,
    modified: 0,
    missing: false,
    icon: null, // nativeImage (también para el arrastre)
    iconUrl: '', // el mismo, como data: para la página
    thumbnail: false, // ¿es una miniatura (foto, vídeo, PDF) o el icono del tipo de archivo?
  };
  try {
    const stat = await fs.promises.stat(filePath);
    item.isDir = stat.isDirectory();
    item.size = stat.isFile() ? stat.size : 0;
    item.modified = stat.mtimeMs;
  } catch {
    item.missing = true;
    return item;
  }
  return item;
}

/**
 * La miniatura (fotos, vídeos, PDF... la misma que enseña el Explorador) o,
 * si no tiene, el icono de su tipo de archivo. Las carpetas sin miniatura las
 * dibuja la página.
 */
async function loadIcon(item) {
  const photo = item.isDir ? null : await thumbs.openPicture(item.path, nativeImage);
  const thumb = photo ? thumbs.thumbOf(photo, nativeImage) : '';
  // aquí se queda pequeña (solo la usa el arrastre); la página recibe la grande, en JPG
  if (thumb) return { icon: fitIcon(photo), iconUrl: thumb, thumbnail: true };
  let image = null;
  // El icono del tipo de archivo (Windows lo elige por la extensión: con
  // las carpetas saldría el de un archivo cualquiera, así que ahí no).
  if (!item.isDir) {
    try {
      image = await app.getFileIcon(item.path, { size: 'large' });
    } catch {
      image = null;
    }
  }
  const icon = image && !image.isEmpty() ? image : null;
  return { icon, iconUrl: icon ? icon.toDataURL() : '', thumbnail: false };
}

/** La imagen, como mucho del tamaño que se ve bajo el cursor. */
function fitIcon(image) {
  const { width, height } = image.getSize();
  const scale = DRAG_ICON_SIZE / Math.max(width, height);
  return scale < 1 ? image.resize({ width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }) : image;
}

function queueIcons(items) {
  for (const item of items) {
    if (!item.missing) iconQueue.set(item, item.modified);
  }
  if (loadingIcons || !iconQueue.size) return;
  loadingIcons = true;
  setImmediate(async () => {
    try {
      while (iconQueue.size) {
        const batch = [...iconQueue].slice(0, ICON_BATCH);
        for (const [item] of batch) iconQueue.delete(item);
        const changed = await Promise.all(batch.map(async ([item, modified]) => {
          if (item.missing || item.modified !== modified || !tray.items.includes(item)) return false;
          const preview = await loadIcon(item).catch(() => null);
          if (!preview || item.missing || item.modified !== modified || !tray.items.includes(item)) return false;
          if (preview.iconUrl === item.iconUrl && preview.thumbnail === item.thumbnail) return false;
          Object.assign(item, preview);
          return true;
        }));
        if (changed.includes(true)) await sendState();
      }
    } finally {
      loadingIcons = false;
    }
  });
}

/** Lo que ve la página de cada archivo (sin la ruta). */
function forRenderer(item) {
  return {
    id: item.id,
    name: item.name,
    folder: item.folder,
    ext: item.isDir ? '' : path.extname(item.name).slice(1).toLowerCase().slice(0, 8),
    size: item.size,
    isDir: item.isDir,
    missing: item.missing,
    icon: item.iconUrl,
    thumbnail: item.thumbnail,
    formats: item.isDir || item.missing ? [] : conversionFormats(item.name),
  };
}

// -----------------------------------------------------------------------------
// bandeja.json
// -----------------------------------------------------------------------------

/** Lee bandeja.json la primera vez que hace falta. */
function ensureLoaded() {
  if (!tray.loading) tray.loading = readTrayFile();
  return tray.loading;
}

async function readTrayFile() {
  const filePath = getTrayPath();
  let entries = [];
  try {
    const { size } = await fs.promises.stat(filePath);
    if (size > MAX_FILE_BYTES) throw new Error('pesa demasiado');
    const data = JSON.parse(stripBom(await fs.promises.readFile(filePath, 'utf8')));
    entries = Array.isArray(data?.items) ? data.items : [];
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn(`[bandeja] No se pudo leer ${filePath} (${error.message}). Empiezo vacía.`);
    return;
  }

  const seen = new Set();
  const wanted = [];
  for (const entry of entries) {
    const filePath = cleanPath(entry?.path);
    if (!filePath || seen.has(keyOf(filePath)) || wanted.length >= MAX_ITEMS) continue;
    seen.add(keyOf(filePath));
    const addedAt = Number(entry.addedAt);
    wanted.push({ filePath, addedAt: Number.isFinite(addedAt) ? addedAt : Date.now() });
  }
  // Las que ya no existen se quedan marcadas ("no está"): quizá estaban en un USB.
  tray.items = await Promise.all(wanted.map(({ filePath, addedAt }) => describe(filePath, addedAt)));
  queueIcons(tray.items);
}

/** Guarda la lista de rutas (de una en una y sin dejar el archivo a medias). */
function saveTray() {
  const text = `${JSON.stringify({ version: 1, items: tray.items.map(({ path: filePath, addedAt }) => ({ path: filePath, addedAt })) }, null, 2)}\n`;
  const job = tray.saveQueue.then(() => writeTrayFile(text));
  tray.saveQueue = job;
  return job;
}

async function writeTrayFile(text) {
  const filePath = getTrayPath();
  const tempPath = `${filePath}.tmp`;
  try {
    await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
    await fs.promises.writeFile(tempPath, text, 'utf8');
    try {
      await fs.promises.rename(tempPath, filePath);
    } catch {
      await fs.promises.writeFile(filePath, text, 'utf8');
      await fs.promises.rm(tempPath, { force: true });
    }
  } catch (error) {
    console.warn(`[bandeja] No se pudo guardar ${filePath}: ${error.message}`);
  }
}

// -----------------------------------------------------------------------------
// Lo que pide la página
// -----------------------------------------------------------------------------

/** La bandeja para la página: { items: [...] }. */
async function getTrayState() {
  await ensureLoaded();
  return { items: tray.items.map(forRenderer), max: MAX_ITEMS };
}

async function sendState() {
  sendToRenderer('tray:state', await getTrayState());
}

/**
 * Añade archivos (las rutas las saca preload.js de lo que sueltas).
 * Devuelve también los ids de los archivos recibidos, incluidos los que ya estaban.
 */
function addPaths(paths) {
  return changeTray(() => addToTray(paths));
}

function changeTray(change) {
  const next = mutations.then(change);
  // Un fallo no bloquea las siguientes operaciones sobre la bandeja.
  mutations = next.catch(() => {});
  return next;
}

async function addToTray(paths) {
  await ensureLoaded();
  const result = { ok: true, added: 0, duplicate: 0, missing: 0, full: 0, ids: [] };
  if (!Array.isArray(paths)) return { ...result, ok: false };

  const known = new Map(tray.items.map((item) => [keyOf(item.path), item]));
  const fresh = new Map();
  const received = new Set();
  for (const value of paths.slice(0, 200)) {
    const filePath = cleanPath(value);
    if (!filePath) {
      result.missing++;
      continue;
    }
    const key = keyOf(filePath);
    if (known.has(key) || fresh.has(key)) {
      result.duplicate++;
      received.add(key);
    } else if (tray.items.length + fresh.size >= MAX_ITEMS) {
      result.full++;
    } else {
      fresh.set(key, filePath);
      received.add(key);
    }
  }

  const now = Date.now();
  const described = await Promise.all([...fresh.values()].map((filePath) => describe(filePath, now)));
  const added = described.filter((item) => !item.missing);
  const updated = [];
  for (const key of received) {
    const item = known.get(key);
    if (!item?.missing) continue;
    const current = await describe(item.path, item.addedAt);
    if (!current.missing) updated.push(Object.assign(item, current, { id: item.id }));
  }
  for (const item of added) known.set(keyOf(item.path), item);
  for (const key of received) {
    const item = known.get(key);
    if (item && !item.missing) result.ids.push(item.id);
  }
  result.missing += described.length - added.length;
  result.added = added.length;
  if (added.length) {
    tray.items = [...added, ...tray.items]; // las nuevas, delante
    saveTray();
  }
  if (added.length || updated.length) {
    await sendState();
    queueIcons([...added, ...updated]);
  }
  return result;
}

// -----------------------------------------------------------------------------
// Lo que sueltas sin ser un archivo tuyo: se guarda una copia
// -----------------------------------------------------------------------------

function copiesDir() {
  return path.join(path.dirname(getTrayPath()), 'bandeja');
}

/** ¿Está dentro de esa carpeta? */
function isInside(filePath, dir) {
  const relative = path.relative(keyOf(dir), keyOf(filePath));
  return Boolean(relative) && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/** ¿Está en la carpeta temporal? Windows la puede dar con el nombre corto («EIDANC~1»): se comparan las de verdad. */
async function isTemporary(filePath) {
  const real = (one) => fs.promises.realpath(one).catch(() => one);
  return isInside(filePath, os.tmpdir()) || isInside(await real(filePath), await real(os.tmpdir()));
}

/** De qué es por lo que hay dentro (los primeros bytes): su extensión, o '' si no es una foto ni un PDF. */
function typeOf(head) {
  const text = Buffer.from(head.subarray(0, 12)).toString('latin1');
  if (text.startsWith('\x89PNG')) return '.png';
  if (text.startsWith('\xff\xd8\xff')) return '.jpg';
  if (text.startsWith('GIF8')) return '.gif';
  if (text.startsWith('%PDF')) return '.pdf';
  if (text.startsWith('RIFF') && text.endsWith('WEBP')) return '.webp';
  if (text.endsWith('ftypavif')) return '.avif';
  return '';
}

/** Un nombre que Windows acepta; si no trae extensión, la de lo que hay dentro. */
function safeName(name, head = Buffer.alloc(0)) {
  // eslint-disable-next-line no-control-regex
  let clean = path.basename(String(name || '').replace(/\\/g, '/')).replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').replace(/[. ]+$/, '').trim();
  const known = typeOf(head);
  let ext = path.extname(clean);
  if (!ext || ext === '.' || ext.toLowerCase() === '.tmp') {
    clean = ext ? clean.slice(0, -ext.length) : clean;
    ext = known;
  } else {
    clean = clean.slice(0, -ext.length);
  }
  if (!clean || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(clean)) clean = known && known !== '.pdf' ? 'imagen' : 'archivo';
  return clean.slice(0, 100).trim() + ext;
}

/** El nombre de lo que llega sin ruta: su extensión es la de lo que hay dentro, diga lo que diga el suyo. */
function nameOfBytes(name, data) {
  const known = typeOf(data);
  const clean = safeName(name, data);
  const ext = path.extname(clean);
  const same = known === '.jpg' ? /^\.(jpe?g|jfif)$/i.test(ext) : ext.toLowerCase() === known;
  return same ? clean : clean.slice(0, clean.length - ext.length) + known;
}

/** Guarda la copia sin pisar otra: "foto.png", "foto (2).png"… */
async function saveCopy(name, write) {
  const dir = copiesDir();
  await fs.promises.mkdir(dir, { recursive: true });
  const ext = path.extname(name);
  const base = name.slice(0, name.length - ext.length);
  for (let n = 1; n < 1000; n++) {
    const target = path.join(dir, n === 1 ? name : `${base} (${n})${ext}`);
    try {
      await write(target);
      return target;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }
  return '';
}

/** Lo que se apunta en la bandeja por cada cosa soltada: su ruta o la de su copia ('' si no se puede). */
async function settleDropped({ path: value, name, bytes }) {
  const filePath = cleanPath(value);
  if (filePath && !(await isTemporary(filePath))) return { path: filePath };
  try {
    if (filePath) {
      const stat = await fs.promises.stat(filePath);
      if (!stat.isFile() || stat.size > MAX_COPY_BYTES) return { path: filePath };
      const file = await fs.promises.open(filePath, 'r');
      const head = Buffer.alloc(12);
      await file.read(head, 0, head.length, 0).finally(() => file.close());
      const target = safeName(name || path.basename(filePath), head);
      return { path: await saveCopy(target, (to) => fs.promises.copyFile(filePath, to, fs.constants.COPYFILE_EXCL)), copy: true };
    }
    // sin ruta solo hay lo que diga la página: se guardan fotos y PDF, y nada que se pueda ejecutar
    if (!bytes?.length || bytes.length > MAX_COPY_BYTES || !typeOf(bytes)) return { path: '' };
    const data = Buffer.from(bytes);
    return { path: await saveCopy(nameOfBytes(name, data), (to) => fs.promises.writeFile(to, data, { flag: 'wx' })), copy: true };
  } catch (error) {
    console.warn(`[bandeja] No se pudo guardar la copia: ${error.message}`);
    return { path: filePath };
  }
}

/**
 * Lo que sueltas sobre la isla: [{ path, name, bytes? }]. Los archivos tuyos se
 * apuntan donde están; lo que vive en la carpeta temporal se copia antes.
 */
function addDropped(files) {
  const list = (Array.isArray(files) ? files : []).slice(0, 200).map((file) => (typeof file === 'string' ? { path: file } : {
    path: typeof file?.path === 'string' ? file.path : '',
    name: typeof file?.name === 'string' ? file.name.slice(0, 260) : '',
    bytes: file?.bytes instanceof Uint8Array ? file.bytes : null,
  }));
  return changeTray(async () => {
    await ensureLoaded();
    const room = MAX_ITEMS - tray.items.length;
    const settled = [];
    // sin sitio no se copia nada: se cuenta como lo demás que no cabe
    for (const file of list) settled.push(settled.filter((one) => one.copy).length < room ? await settleDropped(file) : { path: file.path || path.join(copiesDir(), 'lleno') });
    const result = await addToTray(settled.map((one) => one.path));
    // una copia que al final no entró no se queda ocupando sitio
    const kept = new Set(tray.items.map((item) => keyOf(item.path)));
    for (const one of settled) if (one.copy && one.path && !kept.has(keyOf(one.path))) fs.promises.rm(one.path, { force: true }).catch(() => {});
    return result;
  });
}

/** Al quitar algo de la bandeja: si era una copia de Michi, a la papelera (se puede recuperar). */
function dropCopies(items) {
  for (const item of items) if (!item.missing && isInside(item.path, copiesDir())) Promise.resolve(shell.trashItem?.(item.path)).catch(() => {});
}

/** El botón "Añadir…": elegir archivos con la ventana de Windows. */
async function pickFiles() {
  const { win } = state;
  if (!win || win.isDestroyed() || state.dialogOpen) return { ok: false };
  // Mientras la ventana de elegir está abierta, el panel no se cierra (main/window.js).
  state.dialogOpen = true;
  try {
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: 'Añadir a la bandeja',
      buttonLabel: 'Añadir',
      properties: ['openFile', 'multiSelections'],
    });
    if (canceled || !filePaths.length) return { ok: true, added: 0, duplicate: 0, missing: 0, full: 0 };
    return await addPaths(filePaths);
  } finally {
    state.dialogOpen = false;
    if (!win.isDestroyed() && state.isExpanded) win.focus();
  }
}

function removeItem(id) {
  return changeTray(async () => {
    await ensureLoaded();
    const item = tray.items.find((entry) => entry.id === String(id));
    if (!item) return;
    tray.items = tray.items.filter((entry) => entry !== item);
    iconQueue.delete(item);
    dropCopies([item]);
    saveTray();
    await sendState();
  });
}

/** "Vaciar": quita todo de la bandeja (los archivos siguen en su sitio). */
function clearTray() {
  return changeTray(async () => {
    await ensureLoaded();
    if (!tray.items.length) return;
    dropCopies(tray.items);
    tray.items = [];
    iconQueue.clear();
    saveTray();
    await sendState();
  });
}

/** Al abrir la página: ¿sigue todo en su sitio? (Solo entonces: no se vigila nada.) */
async function refreshTray() {
  await ensureLoaded();
  let changed = false;
  await Promise.all(
    tray.items.map(async (item) => {
      try {
        const stat = await fs.promises.stat(item.path);
        const size = stat.isFile() ? stat.size : 0;
        if (item.missing || size !== item.size || stat.mtimeMs !== item.modified) {
          // Volvió a aparecer o cambió (p. ej. editaste la foto): icono nuevo
          Object.assign(item, { missing: false, size, isDir: stat.isDirectory(), modified: stat.mtimeMs });
          queueIcons([item]);
          changed = true;
        }
      } catch {
        if (!item.missing) {
          item.missing = true;
          changed = true;
        }
      }
    })
  );
  if (changed) await sendState();
}

async function getFiles(ids) {
  await ensureLoaded();
  const byId = new Map(tray.items.map((item) => [item.id, item]));
  return [...new Set(ids)].map((id) => byId.get(id)).filter((item) => item && !item.isDir && !item.missing);
}

/** El icono que se ve bajo el cursor al arrastrar (como mucho de 64 px). */
function dragIconFor(item) {
  let icon = item?.icon;
  if (!icon || icon.isEmpty()) icon = nativeImage.createFromPath(path.join(ROOT_DIR, 'assets', 'icon.png'));
  return icon.isEmpty() ? null : fitIcon(icon);
}

/**
 * Empieza a arrastrar uno o varios archivos hacia fuera. Mientras arrastras,
 * startDrag no termina; al soltar (o cancelar), avisamos a la página.
 */
function startDragOut(ids) {
  const { win } = state;
  if (!win || win.isDestroyed() || !Array.isArray(ids)) return;
  const wanted = new Set(ids.map(String));
  const chosen = tray.items.filter((item) => wanted.has(item.id) && !item.missing);
  const items = chosen.filter((item) => fs.existsSync(item.path));
  if (items.length !== chosen.length) refreshTray(); // alguno ya no está: que la página lo vea
  const icon = dragIconFor(items[0]);
  if (!items.length || !icon) {
    sendToRenderer('tray:drag-end');
    return;
  }
  try {
    win.webContents.startDrag({ files: items.map((item) => item.path), icon });
  } catch (error) {
    console.warn(`[bandeja] No se pudo arrastrar: ${error.message}`);
  } finally {
    sendToRenderer('tray:drag-end');
  }
}

/** "Mostrar en la carpeta": abre el Explorador con el archivo marcado. */
function showInFolder(id) {
  const item = tray.items.find((other) => other.id === String(id));
  if (item && !item.missing) shell.showItemInFolder(item.path);
}

/**
 * Abre el archivo directamente en el sistema operativo mediante shell.openPath (Fase 16).
 */
async function openFile(id) {
  await ensureLoaded();
  const item = tray.items.find((other) => other.id === String(id));
  if (item && !item.missing) {
    if (typeof shell?.openPath !== 'function') return { ok: true, fallback: true };
    const error = await shell.openPath(item.path);
    if (error) {
      console.warn(`[bandeja] No se pudo abrir ${item.path}: ${error}`);
      return { ok: false, error };
    }
    return { ok: true };
  }
  return { ok: false, error: 'not_found' };
}

module.exports = {
  getTrayState,
  addPaths,
  addDropped,
  safeName,
  pickFiles,
  removeItem,
  clearTray,
  refreshTray,
  startDragOut,
  showInFolder,
  openFile,
  getFiles,
  MAX_ITEMS,
};
