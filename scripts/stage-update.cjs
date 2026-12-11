'use strict';

// Prepara una actualización después de `npm run build:installer`:
//   out/updates/latest.yml  (versión, archivo, sha512, tamaño y firma Ed25519)
//   out/updates/Notch-Setup-<versión>-x64.exe  (el instalador NSIS, que acepta /S)
// Súbelos a la carpeta MICHI_UPDATES_DIR del servidor (o pon esa variable aquí y se copian).

const fs = require('node:fs');
const path = require('node:path');
const { build, version } = require('../package.json');
const { privateKeyFrom, signUpdate } = require('../main/license-core');
const { fileSha512, writeManifest, parseManifest } = require('../main/updater-core');

const root = path.resolve(__dirname, '..');
const name = build.win.artifactName.replace('${version}', version).replace('${arch}', 'x64').replace('${ext}', 'exe');
const engine = path.join(root, 'out', 'installer-engine', name);
const keyFile = path.resolve(process.env.MICHI_LICENSE_KEY_FILE
  || path.join(process.env.MICHI_DATA_DIR || path.join(root, '.michi-commerce'), 'license-private.pem'));

async function main() {
  if (!fs.existsSync(engine)) throw new Error('Falta ' + engine + '. Corre antes npm run build:installer.');
  if (!fs.existsSync(keyFile)) throw new Error('Falta la clave privada en ' + keyFile + '. Créala con npm run license:keys.');
  const key = privateKeyFrom(fs.readFileSync(keyFile, 'utf8'));
  if (!key) throw new Error('La clave de ' + keyFile + ' no es Ed25519.');
  const manifest = { version, path: name, sha512: await fileSha512(engine), size: fs.statSync(engine).size, releaseDate: new Date().toISOString() };
  manifest.signature = signUpdate(manifest, key);
  const text = writeManifest(manifest);
  if (!parseManifest(text)) throw new Error('El manifiesto generado no es válido.');
  const output = path.join(root, 'out', 'updates');
  fs.mkdirSync(output, { recursive: true });
  fs.copyFileSync(engine, path.join(output, name));
  fs.writeFileSync(path.join(output, 'latest.yml'), text);
  console.log('Actualización lista en ' + output);
  if (process.env.MICHI_UPDATES_DIR) {
    const target = path.resolve(process.env.MICHI_UPDATES_DIR);
    fs.mkdirSync(target, { recursive: true });
    fs.copyFileSync(engine, path.join(target, name));
    fs.writeFileSync(path.join(target, 'latest.yml'), text); // el manifiesto al final: nunca apunta a un .exe que falta
    console.log('Copiada a ' + target);
  }
}

main().catch(error => { console.error(error.message || error); process.exitCode = 1; });
