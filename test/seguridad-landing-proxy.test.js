'use strict';

// Detrás de Render, todas las conexiones llegan desde el proxy. Los límites por
// minuto (canje de códigos, activar licencias, pedidos) tienen que contar a
// cada visitante, sin dejar que alguien se invente su IP.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { loadConfig } = require('../landing/commerce/config.cjs');
const { createLanding } = require('../landing/server.cjs');

async function landing(t, extraEnv) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'michi-proxy-'));
  const config = loadConfig({ MICHI_DATA_DIR: dir, ...extraEnv });
  const server = createLanding(config, { log: () => {} });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => { await new Promise(resolve => server.close(resolve)); fs.rmSync(dir, { recursive: true, force: true }); });
  return { server, config };
}

const request = (forwarded) => ({ socket: { remoteAddress: '10.0.0.7' }, headers: forwarded === undefined ? {} : { 'x-forwarded-for': forwarded } });

test('sin MICHI_TRUST_PROXY se usa la IP de la conexión y se ignora X-Forwarded-For', async (t) => {
  const { server, config } = await landing(t, {});
  assert.equal(config.proxyHops, 0);
  assert.equal(server.clientAddress(request('1.2.3.4')), '10.0.0.7');
});

test('con un proxy de confianza se toma la IP que añadió el proxy, no la que escribió el visitante', async (t) => {
  const { server, config } = await landing(t, { MICHI_TRUST_PROXY: '1' });
  assert.equal(config.proxyHops, 1);
  assert.equal(server.clientAddress(request('203.0.113.9')), '203.0.113.9');
  // Alguien manda su propio X-Forwarded-For: Render añade la IP real al final.
  assert.equal(server.clientAddress(request('6.6.6.6, 203.0.113.9')), '203.0.113.9');
  assert.equal(server.clientAddress(request('2001:db8::1')), '2001:db8::1');
  // Sin cabecera o con basura: la conexión.
  assert.equal(server.clientAddress(request()), '10.0.0.7');
  assert.equal(server.clientAddress(request('<script>')), '10.0.0.7');
});

test('MICHI_TRUST_PROXY no acepta valores raros', async (t) => {
  const { config } = await landing(t, { MICHI_TRUST_PROXY: '-3' });
  assert.equal(config.proxyHops, 0);
  assert.equal(loadConfig({ MICHI_DATA_DIR: os.tmpdir(), MICHI_TRUST_PROXY: '99' }).proxyHops, 5);
});
