'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { loadConfig, privateFile, inDirectory, emailPattern } = require('./commerce/config.cjs');
const { openStore } = require('./commerce/store.cjs');
const licenses = require('../main/license-core');
const {
  accessToken, sameToken, checkoutUrl, signedEvent, queryTransaction, createMailer, paymentSummary, orderReferencePattern, transactionIdPattern,
} = require('./commerce/integrations.cjs');

const publicFiles = new Set(['index.html', 'legal.html', 'pago.html', 'canjear.html', 'codigos.html', 'codigos.js', 'styles.css', 'motion-curves.css', 'commerce.css', 'launch.css', 'pro.css', 'nav.css', 'app.js', 'privacy.js', 'commerce.js', 'michi.css', 'michi-landing.js', 'isla.js', 'gatito.js']);
const mime = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif',
  '.svg': 'image/svg+xml', '.gif': 'image/gif', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.exe': 'application/octet-stream', '.txt': 'text/plain; charset=utf-8',
  '.yml': 'text/yaml; charset=utf-8',
};
const updateFilePattern = /^(?:latest\.yml|(?:Michi|Notch)-Setup-\d+\.\d+\.\d+(?:-[a-z]+\.\d+)?-x64\.exe)$/;

/** Archivo de actualización dentro de MICHI_UPDATES_DIR (solo latest.yml y los instaladores). */
function updateFile(directory, name) {
  if (!updateFilePattern.test(name)) return null;
  try {
    const file = fs.realpathSync(path.join(directory, name));
    return inDirectory(directory, file) && fs.statSync(file).isFile() ? file : null;
  } catch { return null; }
}
const ticketPattern = /^PQR-[a-f0-9]{36}$/;
const uuidPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const ticketKinds = new Set(['pedido', 'retracto', 'reversion', 'garantia', 'datos', 'otro']);
const cookieName = 'michi_order';

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, message) => { throw new HttpError(status, message); };

function send(res, status, data) {
  res.statusCode = status;
  if (data === undefined) return res.end();
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(data));
}

async function jsonBody(req, limit = 16_384) {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) fail(415, 'Envía datos en JSON.');
  if (Number(req.headers['content-length']) > limit) fail(413, 'La solicitud es demasiado grande.');
  const chunks = [];
  let size = 0;
  for await (const part of req.iterator({ destroyOnReturn: false })) {
    size += part.length;
    if (size > limit) fail(413, 'La solicitud es demasiado grande.');
    chunks.push(part);
  }
  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { fail(400, 'La solicitud tiene un formato inválido.'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail(400, 'La solicitud tiene un formato inválido.');
  return body;
}

function setSecurity(res, secure) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-src 'none'; frame-ancestors 'none'; worker-src 'none'; form-action 'self'; require-trusted-types-for 'script'; trusted-types 'none'");
  res.setHeader('Cache-Control', 'no-store');
  if (secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
}

function requestPath(req, origin) {
  const site = new URL(origin);
  const host = req.headers.host?.toLowerCase();
  const directLocal = site.protocol === 'http:' && host === site.hostname + ':' + req.socket.localPort;
  if (host !== site.host && !directLocal) fail(421, 'El dominio de la solicitud no coincide con la tienda.');
  const target = URL.parse(req.url, site);
  if (!req.url?.startsWith('/') || target?.origin !== site.origin) fail(400, 'La ruta de la solicitud no es válida.');
  return target.pathname;
}

function publicFile(root, urlPath) {
  let name;
  try { name = urlPath === '/' ? 'index.html' : decodeURIComponent(urlPath.slice(1)); }
  catch { return null; }
  const parts = name.split('/');
  const type = path.extname(name).toLowerCase();
  const asset = parts.length > 1 && parts[0] === 'assets'
    && parts.every(part => part && !part.startsWith('.') && !/[\\:\0]/.test(part))
    && Boolean(mime[type]) && (type !== '.exe' || /^(?:Michi|Notch)-Setup-\d+\.\d+\.\d+-beta\.\d+-x64\.exe$/.test(parts.at(-1)));
  if (!publicFiles.has(name) && !asset) return null;
  try {
    const file = fs.realpathSync(path.join(root, name));
    return inDirectory(asset ? path.join(root, 'assets') : root, file) && fs.statSync(file).isFile() ? file : null;
  } catch { return null; }
}

function streamFile(req, res, file, { attachment = false, cache = false, onSent } = {}) {
  const size = fs.statSync(file).size;
  const extension = path.extname(file).toLowerCase();
  res.setHeader('Content-Type', mime[extension] || 'application/octet-stream');
  res.setHeader('Accept-Ranges', 'bytes');
  if (cache) res.setHeader('Cache-Control', 'public, max-age=1800');
  if (attachment || extension === '.exe') {
    res.setHeader('Content-Disposition', "attachment; filename*=UTF-8''" + encodeURIComponent(path.basename(file)));
  }
  let start = 0;
  let end = size - 1;
  if (req.headers.range) {
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
    if (range && (range[1] || range[2]) && size > 0) {
      if (range[1]) {
        start = Number(range[1]);
        if (range[2]) end = Math.min(Number(range[2]), end);
      } else start = Math.max(0, size - Number(range[2]));
    }
    if (!range || (!range[1] && !range[2]) || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end) {
      res.setHeader('Content-Range', 'bytes */' + size);
      return send(res, 416);
    }
    res.statusCode = 206;
    res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + size);
  }
  res.setHeader('Content-Length', String(end - start + 1));
  if (req.method === 'HEAD' || !size) return res.end();
  if (onSent) res.once('finish', onSent);
  const stream = fs.createReadStream(file, { start, end });
  stream.on('error', () => res.destroy());
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}

function createLanding(config, options = {}) {
  const db = openStore(config.dbFile, config.now);
  const httpFetch = options.fetch || fetch;
  const log = options.log || console.warn;
  const deliver = createMailer(config, db, options.mailFetch || httpFetch, log);
  for (const error of config.store?.errors || []) log('[landing] Artículo de la tienda sin publicar: ' + error);
  const rate = new Map();
  // Panel de códigos: solo desde este mismo equipo y con la llave que el servidor imprime al arrancar.
  const adminToken = typeof options.adminToken === 'string' && options.adminToken.length >= 32
    ? options.adminToken : require('node:crypto').randomBytes(32).toString('base64url');
  const transactionChecks = new Map();
  let delivery;
  const mail = () => {
    if (!config.mailReady || delivery) return;
    delivery = deliver().catch(() => log('[landing] Cola de correo temporalmente indisponible.')).finally(() => { delivery = null; });
  };
  const interval = setInterval(mail, 20_000);
  interval.unref();

  /**
   * IP de quien visita. Detrás de un proxy (Render) la conexión siempre viene del
   * proxy: sin esto, todos los compradores compartirían el mismo límite por minuto.
   * Solo se cree a X-Forwarded-For si MICHI_TRUST_PROXY dice cuántos proxies hay,
   * y se toma la entrada que añadió el proxy más cercano a la persona (no la que ella escribió).
   */
  function clientAddress(req) {
    const hops = config.proxyHops || 0;
    const socket = req.socket.remoteAddress || '';
    if (!hops) return socket;
    const header = req.headers['x-forwarded-for'];
    const list = (Array.isArray(header) ? header.join(',') : String(header || ''))
      .split(',').map(part => part.trim()).filter(Boolean);
    const candidate = list.length >= hops ? list[list.length - hops] : '';
    return /^[0-9a-f:.]{2,45}$/i.test(candidate) ? candidate : socket;
  }

  function requestLimit(req, label, limit) {
    const minute = Math.floor(config.now() / 60_000);
    const key = label + ':' + clientAddress(req);
    if (rate.size >= 2048) for (const [name, time] of rate) if (time.minute !== minute) rate.delete(name);
    if (rate.size >= 4096 && !rate.has(key)) fail(429, 'Vuelve a intentarlo en un momento.');
    const prior = rate.get(key);
    const count = prior?.minute === minute ? prior.count + 1 : 1;
    rate.set(key, { minute, count });
    if (count > limit) fail(429, 'Vuelve a intentarlo en un momento.');
  }

  function checkTransaction(id) {
    const pending = transactionChecks.get(id);
    if (pending) return pending;
    if (transactionChecks.size >= 16) throw new Error('Verificación de pagos temporalmente ocupada.');
    const check = queryTransaction(config, id, httpFetch).finally(() => transactionChecks.delete(id));
    transactionChecks.set(id, check);
    return check;
  }

  function setAccess(res, reference) {
    res.setHeader('Set-Cookie', cookieName + '=' + accessToken(config.secret, reference) + '; Path=/api/orders/' + reference
      + '; Max-Age=2592000; HttpOnly; SameSite=Lax' + (config.secure ? '; Secure' : ''));
  }

  function allowedOrder(req, reference) {
    const cookies = (req.headers.cookie || '').split(';').map(item => item.trim());
    const expected = cookieName + '=' + accessToken(config.secret, reference);
    if (config.secret.length < 32 || !cookies.some(cookie => sameToken(cookie, expected))) fail(404, 'Abre el enlace privado de tu comprobante.');
    const order = db.readOrder(reference);
    if (!order) fail(404, 'Pedido desconocido.');
    return order;
  }

  const itemOrder = order => JSON.parse(order.snapshot).offer?.kind === 'item';

  function licenseFor(order) {
    if (order.status !== 'APPROVED' || !config.licenseKey || itemOrder(order)) return null;
    return licenses.issueLicense({ reference: order.reference, email: order.email, paidAt: order.paid_at }, config.licenseKey);
  }

  function receipt(order) {
    const { offer, seller } = JSON.parse(order.snapshot);
    const { artifact, ...product } = offer;
    const item = offer.kind === 'item';
    // Un pedido en espera puede retomarse: la URL de Wompi se calcula igual que al crearlo.
    const resumable = order.status === 'PENDING' && order.expires > config.now() && config.gatewayReady;
    return { reference: order.reference, status: order.status, created: order.created, paidAt: order.paid_at,
      terms: order.policy_version, product, seller, mode: config.mode, payment: paymentSummary(db.approvedPayment(order.reference)),
      download: order.status === 'APPROVED' && !item ? '/api/orders/' + order.reference + '/download' : null,
      checkout: resumable ? checkoutUrl(config, order) : null,
      license: licenseFor(order) };
  }

  function requireAdmin(req) {
    const address = req.socket.remoteAddress || '';
    const loopback = address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
    const header = req.headers.authorization || '';
    if (!loopback || !sameToken(header, 'Bearer ' + adminToken)) fail(404, 'No se encontró esta página.');
  }

  async function adminRoute(req, res, action) {
    requireAdmin(req);
    requestLimit(req, 'admin', 60);
    if (action === 'list') return send(res, 200, { codes: db.codes(), mail: config.mailReady,
      ready: { license: Boolean(config.licenseKey), installer: Boolean(privateFile(config.premiumDir, config.offer.artifact)), redeem: config.secret.length >= 32 } });
    const body = await jsonBody(req, 2048);
    if (action === 'create') {
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      if (email.length > 254 || !emailPattern.test(email)) fail(400, 'Escribe un correo válido.');
      const note = typeof body.note === 'string' ? body.note.trim().slice(0, 200) : '';
      const { order, code } = db.grantPremium({ email, offer: config.offer, seller: config.seller, policyVersion: config.policyVersion, note, mail: config.mailReady });
      mail();
      return send(res, 201, { code, reference: order.reference, emailed: config.mailReady });
    }
    if (action === 'check') {
      const result = db.checkCode(body.code);
      if (result.state === 'invalid') fail(400, 'Escribe el código completo: MICHI-XXXX-XXXX-XXXX.');
      return send(res, 200, result);
    }
    if (action === 'revoke') {
      if (typeof body.reference !== 'string' || !orderReferencePattern.test(body.reference) || !db.revokeCode(body.reference)) fail(404, 'No hay un código activo con esa referencia.');
      return send(res, 204);
    }
    fail(404, 'No se encontró esta página.');
  }

  async function redeem(req) {
    requestLimit(req, 'code', 10);
    const { code } = await jsonBody(req, 1024);
    const order = db.redeemCode(code);
    if (!order) fail(404, 'Ese código no existe o ya no está activo. Revísalo en el correo.');
    return order;
  }

  /** La app pide un permiso para un equipo (POST /api/licenses/activate) o libera uno (…/release). */
  async function licenseRoute(req, res, action) {
    if (!config.licenseKey) fail(503, 'Las licencias aún no están configuradas en el servidor.');
    requestLimit(req, 'license', 30);
    const body = await jsonBody(req, 4096);
    const license = licenses.verifyLicense(body.license, require('node:crypto').createPublicKey(config.licenseKey));
    const device = typeof body.device === 'string' ? body.device : '';
    if (!license || !licenses.devicePattern.test(device)) fail(400, 'La licencia o el equipo no son válidos.');
    if (action === 'release') {
      db.releaseDevice(license.reference, device);
      return send(res, 204);
    }
    const result = db.activateDevice(license.reference, device, licenses.MAX_DEVICES);
    if (result.refused === 'order') fail(403, 'Esta licencia ya no está activa. Escríbenos con la referencia de tu pedido.');
    if (result.refused === 'limit') fail(409, 'Esta licencia ya está activa en ' + licenses.MAX_DEVICES + ' equipos. Desactívala en uno de ellos desde Casa › Premium.');
    return send(res, 200, { lease: licenses.issueLease({ reference: license.reference, device, now: config.now() }, config.licenseKey) });
  }

  /** Licencia vigente y equipo activado: lo que pide la tienda antes de vender o entregar. */
  function storeOwner(body) {
    const license = licenses.verifyLicense(body.license, require('node:crypto').createPublicKey(config.licenseKey));
    const device = typeof body.device === 'string' ? body.device : '';
    if (!license || !licenses.devicePattern.test(device)) fail(400, 'La licencia o el equipo no son válidos.');
    const order = db.readOrder(license.reference);
    if (!order || order.status !== 'APPROVED' || db.isItemOrder(license.reference)) fail(403, 'Esta licencia ya no está activa.');
    if (!db.deviceActive(license.reference, device)) fail(403, 'Activa Premium en este equipo antes de usar la tienda.');
    return { license, device };
  }

  /** La app pide el catálogo, compra un artículo o pide la lista firmada de lo que ya compró. */
  async function storeRoute(req, res, action) {
    if (action === 'catalog') {
      requestLimit(req, 'catalog', 60);
      if (!config.store.catalog.signature) fail(503, 'La tienda aún no está configurada en el servidor.');
      return send(res, 200, { catalog: config.store.catalog.text, signature: config.store.catalog.signature, available: config.store.available() });
    }
    if (!config.licenseKey) fail(503, 'Las licencias aún no están configuradas en el servidor.');
    if (action === 'entitlements') {
      requestLimit(req, 'entitlements', 30);
      const { license, device } = storeOwner(await jsonBody(req, 4096));
      const items = db.ownedItems(license.reference);
      return send(res, 200, { token: licenses.issueItems({ reference: license.reference, device, items, now: config.now() }, config.licenseKey) });
    }
    if (!config.store.available()) fail(503, 'La tienda aún no está disponible.');
    requestLimit(req, 'store-order', 20);
    const body = await jsonBody(req, 4096);
    const { license } = storeOwner(body);
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (email.length > 254 || !emailPattern.test(email) || body.acceptedTerms !== true || body.authorizedData !== true
      || typeof body.requestId !== 'string' || !uuidPattern.test(body.requestId)) fail(400, 'Revisa tu correo y las aceptaciones de la compra.');
    if (licenses.emailSubject(email) !== license.subject) fail(400, 'Usa el mismo correo con el que compraste Michi Premium.');
    const offer = config.store.offer(typeof body.item === 'string' ? body.item : '');
    if (!offer) fail(404, 'Ese artículo ya no está en la tienda.');
    if (db.ownedItems(license.reference).includes(offer.item)) fail(409, 'Ya tienes este artículo.');
    const offerVersion = require('node:crypto').createHash('sha256').update(JSON.stringify({ offer, seller: config.seller, policyVersion: config.policyVersion })).digest('hex');
    const result = db.registerOrder({ requestId: body.requestId, email, offerVersion,
      snapshot: { offer, seller: config.seller, owner: license.reference }, policyVersion: config.policyVersion });
    if (result.conflict) fail(409, 'Este intento de compra ya terminó. Revisa tu pedido.');
    const receiptUrl = new URL('/pago/' + result.order.reference, config.origin);
    receiptUrl.hash = 'access=' + accessToken(config.secret, result.order.reference);
    return send(res, 201, { reference: result.order.reference, receiptUrl: receiptUrl.href });
  }

  async function wompiEvent(req, res) {
    if (!config.gatewayReady) fail(503, 'La pasarela no está configurada.');
    const payload = await jsonBody(req, 65_536);
    const event = signedEvent(config.wompi, payload, req.headers['x-event-checksum']);
    if (!event) fail(401, 'Firma de evento no válida.');
    if (event.ignore || db.eventSeen(event.checksum)) return send(res, 204);
    try {
      const transaction = await checkTransaction(event.id);
      if (!transaction) fail(502, 'Transacción aún indisponible.');
      if (!orderReferencePattern.test(transaction.reference)) return send(res, 204);
      if (db.applyPayment(transaction, event.checksum).mismatch) fail(409, 'La transacción no coincide con el pedido.');
      mail();
      return send(res, 204);
    } catch (error) {
      if (error instanceof HttpError) throw error;
      fail(502, 'No se pudo comprobar el evento. Reintenta más tarde.');
    }
  }

  const server = http.createServer({ maxHeaderSize: 8192, requestTimeout: 20_000, headersTimeout: 10_000, connectionsCheckingInterval: 1000 }, async (req, res) => {
    setSecurity(res, config.secure);
    try {
      const pathname = requestPath(req, config.origin);
      if (pathname.startsWith('/api/')) res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      const method = req.method;
      if (method === 'POST' && pathname === '/api/wompi/events') return await wompiEvent(req, res);
      // La app de escritorio no manda Origin: estas rutas van antes de la comprobación de origen.
      const licenseAction = /^\/api\/licenses\/(activate|release)$/.exec(pathname)?.[1];
      if (method === 'POST' && licenseAction) return await licenseRoute(req, res, licenseAction);
      if (method === 'GET' && pathname === '/api/store/catalog') return await storeRoute(req, res, 'catalog');
      // La app canjea un código por su clave de licencia (Casa › Premium).
      if (method === 'POST' && pathname === '/api/codes/license') {
        if (!config.licenseKey) fail(503, 'Las licencias aún no están configuradas en el servidor.');
        const order = await redeem(req);
        return send(res, 200, { license: licenses.issueLicense({ reference: order.reference, email: order.email, paidAt: order.paid_at }, config.licenseKey) });
      }
      const storeAction = /^\/api\/store\/(orders|entitlements)$/.exec(pathname)?.[1];
      if (method === 'POST' && storeAction) return await storeRoute(req, res, storeAction);
      if (['GET', 'HEAD'].includes(method) && pathname.startsWith('/updates/')) {
        const file = updateFile(config.updatesDir, pathname.slice('/updates/'.length));
        if (!file) fail(404, 'No hay actualizaciones publicadas.');
        res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
        return streamFile(req, res, file, { attachment: file.endsWith('.exe') });
      }
      if (method === 'POST' && req.headers.origin !== config.origin) fail(403, 'Origen de la solicitud no válido.');
      if (method === 'GET' && pathname === '/api/store') return send(res, 200, config.publicState());
      if (method === 'GET' && pathname === '/api/admin/codes') return await adminRoute(req, res, 'list');
      const adminAction = /^\/api\/admin\/codes(?:\/(check|revoke))?$/.exec(pathname);
      if (method === 'POST' && adminAction) return await adminRoute(req, res, adminAction[1] || 'create');
      // La página /canjear cambia un código por el acceso privado a su pedido (descarga y clave).
      if (method === 'POST' && pathname === '/api/codes/redeem') {
        if (config.secret.length < 32) fail(503, 'El canje de códigos aún no está configurado en el servidor.');
        const order = await redeem(req);
        setAccess(res, order.reference);
        return send(res, 200, { reference: order.reference, receiptUrl: '/pago/' + order.reference });
      }
      if (method === 'POST' && pathname === '/api/orders') {
        if (!config.available()) fail(503, 'La venta aún no está disponible.');
        requestLimit(req, 'order', 20);
        const body = await jsonBody(req);
        const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
        if (email.length > 254 || !emailPattern.test(email) || body.acceptedTerms !== true || body.authorizedData !== true
          || typeof body.requestId !== 'string' || !uuidPattern.test(body.requestId)) fail(400, 'Revisa tu correo y las aceptaciones de la compra.');
        if (body.offer !== config.revision) fail(409, 'La oferta cambió. Vuelve a consultar el total antes de pagar.');
        const result = db.registerOrder({ requestId: body.requestId, email, offerVersion: config.revision,
          snapshot: { offer: config.offer, seller: config.seller }, policyVersion: config.policyVersion });
        if (result.conflict) fail(409, 'Este intento de compra ya terminó. Revisa tu pedido.');
        setAccess(res, result.order.reference);
        return send(res, 201, { checkoutUrl: checkoutUrl(config, result.order), reference: result.order.reference });
      }

      const orderRoute = /^\/api\/orders\/(MICHI-[a-f0-9]{36})(?:\/(access|reconcile|download))?$/.exec(pathname);
      if (orderRoute) {
        const [, reference, action] = orderRoute;
        if (method === 'POST' && action === 'access') {
          requestLimit(req, 'access', 30);
          const { token } = await jsonBody(req);
          if (config.secret.length < 32 || !sameToken(token, accessToken(config.secret, reference)) || !db.readOrder(reference)) fail(404, 'El enlace de acceso no es válido.');
          setAccess(res, reference);
          return send(res, 204);
        }
        const order = allowedOrder(req, reference);
        if (method === 'GET' && !action) return send(res, 200, receipt(order));
        if (method === 'POST' && action === 'reconcile') {
          if (!config.gatewayReady) fail(503, 'La verificación de Wompi no está disponible.');
          requestLimit(req, 'query', 30);
          const { id } = await jsonBody(req);
          if (typeof id !== 'string' || !transactionIdPattern.test(id)) fail(400, 'Identificador de transacción no válido.');
          let transaction;
          try { transaction = await checkTransaction(id); }
          catch { fail(502, 'Wompi todavía no pudo confirmar el estado. Puedes volver a consultarlo.'); }
          if (!transaction || transaction.reference !== reference) fail(404, 'La transacción todavía no está asociada a este pedido.');
          const updated = db.applyPayment(transaction);
          if (updated.mismatch) fail(409, 'La transacción no coincide con el pedido.');
          mail();
          return send(res, 200, receipt(updated.order));
        }
        if (['GET', 'HEAD'].includes(method) && action === 'download') {
          if (order.status !== 'APPROVED') fail(403, 'El pedido aún no habilita una descarga.');
          const { offer } = JSON.parse(order.snapshot);
          if (offer.kind === 'item') fail(404, 'Este pedido se entrega dentro de Michi, no como descarga.');
          const file = privateFile(config.premiumDir, offer.artifact);
          if (!file) fail(503, 'El instalador de este pedido está temporalmente indisponible. Contacta a soporte con tu referencia.');
          return streamFile(req, res, file, { attachment: true, onSent: () => {
            try { db.markDownload(reference); }
            catch { log('[landing] No se pudo registrar un envío de instalador.'); }
          } });
        }
      }

      if (method === 'POST' && pathname === '/api/requests') {
        if (!config.publicState().support) fail(503, 'El canal de atención aún no está disponible.');
        requestLimit(req, 'request', 10);
        const body = await jsonBody(req);
        const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
        const message = typeof body.message === 'string' ? body.message.trim() : '';
        if (email.length > 254 || !emailPattern.test(email) || !ticketKinds.has(body.kind) || !message || message.length > 2500
          || body.authorizedData !== true || body.policyVersion !== config.policyVersion) fail(400, 'Revisa los datos y la autorización de tu solicitud.');
        const entry = db.registerTicket({ email, message, kind: body.kind, policyVersion: config.policyVersion });
        mail();
        return send(res, 201, { ticket: entry.ticket, created: entry.created, status: entry.status, updated: entry.updated });
      }
      const ticket = pathname.startsWith('/api/requests/') ? pathname.slice('/api/requests/'.length) : '';
      if (method === 'GET' && ticketPattern.test(ticket)) {
        const entry = db.readTicket(ticket);
        if (!entry) fail(404, 'Radicado desconocido.');
        return send(res, 200, { ticket, created: entry.created, status: entry.status, updated: entry.updated });
      }

      if (['GET', 'HEAD'].includes(method)) {
        const page = pathname.startsWith('/pago/') && orderReferencePattern.test(pathname.slice('/pago/'.length))
          ? '/pago.html' : pathname === '/canjear' ? '/canjear.html' : pathname === '/codigos' ? '/codigos.html' : pathname;
        const file = publicFile(config.siteRoot, page);
        if (file) return streamFile(req, res, file, { cache: pathname.startsWith('/assets/') });
      }
      fail(404, 'No se encontró esta página.');
    } catch (error) {
      if (error instanceof HttpError) {
        if (!req.complete || error.status === 413) res.setHeader('Connection', 'close');
        return send(res, error.status, { error: error.message });
      }
      log('[landing] Fallo interno en una solicitud.');
      return send(res, 500, { error: 'No fue posible completar la solicitud.' });
    }
  });
  server.adminToken = adminToken;
  server.clientAddress = clientAddress;
  server.on('listening', mail);
  server.on('close', () => {
    clearInterval(interval);
    if (delivery) void delivery.then(() => db.close());
    else db.close();
  });
  return server;
}

/** Uso local: si falta MICHI_ACCESS_SECRET, crea uno al azar en la carpeta de datos (fuera de git) y lo reutiliza. */
function localSecret(config) {
  if (config.secret.length >= 32 || config.mode === 'production') return config.secret;
  const file = path.join(path.dirname(config.dbFile), 'access-secret');
  if (!fs.existsSync(file)) fs.writeFileSync(file, require('node:crypto').randomBytes(32).toString('base64url'), { mode: 0o600 });
  return fs.readFileSync(file, 'utf8').trim();
}

if (require.main === module) {
  const config = loadConfig();
  config.secret = localSecret(config);
  const server = createLanding(config);
  server.listen(config.port, config.host, () => {
    console.log('Landing de Michi: ' + config.origin);
    console.log('Panel de códigos Premium (solo en este equipo): ' + config.origin + '/codigos#llave=' + server.adminToken);
    console.log('Tienda: ' + (config.available() ? config.mode : 'oferta en preparación'));
    console.log('Temas y accesorios: ' + (config.store.available() ? 'a la venta' : 'sin venta (revisa store.json, Wompi y la clave de licencias)'));
  });
}

module.exports = { createLanding };
