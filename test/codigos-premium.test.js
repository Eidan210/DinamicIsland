'use strict';

// Distribución en dos: Michi gratis (instalador público) y Michi Premium con un código único por correo.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');
const core = require('../main/license-core');
const { loadConfig } = require('../landing/commerce/config.cjs');
const { openStore, normalizeCode, codePattern } = require('../landing/commerce/store.cjs');
const { mailContent } = require('../landing/commerce/integrations.cjs');
const { createLanding } = require('../landing/server.cjs');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const keys = core.generateKeys();
const publicKey = core.publicKeyFrom(keys.publicDer);
const installer = Buffer.from('Instalador Premium de laboratorio');
const secret = 'local-michi-fixture-secret-minimum-32-characters';
const premium = {
  name: 'Michi Premium', description: 'Producto de pruebas.', features: ['Función de prueba'], version: 'test.1',
  requirements: 'Windows 11 x64', license: 'Licencia de prueba', amountInCents: 4500000, vatInCents: 0,
  availableUntil: '2040-01-01T23:59:59-05:00', file: 'Notch-Premium-Setup-test-x64.exe',
};

function dataDir(t, { license = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'michi-codigos-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'commerce.json'), JSON.stringify({ premium }));
  fs.mkdirSync(path.join(dir, 'premium'));
  fs.writeFileSync(path.join(dir, 'premium', premium.file), installer);
  if (license) fs.writeFileSync(path.join(dir, 'license-private.pem'), keys.privatePem);
  return dir;
}

function grant(config, email = 'ana@ejemplo.com') {
  const db = openStore(config.dbFile, config.now);
  try { return db.grantPremium({ email, offer: config.offer, seller: config.seller, policyVersion: config.policyVersion }); }
  finally { db.close(); }
}

async function serve(t, config, options = {}) {
  const server = createLanding(config, { log: () => {}, ...options });
  t.after(() => new Promise(resolve => server.close(resolve)));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  return { base, post: (route, body, headers = {}) => fetch(base + route, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) }) };
}

test('los códigos son únicos, legibles y se aceptan como la persona los escriba', () => {
  const seen = new Set();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'michi-codigos-'));
  try {
    const db = openStore(path.join(dir, 'c.sqlite'));
    for (let i = 0; i < 200; i++) {
      const { code } = db.grantPremium({ email: 'ana@ejemplo.com', offer: { name: 'Michi Premium' }, seller: null, policyVersion: 'p' });
      assert.match(code, codePattern);
      assert.doesNotMatch(code.slice(6), /[ILOU]/, 'sin letras que se confunden');
      seen.add(code);
    }
    assert.equal(seen.size, 200);
    db.close();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  assert.equal(normalizeCode(' michi 7k2p q9xd 4hmt '), 'MICHI-7K2P-Q9XD-4HMT');
  assert.equal(normalizeCode('MICHI-7K2P-Q9XD-4HMO'), 'MICHI-7K2P-Q9XD-4HM0', 'O se lee como 0');
  assert.equal(normalizeCode('7K2PQ9XDL1MT'), 'MICHI-7K2P-Q9XD-11MT', 'sin prefijo, y L se lee como 1');
  assert.equal(normalizeCode('MICHI-7K2P-Q9XD-4HMU'), '', 'U no existe en el alfabeto');
  assert.equal(normalizeCode('MICHI-7K2P-Q9XD'), '');
  assert.equal(normalizeCode('MICHI1-abc.def'), '');
  assert.equal(normalizeCode(42), '');
});

test('del código solo se guarda su huella; el correo lo lleva una vez y la cola lo borra al enviarlo', t => {
  const config = loadConfig({ MICHI_DATA_DIR: dataDir(t), MICHI_ACCESS_SECRET: secret });
  const { order, code } = grant(config);
  assert.equal(order.status, 'APPROVED');
  assert.ok(order.paid_at);
  assert.equal(JSON.parse(order.snapshot).offer.kind, 'code');
  assert.equal(JSON.parse(order.snapshot).offer.amount, 0);

  const db = openStore(config.dbFile, config.now);
  t.after(() => db.close());
  const row = db.codes()[0];
  assert.equal(row.reference, order.reference);
  assert.equal(row.email, 'ana@ejemplo.com');
  assert.equal(row.redeemed, null);
  assert.equal(Object.values(row).includes(code), false, 'la lista de códigos no muestra el código');

  const job = db.takeMail();
  assert.equal(job.job, 'code');
  const mail = mailContent(config, db, job);
  assert.equal(mail.to, 'ana@ejemplo.com');
  assert.equal(mail.subject, 'Tu código de Michi Premium');
  assert.ok(mail.text.includes(code));
  assert.ok(mail.html.includes(code), 'también va en la versión con formato');
  assert.match(mail.html, /href="http:\/\/127\.0\.0\.1:4177\/canjear"[^>]*>Canjear y descargar/);
  assert.ok(mail.text.includes(config.origin + '/canjear'));
  assert.match(mail.text, /Casa › Premium/);
  assert.match(mail.text, new RegExp('/pago/' + order.reference + '#access='));
  const license = core.verifyLicense(mail.text.match(/MICHI1-\S+/)[0], publicKey);
  assert.equal(license.reference, order.reference);

  db.mailSent(job.key);
  assert.equal(db.pendingMail().length, 0);
  assert.equal(mailContent(config, db, { ...job, details: null }), null, 'sin código guardado no hay segundo correo');
});

test('canjear en la web abre la descarga privada del instalador Premium y la clave', async t => {
  const config = loadConfig({ MICHI_DATA_DIR: dataDir(t), MICHI_ACCESS_SECRET: secret });
  const { order, code } = grant(config);
  const { base, post } = await serve(t, config);

  const page = await fetch(base + '/canjear');
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /id="redeem-form"/);
  assert.match(html, /MICHI-XXXX-XXXX-XXXX/);

  assert.equal((await post('/api/codes/redeem', { code })).status, 403, 'la web exige el origen del sitio');
  const wrong = await post('/api/codes/redeem', { code: 'MICHI-0000-0000-0000' }, { Origin: config.origin });
  assert.equal(wrong.status, 404);
  assert.match((await wrong.json()).error, /no existe/);

  const ok = await post('/api/codes/redeem', { code: code.toLowerCase().replaceAll('-', ' ') }, { Origin: config.origin });
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { reference: order.reference, receiptUrl: '/pago/' + order.reference });
  const cookie = ok.headers.get('set-cookie').split(';')[0];

  const receipt = await (await fetch(base + '/api/orders/' + order.reference, { headers: { Cookie: cookie } })).json();
  assert.equal(receipt.status, 'APPROVED');
  assert.equal(receipt.product.kind, 'code');
  assert.equal(receipt.download, '/api/orders/' + order.reference + '/download');
  assert.equal(core.verifyLicense(receipt.license, publicKey).reference, order.reference);
  const download = await fetch(base + receipt.download, { headers: { Cookie: cookie } });
  assert.equal(download.status, 200);
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), installer);
  assert.equal((await fetch(base + receipt.download)).status, 404, 'sin el código no hay descarga');

  const db = openStore(config.dbFile, config.now);
  t.after(() => db.close());
  assert.ok(db.codes()[0].redeemed, 'el canje queda registrado');
});

test('la app gratis canjea el código por su licencia, y un código revocado deja de servir', async t => {
  const config = loadConfig({ MICHI_DATA_DIR: dataDir(t), MICHI_ACCESS_SECRET: secret });
  const { order, code } = grant(config);
  const { post } = await serve(t, config);

  const response = await post('/api/codes/license', { code });
  assert.equal(response.status, 200, 'la app no manda Origin');
  const { license } = await response.json();
  assert.equal(core.verifyLicense(license, publicKey).subject, core.emailSubject('ana@ejemplo.com'));

  assert.equal((await post('/api/licenses/activate', { license, device: 'b'.repeat(64) })).status, 200);
  const db = openStore(config.dbFile, config.now);
  t.after(() => db.close());
  assert.equal(db.revokeCode(order.reference), true);
  assert.equal(db.revokeCode(order.reference), false);
  assert.equal(db.readOrder(order.reference).status, 'VOIDED');
  assert.equal((await post('/api/licenses/activate', { license, device: 'b'.repeat(64) })).status, 403, 'una licencia de código revocado no activa equipos');
  assert.equal((await post('/api/codes/license', { code })).status, 404);
});

test('de punta a punta: pegar el código en Casa › Premium activa Premium en la app gratis', async t => {
  const config = loadConfig({ MICHI_DATA_DIR: dataDir(t), MICHI_ACCESS_SECRET: secret });
  const { code } = grant(config);
  const { base } = await serve(t, config);
  const previous = { ...process.env };
  t.after(() => { process.env = previous; });
  process.env.MICHI_SERVER_URL = base;
  process.env.MICHI_LICENSE_PUBLIC_KEY = keys.publicDer;
  const app = require('../main/license');
  const appDir = fs.mkdtempSync(path.join(os.tmpdir(), 'michi-app-'));
  t.after(() => fs.rmSync(appDir, { recursive: true, force: true }));
  app.configureForTests({ dir: appDir, device: 'c'.repeat(64) });

  const bad = await app.activate('MICHI-0000-0000-0000');
  assert.equal(bad.ok, false);
  assert.match(bad.error, /no existe/);
  const result = await app.activate(' ' + code.toLowerCase() + ' ');
  assert.equal(result.ok, true, result.error);
  assert.equal(app.describe().state, 'active');
  assert.ok(app.isPremiumActive());
  await app.deactivate();
});

test('el canje tiene límite de intentos por minuto', async t => {
  const config = loadConfig({ MICHI_DATA_DIR: dataDir(t), MICHI_ACCESS_SECRET: secret });
  const { post } = await serve(t, config);
  const statuses = [];
  for (let i = 0; i < 12; i++) statuses.push((await post('/api/codes/license', { code: 'MICHI-0000-0000-000' + (i % 10) })).status);
  assert.deepEqual(statuses.slice(0, 10), Array(10).fill(404));
  assert.deepEqual(statuses.slice(10), [429, 429]);
});

test('con el proveedor configurado, el servidor envía el correo del código una sola vez', async t => {
  const env = { MICHI_DATA_DIR: dataDir(t), MICHI_ACCESS_SECRET: secret, RESEND_API_KEY: 'fixture_resend', MICHI_RECEIPT_FROM: 'hola@ejemplo.com' };
  const config = loadConfig(env);
  const { code } = grant(config);
  const mails = [];
  await serve(t, config, { mailFetch: async (address, request) => {
    assert.equal(address, 'https://api.resend.com/emails');
    mails.push(JSON.parse(request.body));
    return Response.json({ id: 'fixture' });
  } });
  for (let i = 0; i < 40 && !mails.length; i++) await delay(25);
  assert.equal(mails.length, 1);
  assert.deepEqual(mails[0].to, ['ana@ejemplo.com']);
  assert.ok(mails[0].text.includes(code));
});

test('sin la clave privada, el servidor no entrega licencias por código', async t => {
  const config = loadConfig({ MICHI_DATA_DIR: dataDir(t, { license: false }), MICHI_ACCESS_SECRET: secret });
  const { code } = grant(config);
  const { post } = await serve(t, config);
  assert.equal((await post('/api/codes/license', { code })).status, 503);
});

test('el instalador público sigue gratis y el Premium sale por separado', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.notEqual(pkg.michiEdition, 'premium', 'la edición por defecto es la gratuita');
  assert.doesNotMatch(pkg.scripts['build:installer'], /premium/i);
  assert.match(pkg.scripts['build:installer:premium'], /michiEdition=premium/);
  const landing = read('landing/index.html');
  assert.match(landing, /<h3 class="nm">Michi<\/h3><div class="pr">Gratis<\/div>/);
  assert.match(landing, /href="\/canjear"/);
  assert.match(read('landing/admin.cjs'), /command === 'codigo'/);
  assert.match(read('renderer/casa-clawd.html'), /placeholder="MICHI-XXXX-XXXX-XXXX"/);
});

test('panel local /codigos: crea el código sin correo, lo verifica y lo revoca solo con la llave', async t => {
  const config = loadConfig({ MICHI_DATA_DIR: dataDir(t), MICHI_ACCESS_SECRET: secret });
  assert.equal(config.mailReady, false, 'sin proveedor de correo');
  const adminToken = 'llave-de-panel-de-pruebas-con-mas-de-32-caracteres';
  const { base, post } = await serve(t, config, { adminToken });
  const auth = { Authorization: 'Bearer ' + adminToken, Origin: config.origin };

  const page = await fetch(base + '/codigos');
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /<script src="\/codigos.js"><\/script>/);
  assert.doesNotMatch(html, /<script>(?!<)/, 'sin scripts en línea');
  assert.equal((await fetch(base + '/codigos.js')).status, 200);
  assert.doesNotMatch(read('landing/codigos.js'), /innerHTML|outerHTML|insertAdjacentHTML/);

  assert.equal((await fetch(base + '/api/admin/codes')).status, 404, 'sin llave no existe');
  assert.equal((await fetch(base + '/api/admin/codes', { headers: { Authorization: 'Bearer otra-llave-cualquiera-de-32-caracteres-x' } })).status, 404);
  assert.equal((await post('/api/admin/codes', { email: 'ana@ejemplo.com' }, { Origin: config.origin })).status, 404);
  assert.equal((await post('/api/admin/codes', { email: 'ana@ejemplo.com' }, { Authorization: auth.Authorization, Origin: 'https://otro.ejemplo' })).status, 403);

  const listed = await (await fetch(base + '/api/admin/codes', { headers: auth })).json();
  assert.deepEqual(listed.codes, []);
  assert.equal(listed.mail, false);
  assert.deepEqual(listed.ready, { license: true, installer: true, redeem: true });

  assert.equal((await post('/api/admin/codes', { email: 'no-es-correo' }, auth)).status, 400);
  const created = await post('/api/admin/codes', { email: ' Ana@Ejemplo.com ', note: 'Para probar' }, auth);
  assert.equal(created.status, 201);
  const { code, reference, emailed } = await created.json();
  assert.match(code, codePattern);
  assert.equal(emailed, false);

  const db = openStore(config.dbFile, config.now);
  try {
    assert.deepEqual(db.pendingMail(), [], 'nada en la cola de correo');
  } finally { db.close(); }

  const check = async text => (await post('/api/admin/codes/check', { code: text }, auth)).json();
  assert.equal((await post('/api/admin/codes/check', { code: 'hola' }, auth)).status, 400);
  assert.equal((await check('MICHI-0000-0000-0000')).state, 'unknown');
  const fresh = await check(code.toLowerCase());
  assert.equal(fresh.state, 'valid');
  assert.equal(fresh.email, 'ana@ejemplo.com');
  assert.equal(fresh.redeemed, null);
  assert.equal((await check(code)).state, 'valid', 'verificar no lo canjea');

  assert.equal((await post('/api/codes/redeem', { code }, { Origin: config.origin })).status, 200);
  const used = await check(code);
  assert.equal(used.state, 'redeemed');
  assert.ok(used.redeemed);

  const after = await (await fetch(base + '/api/admin/codes', { headers: auth })).json();
  assert.equal(after.codes.length, 1);
  assert.equal(after.codes[0].reference, reference);
  assert.equal(JSON.stringify(after).includes(code), false, 'la lista nunca muestra el código');

  assert.equal((await post('/api/admin/codes/revoke', { reference: 'MCH-NOEXISTE' }, auth)).status, 404);
  assert.equal((await post('/api/admin/codes/revoke', { reference }, auth)).status, 204);
  assert.equal((await check(code)).state, 'revoked');
  assert.equal((await post('/api/codes/redeem', { code }, { Origin: config.origin })).status, 404);
});

test('el panel queda cerrado para quien no está en este equipo', async t => {
  const config = loadConfig({ MICHI_DATA_DIR: dataDir(t), MICHI_ACCESS_SECRET: secret });
  const adminToken = 'llave-de-panel-de-pruebas-con-mas-de-32-caracteres';
  const server = createLanding(config, { log: () => {}, adminToken });
  const status = await new Promise(resolve => {
    const req = { method: 'GET', url: '/api/admin/codes', headers: { host: new URL(config.origin).host, authorization: 'Bearer ' + adminToken },
      socket: { remoteAddress: '192.168.1.40' } };
    const { PassThrough } = require('node:stream');
    const incoming = Object.assign(new PassThrough(), req);
    incoming.end();
    const res = new (require('node:http').ServerResponse)(incoming);
    res.assignSocket(Object.assign(new PassThrough(), { writable: true }));
    res.on('finish', () => resolve(res.statusCode));
    server.emit('request', incoming, res);
  });
  server.close();
  assert.equal(status, 404);
});

test('sin proveedor de correo, el comando "codigo" no deja nada en cola y avisa que lo copies', t => {
  const dir = dataDir(t);
  const out = require('node:child_process').execFileSync(process.execPath, [path.join(root, 'landing/admin.cjs'), 'codigo', 'ana@ejemplo.com', 'prueba'], {
    env: { ...process.env, MICHI_DATA_DIR: dir, MICHI_ACCESS_SECRET: secret, RESEND_API_KEY: '' }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  assert.match(out, /MICHI-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}/);
  assert.match(out, /no se envía nada/);
  const config = loadConfig({ MICHI_DATA_DIR: dir, MICHI_ACCESS_SECRET: secret });
  const db = openStore(config.dbFile, config.now);
  try { assert.deepEqual(db.pendingMail(), []); assert.equal(db.codes().length, 1); }
  finally { db.close(); }
});

test('en local el servidor crea y reutiliza su secreto de acceso', () => {
  const src = read('landing/server.cjs');
  assert.match(src, /function localSecret/);
  assert.match(src, /mode: 0o600/);
  assert.match(src, /\/codigos#llave=/);
});
