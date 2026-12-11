'use strict';

// Mejora 2 de Michi Premium (segunda parte): responder un correo desde su aviso.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const core = require('../main/mail-reply-core');
const sync = require('../main/calendar-sync-core');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const NOW = Date.parse('2027-03-10T15:00:00Z');

test('solo los avisos de apps de correo ofrecen responder', () => {
  assert.equal(core.mailProviderFor({ appId: 'Microsoft.OutlookForWindows_8wekyb3d8bbwe!Microsoft.OutlookforWindows', appName: 'Outlook' }), 'microsoft');
  assert.equal(core.mailProviderFor({ appId: 'microsoft.windowscommunicationsapps_8wekyb3d8bbwe!microsoft.windowslive.mail', appName: 'Correo' }), 'microsoft');
  assert.equal(core.mailProviderFor({ appId: 'Chrome', appName: 'Google Chrome', text: 'mail.google.com\nAsunto' }), 'google');
  assert.equal(core.mailProviderFor({ appId: 'Chrome', appName: 'Gmail' }), 'google');
  assert.equal(core.mailProviderFor({ appId: '5319275A.WhatsAppDesktop_cv1g1gvanyjgm!App', appName: 'WhatsApp' }), '');
  assert.equal(core.mailProviderFor({ appId: 'Microsoft.Teams', appName: 'Microsoft Teams' }), '');
});

test('la búsqueda no deja colar comillas ni saltos de línea', () => {
  const graph = new URL(core.graphSearchUrl('Ana "x" \\ Pérez\r\nBcc: otro'));
  assert.equal(graph.searchParams.get('$search'), '"from:Ana x Pérez Bcc: otro"');
  const gmail = new URL(core.gmailSearchUrl('Ana "Pérez"'));
  assert.equal(gmail.searchParams.get('q'), 'in:inbox newer_than:1d from:"Ana Pérez"');
  const message = new URL(core.gmailMessageUrl('abc/../x'));
  assert.match(message.pathname, /messages\/abc%2F\.\.%2Fx$/);
  assert.deepEqual(message.searchParams.getAll('metadataHeaders'), ['From', 'Subject', 'Message-ID', 'References', 'Reply-To']);
});

test('elige el correo del aviso y no otro del mismo remitente', () => {
  const notice = { title: 'Ana Pérez', text: 'Factura de marzo\nTe mando la factura del arriendo' };
  const candidates = [
    { id: 'viejo', fromName: 'Ana Pérez', fromAddress: 'ana@example.test', subject: 'Factura de marzo', preview: '', receivedMs: NOW - 5 * 3600_000 },
    { id: 'otro', fromName: 'Ana Pérez', fromAddress: 'ana@example.test', subject: 'Almuerzo el viernes', preview: '¿Vamos?', receivedMs: NOW - 60_000 },
    { id: 'bueno', fromName: 'Ana Pérez', fromAddress: 'ana@example.test', subject: 'Factura de marzo', preview: 'Te mando la factura', receivedMs: NOW - 120_000 },
    { id: 'suplantado', fromName: 'Pedro', fromAddress: 'pedro@example.test', subject: 'Factura de marzo', preview: 'Te mando la factura', receivedMs: NOW - 30_000 },
  ];
  assert.equal(core.pickMessage(candidates, notice, NOW).id, 'bueno');
  assert.equal(core.pickMessage(candidates.filter(c => c.id !== 'bueno'), notice, NOW), null, 'sin coincidencia clara no responde');
  assert.equal(core.pickMessage([{ ...candidates[2], fromAddress: '' }], notice, NOW), null);
});

test('lee los correos de Graph y Gmail', () => {
  const graph = core.fromGraphMessage({ id: 'm1', conversationId: 'c1', subject: 'Hola', bodyPreview: 'Qué tal', receivedDateTime: '2027-03-10T14:58:00Z', from: { emailAddress: { name: 'Ana', address: 'ana@example.test' } } });
  assert.deepEqual([graph.fromAddress, graph.threadId, graph.receivedMs], ['ana@example.test', 'c1', Date.parse('2027-03-10T14:58:00Z')]);
  const gmail = core.fromGmailMessage({
    id: 'g1', threadId: 't1', snippet: 'Qué tal', internalDate: String(NOW),
    payload: { headers: [
      { name: 'From', value: '"Ana Pérez" <ana@example.test>' },
      { name: 'Subject', value: 'Hola' },
      { name: 'Message-ID', value: '<abc@mail.example.test>' },
      { name: 'Reply-To', value: 'respuestas@example.test' },
    ] },
  });
  assert.equal(gmail.fromName, 'Ana Pérez');
  assert.equal(gmail.fromAddress, 'respuestas@example.test', 'respeta Reply-To');
  assert.equal(gmail.messageId, '<abc@mail.example.test>');
  assert.deepEqual(core.parseAddress('ana@example.test'), { name: '', address: 'ana@example.test' });
});

test('la respuesta de Gmail no admite cabeceras coladas', () => {
  const raw = core.buildGmailReply({
    fromAddress: 'ana@example.test', subject: 'Factura\r\nBcc: espia@example.test', messageId: '<abc@x>', references: '<prev@x>', threadId: 't1',
  }, 'Gracias, ya la pagué.\nSaludos');
  assert.equal(raw.threadId, 't1');
  const decoded = Buffer.from(raw.raw, 'base64url').toString('utf8');
  const [head, body] = decoded.split('\r\n\r\n');
  assert.doesNotMatch(head, /^Bcc:/m);
  assert.match(head, /^To: ana@example\.test$/m);
  assert.match(head, /^Subject: Re: Factura Bcc: espia@example\.test$/m);
  assert.match(head, /^In-Reply-To: <abc@x>$/m);
  assert.match(head, /^References: <prev@x> <abc@x>$/m);
  assert.equal(Buffer.from(body.replace(/\r\n/g, ''), 'base64').toString('utf8'), 'Gracias, ya la pagué.\r\nSaludos');
  assert.throws(() => core.buildGmailReply({ fromAddress: 'a@b.c, otro@x.y' }, 'hola'));
  assert.equal(core.encodeHeader('Re: Año nuevo'), `=?UTF-8?B?${Buffer.from('Re: Año nuevo').toString('base64')}?=`);
  assert.equal(core.replySubject('RE: Hola'), 'RE: Hola');
  assert.match(core.validateReplyText('   ').error, /Escribe/);
  assert.match(core.validateReplyText('a'.repeat(5001)).error, /5000/);
});

test('el permiso de correo solo se pide al activarlo', () => {
  const pkce = sync.createPkce();
  const plainUrl = new URL(sync.buildAuthUrl('microsoft', { clientId: 'x', redirectUri: 'http://127.0.0.1:1/callback', ...pkce }));
  assert.doesNotMatch(plainUrl.searchParams.get('scope'), /Mail\./);
  const mailUrl = new URL(sync.buildAuthUrl('microsoft', { clientId: 'x', redirectUri: 'http://127.0.0.1:1/callback', mail: true, ...pkce }));
  assert.match(mailUrl.searchParams.get('scope'), /Mail\.Read Mail\.Send/);
  const google = new URL(sync.buildAuthUrl('google', { clientId: 'x', redirectUri: 'http://127.0.0.1:1/callback', mail: true, ...pkce }));
  assert.match(google.searchParams.get('scope'), /gmail\.readonly .*gmail\.send/);
  assert.match(sync.tokenRequestBody('microsoft', { clientId: 'x', refreshToken: 'r', mail: true }).get('scope'), /Mail\.Send/);
});

function loadMailReply({ premium = true, accounts = [], responses = {} } = {}) {
  const calls = [];
  const noticesList = [
    { id: 7, kind: 'windows-notification', appId: 'Microsoft.OutlookForWindows!App', appName: 'Outlook', title: 'Ana Pérez', text: 'Factura de marzo\nTe mando la factura' },
    { id: 8, kind: 'windows-notification', appId: 'Chrome', appName: 'Gmail', title: 'Luis', text: 'Reunión del lunes' },
  ];
  const mocks = {
    './edition': { isPremiumEdition: () => premium },
    './notices': { getNotices: () => noticesList },
    './calendar-accounts': {
      mailAccounts: () => accounts,
      mailRequest: async (accountId, url, options = {}) => {
        calls.push({ accountId, url, method: options.method || 'GET', body: options.body });
        for (const [pattern, reply] of Object.entries(responses)) if (url.includes(pattern)) return typeof reply === 'function' ? reply(options) : reply;
        return null;
      },
    },
  };
  const target = require.resolve('../main/mail-reply');
  const originalLoad = Module._load;
  Module._load = function load(request, parent, isMain) {
    if (parent?.filename === target && mocks[request]) return mocks[request];
    return originalLoad.call(this, request, parent, isMain);
  };
  delete require.cache[target];
  const mailReply = require(target);
  return { mailReply, calls, restore: () => { Module._load = originalLoad; delete require.cache[target]; } };
}

test('Outlook: busca el correo, enseña el destino y responde una sola vez', async (t) => {
  const received = new Date(Date.now() - 60_000).toISOString();
  const ctx = loadMailReply({
    accounts: [{ id: 'cuenta-ms', provider: 'microsoft', email: 'yo@example.test' }],
    responses: {
      '/mailFolders/inbox/messages': { value: [{ id: 'M1', subject: 'Factura de marzo', bodyPreview: 'Te mando la factura', receivedDateTime: received, from: { emailAddress: { name: 'Ana Pérez', address: 'ana@example.test' } } }] },
      '/reply': null,
    },
  });
  t.after(ctx.restore);
  assert.equal(ctx.mailReply.canReplyTo({ appId: 'Outlook', appName: 'Outlook' }), true);
  assert.equal(ctx.mailReply.canReplyTo({ appId: 'Chrome', appName: 'Gmail' }), false, 'Gmail sin cuenta de Google con permiso');
  const target = await ctx.mailReply.prepare(7);
  assert.equal(target.ok, true, target.error);
  assert.equal(target.to, 'Ana Pérez <ana@example.test>');
  assert.equal(target.subject, 'Re: Factura de marzo');
  assert.equal(ctx.calls.filter(call => call.method === 'POST').length, 0, 'preparar no envía nada');

  assert.match((await ctx.mailReply.send(target.token, '  ')).error, /Escribe/);
  const sent = await ctx.mailReply.send(target.token, 'Gracias, Ana.');
  assert.equal(sent.ok, true);
  const post = ctx.calls.find(call => call.method === 'POST');
  assert.match(post.url, /\/me\/messages\/M1\/reply$/);
  assert.deepEqual(post.body, { comment: 'Gracias, Ana.' });
  assert.match((await ctx.mailReply.send(target.token, 'Otra vez')).error, /Responder otra vez/, 'el destino se usa una vez');
  assert.match((await ctx.mailReply.send('inventado', 'Hola')).error, /Responder otra vez/);
});

test('Gmail: responde en el mismo hilo; sin coincidencia o sin Premium no hace nada', async (t) => {
  const ctx = loadMailReply({
    accounts: [{ id: 'cuenta-g', provider: 'google', email: 'yo@gmail.test' }],
    responses: {
      'messages?q=': { messages: [{ id: 'G1' }] },
      '/messages/G1?': { id: 'G1', threadId: 'T1', snippet: 'Nos vemos el lunes', internalDate: String(Date.now() - 60_000), payload: { headers: [{ name: 'From', value: 'Luis <luis@example.test>' }, { name: 'Subject', value: 'Reunión del lunes' }, { name: 'Message-ID', value: '<m1@x>' }] } },
      '/messages/send': {},
    },
  });
  t.after(ctx.restore);
  const target = await ctx.mailReply.prepare(8);
  assert.equal(target.ok, true, target.error);
  assert.equal(target.to, 'Luis <luis@example.test>');
  assert.equal((await ctx.mailReply.send(target.token, 'Listo')).ok, true);
  const post = ctx.calls.find(call => call.method === 'POST');
  assert.match(post.url, /\/gmail\/v1\/users\/me\/messages\/send$/);
  assert.equal(post.body.threadId, 'T1');
  assert.match(Buffer.from(post.body.raw, 'base64url').toString(), /^To: luis@example\.test\r\n/);
  assert.match((await ctx.mailReply.prepare(7)).error, /Permite responder/, 'Outlook sin cuenta de Microsoft');
  assert.match((await ctx.mailReply.prepare(99)).error, /ya no está/);
  ctx.restore();

  const empty = loadMailReply({ accounts: [{ id: 'cuenta-g', provider: 'google', email: 'yo@gmail.test' }], responses: { 'messages?q=': { messages: [] } } });
  t.after(empty.restore);
  assert.match((await empty.mailReply.prepare(8)).error, /No encontré/);
  empty.restore();

  const free = loadMailReply({ premium: false, accounts: [{ id: 'cuenta-g', provider: 'google', email: 'yo@gmail.test' }] });
  t.after(free.restore);
  assert.equal(free.mailReply.canReplyTo({ appName: 'Gmail' }), false);
  assert.match((await free.mailReply.prepare(8)).error, /Premium/);
});

test('cableado: solo la isla responde y la Casa da el permiso', () => {
  const ipc = read('main/ipc.js');
  assert.match(ipc, /onRendererRequest\('notices:reply-prepare', [^\n]+\)\);\n/);
  assert.doesNotMatch(ipc, /onRenderer(?:Request|Message)\('notices:reply-(?:prepare|send|cancel)',[^\n]+casa: true/);
  assert.match(ipc, /calendarAccounts\.connect\(cleanId\(provider\), \{ mail: options\?\.mail === true \}\)/);
  assert.match(read('main/windows-notifications.js'), /canReply: canReplyTo\(\{ appId, appName, title: sender, text: body \}\)/);
  assert.match(read('main/notices.js'), /canReply === true \? \{ canReply: true \}/);
  const preload = read('preload.js');
  assert.match(preload, /replyPrepare: \(id\) =>/);
  assert.match(preload, /replySend: \(token, text\) =>/);
  const notices = read('renderer/modules/notices.js');
  assert.match(notices, /canReply: notice\.canReply === true/);
  assert.match(notices, /`Para: \$\{reply\.to\} · \$\{reply\.subject\}`/);
  assert.doesNotMatch(notices, /\.innerHTML\s*=/);
  assert.match(read('renderer/casa-clawd.html'), /id="mail-reply-card"/);
  assert.match(read('renderer/casa-premium.js'), /notch\.calendarAccounts\.connect\(account\.provider, \{ mail: true \}\)/);
  assert.match(read('docs/calendarios.md'), /## Responder correos/);
});
