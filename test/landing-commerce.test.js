'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { once } = require('node:events');
const { createHash, randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { loadConfig } = require('../landing/commerce/config.cjs');
const { openStore } = require('../landing/commerce/store.cjs');
const { createLanding } = require('../landing/server.cjs');

const sample = {
  seller: {
    name: 'Comercio de prueba', taxId: 'PRUEBA', address: 'Bogotá, Colombia', phone: '+570000000000',
    email: 'soporte@example.test', privacyEmail: 'privacidad@example.test',
    retention: 'Datos de la prueba aislada.', effectiveDate: '2026-12-05',
  },
  premium: {
    name: 'Notch Premium de prueba', description: 'Producto de pruebas sin valor comercial.',
    features: ['Función de prueba'], version: 'test.1', requirements: 'Windows 11 x64',
    license: 'Licencia de prueba', amountInCents: 4500000, vatInCents: 0,
    availableUntil: '2040-01-01T23:59:59-05:00', file: 'Notch-Fixture-x64.exe',
  },
};
const sandbox = {
  MICHI_CHECKOUT_MODE: 'sandbox',
  WOMPI_PUBLIC_KEY: 'pub_test_michi_fixture',
  WOMPI_PRIVATE_KEY: 'prv_test_michi_fixture',
  WOMPI_EVENTS_SECRET: 'test_events_michi_fixture',
  WOMPI_INTEGRITY_SECRET: 'test_integrity_michi_fixture',
  MICHI_ACCESS_SECRET: 'local-michi-fixture-secret-minimum-32-characters',
  RESEND_API_KEY: 'fixture_resend',
  MICHI_RECEIPT_FROM: 'compras@example.test',
};
const fixtureBytes = Buffer.from('Instalador de laboratorio sin ejecutable');
const digest = value => createHash('sha256').update(value).digest('hex');

function setup(t, withOffer = true) {
  const temporary = fs.mkdtempDisposableSync(path.join(os.tmpdir(), 'michi-commerce-'));
  const fixture = { env: { MICHI_DATA_DIR: temporary.path }, server: null };
  t.after(async () => {
    if (fixture.server) await new Promise(resolve => fixture.server.close(resolve));
    temporary.remove();
  });
  if (!withOffer) return fixture;
  const data = temporary.path;
  fs.mkdirSync(path.join(data, 'premium'));
  fs.writeFileSync(path.join(data, 'commerce.json'), JSON.stringify(sample));
  fs.writeFileSync(path.join(data, 'premium', sample.premium.file), fixtureBytes);
  return fixture;
}

async function start(fixture, config, options) {
  const server = createLanding(config, options);
  fixture.server = server;
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;

  return (route, body, { cookie, origin = config.origin, headers: extraHeaders, method = body ? 'POST' : 'GET' } = {}) => {
    const headers = { ...extraHeaders };
    if (cookie) headers.Cookie = cookie;
    if (body) {
      if (origin) headers.Origin = origin;
      headers['Content-Type'] = 'application/json';
    }
    return fetch(base + route, { method, headers, body: body ? JSON.stringify(body) : undefined });
  };
}

function makeProvider() {
  const transactions = new Map();
  const mails = [];
  let requests = 0;
  const wompi = async (address, options) => {
    assert.equal(address.origin, 'https://sandbox.wompi.co');
    assert.equal(options.headers.Authorization, 'Bearer ' + sandbox.WOMPI_PRIVATE_KEY);
    requests++;
    const transaction = transactions.get(address.pathname.replace('/v1/transactions/', ''));
    if (transaction === 'unavailable') return Response.json({ error: 'Temporal' }, { status: 502 });
    if (!transaction) return Response.json({ error: 'Sin datos' }, { status: 404 });
    return Response.json({ data: transaction });
  };
  const resend = async (address, request) => {
    assert.equal(address, 'https://api.resend.com/emails');
    assert.equal(request.headers.Authorization, 'Bearer ' + sandbox.RESEND_API_KEY);
    mails.push({ key: request.headers['Idempotency-Key'], ...JSON.parse(request.body) });
    return Response.json({ id: 'fixture-' + mails.length });
  };
  return { transactions, mails, get requests() { return requests; }, options: { fetch: wompi, mailFetch: resend } };
}

async function waitForMail(mails, count) {
  for (let attempt = 0; attempt < 30 && mails.length < count; attempt++) await delay(20);
  assert.equal(mails.length, count);
}

test('dos confirmaciones simultáneas del mismo pedido comparten la consulta a la pasarela', async t => {
  const fixture = setup(t);
  const config = loadConfig({ ...fixture.env, ...sandbox });
  const provider = makeProvider();
  const request = await start(fixture, config, {
    ...provider.options,
    fetch: async (...args) => {
      const response = await provider.options.fetch(...args);
      await delay(100);
      return response;
    },
  });
  const offer = (await (await request('/api/store')).json()).offer;
  const order = await request('/api/orders', { offer: offer.revision, requestId: randomUUID(),
    acceptedTerms: true, authorizedData: true, email: 'comprador@example.test' });
  assert.equal(order.status, 201);
  const cookie = order.headers.get('set-cookie').split(';')[0];
  const { reference } = await order.json();
  const transaction = { id: '1292-1796439600-10987', reference, amount_in_cents: offer.amount, currency: 'COP', status: 'APPROVED' };
  provider.transactions.set(transaction.id, transaction);
  const confirm = () => request('/api/orders/' + reference + '/reconcile', { id: transaction.id }, { cookie });
  const responses = await Promise.all([confirm(), confirm()]);
  assert.deepEqual(responses.map(response => response.status), [200, 200]);
  assert.equal(provider.requests, 1);
  await waitForMail(provider.mails, 1);
});

function eventFor(transaction, timestamp = 1796439600) {
  return {
    event: 'transaction.updated', environment: 'test', timestamp, data: { transaction },
    signature: {
      properties: ['transaction.id', 'transaction.status', 'transaction.amount_in_cents'],
      checksum: digest(transaction.id + transaction.status + transaction.amount_in_cents + timestamp + sandbox.WOMPI_EVENTS_SECRET),
    },
  };
}

test('la landing inicial publica la beta y mantiene cerrada la compra', async t => {
  const fixture = setup(t, false);
  const config = loadConfig(fixture.env);
  const request = await start(fixture, config);
  const home = await request('/');
  assert.equal(home.status, 200);
  assert.match(home.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.match(home.headers.get('content-security-policy'), /require-trusted-types-for 'script'/);
  assert.doesNotMatch(home.headers.get('content-security-policy'), /'unsafe-inline'/);
  const otherHost = await new Promise((resolve, reject) => {
    const outbound = http.get({
      hostname: '127.0.0.1', port: fixture.server.address().port, path: '/',
      headers: { Host: 'otro.example.test' },
    }, response => {
      response.resume();
      resolve(response.statusCode);
    });
    outbound.once('error', reject);
  });
  assert.equal(otherHost, 421);
  const markup = await home.text();
  assert.match(markup, /Notch-Setup-\d+\.\d+\.\d+-beta\.\d+-x64\.exe/);
  assert.match(markup, /Venta en preparación/);
  assert.doesNotMatch(markup, /Compra exitosa|unpkg\.com/);
  const store = await request('/api/store');
  assert.equal(store.headers.get('cross-origin-resource-policy'), 'same-origin');
  assert.equal((await store.json()).offer, null);
  assert.equal((await request('/api/orders', {})).status, 503);
  assert.equal((await request('/api/requests', {})).status, 503);
  assert.equal((await request('/commerce.env.example')).status, 404);
  assert.equal((await request('/commerce/config.cjs')).status, 404);
  assert.equal((await request('/assets/Notch-Fixture-x64.exe')).status, 404);
  assert.equal((await request('/legal.html')).status, 200);
});

test('la configuración exige un artefacto privado, una oferta vigente y un origen público para cobrar', t => {
  const { env } = setup(t);
  const fakeLiveKeys = Object.fromEntries(Object.entries(sandbox).map(([key, value]) => [key, value.replace(/\btest_|_test_/g, match => match.replace('test', 'prod'))]));
  assert.equal(loadConfig({ ...env, ...fakeLiveKeys, MICHI_CHECKOUT_MODE: 'production' }).available(), false);
  const live = { ...env, ...fakeLiveKeys, MICHI_CHECKOUT_MODE: 'production', MICHI_SITE_URL: 'https://michi.example.test' };
  assert.equal(loadConfig(live).available(), true);
  assert.equal(loadConfig({ ...live, RESEND_API_KEY: '' }).available(), false);
  assert.equal(loadConfig({ ...env, ...sandbox }, () => Date.parse('2041-01-01')).available(), false);
  assert.throws(() => loadConfig({ ...env, MICHI_PREMIUM_DIR: path.join(__dirname, '../landing/assets') }), /fuera de la carpeta landing/);

  const active = loadConfig({ ...env, ...sandbox });
  assert.equal(active.available(), true);
  assert.doesNotMatch(JSON.stringify(active.publicState()), /fixture|\.exe|integrity/i);
  fs.unlinkSync(path.join(active.premiumDir, sample.premium.file));
  assert.equal(active.publicState().offer, null);
});

test('el cobro verificado habilita la descarga privada y envía un comprobante recuperable', async t => {
  const fixture = setup(t);
  const config = loadConfig({ ...fixture.env, ...sandbox });
  const provider = makeProvider();
  const request = await start(fixture, config, provider.options);
  const offer = (await (await request('/api/store')).json()).offer;
  const input = { offer: offer.revision, requestId: randomUUID(), acceptedTerms: true, authorizedData: true, email: 'comprador@example.test' };
  assert.equal((await request('/api/orders', { ...input, authorizedData: false })).status, 400);
  assert.equal((await request('/api/orders', { ...input, offer: 'anterior' })).status, 409);
  assert.equal((await request('/api/orders', input, { origin: 'https://otro.example.test' })).status, 403);

  const open = await request('/api/orders', { ...input, amountInCents: 1 });
  assert.equal(open.status, 201);
  const cookieHeader = open.headers.get('set-cookie');
  const cookie = cookieHeader.split(';')[0];
  const { checkoutUrl, reference } = await open.json();
  const checkout = new URL(checkoutUrl);
  const params = checkout.searchParams;
  assert.equal(checkout.origin, 'https://checkout.wompi.co');
  assert.equal(params.get('amount-in-cents'), '4500000');
  assert.equal(params.get('currency'), 'COP');
  assert.equal(params.get('signature:integrity'),
    digest(reference + '4500000COP' + params.get('expiration-time') + sandbox.WOMPI_INTEGRITY_SECRET));
  assert.equal(params.get('redirect-url'), config.origin + '/pago/' + reference);
  assert.match(cookieHeader, /HttpOnly; SameSite=Lax/);
  assert.ok(cookieHeader.includes('Path=/api/orders/' + reference));
  assert.equal((await (await request('/api/orders', input)).json()).reference, reference);
  assert.equal((await request('/api/orders', { ...input, email: 'otro@example.test' })).status, 409);
  assert.equal((await request('/pago/' + reference + '?id=demo')).status, 200);

  const route = '/api/orders/' + reference;
  assert.equal((await request(route)).status, 404);
  assert.equal((await request(route + '/download', null, { cookie })).status, 403);
  const transaction = {
    id: '1292-1796439600-10985', reference, status: 'APPROVED',
    amount_in_cents: offer.amount, currency: 'COP', payment_method_type: 'CARD',
  };
  const callback = { id: transaction.id };
  assert.equal((await request(route + '/reconcile', callback, { cookie })).status, 404);
  const numQueries = provider.requests;
  const event = eventFor(transaction);
  assert.equal((await request('/api/wompi/events', { ...event, signature: { ...event.signature, checksum: '0'.repeat(64) } })).status, 401);
  assert.equal(provider.requests, numQueries);
  provider.transactions.set(transaction.id, 'unavailable');
  assert.equal((await request('/api/wompi/events', event)).status, 502);
  provider.transactions.set(transaction.id, { ...transaction, reference: 'MICHI-' + 'b'.repeat(36) });
  assert.equal((await request(route + '/reconcile', callback, { cookie })).status, 404);
  provider.transactions.set(transaction.id, { ...transaction, amount_in_cents: 1 });
  assert.equal((await request('/api/wompi/events', event)).status, 409);
  assert.equal((await request(route + '/download', null, { cookie })).status, 403);
  provider.transactions.set(transaction.id, transaction);
  assert.equal((await request('/api/wompi/events', event, { headers: { 'X-Event-Checksum': event.signature.checksum.toUpperCase() } })).status, 204);
  const acceptedQueries = provider.requests;
  assert.equal((await request('/api/wompi/events', event)).status, 204);
  assert.equal(provider.requests, acceptedQueries);

  const receipt = await (await request(route, null, { cookie })).json();
  assert.equal(receipt.status, 'APPROVED');
  assert.equal(receipt.payment.method, 'Tarjeta');
  assert.equal(receipt.download, route + '/download');
  assert.ok(!JSON.stringify(receipt).includes(input.email) && !receipt.product.artifact);
  await waitForMail(provider.mails, 1);
  const [mail] = provider.mails;
  assert.deepEqual(mail.to, [input.email]);
  assert.equal(mail.key, 'order-' + transaction.id);
  assert.match(mail.text, /Tarjeta vía Wompi/);
  const recovery = new URL(mail.text.match(/https?:\/\/[^\s]+#access=[\w-]+/)[0]);
  assert.equal(recovery.pathname, '/pago/' + reference);
  const token = new URLSearchParams(recovery.hash.slice(1)).get('access');
  assert.equal((await request(route + '/access', { token: 'incorrecto' })).status, 404);
  const access = await request(route + '/access', { token });
  assert.equal(access.status, 204);
  const recoveredCookie = access.headers.get('set-cookie').split(';')[0];

  const download = await request(receipt.download, null, { cookie: recoveredCookie, headers: { Range: 'bytes=0-8' } });
  assert.equal(download.status, 206);
  assert.match(download.headers.get('content-disposition'), /attachment/);
  assert.equal(download.headers.get('cache-control'), 'no-store');
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), fixtureBytes.subarray(0, 9));
  const operator = openStore(config.dbFile);
  assert.ok(operator.orders()[0].first_sent);
  operator.close();

  provider.transactions.set(transaction.id, { ...transaction, status: 'VOIDED' });
  assert.equal((await request('/api/wompi/events', eventFor({ ...transaction, status: 'VOIDED' }, 1796439601))).status, 204);
  assert.equal((await request(route + '/download', null, { cookie })).status, 403);
  const stale = { ...transaction };
  provider.transactions.set(transaction.id, stale);
  assert.equal((await (await request(route + '/reconcile', callback, { cookie })).json()).status, 'VOIDED');
  assert.equal(provider.mails.length, 1);
});

test('un PQR conserva su registro y solo expone su estado a quien conoce el radicado', async t => {
  const fixture = setup(t);
  const config = loadConfig({ ...fixture.env, ...sandbox });
  const provider = makeProvider();
  const request = await start(fixture, config, provider.options);
  const input = { email: 'visitante@example.test', kind: 'datos', message: 'Consulta de privacidad de prueba.',
    authorizedData: true, policyVersion: config.policyVersion };
  assert.equal((await request('/api/requests', { ...input, policyVersion: 'anterior' })).status, 400);
  const create = await request('/api/requests', input);
  assert.equal(create.status, 201);
  const entry = await create.json();
  assert.match(entry.ticket, /^PQR-[a-f0-9]{36}$/);
  assert.equal(entry.status, 'received');
  await waitForMail(provider.mails, 2);
  assert.ok(provider.mails.some(mail => mail.to[0] === input.email && mail.text.includes(entry.ticket)));
  assert.ok(provider.mails.some(mail => mail.to[0] === config.seller.email && !mail.text.includes(input.message)));

  const operator = openStore(config.dbFile);
  assert.equal(operator.readTicket(entry.ticket).message, input.message);
  assert.equal(operator.updateTicket(entry.ticket, 'resolved', 'Listo en la prueba.'), true);
  operator.close();
  const lookup = await request('/api/requests/' + entry.ticket);
  assert.equal(lookup.status, 200);
  const status = await lookup.json();
  assert.deepEqual(Object.keys(status).sort(), ['created', 'status', 'ticket', 'updated']);
  assert.equal(status.status, 'resolved');
  assert.equal((await request('/api/requests/PQR-' + '0'.repeat(36))).status, 404);
});
