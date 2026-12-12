'use strict';

// Prueba gratis de Premium: 7 días, una sola vez por equipo.
// Lógica pura (sin disco ni Electron) para poder probarla.

const crypto = require('node:crypto');

const TRIAL_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;
const CLOCK_SLACK_MS = 60 * 60 * 1000;

/** Firma del registro con el id del equipo: copiar el archivo a otro PC no da otra prueba. */
function sign(record, device) {
  return crypto.createHmac('sha256', 'michi-trial\n' + String(device || ''))
    .update(`${record.startedAt}\n${record.endsAt}`)
    .digest('hex');
}

function createRecord(device, now = Date.now()) {
  const record = { v: 1, startedAt: now, endsAt: now + TRIAL_DAYS * DAY_MS, lastSeen: now };
  record.sig = sign(record, device);
  return record;
}

/**
 * Estado de la prueba.
 *  - available: nunca se usó en este equipo.
 *  - active: en curso (daysLeft redondeado hacia arriba).
 *  - used: ya terminó, el archivo no cuadra o el reloj se echó atrás.
 */
function trialStatus(record, device, now = Date.now()) {
  if (!record || typeof record !== 'object') return { state: 'available' };
  const startedAt = Number(record.startedAt);
  const endsAt = Number(record.endsAt);
  const lastSeen = Number(record.lastSeen) || startedAt;
  const valid = Number.isFinite(startedAt) && Number.isFinite(endsAt)
    && endsAt - startedAt === TRIAL_DAYS * DAY_MS
    && typeof record.sig === 'string' && record.sig === sign({ startedAt, endsAt }, device);
  if (!valid) return { state: 'used', reason: 'tampered' };
  if (now + CLOCK_SLACK_MS < startedAt || now + CLOCK_SLACK_MS < lastSeen) return { state: 'used', reason: 'clock', endsAt };
  if (now >= endsAt) return { state: 'used', reason: 'ended', endsAt };
  return { state: 'active', endsAt, daysLeft: Math.max(1, Math.ceil((endsAt - now) / DAY_MS)) };
}

/** Texto corto para la Casa. */
function trialLabel(status) {
  if (status?.state === 'active') return status.daysLeft === 1 ? 'Te queda 1 día de prueba' : `Te quedan ${status.daysLeft} días de prueba`;
  if (status?.state === 'used') return 'Tu prueba gratis ya terminó';
  return `Prueba Premium gratis durante ${TRIAL_DAYS} días`;
}

module.exports = { TRIAL_DAYS, DAY_MS, sign, createRecord, trialStatus, trialLabel };
