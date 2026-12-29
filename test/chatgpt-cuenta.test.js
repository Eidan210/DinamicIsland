'use strict';

// «Continuar con ChatGPT»: OpenAI es de mentira (fetch simulado); la vuelta del navegador es real (127.0.0.1).
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const Module = require('node:module');
const core = require('../main/chatgpt-cuenta-core');

const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const JWK = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256' };
const enc = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
function idToken(claims) {
  const body = `${enc({ alg: 'RS256', kid: 'k1' })}.${enc({ iss: core.ISSUER, sub: 'user-1', email: 'ana@example.com', exp: Math.floor(Date.now() / 1000) + 3600, ...claims })}`;
  return `${body}.${crypto.sign('RSA-SHA256', Buffer.from(body), privateKey).toString('base64url')}`;
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chatgpt-'));
const file = path.join(dir, 'chatgpt-cuenta.json');
let opened = []; // direcciones que Michi abre en el navegador
let onOpen = () => {};
let encrypts = true;
const electron = {
  app: { isPackaged: false, getPath: () => dir },
  shell: { openExternal: async (url) => { opened.push(url); onOpen(new URL(url)); } },
  safeStorage: { isEncryptionAvailable: () => encrypts, encryptString: (text) => Buffer.from(text).reverse(), decryptString: (buffer) => Buffer.from(buffer).reverse().toString() },
};
const load = Module._load;
Module._load = function (request, ...rest) { return request === 'electron' ? electron : load.call(this, request, ...rest); };

let server; // lo que contesta OpenAI: { token(form), respond(body), calls }
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = async (url, options = {}) => {
  const target = String(url);
  server.calls.push(target);
  if (target === core.DISCOVERY_URL) return json(200, { issuer: core.ISSUER, jwks_uri: `${core.ISSUER}/.well-known/jwks.json`, revocation_endpoint: `${core.ISSUER}/revoke` });
  if (target.endsWith('/jwks.json')) return json(200, { keys: [JWK] });
  if (target === core.TOKEN_URL) return server.token(options.body);
  if (target.endsWith('/revoke')) { server.revoked = options.body.get('token'); return new Response('', { status: 200 }); }
  if (target.endsWith('/models')) return json(200, { models: [{ slug: 'gpt-hidden', visibility: 'hide' }, { slug: 'gpt-x', display_name: 'GPT X', visibility: 'list' }] });
  if (target.endsWith('/responses')) { server.sent = { body: JSON.parse(options.body), auth: options.headers.Authorization }; return server.respond(options); }
  throw new Error(`fetch inesperado: ${target}`);
};
const sse = (...events) => new Response(events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(''), { status: 200 });

function fresh() {
  delete require.cache[require.resolve('../main/chatgpt-cuenta')];
  return require('../main/chatgpt-cuenta');
}
/** La persona acepta en la página de OpenAI. */
function accept({ scope = core.authorizeUrl({ hostId: 'x', redirectUri: 'x', attempt: {} }) && new URL(core.authorizeUrl({ hostId: 'x', redirectUri: 'x', attempt: {} })).searchParams.get('scope') } = {}) {
  onOpen = (url) => {
    const q = url.searchParams;
    server.token = (form) => {
      server.form = form;
      if (form.get('grant_type') === 'authorization_code') {
        assert.equal(crypto.createHash('sha256').update(form.get('code_verifier')).digest('base64url'), q.get('code_challenge'));
        assert.equal(form.get('redirect_uri'), q.get('redirect_uri'));
      }
      return json(200, { access_token: 'acceso-1', refresh_token: 'renovar-1', id_token: idToken({ aud: 'cliente-michi', nonce: q.get('nonce') }), expires_in: 3600, scope });
    };
    http.get(`${q.get('redirect_uri')}?code=c1&state=${q.get('state')}&client_id=cliente-michi`, (res) => res.resume());
  };
}

beforeEach(() => {
  opened = []; encrypts = true; onOpen = () => {};
  electron.app.isPackaged = false;
  delete process.env.MICHI_CHATGPT_PRUEBA;
  server = { calls: [], token: () => json(400, { error: 'invalid_grant' }), respond: () => sse({ type: 'response.output_text.delta', delta: 'Hola' }, { type: 'response.completed' }) };
  fs.rmSync(file, { force: true });
});

test('en la app compilada no se ofrece; solo al probar', async () => {
  electron.app.isPackaged = true;
  const account = fresh();
  assert.deepEqual([account.offered(), account.getStatus().offered], [false, false]);
  assert.deepEqual(await account.connect(), { ok: false, error: 'not-offered' });
  assert.deepEqual(opened, []);
  process.env.MICHI_CHATGPT_PRUEBA = '1';
  assert.equal(account.offered(), true);
  delete process.env.MICHI_CHATGPT_PRUEBA;
  electron.app.isPackaged = false;
  assert.equal(account.offered(), true);
  assert.notEqual(require('../package.json').michiChatGptSignIn, true, 'el instalador no lo trae encendido');
});

test('conectar: página de OpenAI, vuelta local, cuenta comprobada y claves cifradas', async () => {
  accept();
  const account = fresh();
  assert.deepEqual(await account.connect(), { ok: true });
  const url = new URL(opened[0]);
  assert.equal(url.origin + url.pathname, 'https://auth.openai.com/api/accounts/authorize');
  assert.equal(url.searchParams.get('client_id'), 'dynamic_agent_client');
  assert.equal(url.searchParams.get('agent_name_hint'), 'Michi');
  assert.match(url.searchParams.get('redirect_uri'), /^http:\/\/127\.0\.0\.1:\d+\/auth\/callback$/);
  assert.match(url.searchParams.get('ext_agent_host_id'), /^urn:uuid:/);
  const status = account.getStatus();
  assert.deepEqual([status.on, status.email, status.intro], [true, 'ana@example.com', true]);
  assert.doesNotMatch(JSON.stringify(status), /acceso-1|renovar-1/);
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /acceso-1|renovar-1|ana@/);
  account.introSeen();
  const again = fresh(); // al reiniciar sigue conectado y la hoja no vuelve
  assert.deepEqual([again.getStatus().on, again.getStatus().intro], [true, false]);
});

test('si Windows no puede cifrar, no se guarda nada en el disco', async () => {
  accept();
  encrypts = false;
  const account = fresh();
  await account.connect();
  assert.deepEqual([account.getStatus().on, account.getStatus().kept, fs.existsSync(file)], [true, false, false]);
});

test('cancelar, decir que no, plan sin permiso y un carné ajeno no conectan', async () => {
  let account = fresh();
  onOpen = () => setImmediate(() => account.cancel());
  assert.deepEqual(await account.connect(), { ok: false, error: 'cancelled' });
  onOpen = (url) => http.get(`${url.searchParams.get('redirect_uri')}?error=access_denied&state=${url.searchParams.get('state')}`, (res) => res.resume());
  assert.deepEqual(await account.connect(), { ok: false, error: 'denied' });
  accept({ scope: 'openid email' });
  assert.deepEqual(await account.connect(), { ok: false, error: 'plan' });
  onOpen = (url) => {
    server.token = () => json(200, { access_token: 'a', refresh_token: 'r', id_token: idToken({ aud: 'cliente-michi', nonce: 'de-otro-intento' }), scope: core.authorizeUrl && 'chatgpt.tokens.use.direct' });
    http.get(`${url.searchParams.get('redirect_uri')}?code=c1&state=${url.searchParams.get('state')}&client_id=cliente-michi`, (res) => res.resume());
  };
  assert.deepEqual(await account.connect(), { ok: false, error: 'failed' });
  assert.equal(account.getStatus().on, false);
});

test('una vuelta con otro «state» se ignora', async () => {
  const account = fresh();
  onOpen = (url) => http.get(`${url.searchParams.get('redirect_uri')}?code=malo&state=otro&client_id=x`, (res) => { assert.equal(res.statusCode, 404); res.resume(); account.cancel(); });
  assert.deepEqual(await account.connect(), { ok: false, error: 'cancelled' });
  assert.ok(!server.calls.includes(core.TOKEN_URL));
});

test('preguntar: usa el plan, sin guardar la conversación, y entrega el texto a trozos', async () => {
  accept();
  const account = fresh();
  await account.connect();
  server.respond = () => sse({ type: 'response.output_text.delta', delta: 'Ho' }, { type: 'response.output_text.delta', delta: 'la' }, { type: 'response.completed' });
  let text = '';
  let model = '';
  await account.ask({ instructions: 'Sé breve', prompt: 'hola', onDelta: (part) => { text += part; }, onModel: (name) => { model = name; } });
  assert.deepEqual([text, model], ['Hola', 'GPT X']);
  assert.equal(server.sent.auth, 'Bearer acceso-1');
  assert.deepEqual(server.sent.body, { model: 'gpt-x', instructions: 'Sé breve', input: [{ role: 'user', content: 'hola' }], store: false, stream: true });
});

test('la clave vencida se renueva una sola vez aunque haya dos preguntas a la vez', async () => {
  accept();
  const account = fresh();
  await account.connect();
  let renewals = 0;
  server.token = (form) => {
    assert.deepEqual([form.get('grant_type'), form.get('client_id'), form.get('refresh_token')], ['refresh_token', 'cliente-michi', 'renovar-1']);
    renewals++;
    return json(200, { access_token: 'acceso-2', refresh_token: 'renovar-2', expires_in: 3600 });
  };
  const now = Date.now;
  Date.now = () => now() + 3600 * 1000;
  try { await Promise.all([account.ask({ prompt: 'a' }), account.ask({ prompt: 'b' })]); } finally { Date.now = now; }
  assert.deepEqual([renewals, server.sent.auth, account.getStatus().on], [1, 'Bearer acceso-2', true]);
});

test('límite, cuenta sin plan y sesión cerrada se dicen en español y quedan en la fila', async () => {
  accept();
  const account = fresh();
  await account.connect();
  const cases = [[429, 'subscription_sharing_usage_limit_exceeded', 'limit', /límite/], [403, 'subscription_sharing_user_not_eligible', 'plan', /Plus o Pro/], [401, 'token_expired', 'session', /Entra otra vez/]];
  for (const [status, code, kind, words] of cases) {
    server.respond = () => json(status, { error: { code } });
    await assert.rejects(account.ask({ prompt: 'a' }), (error) => error.problem === kind && words.test(error.message));
    assert.equal(account.getStatus().problem, kind);
  }
  server.respond = () => sse({ type: 'response.output_text.delta', delta: 'x' }); // se cortó antes de terminar
  await assert.rejects(account.ask({ prompt: 'a' }), (error) => error.problem === 'net');
  server.respond = () => sse({ type: 'response.output_text.delta', delta: 'x' }, { type: 'response.completed' });
  await account.ask({ prompt: 'a' });
  assert.equal(account.getStatus().problem, '', 'al volver a responder, el aviso se va');
});

test('desconectar avisa a OpenAI y borra las claves', async () => {
  accept();
  const account = fresh();
  await account.connect();
  assert.deepEqual(await account.disconnect(), { ok: true, told: true });
  assert.deepEqual([server.revoked, account.getStatus().on], ['renovar-1', false]);
  const saved = electron.safeStorage.decryptString(Buffer.from(JSON.parse(fs.readFileSync(file, 'utf8')).enc, 'base64'));
  assert.doesNotMatch(saved, /acceso-1|renovar-1|ana@/);
  await assert.rejects(account.ask({ prompt: 'a' }), (error) => error.problem === 'session');
});
