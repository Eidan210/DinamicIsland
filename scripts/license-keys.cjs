'use strict';

// Crea el par de claves Ed25519 de Michi (licencias, permisos y actualizaciones).
//   • La privada queda en MICHI_LICENSE_KEY_FILE o en .michi-commerce/license-private.pem
//     (fuera de git). Cópiala al servidor y guarda una copia segura: si la pierdes,
//     las licencias ya vendidas no se pueden renovar.
//   • La pública se escribe en package.json (michiLicenseKey) para compilarla en la app.
// No sobrescribe una clave existente salvo con --force.

const fs = require('node:fs');
const path = require('node:path');
const { generateKeys, privateKeyFrom } = require('../main/license-core');

const root = path.resolve(__dirname, '..');
const keyFile = path.resolve(process.env.MICHI_LICENSE_KEY_FILE
  || path.join(process.env.MICHI_DATA_DIR || path.join(root, '.michi-commerce'), 'license-private.pem'));
const packageFile = path.join(root, 'package.json');

if (fs.existsSync(keyFile) && !process.argv.includes('--force')) {
  const existing = privateKeyFrom(fs.readFileSync(keyFile, 'utf8'));
  if (!existing) throw new Error('Ya hay un archivo en ' + keyFile + ' y no es una clave Ed25519.');
  const publicDer = require('node:crypto').createPublicKey(existing).export({ format: 'der', type: 'spki' }).toString('base64');
  writePublic(publicDer);
  console.log('La clave ya existía. Se volvió a escribir la pública en package.json.');
} else {
  const { privatePem, publicDer } = generateKeys();
  fs.mkdirSync(path.dirname(keyFile), { recursive: true, mode: 0o700 });
  fs.writeFileSync(keyFile, privatePem, { mode: 0o600 });
  writePublic(publicDer);
  console.log('Clave privada: ' + keyFile + ' (no la subas a git; cópiala al servidor).');
  console.log('Clave pública guardada en package.json › michiLicenseKey.');
}

function writePublic(publicDer) {
  const text = fs.readFileSync(packageFile, 'utf8');
  const next = text.replace(/"michiLicenseKey":\s*"[^"]*"/, '"michiLicenseKey": "' + publicDer + '"');
  if (next === text && !text.includes(publicDer)) throw new Error('No se encontró michiLicenseKey en package.json.');
  fs.writeFileSync(packageFile, next);
}
