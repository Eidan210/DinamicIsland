'use strict';

// Mejoras 3 y 4 de Michi Premium: Agenda en los dos sentidos con Outlook y
// Google, y estadísticas semanales de Focus.

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const core = require('../main/calendar-sync-core');
const insights = require('../main/focus-insights');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));

test('OAuth: PKCE S256, dirección de inicio y cuerpo del token para cada proveedor', () => {
  const pkce = core.createPkce();
  const expected = crypto.createHash('sha256').update(pkce.verifier).digest('base64url');
  assert.equal(pkce.challenge, expected);
  assert.ok(pkce.verifier.length >= 43 && pkce.state.length >= 16);

  const redirectUri = 'http://127.0.0.1:5123/callback';
  const ms = new URL(core.buildAuthUrl('microsoft', { clientId: 'ms-id', redirectUri, ...pkce }));
  assert.equal(ms.origin + ms.pathname, core.PROVIDERS.microsoft.authUrl);
  assert.equal(ms.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(ms.searchParams.get('redirect_uri'), redirectUri);
  assert.match(ms.searchParams.get('scope'), /offline_access/);
  assert.match(ms.searchParams.get('scope'), /Calendars\.ReadWrite/);

  const google = new URL(core.buildAuthUrl('google', { clientId: 'g-id', redirectUri, ...pkce }));
  assert.equal(google.searchParams.get('access_type'), 'offline');
  assert.match(google.searchParams.get('scope'), /calendar\.events/);
  assert.throws(() => core.buildAuthUrl('yahoo', { clientId: 'x', redirectUri, ...pkce }));

  const exchange = core.tokenRequestBody('google', { clientId: 'g-id', clientSecret: 's', code: 'c', verifier: pkce.verifier, redirectUri });
  assert.equal(exchange.get('grant_type'), 'authorization_code');
  assert.equal(exchange.get('code_verifier'), pkce.verifier);
  assert.equal(exchange.get('client_secret'), 's');
  const refresh = core.tokenRequestBody('microsoft', { clientId: 'ms-id', clientSecret: 'no', refreshToken: 'r' });
  assert.equal(refresh.get('grant_type'), 'refresh_token');
  assert.equal(refresh.get('client_secret'), null, 'Outlook nunca recibe secreto');
  assert.match(refresh.get('scope'), /Calendars\.ReadWrite/);

  const tokens = core.tokensFrom({ access_token: 'a2', expires_in: 3600 }, { refreshToken: 'r1' }, 1000);
  assert.deepEqual(tokens, { accessToken: 'a2', refreshToken: 'r1', expiresAt: 1000 + 3540 * 1000 });
  assert.throws(() => core.tokensFrom({}));
});

test('Outlook: eventos con hora, de todo el día, cancelados y bajas del delta', () => {
  const timed = core.fromGraph({
    id: 'AAA', subject: 'Reunión', location: { displayName: 'Sala 2' },
    start: { dateTime: '2027-03-10T15:00:00.0000000' }, end: { dateTime: '2027-03-10T16:30:00.0000000' },
    '@odata.etag': 'W/"1"', lastModifiedDateTime: '2027-03-01T00:00:00Z',
  }, 'cuenta');
  const start = new Date('2027-03-10T15:00:00Z');
  assert.equal(timed.date, core.localDate(start));
  assert.equal(timed.time, core.localTime(start));
  assert.equal(timed.endTime, core.localTime(new Date('2027-03-10T16:30:00Z')));
  assert.equal(timed.source, 'outlook');
  assert.equal(timed.id, 'microsoft:cuenta:AAA');
  assert.equal(timed.etag, 'W/"1"');
  assert.equal(timed.editable, true);

  const allDay = core.fromGraph({ id: 'B', subject: 'Viaje', isAllDay: true, start: { dateTime: '2027-03-10T00:00:00.0000000' }, end: { dateTime: '2027-03-13T00:00:00.0000000' } }, 'cuenta');
  assert.equal(allDay.allDay, true);
  assert.equal(allDay.date, '2027-03-10');
  assert.equal(core.localDate(new Date(allDay.endMs)), '2027-03-12', 'el fin de Graph es exclusivo');
  assert.equal(core.fromGraph({ id: 'C', isCancelled: true, start: {}, end: {} }, 'cuenta'), null);

  const events = new Map();
  core.applyGraphDelta(events, [{ id: 'AAA', subject: 'Uno', start: { dateTime: '2027-03-10T15:00:00' }, end: { dateTime: '2027-03-10T16:00:00' } }], 'cuenta');
  assert.equal(events.size, 1);
  core.applyGraphDelta(events, [{ id: 'AAA', '@removed': { reason: 'deleted' } }, null, { nope: true }], 'cuenta');
  assert.equal(events.size, 0);
  assert.match(core.graphDeltaUrl(new Date(2027, 2, 10)), /\/me\/calendarView\/delta\?startDateTime=.+&endDateTime=/);
});

test('Google: eventos con hora y de todo el día; los cancelados no aparecen', () => {
  const timed = core.fromGoogle({ id: 'g1', summary: 'Clase', etag: '"e1"', updated: '2027-03-01T00:00:00Z', start: { dateTime: '2027-03-10T09:00:00-05:00' }, end: { dateTime: '2027-03-10T10:00:00-05:00' } }, 'gcuenta');
  assert.equal(timed.time, core.localTime(new Date('2027-03-10T14:00:00Z')));
  assert.equal(timed.source, 'google');
  assert.equal(timed.changedAt, Date.parse('2027-03-01T00:00:00Z'));
  const allDay = core.fromGoogle({ id: 'g2', summary: 'Festivo', start: { date: '2027-03-15' }, end: { date: '2027-03-16' } }, 'gcuenta');
  assert.equal(allDay.date, '2027-03-15');
  assert.equal(core.localDate(new Date(allDay.endMs)), '2027-03-15');
  assert.equal(core.fromGoogle({ id: 'g3', status: 'cancelled' }, 'gcuenta'), null);
  const url = new URL(core.googleListUrl(new Date(2027, 2, 10), 'tok'));
  assert.equal(url.searchParams.get('singleEvents'), 'true');
  assert.equal(url.searchParams.get('pageToken'), 'tok');
});

test('lo que se escribe en la Agenda vuelve igual desde Outlook y desde Google', () => {
  const { draft } = core.validateDraft({ title: '  Dentista ', date: '2027-03-10', time: '09:30', endTime: '10:15' });
  assert.deepEqual(draft, { title: 'Dentista', date: '2027-03-10', time: '09:30', endTime: '10:15', allDay: false });

  const graph = core.toGraph(draft);
  assert.equal(graph.start.timeZone, 'UTC');
  const fromGraph = core.fromGraph({ id: 'x', subject: graph.subject, start: graph.start, end: graph.end }, 'a');
  assert.deepEqual([fromGraph.date, fromGraph.time, fromGraph.endTime], ['2027-03-10', '09:30', '10:15']);

  const google = core.toGoogle(draft);
  const fromGoogle = core.fromGoogle({ id: 'y', summary: google.summary, start: google.start, end: google.end }, 'a');
  assert.deepEqual([fromGoogle.date, fromGoogle.time, fromGoogle.endTime], ['2027-03-10', '09:30', '10:15']);

  const allDay = core.validateDraft({ title: 'Viaje', date: '2027-03-10', allDay: true }).draft;
  assert.deepEqual(core.toGoogle(allDay).end, { date: '2027-03-11' });
  assert.equal(core.toGraph(allDay).end.dateTime, '2027-03-11T00:00:00');
  assert.equal(core.fromGraph({ id: 'z', isAllDay: true, ...core.toGraph(allDay) }, 'a').date, '2027-03-10');
});

test('la Agenda revisa el evento antes de mandarlo', () => {
  assert.match(core.validateDraft({ title: '', date: '2027-03-10', time: '09:00' }).error, /nombre/);
  assert.match(core.validateDraft({ title: 'X', date: '2027-02-30', time: '09:00' }).error, /fecha/);
  assert.match(core.validateDraft({ title: 'X', date: '2027-03-10' }).error, /inicio/);
  assert.match(core.validateDraft({ title: 'X', date: '2027-03-10', time: '10:00', endTime: '09:00' }).error, /fin/);
  assert.equal(core.validateDraft({ title: 'X', date: '2027-03-10', time: '09:00' }).draft.endTime, '10:00');
  assert.equal(core.validateDraft({ title: 'X', date: '2027-03-10', time: '23:30' }).draft.endTime, '23:59', 'no salta al día siguiente');
  assert.equal(core.validateDraft({ title: 'a'.repeat(400), date: '2027-03-10', time: '09:00' }).draft.title.length <= 255, true);
  assert.equal(core.resolveConflict({ remoteChangedAt: 100, localEditedAt: 200 }), 'local');
  assert.equal(core.resolveConflict({ remoteChangedAt: 300, localEditedAt: 200 }), 'remote');
});

test('Focus: minutos por hora, semana en barras, racha, mejor hora y comparación', () => {
  const hourly = insights.addHourly({}, 30, new Date(2027, 2, 10, 10, 15));
  assert.deepEqual(plain(hourly), { '2027-03-10': { 9: 15, 10: 15 } });
  const old = { '2026-01-01': { 8: 50 } };
  assert.equal(insights.addHourly(old, 10, new Date(2027, 2, 10, 10, 0))['2026-01-01'], undefined, 'se borra lo de más de 60 días');

  // Miércoles 10 de marzo de 2027.
  const now = new Date(2027, 2, 10, 18, 0);
  const history = {
    '2027-03-08': 130, '2027-03-09': 40, '2027-03-10': 20, // lunes a miércoles de esta semana
    '2027-03-07': 30, // domingo anterior: la racha sigue
    '2027-03-01': 50, '2027-03-02': 50, '2027-03-03': 50, '2027-03-05': 500, // semana anterior
  };
  const hours = { '2027-03-08': { 9: 60, 15: 70 }, '2027-03-09': { 9: 40 }, '2027-01-01': { 15: 900 } };
  const data = insights.computeInsights({ history, hourly: hours, dailyTargetMinutes: 120 }, now);
  assert.deepEqual(data.week.map(day => day.label), ['L', 'M', 'X', 'J', 'V', 'S', 'D']);
  assert.deepEqual(data.week.map(day => day.minutes), [130, 40, 20, 0, 0, 0, 0]);
  assert.equal(data.week[2].isToday, true);
  assert.equal(data.week[3].isFuture, true);
  assert.equal(data.weekTotal, 190);
  assert.equal(data.previousSameDays, 150, 'compara lunes a miércoles con lunes a miércoles');
  assert.equal(data.previousTotal, 680);
  assert.equal(data.change, 27);
  assert.equal(data.streak, 4);
  assert.equal(data.bestHour, 9, 'lo de hace más de 4 semanas no cuenta');
  assert.equal(data.daysOnTarget, 1);

  const empty = insights.computeInsights({}, now);
  assert.equal(empty.change, null);
  assert.equal(empty.bestHour, null);
  assert.equal(empty.streak, 0);
});

// -----------------------------------------------------------------------------
// main/calendar-accounts.js con Electron, la red y los módulos vecinos simulados
// -----------------------------------------------------------------------------

function loadAccounts({ premium = true, settings = {} } = {}) {
  const notices = [];
  const opened = [];
  const calls = [];
  const remote = { changedAt: '2027-01-01T00:00:00Z', subject: 'Reunión', status: 200 };
  const electron = {
    app: { getPath: () => require('node:os').tmpdir() },
    safeStorage: { isEncryptionAvailable: () => false },
    shell: {
      openExternal: async (url) => {
        opened.push(url);
        const auth = new URL(url);
        const callback = new URL(auth.searchParams.get('redirect_uri'));
        callback.searchParams.set('code', 'codigo-1');
        callback.searchParams.set('state', auth.searchParams.get('state'));
        // El navegador vuelve a Michi; no se espera la respuesta aquí.
        setImmediate(() => { require('node:http').get(callback, res => res.resume()); });
      },
    },
  };
  const graphEvent = (id, subject, startIso, endIso, etag = 'W/"1"') => ({
    id, subject, '@odata.etag': etag, lastModifiedDateTime: remote.changedAt,
    start: { dateTime: startIso }, end: { dateTime: endIso },
  });
  const fakeFetch = async (url, init = {}) => {
    const method = init.method || 'GET';
    calls.push({ url: String(url), method, headers: init.headers || {}, body: init.body });
    const reply = (status, json) => ({ status, ok: status >= 200 && status < 300, text: async () => (json ? JSON.stringify(json) : '') });
    if (String(url).startsWith(core.PROVIDERS.microsoft.tokenUrl)) {
      return reply(200, { access_token: 'acceso', refresh_token: 'renovar', expires_in: 3600 });
    }
    if (String(url).includes('/me?')) return reply(200, { mail: 'eidan@example.test' });
    if (String(url).includes('/calendarView/delta')) {
      return reply(200, { value: [graphEvent('E1', 'Reunión', '2027-03-10T15:00:00', '2027-03-10T16:00:00')], '@odata.deltaLink': 'https://graph.microsoft.com/v1.0/delta-2' });
    }
    if (String(url).endsWith('/me/events/E1')) {
      if (method === 'PATCH' && init.headers['If-Match']) return reply(412, { error: { message: 'cambió' } });
      if (method === 'GET') return reply(remote.status, graphEvent('E1', remote.subject, '2027-03-10T15:00:00', '2027-03-10T16:00:00', 'W/"2"'));
      if (method === 'PATCH') {
        const body = JSON.parse(init.body);
        return reply(200, { ...graphEvent('E1', body.subject, body.start.dateTime, body.end.dateTime, 'W/"3"') });
      }
      if (method === 'DELETE') return reply(204);
    }
    if (String(url).endsWith('/me/events') && method === 'POST') {
      const body = JSON.parse(init.body);
      return reply(201, graphEvent('NEW', body.subject, body.start.dateTime, body.end.dateTime));
    }
    return reply(404, { error: { message: 'no encontrado' } });
  };

  const target = require.resolve('../main/calendar-accounts');
  const mocks = {
    './edition': { isPremiumEdition: () => premium },
    './state': { state: { settings } },
    './notices': { addNotice: notice => notices.push(notice) },
    './calendar': { refreshCombined: () => {} },
  };
  const originalLoad = Module._load;
  Module._load = function load(request, parent, isMain) {
    if (request === 'electron') return electron;
    if (parent?.filename === target && mocks[request]) return mocks[request];
    return originalLoad.call(this, request, parent, isMain);
  };
  const originalFetch = global.fetch;
  global.fetch = fakeFetch;
  delete require.cache[target];
  const accounts = require(target);
  const restore = () => {
    Module._load = originalLoad;
    global.fetch = originalFetch;
    delete require.cache[target];
  };
  return { accounts, notices, opened, calls, remote, restore };
}

test('conectar Outlook: OAuth por dirección local, sincroniza y no guarda tokens sin cifrado', async (t) => {
  process.env.MICHI_MS_CLIENT_ID = 'cliente-ms';
  const ctx = loadAccounts();
  t.after(() => { ctx.restore(); delete process.env.MICHI_MS_CLIENT_ID; });

  const result = await ctx.accounts.connect('microsoft');
  assert.equal(result.ok, true, result.error);
  assert.match(ctx.opened[0], /^https:\/\/login\.microsoftonline\.com\//);
  assert.match(new URL(ctx.opened[0]).searchParams.get('redirect_uri'), /^http:\/\/127\.0\.0\.1:\d+\/callback$/);
  const tokenCall = ctx.calls.find(call => call.url === core.PROVIDERS.microsoft.tokenUrl);
  assert.match(tokenCall.body, /code=codigo-1/);
  assert.match(tokenCall.body, /code_verifier=/);

  const status = await ctx.accounts.syncAll();
  assert.equal(status.accounts.length, 1);
  assert.equal(status.accounts[0].email, 'eidan@example.test');
  assert.equal(status.accounts[0].persisted, false, 'sin safeStorage no se escriben tokens');
  assert.equal(status.accounts[0].count, 1);
  const deltaCall = ctx.calls.find(call => call.url.includes('/calendarView/delta'));
  assert.match(deltaCall.headers.Prefer, /outlook\.timezone="UTC"/);
  assert.equal(deltaCall.headers.Authorization, 'Bearer acceso');
  const [event] = ctx.accounts.getAccountEvents();
  assert.equal(event.source, 'outlook');
  assert.equal(JSON.stringify(status).includes('acceso'), false, 'la Casa no ve los tokens');
});

test('editar un evento que cambió en Outlook: gana el cambio más reciente y avisa', async (t) => {
  process.env.MICHI_MS_CLIENT_ID = 'cliente-ms';
  const ctx = loadAccounts({ settings: { focusCalendarEvents: true } });
  t.after(() => { ctx.restore(); delete process.env.MICHI_MS_CLIENT_ID; });
  await ctx.accounts.connect('microsoft');
  const status = await ctx.accounts.syncAll();
  const accountId = status.accounts[0].id;
  const draft = { title: 'Reunión movida', date: '2027-03-10', time: '11:00', endTime: '12:00' };

  // La edición de la Agenda es más reciente que el cambio en Outlook.
  const local = await ctx.accounts.updateEvent(accountId, 'E1', draft, { editedAt: Date.parse('2027-02-01T00:00:00Z') });
  assert.equal(local.ok, true, local.error);
  assert.equal(local.conflict, 'local');
  assert.equal(local.event.title, 'Reunión movida');
  assert.equal(ctx.calls.filter(call => call.method === 'PATCH').length, 2, 'primero con If-Match, luego sin él');
  assert.equal(ctx.notices.at(-1).title, 'Evento cambiado en dos sitios');

  // El cambio en Outlook es posterior a la edición: se deja el de Outlook.
  ctx.remote.changedAt = '2027-04-01T00:00:00Z';
  ctx.remote.subject = 'Reunión según Outlook';
  const remote = await ctx.accounts.updateEvent(accountId, 'E1', draft, { editedAt: Date.parse('2027-02-01T00:00:00Z') });
  assert.equal(remote.ok, false);
  assert.equal(remote.conflict, 'remote');
  assert.equal(ctx.accounts.getAccountEvents().find(item => item.remoteId === 'E1').title, 'Reunión según Outlook');

  // Crear, el bloque de Focus como «Concentración» y borrar.
  const created = await ctx.accounts.createEvent(accountId, { title: 'Nuevo', date: '2027-03-11', time: '08:00' });
  assert.equal(created.ok, true, created.error);
  assert.equal(created.event.endTime, '09:00');
  const focus = await ctx.accounts.onFocusBlock(25, new Date(2027, 2, 12, 10, 0));
  assert.equal(focus.ok, true);
  const focusPost = JSON.parse(ctx.calls.filter(call => call.method === 'POST' && call.url.endsWith('/me/events')).at(-1).body);
  assert.equal(focusPost.subject, 'Concentración');
  assert.equal((await ctx.accounts.deleteEvent(accountId, 'E1')).ok, true);
  assert.equal(ctx.accounts.getAccountEvents().some(item => item.remoteId === 'E1'), false);
  assert.equal((await ctx.accounts.updateEvent(accountId, 'E1', draft)).ok, false);
  assert.match((await ctx.accounts.createEvent(accountId, { title: '', date: '2027-03-11', time: '08:00' })).error, /nombre/);
});

test('sin Premium o sin id de cliente no se conecta nada', async (t) => {
  const free = loadAccounts({ premium: false });
  t.after(() => free.restore());
  assert.match((await free.accounts.connect('microsoft')).error, /Premium/);
  assert.deepEqual(free.accounts.getAccountEvents(), []);
  free.restore();

  delete process.env.MICHI_GOOGLE_CLIENT_ID;
  const ctx = loadAccounts();
  t.after(() => ctx.restore());
  const pkg = require('../package.json');
  if (!pkg.michiOAuth?.googleClientId) {
    assert.match((await ctx.accounts.connect('google')).error, /id de cliente/);
    assert.equal(ctx.accounts.describe().providers.google.configured, false);
  }
  assert.equal(ctx.opened.length, 0, 'no abre el navegador');
  assert.equal(ctx.accounts.onFocusBlock(25), null, 'Focus no crea eventos si el ajuste está apagado');
});

test('cableado: Agenda, Casa, IPC, ajustes y privacidad', () => {
  const ipc = read('main/ipc.js');
  for (const channel of ['calendar-accounts:get', 'calendar-accounts:connect', 'calendar-accounts:disconnect', 'calendar-accounts:sync', 'focus:get-insights']) {
    assert.match(ipc, new RegExp(`onRendererRequest\\('${channel}',[^\\n]+\\{ casa: true \\}\\);`));
  }
  assert.match(ipc, /onRendererRequest\('calendar:event-create', \(accountId, draft\) => calendarAccounts\.createEvent\(cleanId\(accountId\), draft\)\);/);
  const bridge = read('main/bridge.js');
  assert.match(bridge, /'calendar-accounts:state'/);
  assert.match(bridge, /'focus:stats'/);
  const preload = read('preload.js');
  assert.match(preload, /calendarAccounts: \{/);
  assert.match(preload, /createEvent: \(accountId, draft\) =>/);
  assert.match(preload, /insights: \(\) => ipcRenderer\.invoke\('focus:get-insights'\)/);

  const calendar = read('main/calendar.js');
  assert.match(calendar, /\.\.\.accountEvents\(\)/);
  assert.match(calendar, /syncAccounts: syncAccountsSummary\(\)/);
  assert.match(read('main/focus-stats.js'), /onFocusBlock/);
  assert.match(read('main.js'), /initCalendarAccounts\(\)/);
  assert.match(read('main.js'), /stopCalendarAccounts\(\)/);

  const config = read('main/config.js');
  assert.match(config, /focusCalendarEvents: false/);
  assert.match(config, /result\.focusCalendarEvents = result\.focusCalendarEvents === true;/);

  const html = read('renderer/index.html');
  for (const id of ['agenda-add-event-btn', 'agenda-event-drawer', 'agenda-event-form', 'agenda-event-title', 'agenda-event-start', 'agenda-event-end', 'agenda-event-account', 'agenda-event-delete']) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  const agenda = read('renderer/modules/agenda.js');
  assert.match(agenda, /EVENT_SOURCE_LABELS = \{ schedule: 'Horario', outlook: 'Outlook', google: 'Google' \}/);
  assert.match(agenda, /api\.updateEvent\(editingEvent\.accountId, editingEvent\.remoteId, draft\)/);
  assert.doesNotMatch(agenda, /\.innerHTML\s*=/);

  const casa = read('renderer/casa-clawd.html');
  for (const id of ['calendar-accounts-card', 'btn-calendar-connect-microsoft', 'btn-calendar-connect-google', 'setting-focusCalendarEvents', 'focus-insights-card', 'focus-week']) {
    assert.match(casa, new RegExp(`id="${id}"`));
  }
  const premium = read('renderer/casa-premium.js');
  assert.match(premium, /notch\.calendarAccounts\.connect\(provider\)/);
  assert.match(premium, /notch\.focusStats\.insights\(\)/);
  assert.doesNotMatch(premium, /\.innerHTML\s*=/);

  const accounts = read('main/calendar-accounts.js');
  assert.match(accounts, /server\.listen\(0, '127\.0\.0\.1'/, 'la dirección local solo escucha en el equipo');
  assert.match(accounts, /safeStorage/);
  assert.match(read('README.md'), /Calendarios de Outlook y Google/);
  assert.ok(require('../package.json').michiOAuth, 'package.json trae el hueco para los ids de cliente');
});
