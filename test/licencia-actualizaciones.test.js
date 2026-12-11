'use strict';

// Mejora 1 de Michi Premium: licencias firmadas, activación por equipo y actualizaciones firmadas.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { once } = require('node:events');
const core = require('../main/license-core');
const updates = require('../main/updater-core');
const { loadConfig } = require('../landing/commerce/config.cjs');
const { openStore } = require('../landing/commerce/store.cjs');
const { createLanding } = require('../landing/server.cjs');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const keys = core.generateKeys();
const privateKey = core.privateKeyFrom(keys.privatePem);
const publicKey = core.publicKeyFrom(keys.publicDer);
const reference = 'MICHI-' + 'a'.repeat(36);
const device = crypto.createHash('sha256').update('equipo').digest('hex');
const DAY = 86_400_000;

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'michi-licencia-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('la licencia firmada se verifica sin internet y no acepta cambios ni otra clave', () => {
  const license = core.issueLicense({ reference, email: 'Comprador@Example.test ', paidAt: 1 }, privateKey);
  assert.match(license, /^MICHI1-[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  assert.equal(core.issueLicense({ reference, email: 'comprador@example.test', paidAt: 1 }, privateKey), license, 'misma licencia para el mismo pedido');
  assert.doesNotMatch(Buffer.from(license.slice(7).split('.')[0], 'base64url').toString(), /comprador/, 'el correo no va en claro');
  const verified = core.verifyLicense('  ' + license.slice(0, 20) + '\n' + license.slice(20) + ' ', publicKey);
  assert.equal(verified.reference, reference);

  const other = core.publicKeyFrom(core.generateKeys().publicDer);
  assert.equal(core.verifyLicense(license, other), null);
  const [body, signature] = license.slice(7).split('.');
  const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url')), ref: 'MICHI-' + 'b'.repeat(36) })).toString('base64url');
  assert.equal(core.verifyLicense('MICHI1-' + forged + '.' + signature, publicKey), null);
  assert.equal(core.verifyLicense('MICHI1-basura', publicKey), null);
  assert.equal(core.verifyLicense(license, null), null);
  // Un permiso no sirve como licencia (contextos de firma distintos).
  assert.equal(core.verifyLicense('MICHI1-' + core.issueLease({ reference, device }, privateKey), publicKey), null);
});

test('el permiso del equipo dura 30 días, pide renovarse a los 7 y solo vale para su equipo', () => {
  const now = Date.parse('2027-01-01T00:00:00Z');
  const lease = core.issueLease({ reference, device, now }, privateKey);
  const status = at => core.leaseStatus(lease, { reference, device, now: at, publicKey }).state;
  assert.equal(status(now + DAY), 'valid');
  assert.equal(status(now + 8 * DAY), 'refresh');
  assert.equal(status(now + 30 * DAY), 'expired');
  assert.equal(status(now - 3 * DAY), 'expired', 'un reloj atrasado no alarga el permiso');
  assert.equal(core.leaseStatus(lease, { reference, device: 'f'.repeat(64), now, publicKey }).state, 'invalid');
  assert.equal(core.leaseStatus(lease, { reference: 'MICHI-' + 'c'.repeat(36), device, now, publicKey }).state, 'invalid');
});

test('latest.yml se lee, se compara la versión y su firma protege versión, archivo y sha512', () => {
  const manifest = { version: '0.24.0', path: 'Notch-Setup-0.24.0-x64.exe', sha512: crypto.createHash('sha512').update('x').digest('base64'), size: 10, releaseDate: '2027-01-01T00:00:00.000Z' };
  manifest.signature = core.signUpdate(manifest, privateKey);
  const parsed = updates.parseManifest(updates.writeManifest(manifest));
  assert.deepEqual(parsed, manifest);
  assert.ok(core.verifyUpdate(parsed, parsed.signature, publicKey));
  assert.equal(core.verifyUpdate({ ...parsed, path: 'Notch-Setup-0.25.0-x64.exe' }, parsed.signature, publicKey), false);
  assert.equal(core.verifyUpdate({ ...parsed, sha512: crypto.createHash('sha512').update('y').digest('base64') }, parsed.signature, publicKey), false);
  assert.equal(updates.parseManifest(updates.writeManifest({ ...manifest, path: '../evil.exe' })), null);
  assert.equal(updates.parseManifest('version: 1.0.0'), null);

  assert.ok(updates.compareVersions('0.23.0-beta.10', '0.23.0-beta.8') > 0);
  assert.ok(updates.compareVersions('0.23.0', '0.23.0-beta.8') > 0);
  assert.ok(updates.compareVersions('0.22.9', '0.23.0-beta.1') < 0);
  assert.equal(updates.compareVersions('1.0.0', '1.0.0'), 0);

  assert.throws(() => updates.assetUrl('https://michi.example/updates/', '../../api/orders'));
  assert.equal(updates.assetUrl('https://michi.example/updates', 'latest.yml').href, 'https://michi.example/updates/latest.yml');
  assert.equal(updates.validBaseUrl('http://michi.example'), false);
  assert.equal(updates.validBaseUrl('http://127.0.0.1:4177'), true);
});

test('el servidor emite la licencia del pedido pagado, limita a 3 equipos y sirve actualizaciones', async t => {
  const data = tempDir(t);
  fs.writeFileSync(path.join(data, 'license-private.pem'), keys.privatePem);
  fs.mkdirSync(path.join(data, 'updates'));
  fs.writeFileSync(path.join(data, 'updates', 'latest.yml'), 'version: 0.24.0\n');
  fs.writeFileSync(path.join(data, 'updates', 'Notch-Setup-0.24.0-x64.exe'), Buffer.alloc(64, 1));
  fs.writeFileSync(path.join(data, 'updates', 'secreto.txt'), 'no');
  const config = loadConfig({ MICHI_DATA_DIR: data });
  assert.ok(config.licenseKey, 'lee la clave privada del volumen de datos');

  // Un pedido pagado, escrito directo en la base (el flujo de Wompi ya lo prueba landing-commerce).
  const db = openStore(config.dbFile, config.now);
  const order = db.registerOrder({ requestId: crypto.randomUUID(), email: 'comprador@example.test', offerVersion: 'v', policyVersion: 'p',
    snapshot: { offer: { availableUntil: '2040-01-01T00:00:00Z', amount: 100, currency: 'COP' }, seller: {} } }).order;
  db.applyPayment({ id: 'tx-00000001', reference: order.reference, amount_in_cents: 100, currency: 'COP', status: 'APPROVED' });
  db.close();

  const server = createLanding(config, { log: () => {} });
  t.after(() => new Promise(resolve => server.close(resolve)));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const post = (route, body) => fetch(base + route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  const license = core.issueLicense({ reference: order.reference, email: 'comprador@example.test', paidAt: Date.now() }, privateKey);
  const devices = ['1', '2', '3', '4'].map(n => crypto.createHash('sha256').update(n).digest('hex'));
  for (const id of devices.slice(0, 3)) {
    const response = await post('/api/licenses/activate', { license, device: id });
    assert.equal(response.status, 200, 'sin cabecera Origin, como la app de escritorio');
    const { lease } = await response.json();
    assert.equal(core.leaseStatus(lease, { reference: order.reference, device: id, publicKey }).state, 'valid');
  }
  assert.equal((await post('/api/licenses/activate', { license, device: devices[0] })).status, 200, 'renovar no gasta otro cupo');
  assert.equal((await post('/api/licenses/activate', { license, device: devices[3] })).status, 409);
  assert.equal((await post('/api/licenses/release', { license, device: devices[1] })).status, 204);
  assert.equal((await post('/api/licenses/activate', { license, device: devices[3] })).status, 200, 'al liberar uno, entra otro');

  const otherKey = core.privateKeyFrom(core.generateKeys().privatePem);
  const forged = core.issueLicense({ reference: order.reference, email: 'x@example.test', paidAt: 1 }, otherKey);
  assert.equal((await post('/api/licenses/activate', { license: forged, device: devices[0] })).status, 400);
  const unpaid = core.issueLicense({ reference: 'MICHI-' + 'd'.repeat(36), email: 'x@example.test', paidAt: 1 }, privateKey);
  assert.equal((await post('/api/licenses/activate', { license: unpaid, device: devices[0] })).status, 403);

  const manifest = await fetch(base + '/updates/latest.yml');
  assert.equal(manifest.status, 200);
  assert.match(manifest.headers.get('content-type'), /yaml/);
  const partial = await fetch(base + '/updates/Notch-Setup-0.24.0-x64.exe', { headers: { Range: 'bytes=10-19' } });
  assert.equal(partial.status, 206, 'acepta Range para reanudar descargas');
  assert.equal((await partial.arrayBuffer()).byteLength, 10);
  assert.equal((await fetch(base + '/updates/secreto.txt')).status, 404);
  assert.equal((await fetch(base + '/updates/..%2Flicense-private.pem')).status, 404);
});

test('la app decide Premium por licencia activa, la Casa tiene su sección y los scripts firman al compilar', () => {
  const edition = read('main/edition.js');
  assert.match(edition, /require\('\.\/license'\)\.isPremiumActive\(\)/);
  const pkg = JSON.parse(read('package.json'));
  assert.equal(typeof pkg.michiServer, 'string');
  assert.equal(typeof pkg.michiLicenseKey, 'string');
  assert.match(pkg.scripts['dist:update'], /stage-update\.cjs/);
  assert.match(pkg.scripts['license:keys'], /license-keys\.cjs/);
  assert.doesNotMatch(JSON.stringify(pkg.dependencies) + JSON.stringify(pkg.devDependencies), /electron-updater/, 'sin dependencias nuevas');

  const html = read('renderer/casa-clawd.html');
  assert.match(html, /data-section="sec-premium"/);
  assert.match(html, /id="sec-premium"/);
  assert.match(html, /data-key="autoUpdate"/);
  assert.match(html, /<script type="module" src="casa-premium\.js"><\/script>/);
  assert.match(read('renderer/casa-clawd.js'), /'sec-premium': \['Premium', 'i-key'\]/);
  assert.match(read('preload.js'), /license: \{[\s\S]*?activate:[\s\S]*?updates: \{[\s\S]*?install:/);
  const updater = read('main/updater.js');
  assert.match(updater, /verifyUpdate\(manifest, manifest\.signature/);
  assert.match(updater, /'\/S', '--updated', '--force-run'/);
  assert.match(read('.gitignore'), /\/\.michi-commerce\//, 'la clave privada queda fuera de git');
});

test('de punta a punta: la app activa la licencia contra el servidor y descarga una actualización firmada', async t => {
  const data = tempDir(t);
  fs.writeFileSync(path.join(data, 'license-private.pem'), keys.privatePem);
  fs.mkdirSync(path.join(data, 'updates'));
  const installer = Buffer.from('instalador de prueba');
  const manifest = { version: '99.0.0', path: 'Notch-Setup-99.0.0-x64.exe', size: installer.length,
    sha512: crypto.createHash('sha512').update(installer).digest('base64'), releaseDate: '2027-01-01T00:00:00.000Z' };
  manifest.signature = core.signUpdate(manifest, privateKey);
  fs.writeFileSync(path.join(data, 'updates', manifest.path), installer);
  fs.writeFileSync(path.join(data, 'updates', 'latest.yml'), updates.writeManifest(manifest));
  const config = loadConfig({ MICHI_DATA_DIR: data });
  const db = openStore(config.dbFile, config.now);
  const order = db.registerOrder({ requestId: crypto.randomUUID(), email: 'c@example.test', offerVersion: 'v', policyVersion: 'p',
    snapshot: { offer: { availableUntil: '2040-01-01T00:00:00Z', amount: 100, currency: 'COP' }, seller: {} } }).order;
  db.applyPayment({ id: 'tx-00000002', reference: order.reference, amount_in_cents: 100, currency: 'COP', status: 'APPROVED' });
  db.close();
  const server = createLanding(config, { log: () => {} });
  t.after(() => new Promise(resolve => server.close(resolve)));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  const previous = { ...process.env };
  t.after(() => { process.env = previous; });
  process.env.MICHI_SERVER_URL = 'http://127.0.0.1:' + server.address().port;
  process.env.MICHI_LICENSE_PUBLIC_KEY = keys.publicDer;
  const license = require('../main/license');
  const updater = require('../main/updater');

  const text = core.issueLicense({ reference: order.reference, email: 'c@example.test', paidAt: 1 }, privateKey);
  assert.equal((await license.activate('MICHI1-roto')).ok, false);
  const result = await license.activate(text);
  assert.equal(result.ok, true, result.error);
  assert.equal(license.describe().state, 'active');
  assert.ok(license.isPremiumActive());

  const status = await updater.check({ manual: true });
  assert.equal(status.state, 'ready', status.error);
  assert.equal(status.available, '99.0.0');
  assert.equal(updater.installNow().ok, false, 'fuera de Windows empaquetado no lanza nada');

  // Un manifiesto alterado se rechaza.
  fs.writeFileSync(path.join(data, 'updates', 'latest.yml'), updates.writeManifest({ ...manifest, version: '99.0.1' }));
  assert.equal((await updater.check({ manual: true })).state, 'error');

  await license.deactivate();
  assert.equal(license.describe().state, 'none');
});
