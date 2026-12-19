'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { privateKeyFrom, signCatalog } = require('../../main/license-core');
const { validateCatalog } = require('../../main/store-items-core');

const siteRoot = path.resolve(__dirname, '..');
const defaultData = path.resolve(siteRoot, '..', '.michi-commerce');
const policyVersion = '2026-12-05.1';
const emailPattern = /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/;
const clean = (text, limit = 240) => typeof text === 'string' ? text.trim().slice(0, limit) : '';

function inDirectory(dir, file) {
  const relative = path.relative(dir, file);
  return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep));
}

function privateFile(directory, name) {
  if (typeof name !== 'string' || !/^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,110}\.exe$/iu.test(name)) return null;
  try {
    const file = fs.realpathSync(path.join(directory, name));
    if (!inDirectory(directory, file) || inDirectory(siteRoot, file) || !fs.statSync(file).isFile()) return null;
    return file;
  } catch { return null; }
}

function readOrigin(value) {
  const url = new URL(value);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((!local && url.protocol !== 'https:') || !['http:', 'https:'].includes(url.protocol)
      || url.pathname !== '/' || url.search || url.hash || url.username || url.password) {
    throw new Error('MICHI_SITE_URL debe ser un origen HTTPS o HTTP local.');
  }
  return { origin: url.origin, secure: url.protocol === 'https:', local };
}

function loadConfig(env = process.env, now = Date.now) {
  const mode = env.MICHI_CHECKOUT_MODE || 'disabled';
  if (!['disabled', 'sandbox', 'production'].includes(mode)) throw new Error('MICHI_CHECKOUT_MODE no es válido.');
  const port = Number(env.MICHI_PORT || 4177);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('MICHI_PORT no es válido.');
  const host = env.MICHI_HOST || '127.0.0.1';
  const { origin, secure, local } = readOrigin(env.MICHI_SITE_URL || 'http://127.0.0.1:' + port);
  const dataDirectory = path.resolve(env.MICHI_DATA_DIR || defaultData);
  fs.mkdirSync(dataDirectory, { recursive: true, mode: 0o700 });
  const realData = fs.realpathSync(dataDirectory);
  if (inDirectory(siteRoot, realData)) throw new Error('MICHI_DATA_DIR debe estar fuera de la carpeta landing.');
  const premiumBase = path.resolve(env.MICHI_PREMIUM_DIR || path.join(realData, 'premium'));
  const premiumDir = fs.existsSync(premiumBase) ? fs.realpathSync(premiumBase) : premiumBase;
  if (inDirectory(siteRoot, premiumDir)) throw new Error('MICHI_PREMIUM_DIR debe estar fuera de la carpeta landing.');

  const updatesBase = path.resolve(env.MICHI_UPDATES_DIR || path.join(realData, 'updates'));
  const updatesDir = fs.existsSync(updatesBase) ? fs.realpathSync(updatesBase) : updatesBase;
  if (inDirectory(siteRoot, updatesDir)) throw new Error('MICHI_UPDATES_DIR debe estar fuera de la carpeta landing.');
  // Clave privada Ed25519 de licencias (npm run license:keys). Sin ella, la tienda no emite licencias.
  const licenseKeyFile = path.resolve(env.MICHI_LICENSE_KEY_FILE || path.join(realData, 'license-private.pem'));
  const licenseKey = fs.existsSync(licenseKeyFile) ? privateKeyFrom(fs.readFileSync(licenseKeyFile, 'utf8')) : null;

  const sourceFile = env.MICHI_COMMERCE_FILE || path.join(realData, 'commerce.json');
  const source = fs.existsSync(sourceFile) ? JSON.parse(fs.readFileSync(sourceFile, 'utf8').replace(/^\uFEFF/, '')) : {};
  const legal = source.seller || {};
  const seller = {
    name: clean(legal.name), taxId: clean(legal.taxId, 80), address: clean(legal.address),
    phone: clean(legal.phone, 60), email: clean(legal.email), privacyEmail: clean(legal.privacyEmail || legal.email),
    retention: clean(legal.retention, 700), effectiveDate: clean(legal.effectiveDate, 10),
  };
  const hasSeller = Boolean(seller.name && seller.taxId && seller.address && seller.phone && seller.retention
    && /^\d{4}-\d{2}-\d{2}$/.test(seller.effectiveDate) && Number.isFinite(Date.parse(seller.effectiveDate))
    && emailPattern.test(seller.email) && emailPattern.test(seller.privacyEmail));
  const details = source.premium || {};
  const offer = {
    name: clean(details.name || 'Michi Premium', 100), description: clean(details.description, 650),
    features: Array.isArray(details.features) ? details.features.slice(0, 10).map(item => clean(item)).filter(Boolean) : [],
    version: clean(details.version, 55), requirements: clean(details.requirements, 260), license: clean(details.license, 700),
    amount: details.amountInCents, vat: details.vatInCents, currency: 'COP', availableUntil: clean(details.availableUntil, 40),
    artifact: clean(details.file, 115), delivery: 'Descarga digital disponible al confirmarse el pago.',
  };
  const hasProduct = Boolean(offer.name && offer.description && offer.features.length && offer.version && offer.requirements && offer.license
    && Number.isSafeInteger(offer.amount) && offer.amount > 0 && Number.isSafeInteger(offer.vat) && offer.vat >= 0
    && offer.vat <= offer.amount && Number.isFinite(Date.parse(offer.availableUntil)));
  const network = mode === 'production' ? 'prod' : 'test';
  const wompi = {
    publicKey: env.WOMPI_PUBLIC_KEY || '', privateKey: env.WOMPI_PRIVATE_KEY || '',
    integrity: env.WOMPI_INTEGRITY_SECRET || '', events: env.WOMPI_EVENTS_SECRET || '',
    environment: network, base: mode === 'production' ? 'https://production.wompi.co/v1/' : 'https://sandbox.wompi.co/v1/',
  };
  const mail = { key: env.RESEND_API_KEY || '', from: clean(env.MICHI_RECEIPT_FROM) };
  const secret = env.MICHI_ACCESS_SECRET || '';
  const hasKeys = Object.entries({ publicKey: 'pub_', privateKey: 'prv_', integrity: '', events: '' }).every(([key, prefix]) => {
    const tag = ['integrity', 'events'].includes(key) ? '_' + key + '_' : '_';
    return wompi[key].startsWith(prefix + network + tag) && /^[a-zA-Z0-9_]+$/.test(wompi[key]) && wompi[key].length > 13;
  });
  const accessReady = secret.length >= 32;
  const mailReady = Boolean(mail.key && emailPattern.test(mail.from));
  const gatewayReady = mode !== 'disabled' && hasKeys && accessReady;
  const liveReady = mode !== 'production' || (secure && !local && Boolean(env.MICHI_DATA_DIR) && mailReady);
  const sellerInfo = hasSeller ? seller : null;

  // Tienda de temas y accesorios del gatito (se compran desde la app con una licencia).
  const storeFile = env.MICHI_STORE_FILE || path.join(realData, 'store.json');
  const storeSource = fs.existsSync(storeFile) ? JSON.parse(fs.readFileSync(storeFile, 'utf8').replace(/^\uFEFF/, '')) : {};
  const { items: storeItems, errors: storeErrors } = validateCatalog(storeSource.items);
  const storeUntil = clean(storeSource.availableUntil, 40);
  const storeTerms = clean(storeSource.license, 700) || 'Uso personal en los equipos activados con tu licencia de Michi Premium.';
  const catalogText = JSON.stringify({ v: 1, items: storeItems, availableUntil: storeUntil });
  const catalog = { text: catalogText, signature: licenseKey ? signCatalog(catalogText, licenseKey) : '' };
  const itemById = new Map(storeItems.map(item => [item.id, item]));
  function storeAvailable() {
    return gatewayReady && liveReady && hasSeller && Boolean(licenseKey) && storeItems.length > 0
      && Number.isFinite(Date.parse(storeUntil)) && Date.parse(storeUntil) > now();
  }
  /** Lo que se guarda en el pedido de un artículo: precio y datos tomados del catálogo del servidor. */
  function storeOffer(id) {
    const item = itemById.get(id);
    if (!item) return null;
    return {
      kind: 'item', item: item.id, name: item.name, description: item.description, amount: item.amount, vat: item.vat,
      currency: 'COP', availableUntil: storeUntil, license: storeTerms,
      delivery: 'Se activa solo en Michi, en los equipos con tu licencia, al confirmarse el pago.',
    };
  }
  const revision = createHash('sha256').update(JSON.stringify({ offer, seller, policyVersion })).digest('hex');

  function available() {
    return gatewayReady && liveReady && hasSeller && hasProduct && Date.parse(offer.availableUntil) > now()
      && Boolean(privateFile(premiumDir, offer.artifact));
  }
  const publicState = () => {
    const { artifact, ...product } = offer;
    const canBuy = available();
    return {
      seller: sellerInfo, mode: canBuy ? mode : 'disabled', policyVersion,
      offer: canBuy ? { ...product, revision } : null,
      support: hasSeller && (mode !== 'production' || (secure && !local && Boolean(env.MICHI_DATA_DIR))),
    };
  };
  // Cuántos proxies de confianza hay delante (Render pone 1). Con 0 se usa la IP de la conexión.
  const proxyHops = Math.min(5, Math.max(0, Number.parseInt(env.MICHI_TRUST_PROXY || '0', 10) || 0));
  return {
    proxyHops,
    siteRoot, dbFile: path.join(realData, mode + '.sqlite'), premiumDir, updatesDir, licenseKey, mode, port, host, origin, secure, now,
    wompi, secret, mail, mailReady, gatewayReady, seller: sellerInfo, offer, revision, policyVersion, publicState, available,
    store: { catalog, available: storeAvailable, offer: storeOffer, errors: storeErrors },
  };
}

module.exports = { loadConfig, privateFile, inDirectory, emailPattern };
