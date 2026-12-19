'use strict';

// En la app instalada, las variables de entorno no pueden cambiar la clave
// pública ni el servidor de licencias (si pudieran, cualquiera se firmaría su
// propia licencia o una actualización falsa).

const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const os = require('node:os');
const core = require('../main/license-core');

function loadLicense(isPackaged) {
  const file = require.resolve('../main/license');
  delete require.cache[file];
  const original = Module._load;
  Module._load = function (request, ...rest) {
    if (request === 'electron') return { app: { isPackaged, getPath: () => os.tmpdir() } };
    return original.call(this, request, ...rest);
  };
  try { return require('../main/license'); } finally { Module._load = original; delete require.cache[file]; }
}

test('la app instalada ignora MICHI_LICENSE_PUBLIC_KEY y MICHI_SERVER_URL', (t) => {
  const keys = core.generateKeys();
  const saved = { key: process.env.MICHI_LICENSE_PUBLIC_KEY, url: process.env.MICHI_SERVER_URL };
  t.after(() => {
    for (const [name, value] of [['MICHI_LICENSE_PUBLIC_KEY', saved.key], ['MICHI_SERVER_URL', saved.url]]) {
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
  });
  process.env.MICHI_LICENSE_PUBLIC_KEY = keys.publicDer;
  process.env.MICHI_SERVER_URL = 'https://servidor-falso.example';

  const installed = loadLicense(true);
  const pkg = require('../package.json');
  assert.equal(installed.devOverride('MICHI_LICENSE_PUBLIC_KEY'), '');
  const expectedKey = core.publicKeyFrom(pkg.michiLicenseKey);
  const actualKey = installed.publicKey();
  assert.equal(actualKey ? actualKey.export({ format: 'der', type: 'spki' }).toString('base64') : null,
    expectedKey ? expectedKey.export({ format: 'der', type: 'spki' }).toString('base64') : null);
  assert.notEqual(actualKey?.export({ format: 'der', type: 'spki' }).toString('base64'), keys.publicDer);
  assert.ok(!installed.serverUrl().includes('servidor-falso'));

  // Al desarrollar (npm start) siguen sirviendo para probar.
  const dev = loadLicense(false);
  assert.equal(dev.publicKey().export({ format: 'der', type: 'spki' }).toString('base64'), keys.publicDer);
  assert.equal(dev.serverUrl(), 'https://servidor-falso.example');
});

test('el instalador apaga las puertas traseras de Electron (fusibles)', () => {
  const { build } = require('../package.json');
  assert.notEqual(build.asar, false, 'la app tiene que ir dentro de app.asar para poder comprobarla');
  assert.deepEqual(build.electronFuses, {
    runAsNode: false, // ELECTRON_RUN_AS_NODE convertiría Michi.exe en un Node cualquiera
    enableNodeOptionsEnvironmentVariable: false, // NODE_OPTIONS=--require … inyectaría código
    enableNodeCliInspectArguments: false, // --inspect abriría un depurador remoto
    enableEmbeddedAsarIntegrityValidation: true, // un app.asar editado (p. ej. «michiEdition: premium») no arranca
    onlyLoadAppFromAsar: true, // no se puede poner una carpeta app/ al lado para saltarse lo anterior
  });
  // file:// conserva sus privilegios: la isla carga sus módulos ES desde file://.
  assert.equal('grantFileProtocolExtraPrivileges' in build.electronFuses, false);
});
