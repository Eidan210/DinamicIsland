'use strict';

// Mejora 5 de Michi Premium: tienda de temas y accesorios del gatito.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { once } = require('node:events');
const core = require('../main/license-core');
const shop = require('../main/store-items-core');
const { loadConfig } = require('../landing/commerce/config.cjs');
const { openStore } = require('../landing/commerce/store.cjs');
const { createLanding } = require('../landing/server.cjs');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const keys = core.generateKeys();
const privateKey = core.privateKeyFrom(keys.privatePem);
const publicKey = core.publicKeyFrom(keys.publicDer);
const reference = 'MICHI-' + 'b'.repeat(36);
const device = crypto.createHash('sha256').update('equipo-tienda').digest('hex');
const plain = value => JSON.parse(JSON.stringify(value));

const theme = {
  id: 'atardecer', kind: 'theme', name: 'Atardecer', description: 'Naranja cálido.', amountInCents: 490000, vatInCents: 78235,
  colors: { accent: '#FF9F5A', accentLight: '#b85a12', eye: '#ffb86b', kittenEye: '#ff9f5a' },
};
const bow = {
  id: 'mono-rosa', kind: 'accessory', name: 'Moño rosa', description: 'Para la cabeza.', amountInCents: 290000, vatInCents: 46303,
  accessory: { slot: 'head', shapes: [
    { tag: 'polygon', points: '0.5,-3 3.2,-1.6 0.5,-0.2', fill: '#ff6fa5', stroke: '#b8436f', 'stroke-width': 0.3 },
    { tag: 'polygon', points: '5.9,-3 3.2,-1.6 5.9,-0.2', fill: '#ff6fa5', stroke: '#b8436f', 'stroke-width': 0.3 },
    { tag: 'circle', cx: 3.2, cy: -1.6, r: 0.85, fill: '#ffd1e3' },
  ] },
};

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'michi-tienda-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('un tema solo lleva colores #rrggbb de una lista cerrada', () => {
  const result = shop.validateItem(theme);
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(plain(result.item), {
    id: 'atardecer', kind: 'theme', name: 'Atardecer', description: 'Naranja cálido.', amount: 490000, vat: 78235, currency: 'COP',
    colors: { accent: '#ff9f5a', accentLight: '#b85a12', eye: '#ffb86b', kittenEye: '#ff9f5a' },
  });
  for (const colors of [
    { accent: 'red' }, { accent: '#fff' }, { accent: '#ff0000; background: url(x)' }, { accent: 'var(--x)' },
    { accent: '#ff0000', background: '#000000' }, { eye: '#ff0000' }, { accent: '#ff0000', '--accent': '#ff0000' },
  ]) {
    assert.equal(shop.validateItem({ ...theme, colors }).ok, false, JSON.stringify(colors));
  }
  assert.equal(shop.validateItem({ ...theme, id: 'Con Espacios' }).ok, false);
  assert.equal(shop.validateItem({ ...theme, amountInCents: 0 }).ok, false);
  assert.equal(shop.validateItem({ ...theme, vatInCents: 999999999 }).ok, false);
  assert.equal(shop.validateItem({ ...theme, kind: 'script' }).ok, false);
  assert.equal(shop.validateItem({ ...theme, name: '<b>Atardecer</b>' }).item.name, 'bAtardecer/b', 'sin etiquetas en el nombre');
});

test('un accesorio solo lleva figuras con números y colores, nada de scripts, enlaces ni estilos', () => {
  const result = shop.validateItem(bow);
  assert.equal(result.ok, true, result.error);
  assert.equal(result.item.accessory.shapes.length, 3);
  const bad = [
    { tag: 'script', d: 'M0 0' },
    { tag: 'image', href: 'https://example.test/x.png', x: 0, y: 0, width: 1, height: 1 },
    { tag: 'path', d: 'M0 0L1 1', onload: 'alert(1)' },
    { tag: 'path', d: 'M0 0L1 1', style: 'fill:red' },
    { tag: 'path', d: 'M0 0L1 1', fill: 'url(#x)' },
    { tag: 'path', d: 'javascript:alert(1)' },
    { tag: 'path', d: 'M0 0L500 500' },
    { tag: 'rect', x: 0, y: 0, width: -1, height: 1 },
    { tag: 'rect', x: '1e400', y: 0, width: 1, height: 1 },
    { tag: 'circle', cx: 0, cy: 0, r: true },
    { tag: 'polygon', points: '0,0 1,1' },
    { tag: 'g' },
    { tag: 'ellipse', cx: 0, cy: 0, ry: 1 },
    { tag: 'path', d: 'M0 0L1 1', opacity: 3 },
  ];
  for (const shape of bad) {
    assert.equal(shop.validateItem({ ...bow, accessory: { slot: 'head', shapes: [shape] } }).ok, false, JSON.stringify(shape));
  }
  assert.equal(shop.validateItem({ ...bow, accessory: { slot: 'cuello', shapes: bow.accessory.shapes } }).ok, false);
  assert.equal(shop.validateItem({ ...bow, accessory: { slot: 'head', shapes: Array(49).fill(bow.accessory.shapes[2]) } }).ok, false);

  const { items, errors } = shop.validateCatalog([theme, bow, theme, { id: 'roto', kind: 'theme' }]);
  assert.deepEqual(items.map(item => item.id), ['atardecer', 'mono-rosa']);
  assert.equal(errors.length, 2, 'informa el repetido y el roto');
});

test('npm run store:svg convierte un SVG revisado y rechaza lo demás', () => {
  const svg = '<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="-8 -8 16 12">\n'
    + '  <polygon points="0.5,-3 3.2,-1.6 0.5,-0.2" fill="#ff6fa5" stroke="#b8436f" stroke-width="0.3"/>\n'
    + '  <rect x="-1" y="-1" width="2" height="1"/>\n  <path d="M0 0h1v1h-1Z" fill="#FFFFFF" opacity=".5" />\n</svg>\n';
  assert.deepEqual(plain(shop.svgToShapes(svg)), [
    { tag: 'polygon', points: '0.5,-3 3.2,-1.6 0.5,-0.2', fill: '#ff6fa5', stroke: '#b8436f', 'stroke-width': 0.3 },
    { tag: 'rect', x: -1, y: -1, width: 2, height: 1, fill: '#000000' },
    { tag: 'path', d: 'M0 0h1v1h-1Z', fill: '#ffffff', opacity: 0.5 },
  ]);
  for (const body of [
    '<script>alert(1)</script>', '<g><path d="M0 0h1"/></g>', '<image href="x.png" x="0" y="0" width="1" height="1"/>',
    '<path d="M0 0h1" style="fill:red"/>', '<path d="M0 0h1" onload="x()"/>', '<!-- nota --><path d="M0 0h1"/>',
    '<text x="0" y="0">hola</text>', '<path d="M0 0h1" fill="url(#a)"/>', '<a href="https://example.test"><path d="M0 0h1"/></a>',
    '', '<foreignObject/>',
  ]) {
    assert.throws(() => shop.svgToShapes('<svg viewBox="0 0 1 1">' + body + '</svg>'), body);
  }
  assert.throws(() => shop.svgToShapes('<svg onload="x()"><path d="M0 0h1"/></svg>'), /Atributo no permitido/);
  assert.throws(() => shop.svgToShapes('<div><svg/></div>'));
});

test('el catálogo y la lista de lo comprado van firmados y no aceptan cambios', () => {
  const text = JSON.stringify({ v: 1, items: [theme], availableUntil: '2040-01-01T00:00:00Z' });
  const signature = core.signCatalog(text, privateKey);
  assert.equal(core.verifyCatalog(text, signature, publicKey), true);
  assert.equal(core.verifyCatalog(text.replace('FF9F5A', '000000'), signature, publicKey), false, 'un color cambiado invalida la firma');
  assert.equal(core.verifyCatalog(text, signature, core.publicKeyFrom(core.generateKeys().publicDer)), false);

  const token = core.issueItems({ reference, device, items: ['atardecer', 'mono-rosa', 'atardecer', 'MAL'], now: 1000 }, privateKey);
  assert.deepEqual(core.itemsStatus(token, { reference, device, now: 2000, publicKey }).items, ['atardecer', 'mono-rosa']);
  assert.equal(core.itemsStatus(token, { reference, device: 'f'.repeat(64), now: 2000, publicKey }).state, 'invalid', 'solo vale en su equipo');
  assert.equal(core.itemsStatus(token, { reference, device, now: 1000 + 31 * 86_400_000, publicKey }).state, 'expired');
  const lease = core.issueLease({ reference, device, now: 1000 }, privateKey);
  assert.equal(core.itemsStatus(lease, { reference, device, now: 2000, publicKey }).state, 'invalid', 'un permiso de equipo no sirve como lista de artículos');
});

test('de punta a punta: la app ve el catálogo, compra con su licencia y usa el tema tras el pago', async t => {
  const data = tempDir(t);
  fs.writeFileSync(path.join(data, 'license-private.pem'), keys.privatePem);
  fs.writeFileSync(path.join(data, 'commerce.json'), JSON.stringify({ seller: {
    name: 'Comercio de prueba', taxId: 'PRUEBA', address: 'Bogotá, Colombia', phone: '+570000000000',
    email: 'soporte@example.test', privacyEmail: 'privacidad@example.test', retention: 'Datos de la prueba.', effectiveDate: '2026-12-05',
  } }));
  fs.writeFileSync(path.join(data, 'store.json'), JSON.stringify({ availableUntil: '2040-01-01T00:00:00Z', items: [theme, bow, { id: 'roto', kind: 'theme' }] }));
  const probe = require('node:net').createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const config = loadConfig({
    MICHI_DATA_DIR: data, MICHI_SITE_URL: 'http://127.0.0.1:' + port, MICHI_CHECKOUT_MODE: 'sandbox',
    WOMPI_PUBLIC_KEY: 'pub_test_michi_fixture', WOMPI_PRIVATE_KEY: 'prv_test_michi_fixture',
    WOMPI_EVENTS_SECRET: 'test_events_michi_fixture', WOMPI_INTEGRITY_SECRET: 'test_integrity_michi_fixture',
    MICHI_ACCESS_SECRET: 'local-michi-fixture-secret-minimum-32-characters',
  });
  assert.equal(config.store.errors.length, 1, 'el artículo roto se informa y no se publica');
  assert.equal(config.store.available(), true);

  const db = openStore(config.dbFile, config.now);
  t.after(() => db.close());
  const premium = db.registerOrder({ requestId: crypto.randomUUID(), email: 'c@example.test', offerVersion: 'v', policyVersion: 'p',
    snapshot: { offer: { availableUntil: '2040-01-01T00:00:00Z', amount: 100, currency: 'COP' }, seller: {} } }).order;
  db.applyPayment({ id: 'tx-00000010', reference: premium.reference, amount_in_cents: 100, currency: 'COP', status: 'APPROVED' });

  const logged = [];
  const server = createLanding(config, { log: line => logged.push(line) });
  assert.match(logged.join('\n'), /Artículo de la tienda sin publicar: roto/);
  t.after(() => new Promise(resolve => server.close(resolve)));
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  const base = config.origin;
  const post = (route, body, headers = {}) => fetch(base + route, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });

  const previous = { ...process.env };
  t.after(() => { process.env = previous; });
  process.env.MICHI_SERVER_URL = base;
  process.env.MICHI_LICENSE_PUBLIC_KEY = keys.publicDer;
  const license = require('../main/license');
  const store = require('../main/store');
  const shopFile = path.join(os.tmpdir(), 'notch-license', 'shop.json');
  fs.rmSync(shopFile, { force: true });
  store.resetForTests();
  t.after(async () => {
    store.resetForTests();
    fs.rmSync(shopFile, { force: true });
    await license.deactivate();
  });

  // Sin Premium se ve y se prueba, pero no se compra.
  let status = await store.refresh();
  assert.equal(status.error, '');
  assert.deepEqual(status.items.map(item => item.id), ['atardecer', 'mono-rosa']);
  assert.equal(status.premium, false);
  assert.equal((await store.buy({ item: 'atardecer', email: 'c@example.test', acceptedTerms: true, authorizedData: true })).ok, false);

  const text = core.issueLicense({ reference: premium.reference, email: 'c@example.test', paidAt: 1 }, privateKey);
  assert.equal((await license.activate(text)).ok, true);
  const deviceId = await license.getDeviceId();

  // El servidor exige el correo de la compra de Premium y las dos aceptaciones.
  assert.match((await store.buy({ item: 'atardecer', email: 'otra@example.test', acceptedTerms: true, authorizedData: true })).error, /mismo correo/);
  assert.equal((await store.buy({ item: 'atardecer', email: 'c@example.test', acceptedTerms: false, authorizedData: true })).ok, false);
  const bought = await store.buy({ item: 'atardecer', email: 'C@example.test', acceptedTerms: true, authorizedData: true });
  assert.equal(bought.ok, true, bought.error);
  status = await store.describe();
  assert.deepEqual(plain(status.pending), { item: 'atardecer' });
  assert.equal((await store.equip('theme', 'atardecer')).ok, false, 'no se usa sin pagar');

  // El pedido del artículo queda ligado a la licencia y no da licencia ni descarga.
  const [itemOrder] = db.orders().filter(order => order.reference !== premium.reference);
  assert.equal(db.isItemOrder(itemOrder.reference), true);
  const direct = await post('/api/store/orders', { license: text, device: deviceId, item: 'atardecer', email: 'c@example.test',
    acceptedTerms: true, authorizedData: true, requestId: crypto.randomUUID() });
  assert.equal(direct.status, 201);
  const { receiptUrl } = await direct.json();
  const receipt = new URL(receiptUrl);
  assert.match(receipt.pathname, /^\/pago\/MICHI-[a-f0-9]{36}$/);
  const access = await post(receipt.pathname.replace('/pago/', '/api/orders/') + '/access', { token: new URLSearchParams(receipt.hash.slice(1)).get('access') }, { Origin: config.origin });
  assert.equal(access.status, 204);
  const cookie = access.headers.get('set-cookie').split(';')[0];
  const pending = await (await fetch(base + receipt.pathname.replace('/pago/', '/api/orders/'), { headers: { Cookie: cookie } })).json();
  assert.equal(pending.product.kind, 'item');
  assert.equal(pending.product.amount, 490000, 'el precio sale del catálogo del servidor');
  assert.match(pending.checkout, /^https:\/\/checkout\.wompi\.co\/p\/\?/, 'el comprobante deja pagar en Wompi');
  assert.equal(pending.download, null);
  assert.equal(pending.license, null);

  // Wompi confirma el pago (el webhook ya lo prueba landing-commerce).
  db.applyPayment({ id: 'tx-00000011', reference: itemOrder.reference, amount_in_cents: 490000, currency: 'COP', status: 'APPROVED' });
  status = await store.refresh();
  assert.equal(status.items.find(item => item.id === 'atardecer').owned, true);
  assert.equal(status.items.find(item => item.id === 'mono-rosa').owned, false);
  assert.equal((await store.equip('accessory', 'atardecer')).ok, false, 'un tema no se pone como accesorio');
  assert.equal((await store.equip('theme', 'atardecer')).ok, true);
  assert.deepEqual(plain(await store.getLook()), { colors: { accent: '#ff9f5a', accentLight: '#b85a12', eye: '#ffb86b', kittenEye: '#ff9f5a' }, accessory: null, island: '' });
  assert.equal((await post('/api/store/orders', { license: text, device: deviceId, item: 'atardecer', email: 'c@example.test',
    acceptedTerms: true, authorizedData: true, requestId: crypto.randomUUID() })).status, 409, 'no se compra dos veces');
  assert.equal((await post('/api/licenses/activate', { license: core.issueLicense({ reference: itemOrder.reference, email: 'c@example.test', paidAt: 1 }, privateKey), device: deviceId })).status, 403, 'un pedido de artículo no activa Premium');
  assert.equal((await fetch(base + '/api/orders/' + itemOrder.reference + '/download', { headers: { Cookie: cookie } })).status, 404);

  // Otro equipo sin activar no recibe la lista; un catálogo alterado se ignora.
  assert.equal((await post('/api/store/entitlements', { license: text, device: 'e'.repeat(64) })).status, 403);
  const saved = JSON.parse(fs.readFileSync(shopFile, 'utf8'));
  saved.catalog.text = saved.catalog.text.replace('ff9f5a', '000000');
  fs.writeFileSync(shopFile, JSON.stringify(saved));
  store.resetForTests();
  assert.deepEqual(plain(await store.getLook()), { colors: null, accessory: null, island: '' });
  assert.equal((await store.describe()).items.length, 0);
});

test('la isla y la Casa dibujan el aspecto sin HTML en texto y la tienda tiene su sección', () => {
  const look = read('renderer/modules/shop-look.js');
  assert.doesNotMatch(look, /innerHTML|insertAdjacentHTML|outerHTML|setAttribute\('style'/);
  assert.match(look, /createElementNS\(NS, shape\.tag\)/);
  const kitten = read('renderer/modules/kitten.js');
  assert.match(kitten, /export function setKittenAccessory/);
  assert.match(read('renderer/kitten.css'), /--kitten-eye: var\(--store-kitten-eye, #4ade80\)/);
  assert.match(read('renderer/shop.css'), /:root\[data-store-theme="on"\]\[data-theme="light"\]/);
  assert.match(read('renderer/index.html'), /<link rel="stylesheet" href="shop\.css" \/>/);
  assert.match(read('renderer/modules/main.js'), /initShop\(\);/);
  const html = read('renderer/casa-clawd.html');
  assert.match(html, /data-section="sec-tienda"/);
  for (const id of ['sec-tienda', 'shop-preview', 'shop-themes', 'shop-accessories', 'shop-buy', 'shop-buy-email', 'shop-buy-terms', 'shop-buy-data', 'btn-shop-terms', 'btn-shop-refresh']) {
    assert.match(html, new RegExp(`id="${id}"`), id);
  }
  assert.match(read('renderer/casa-clawd.js'), /'sec-tienda': \['Premium', 'i-palette'\]/);
  assert.match(read('main/bridge.js'), /'store:state'/);
  assert.match(read('preload.js'), /store: \{[\s\S]*?buy:[\s\S]*?equip:[\s\S]*?onLook:/);
  assert.match(read('main/store.js'), /receipt\.origin !== new URL\(base\)\.origin/, 'solo abre el comprobante del propio servidor');
  assert.equal(JSON.parse(read('package.json')).scripts['store:svg'], 'node scripts/store-svg.cjs');
  assert.match(read('landing/commerce/openapi.yaml'), /\/api\/store\/entitlements:/);
  assert.match(read('landing/pago.html'), /id="order-pay"/);
});
