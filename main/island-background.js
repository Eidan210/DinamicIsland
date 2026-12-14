// =============================================================================
//  main/island-background.js — Tu foto como fondo del panel abierto
// -----------------------------------------------------------------------------
//  «Elegir imagen…» (Casa › Apariencia) copia la foto a la carpeta de datos de
//  Michi, reducida a 1400 px de ancho y en JPEG, para que la isla la cargue
//  rápido. Nunca guarda la ruta original. «Quitar imagen» la borra.
// =============================================================================

'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const core = require('./island-background-core');

const FILE_NAME = 'island-background.jpg';

const defaultDeps = {
  electron: () => require('electron'),
  dataDir: () => require('electron').app.getPath('userData'),
  owner: () => {
    try { return require('./casa-clawd').getCasaWindow() || require('./state').state.win; } catch { return null; }
  },
  setSettings: (values) => {
    const config = require('./config');
    const { state } = require('./state');
    if (config.saveSettings(values) === false) return false;
    if (state.settings) state.settings = config.validateSettings({ ...state.settings, ...values });
    try { require('./bridge').sendToRenderer('settings:changed', state.settings); } catch {}
    return true;
  },
  notify: (dataUrl) => { try { require('./bridge').sendToRenderer('island:background', dataUrl); } catch {} },
};
let deps = { ...defaultDeps };
const d = () => deps;
let busy = false;

const filePath = () => path.join(d().dataDir(), FILE_NAME);

/** La foto guardada como data: URL (la isla no puede leer archivos), o null. */
async function getBackground() {
  try {
    const bytes = await fs.readFile(filePath());
    if (bytes.length > 4 * 1024 * 1024 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
    return `data:image/jpeg;base64,${bytes.toString('base64')}`;
  } catch {
    return null;
  }
}

async function pickBackground() {
  if (busy) return { ok: false, error: 'busy' };
  busy = true;
  let temporary;
  try {
    const { dialog, nativeImage } = d().electron();
    const owner = d().owner();
    const options = {
      title: 'Elegir imagen de fondo',
      properties: ['openFile'],
      filters: [{ name: 'Imágenes', extensions: core.IMAGE_EXTENSIONS }],
    };
    const { canceled, filePaths } = owner && !owner.isDestroyed?.() ? await dialog.showOpenDialog(owner, options) : await dialog.showOpenDialog(options);
    const source = filePaths?.[0];
    if (canceled || !source) return { ok: false, canceled: true };
    if (!core.isImageFile(source)) return { ok: false, error: 'format' };
    const stat = await fs.stat(source);
    if (!stat.isFile() || stat.size > core.MAX_INPUT) return { ok: false, error: 'size' };
    const image = nativeImage.createFromBuffer(await fs.readFile(source));
    const { width, height } = image.isEmpty() ? {} : image.getSize();
    const size = core.fitWidth(width, height);
    if (!size) return { ok: false, error: 'decode' };
    const resized = size.width === width ? image : image.resize({ width: size.width, height: size.height, quality: 'best' });
    const jpeg = resized.toJPEG(84);
    await fs.mkdir(d().dataDir(), { recursive: true });
    temporary = `${filePath()}.${process.pid}.tmp`;
    await fs.writeFile(temporary, jpeg);
    await fs.rename(temporary, filePath());
    temporary = null;
    d().setSettings({ islandBackground: 'image' });
    d().notify(`data:image/jpeg;base64,${jpeg.toString('base64')}`);
    return { ok: true, width: size.width, height: size.height };
  } catch {
    return { ok: false, error: 'read' };
  } finally {
    if (temporary) await fs.unlink(temporary).catch(() => {});
    busy = false;
  }
}

async function clearBackground() {
  await fs.unlink(filePath()).catch(() => {});
  d().setSettings({ islandBackground: 'default' });
  d().notify(null);
  return { ok: true };
}

function configureForTests(overrides) {
  busy = false;
  deps = overrides ? { ...defaultDeps, ...overrides } : { ...defaultDeps };
}

module.exports = { getBackground, pickBackground, clearBackground, configureForTests, FILE_NAME };
