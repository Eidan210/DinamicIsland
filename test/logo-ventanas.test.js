'use strict';

// El logo de Michi en la barra de tareas.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (...parts) => fs.readFileSync(path.join(ROOT, ...parts), 'utf8');
const { dressWindow, iconPath, initWindowIcons } = require('../main/window-icon');
const { APP_ID } = require('../main/state');

const fakeWindow = () => {
  const calls = {};
  return { calls, isDestroyed: () => false, setIcon: (icon) => { calls.icon = icon; }, setAppDetails: (details) => { calls.details = details; } };
};

describe('El logo de Michi en sus ventanas', () => {
  it('el archivo existe, con los tamaños que pide Windows', () => {
    const ico = fs.readFileSync(path.join(ROOT, 'assets', 'michi.ico'));
    assert.equal(ico.readUInt16LE(2), 1);
    const sizes = Array.from({ length: ico.readUInt16LE(4) }, (_, i) => ico[6 + i * 16] || 256);
    for (const size of [16, 24, 32, 48, 256]) assert.ok(sizes.includes(size), `falta ${size}`);
  });

  it('va suelto en el paquete, donde la barra de tareas puede leerlo', () => {
    const { build } = JSON.parse(read('package.json'));
    assert.ok(build.extraResources.some((r) => r.from === 'assets/michi.ico' && r.to === 'michi.ico'));
    const resources = path.join('C:', 'Michi', 'resources');
    assert.equal(iconPath(resources, () => true), path.join(resources, 'michi.ico'));
    assert.equal(iconPath(resources, () => false), path.join(ROOT, 'assets', 'michi.ico'), 'sin instalar, el del proyecto');
  });

  it('cada ventana que se abre lo lleva, con el mismo identificador que el acceso directo', () => {
    const win = fakeWindow();
    dressWindow(win, 'win32', 'C:\\Michi\\resources\\michi.ico');
    assert.equal(win.calls.icon, 'C:\\Michi\\resources\\michi.ico');
    assert.deepEqual(win.calls.details, { appId: APP_ID, appIconPath: 'C:\\Michi\\resources\\michi.ico', appIconIndex: 0 });
    assert.equal(APP_ID, JSON.parse(read('package.json')).build.appId);
    const heard = [];
    initWindowIcons({ on: (name) => heard.push(name) });
    assert.deepEqual(heard, ['browser-window-created']);
    assert.match(read('main.js'), /setAppUserModelId\(APP_ID\);\s*require\('\.\/main\/window-icon'\)\.initWindowIcons\(app\);/);
  });

  it('nunca manda a la barra una ruta de dentro del paquete, y un fallo no rompe la ventana', () => {
    const win = fakeWindow();
    dressWindow(win, 'win32', 'C:\\Michi\\resources\\app.asar\\assets\\michi.ico');
    assert.equal(win.calls.details, undefined);
    const warn = console.warn; console.warn = () => {};
    try { dressWindow({ isDestroyed: () => false, setIcon() { throw new Error('no'); } }, 'win32', 'x.ico'); } finally { console.warn = warn; }
  });
});
