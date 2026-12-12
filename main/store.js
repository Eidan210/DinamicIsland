// =============================================================================
//  main/store.js — Tienda de temas y accesorios del gatito (Casa › Tienda)
// -----------------------------------------------------------------------------
//  1. El catálogo llega del servidor de Michi firmado con la misma clave que
//     las licencias. Si la firma no cuadra, no se muestra nada.
//  2. Cada artículo pasa otra vez por store-items-core: solo colores #rrggbb y
//     figuras revisadas. La isla nunca recibe CSS ni SVG en texto.
//  3. Comprar: la app crea el pedido con tu licencia y abre tu comprobante
//     privado en el navegador; desde ahí se paga con Wompi. Al confirmarse el
//     pago, el servidor firma la lista de artículos de tu licencia para este
//     equipo y la app la guarda. Sin esa lista firmada nada se puede usar.
//  4. Lo que tienes puesto (un tema, un accesorio y un pack de temporada) vive en shop.json, junto a
//     la licencia. Con Premium en pausa, la isla vuelve a su aspecto normal.
// =============================================================================

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const core = require('./license-core');
const items = require('./store-items-core');
const license = require('./license');

const REFRESH_EVERY_MS = 6 * 60 * 60 * 1000;
const POLL_EVERY_MS = 15_000;
const POLL_TIMES = 60; // 15 minutos esperando a Wompi
const listeners = new Set();
let electron = null;
try { electron = require('electron'); } catch {}

let cache = null; // { catalog: { text, signature }, token, equipped: { theme, accessory }, available }
let status = { loading: false, error: '', pending: null };
let timer = null;
let pollTimer = null;
let polls = 0;

function dataDir() {
  return electron?.app?.getPath ? electron.app.getPath('userData') : path.join(require('node:os').tmpdir(), 'notch-license');
}
const shopFile = () => path.join(dataDir(), 'shop.json');

function load() {
  if (cache) return cache;
  cache = { catalog: null, token: '', equipped: { theme: '', accessory: '', pack: '' }, available: false };
  try {
    const raw = JSON.parse(fs.readFileSync(shopFile(), 'utf8'));
    if (typeof raw.catalog?.text === 'string' && typeof raw.catalog?.signature === 'string') cache.catalog = raw.catalog;
    if (typeof raw.token === 'string') cache.token = raw.token;
    for (const kind of ['theme', 'accessory', 'pack']) {
      const id = raw.equipped?.[kind];
      if (typeof id === 'string' && items.idPattern.test(id)) cache.equipped[kind] = id;
    }
  } catch {}
  return cache;
}

function save() {
  const data = load();
  const file = shopFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(temporary, JSON.stringify({ v: 1, catalog: data.catalog, token: data.token, equipped: data.equipped }));
  fs.renameSync(temporary, file);
}

/** Los artículos del catálogo guardado, solo si su firma es de Michi. */
function catalogItems() {
  const data = load();
  if (!data.catalog || !core.verifyCatalog(data.catalog.text, data.catalog.signature, license.publicKey())) return [];
  try {
    const parsed = JSON.parse(data.catalog.text);
    return parsed?.v === 1 ? items.validateCatalog(parsed.items).items : [];
  } catch { return []; }
}

/** Ids comprados: lista firmada para esta licencia y este equipo, con Premium activo. */
async function ownedIds() {
  const current = license.currentLicense();
  if (!current || license.describe().state !== 'active') return [];
  const device = await license.getDeviceId();
  const result = core.itemsStatus(load().token, { reference: current.reference, device, publicKey: license.publicKey() });
  return result.state === 'valid' || result.state === 'refresh' ? result.items : [];
}

async function describe() {
  const data = load();
  const owned = new Set(await ownedIds());
  const premium = license.describe().state === 'active';
  return {
    configured: Boolean(license.publicKey()), server: Boolean(license.serverUrl()), premium,
    available: data.available === true, loading: status.loading, error: status.error,
    pending: status.pending ? { item: status.pending.item } : null,
    equipped: { ...data.equipped },
    items: catalogItems().map(item => ({
      ...item, owned: owned.has(item.id),
      equipped: data.equipped[item.kind] === item.id,
      inSeason: item.kind === 'pack' ? items.inSeason(item.season) : false,
    })),
  };
}

/** Lo que la isla dibuja: colores y figuras ya revisados, o nada. */
async function getLook() {
  const data = load();
  const owned = new Set(await ownedIds());
  const list = catalogItems();
  const theme = list.find(item => item.kind === 'theme' && item.id === data.equipped.theme && owned.has(item.id));
  const accessory = list.find(item => item.kind === 'accessory' && item.id === data.equipped.accessory && owned.has(item.id));
  // Un pack puesto manda sobre el tema; su accesorio, si trae, manda sobre el suelto.
  const pack = list.find(item => item.kind === 'pack' && item.id === data.equipped.pack && owned.has(item.id));
  return {
    colors: pack ? pack.colors : theme ? theme.colors : null,
    accessory: pack?.accessory || (accessory ? accessory.accessory : null),
    island: pack ? pack.island.style : '',
  };
}

async function emit() {
  const [state, look] = await Promise.all([describe(), getLook()]);
  for (const listener of listeners) {
    try { listener(state, look); } catch {}
  }
  return state;
}
function onChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

async function request(route, body) {
  const base = license.serverUrl();
  if (!base) throw Object.assign(new Error('Esta versión no tiene la dirección del servidor de Michi.'), { code: 'no-server' });
  const response = await fetch(base + route, {
    method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(10_000),
    headers: body ? { 'Content-Type': 'application/json', Accept: 'application/json' } : { Accept: 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await response.json(); } catch {}
  if (!response.ok) throw Object.assign(new Error(data?.error || 'La tienda no respondió.'), { status: response.status });
  return data;
}

/** Pide al servidor la lista firmada de lo comprado con esta licencia. */
async function refreshOwned() {
  const current = license.currentLicense();
  if (!current || license.describe().state !== 'active') return [];
  const device = await license.getDeviceId();
  const result = await request('/api/store/entitlements', { license: current.key, device });
  const check = core.itemsStatus(result?.token, { reference: current.reference, device, publicKey: license.publicKey() });
  if (check.state !== 'valid' && check.state !== 'refresh') throw new Error('El servidor devolvió una lista de artículos que no es válida.');
  load().token = result.token;
  save();
  return check.items;
}

/** Trae el catálogo (y lo comprado). Sin internet se queda con lo guardado. */
async function refresh() {
  if (status.loading) return describe();
  status.loading = true;
  status.error = '';
  try {
    const result = await request('/api/store/catalog');
    if (!core.verifyCatalog(result?.catalog, result?.signature, license.publicKey())) {
      throw new Error('El catálogo no trae la firma de Michi.');
    }
    const data = load();
    data.catalog = { text: result.catalog, signature: result.signature };
    data.available = result.available === true;
    save();
    await refreshOwned();
  } catch (error) {
    status.error = error.code === 'no-server' ? '' : (error.message || 'No se pudo abrir la tienda.');
  } finally {
    status.loading = false;
  }
  return emit();
}

function stopPolling() {
  clearTimeout(pollTimer);
  pollTimer = null;
  status.pending = null;
}

/** Tras abrir el pago, pregunta cada 15 s si ya llegó el artículo. */
function pollPurchase() {
  clearTimeout(pollTimer);
  pollTimer = setTimeout(async () => {
    polls += 1;
    try {
      const owned = await refreshOwned();
      if (owned.includes(status.pending?.item)) stopPolling();
    } catch {}
    if (status.pending && polls >= POLL_TIMES) stopPolling();
    else if (status.pending) pollPurchase();
    void emit();
  }, POLL_EVERY_MS);
  pollTimer.unref?.();
}

/**
 * Compra un artículo. La persona escribe su correo y acepta las condiciones en
 * la Casa; aquí solo se manda al servidor y se abre el comprobante privado.
 */
async function buy(options = {}) {
  const id = typeof options.item === 'string' ? options.item : '';
  const email = typeof options.email === 'string' ? options.email.trim().slice(0, 254) : '';
  const item = catalogItems().find(entry => entry.id === id);
  if (!item) return { ok: false, error: 'Ese artículo ya no está en la tienda.' };
  if (options.acceptedTerms !== true || options.authorizedData !== true) {
    return { ok: false, error: 'Acepta las condiciones y el tratamiento de datos para comprar.' };
  }
  const current = license.currentLicense();
  if (!current || license.describe().state !== 'active') return { ok: false, error: 'Activa Michi Premium en este equipo para comprar en la tienda.' };
  try {
    const result = await request('/api/store/orders', {
      license: current.key, device: await license.getDeviceId(), item: id, email,
      acceptedTerms: true, authorizedData: true, requestId: crypto.randomUUID(),
    });
    const base = license.serverUrl();
    const receipt = typeof result?.receiptUrl === 'string' ? URL.parse(result.receiptUrl) : null;
    // Solo el comprobante del propio servidor: desde él se paga en Wompi.
    if (!receipt || receipt.origin !== new URL(base).origin || !/^\/pago\/MICHI-[a-f0-9]{36}$/.test(receipt.pathname)) {
      throw new Error('El servidor devolvió un enlace de pago que no es válido.');
    }
    await electron?.shell?.openExternal?.(receipt.href);
    status.pending = { item: id, reference: result.reference };
    polls = 0;
    pollPurchase();
    void emit();
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error.message || 'No se pudo crear el pedido.' };
  }
}

/** Pone o quita un tema o un accesorio. Solo lo comprado. */
async function equip(kind, id = '') {
  if (!['theme', 'accessory', 'pack'].includes(kind)) return { ok: false, error: 'Tipo de artículo desconocido.' };
  const data = load();
  if (id) {
    const item = catalogItems().find(entry => entry.id === id && entry.kind === kind);
    if (!item || !(await ownedIds()).includes(id)) return { ok: false, error: 'Primero compra este artículo.' };
  }
  data.equipped[kind] = id;
  save();
  return { ok: true, status: await emit() };
}

/** Abre las condiciones de compra publicadas en la web de Michi. */
async function openTerms() {
  const base = license.serverUrl();
  if (!base) return { ok: false, error: 'Esta versión no tiene la dirección del servidor de Michi.' };
  await electron?.shell?.openExternal?.(base + '/legal.html#terminos');
  return { ok: true };
}

function initStore() {
  load();
  // Al activar o renovar Premium, se pide otra vez la lista de lo comprado (dura lo mismo que el permiso).
  license.onChange(licenseStatus => {
    if (licenseStatus?.state === 'active' && license.serverUrl()) void refreshOwned().catch(() => {}).then(emit);
    else void emit();
  });
  void emit();
  if (license.serverUrl()) void refresh();
  clearInterval(timer);
  timer = setInterval(() => { if (license.serverUrl()) void refresh(); }, REFRESH_EVERY_MS);
  timer.unref?.();
}

function stopStore() {
  clearInterval(timer);
  stopPolling();
}

/** Solo para pruebas: olvida lo leído del disco. */
function resetForTests() {
  cache = null;
  status = { loading: false, error: '', pending: null };
  stopStore();
}

module.exports = { initStore, stopStore, describe, getLook, refresh, buy, equip, openTerms, onChange, resetForTests };
