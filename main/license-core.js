// =============================================================================
//  main/license-core.js — Licencias y permisos firmados (sin Electron)
// -----------------------------------------------------------------------------
//  Lo usan la app (para verificar sin internet) y el servidor de la tienda
//  (para firmar). Todo va firmado con Ed25519:
//    • licencia: la que llega por correo al pagar. Dice qué pedido la creó.
//    • permiso:  lo que el servidor devuelve al activar un equipo. Dura 30 días
//                y la app lo renueva cada 7.
//    • manifiesto de actualización: latest.yml firmado al compilar, para que la
//                app solo instale instaladores que salieron de tu equipo.
//  La clave privada vive solo en el servidor y en tu equipo de compilación; la
//  app solo trae la pública (michiLicenseKey en package.json).
// =============================================================================

'use strict';

const crypto = require('node:crypto');

const LICENSE_PREFIX = 'MICHI1-';
const LEASE_DAYS = 30;
const LEASE_REFRESH_DAYS = 7;
const MAX_DEVICES = 3;
const DAY = 24 * 60 * 60 * 1000;
const referencePattern = /^MICHI-[a-f0-9]{36}$/;
const devicePattern = /^[a-f0-9]{64}$/;
const contexts = { license: 'michi-license\n', lease: 'michi-lease\n', update: 'michi-update\n' };

const b64url = buffer => Buffer.from(buffer).toString('base64url');

/** Lee una clave pública: PEM, o el DER SPKI en base64 que guarda package.json. */
function publicKeyFrom(value) {
  if (!value || typeof value !== 'string') return null;
  try {
    const text = value.trim();
    const key = text.startsWith('-----')
      ? crypto.createPublicKey(text)
      : crypto.createPublicKey({ key: Buffer.from(text, 'base64'), format: 'der', type: 'spki' });
    return key.asymmetricKeyType === 'ed25519' ? key : null;
  } catch { return null; }
}

function privateKeyFrom(value) {
  if (!value) return null;
  try {
    const key = crypto.createPrivateKey(value);
    return key.asymmetricKeyType === 'ed25519' ? key : null;
  } catch { return null; }
}

/** Crea un par de claves nuevo. Devuelve { privatePem, publicDer } (DER en base64). */
function generateKeys() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  return {
    privatePem: privateKey.export({ format: 'pem', type: 'pkcs8' }),
    publicDer: publicKey.export({ format: 'der', type: 'spki' }).toString('base64'),
  };
}

function signToken(kind, payload, privateKey) {
  const body = b64url(JSON.stringify(payload));
  const signature = crypto.sign(null, Buffer.from(contexts[kind] + body), privateKey);
  return body + '.' + b64url(signature);
}

function readToken(kind, token, publicKey) {
  if (!publicKey || typeof token !== 'string' || token.length > 2048) return null;
  const parts = token.split('.');
  if (parts.length !== 2 || !/^[A-Za-z0-9_-]+$/.test(parts[0]) || !/^[A-Za-z0-9_-]+$/.test(parts[1])) return null;
  let valid = false;
  try { valid = crypto.verify(null, Buffer.from(contexts[kind] + parts[0]), publicKey, Buffer.from(parts[1], 'base64url')); }
  catch { return null; }
  if (!valid) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    return payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : null;
  } catch { return null; }
}

/** La licencia de un pedido pagado. Ed25519 es determinista: el mismo pedido da la misma clave. */
function issueLicense({ reference, email, paidAt }, privateKey) {
  if (!referencePattern.test(reference || '')) throw new Error('Referencia de pedido no válida.');
  const payload = {
    t: 'license', v: 1, plan: 'premium', ref: reference,
    // Solo un resumen del correo: la clave puede verse en pantalla sin exponerlo.
    sub: crypto.createHash('sha256').update(String(email || '').trim().toLowerCase()).digest('hex').slice(0, 16),
    iat: Number(paidAt) || 0,
  };
  return LICENSE_PREFIX + signToken('license', payload, privateKey);
}

/** Comprueba una licencia. Devuelve sus datos o null. */
function verifyLicense(text, publicKey) {
  const clean = typeof text === 'string' ? text.replace(/\s+/g, '') : '';
  if (!clean.startsWith(LICENSE_PREFIX)) return null;
  const payload = readToken('license', clean.slice(LICENSE_PREFIX.length), publicKey);
  if (!payload || payload.t !== 'license' || payload.v !== 1 || payload.plan !== 'premium' || !referencePattern.test(payload.ref || '')) return null;
  return { reference: payload.ref, plan: payload.plan, issuedAt: payload.iat, key: clean };
}

function issueLease({ reference, device, now = Date.now() }, privateKey) {
  if (!referencePattern.test(reference || '') || !devicePattern.test(device || '')) throw new Error('Datos de activación no válidos.');
  return signToken('lease', { t: 'lease', v: 1, ref: reference, dev: device, iat: now, exp: now + LEASE_DAYS * DAY }, privateKey);
}

/**
 * Estado de un permiso para este equipo.
 * 'valid' (vigente), 'refresh' (vigente, pero toca renovarlo), 'expired' o 'invalid'.
 */
function leaseStatus(token, { reference, device, now = Date.now(), publicKey }) {
  const payload = readToken('lease', token, publicKey);
  if (!payload || payload.t !== 'lease' || payload.v !== 1 || payload.ref !== reference || payload.dev !== device
    || !Number.isFinite(payload.iat) || !Number.isFinite(payload.exp)) return { state: 'invalid' };
  // Un reloj atrasado no debe alargar el permiso: si "ahora" es antes de su emisión, lo tratamos como vencido.
  if (now < payload.iat - DAY || now >= payload.exp) return { state: 'expired', expires: payload.exp };
  const state = now - payload.iat >= LEASE_REFRESH_DAYS * DAY ? 'refresh' : 'valid';
  return { state, expires: payload.exp, issued: payload.iat };
}

/** Firma de un manifiesto de actualización: versión, archivo y su sha512. */
function updateMessage({ version, path, sha512 }) {
  return [String(version), String(path), String(sha512)].join('\n');
}
function signUpdate(manifest, privateKey) {
  return b64url(crypto.sign(null, Buffer.from(contexts.update + updateMessage(manifest)), privateKey));
}
function verifyUpdate(manifest, signature, publicKey) {
  if (!publicKey || typeof signature !== 'string' || !/^[A-Za-z0-9_-]{40,200}$/.test(signature)) return false;
  try { return crypto.verify(null, Buffer.from(contexts.update + updateMessage(manifest)), publicKey, Buffer.from(signature, 'base64url')); }
  catch { return false; }
}

module.exports = {
  LICENSE_PREFIX, LEASE_DAYS, LEASE_REFRESH_DAYS, MAX_DEVICES, referencePattern, devicePattern,
  publicKeyFrom, privateKeyFrom, generateKeys,
  issueLicense, verifyLicense, issueLease, leaseStatus,
  signUpdate, verifyUpdate,
};
