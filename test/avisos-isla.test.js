'use strict';

// Mejora 2 · Avisos de Windows en la isla: agrupar por app y conversación,
// quitar uno, elegir qué apps pasan (Premium) y abrir la app al tocar el aviso.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
// Lo que sale de vm es de otro «realm»: se pasa a objetos normales antes de comparar.
const plain = (value) => JSON.parse(JSON.stringify(value));
const read = (...parts) => fs.readFileSync(path.join(ROOT, ...parts), 'utf8');

const WHATSAPP = '5319275A.WhatsAppDesktop_cv1g1gvanyjgm!App';
const DISCORD = 'com.squirrel.Discord.Discord';

function loadWindowsNotifications({ premium = true, platform = 'win32', muted = [] } = {}) {
  const added = [];
  const spawned = [];
  const state = { settings: { windowsNotifications: true, doNotDisturb: false, respectSystemDnd: true, mutedNotificationApps: muted } };
  const mocks = {
    './state': { state },
    './helper': { sendToHelper() {}, onHelperMessage() {}, onHelperStatus() {}, getHelperStatus: () => 'ok' },
    './notices': { addNotice: (notice) => { added.push(notice); return notice; } },
    './edition': { isPremiumEdition: () => premium },
    './window': { isFullscreenActive: () => false },
    'node:child_process': {
      spawn(command, args, options) {
        spawned.push({ command, args, options });
        return { on() {}, unref() {} };
      },
    },
  };
  const mod = { exports: {} };
  vm.runInNewContext(`(function(require,module,exports){${read('main', 'windows-notifications.js')}\n})`, {
    console,
    process: { platform },
  })((name) => {
    if (!mocks[name]) throw new Error(`require inesperado: ${name}`);
    return mocks[name];
  }, mod, mod.exports);
  return { mod: mod.exports, added, spawned, state };
}

const message = (appId, appName, title, body) => ({ type: 'windows-notification', appId, appName, title, body, dndActive: false, appMuted: false });

describe('Avisos de Windows · proceso principal', () => {
  it('cada aviso lleva su conversación y, con Premium en Windows, se puede abrir', () => {
    const { mod, added } = loadWindowsNotifications();
    mod.handleWindowsNotification(message(WHATSAPP, 'WhatsApp', 'Ana', 'Hola'));
    assert.equal(added.length, 1);
    assert.equal(added[0].conversation, 'Ana');
    assert.equal(added[0].canOpen, true);
    assert.equal(added[0].appId, WHATSAPP);
  });

  it('sin Premium o fuera de Windows el aviso no ofrece abrir la app', () => {
    const beta = loadWindowsNotifications({ premium: false });
    beta.mod.handleWindowsNotification(message(WHATSAPP, 'WhatsApp', 'Ana', 'Hola'));
    assert.equal(beta.added[0].canOpen, false);
    const linux = loadWindowsNotifications({ platform: 'linux' });
    linux.mod.handleWindowsNotification(message(WHATSAPP, 'WhatsApp', 'Ana', 'Hola'));
    assert.equal(linux.added[0].canOpen, false);
  });

  it('las apps silenciadas no pasan a la isla con Premium, pero siguen en la lista de la Casa', () => {
    const muted = [{ id: DISCORD, name: 'Discord' }];
    const { mod, added } = loadWindowsNotifications({ muted });
    assert.equal(mod.handleWindowsNotification(message(DISCORD, 'Discord', 'Leo', 'gg')), null);
    mod.handleWindowsNotification(message(WHATSAPP, 'WhatsApp', 'Ana', 'Hola'));
    assert.deepEqual(added.map((notice) => notice.appName), ['WhatsApp']);
    const { premium, apps } = mod.getNotificationApps();
    assert.equal(premium, true);
    assert.deepEqual(plain(apps).map((app) => [app.name, app.muted]), [['WhatsApp', false], ['Discord', true]]);
    assert.equal(apps.some((app) => 'text' in app || 'body' in app), false, 'la lista nunca lleva mensajes');

    const beta = loadWindowsNotifications({ premium: false, muted });
    assert.ok(beta.mod.handleWindowsNotification(message(DISCORD, 'Discord', 'Leo', 'gg')), 'sin Premium no se filtra');
  });

  it('abrir la app: solo Premium, solo apps vistas y solo identificadores seguros', () => {
    const { mod, spawned } = loadWindowsNotifications();
    assert.deepEqual(plain(mod.openNotificationApp(WHATSAPP)), { ok: false, error: 'unknown' });
    mod.handleWindowsNotification(message(WHATSAPP, 'WhatsApp', 'Ana', 'Hola'));
    assert.deepEqual(plain(mod.openNotificationApp(WHATSAPP)), { ok: true });
    assert.equal(spawned[0].command, 'explorer.exe');
    assert.deepEqual(plain(spawned[0].args), [`shell:AppsFolder\\${WHATSAPP}`]);
    assert.equal(spawned[0].options.windowsHide, true);

    for (const bad of ['calc & del x', 'a"b', '..\\..\\x', '\\\\server\\share', 'https://x.test']) {
      mod.handleWindowsNotification(message(bad, 'Rara', 'X', 'y'));
      assert.deepEqual(plain(mod.openNotificationApp(bad)), { ok: false, error: 'unsupported' }, bad);
    }
    assert.equal(spawned.length, 1);

    const beta = loadWindowsNotifications({ premium: false });
    beta.mod.handleWindowsNotification(message(WHATSAPP, 'WhatsApp', 'Ana', 'Hola'));
    assert.deepEqual(plain(beta.mod.openNotificationApp(WHATSAPP)), { ok: false, error: 'edition' });
  });
});

describe('Avisos · lista guardada en main', () => {
  it('quitar un aviso concreto lo saca de la lista', () => {
    const sent = [];
    const mod = { exports: {} };
    vm.runInNewContext(`(function(require,module,exports){${read('main', 'notices.js')}\n})`, { console, Date })(
      (name) => (name === './bridge' ? { sendToRenderer: (...args) => sent.push(args) } : require(name)), mod, mod.exports);
    const a = mod.exports.addNotice({ title: 'Ana', kind: 'windows-notification', conversation: 'Ana', canOpen: true });
    const b = mod.exports.addNotice({ title: 'Leo' });
    assert.equal(a.conversation, 'Ana');
    assert.equal(a.canOpen, true);
    assert.equal('canOpen' in b, false);
    assert.equal(mod.exports.dismissNotice(a.id), true);
    assert.equal(mod.exports.dismissNotice(a.id), false);
    assert.deepEqual(plain(mod.exports.getNotices()).map((notice) => notice.id), [b.id]);
  });
});

describe('Avisos · agrupar en el panel', () => {
  // Las dos funciones puras del módulo, sin el resto (que necesita el DOM).
  const src = read('renderer', 'modules', 'notices.js');
  const pick = (name) => src.slice(src.indexOf(`export function ${name}`), src.indexOf('\n}\n', src.indexOf(`export function ${name}`)) + 2).replace('export ', '');
  const { groupNotices } = vm.runInNewContext(`${pick('groupKeyFor')}\n${pick('groupNotices')}\n({ groupNotices })`);

  it('junta los mensajes de la misma app y conversación, del más nuevo al más antiguo', () => {
    const list = [
      { id: '1', kind: 'windows-notification', appId: WHATSAPP, conversation: 'Ana', title: 'Ana', text: 'uno' },
      { id: '2', kind: 'pomodoro', title: 'Pomodoro' },
      { id: '3', kind: 'windows-notification', appId: DISCORD, conversation: 'Ana', title: 'Ana', text: 'otra app' },
      { id: '4', kind: 'windows-notification', appId: WHATSAPP, conversation: 'Ana', title: 'Ana', text: 'dos' },
      { id: '5', kind: 'windows-notification', appId: WHATSAPP, conversation: 'Leo', title: 'Leo', text: 'hey' },
    ];
    const groups = groupNotices(list);
    assert.deepEqual(plain(groups).map((group) => group.items.map((notice) => notice.id)), [['5'], ['4', '1'], ['3'], ['2']]);
  });

  it('los avisos de Michi nunca se agrupan entre sí', () => {
    const list = [{ id: '1', kind: 'error', title: 'Igual' }, { id: '2', kind: 'error', title: 'Igual' }];
    assert.equal(groupNotices(list).length, 2);
  });
});

describe('Avisos · conexiones', () => {
  it('IPC, preload, panel y Casa están conectados', () => {
    const ipc = read('main', 'ipc.js');
    assert.match(ipc, /onRendererMessage\('notices:dismiss',/);
    assert.match(ipc, /onRendererRequest\('notifications:open-app', [^\n]+openNotificationApp\(appId\)\);/);
    assert.match(ipc, /onRendererRequest\('notifications:apps', [^\n]+\{ casa: true \}\);/);
    const preload = read('preload.js');
    for (const name of ['dismiss:', 'openApp:', 'apps:']) assert.ok(preload.includes(name), name);

    const notices = read('renderer', 'modules', 'notices.js');
    assert.match(notices, /notice-dismiss/);
    assert.match(notices, /window\.notch\.notices\.openApp/);
    assert.doesNotMatch(notices, /\.innerHTML\s*=/);

    const casa = read('renderer', 'casa-clawd.html');
    const avisos = casa.slice(casa.indexOf('id="sec-avisos"'), casa.indexOf('</section>', casa.indexOf('id="sec-avisos"')));
    assert.match(avisos, /id="notification-apps"/);
    assert.match(read('renderer', 'casa-premium.js'), /saveSetting\('mutedNotificationApps'/);

    const config = read('main', 'config.js');
    assert.match(config, /mutedNotificationApps: \[\],/);
    assert.match(config, /result\.mutedNotificationApps = normalizeMutedApps\(result\.mutedNotificationApps\);/);
  });

  it('los estilos nuevos no usan desenfoques ni animaciones infinitas', () => {
    const css = read('renderer', 'redesign-shell.css');
    const block = css.slice(css.indexOf('/* Avisos agrupados'), css.indexOf('.panel :is(.notice-action, .notice-dismiss):focus-visible'));
    assert.ok(block.length > 100);
    assert.doesNotMatch(block, /filter:|backdrop-filter|infinite/);
  });
});
