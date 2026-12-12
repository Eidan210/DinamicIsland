'use strict';

// Perfiles de Premium: Clase, Gaming y Noche. Cada uno cambia unos pocos ajustes
// y guarda cómo estaban para volver a lo normal con un toque. Lógica pura.

const PROFILES = {
  clase: {
    label: 'Clase',
    summary: 'No molestar, sin avisos del teléfono ni letras, y empieza un Focus.',
    settings: { doNotDisturb: true, phoneNotices: false, lyrics: false, glow: false },
    startFocus: true,
  },
  gaming: {
    label: 'Gaming',
    summary: 'Modo juego y no molestar, sin recordatorios de vista ni postura.',
    settings: { gamerMode: true, doNotDisturb: true, wellbeingEyes: false, wellbeingPosture: false, glow: false },
    startFocus: false,
  },
  noche: {
    label: 'Noche',
    summary: 'Tema oscuro, no molestar y animaciones según Windows.',
    settings: { theme: 'dark', doNotDisturb: true, glow: false, animations: 'system' },
    startFocus: false,
  },
};
const PROFILE_IDS = Object.keys(PROFILES);
const TOUCHED_KEYS = [...new Set(PROFILE_IDS.flatMap(id => Object.keys(PROFILES[id].settings)))];

function cleanProfile(value) {
  return PROFILE_IDS.includes(value) ? value : 'none';
}

/** Solo claves que tocan los perfiles y valores simples. */
function cleanRestore(value) {
  const out = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const key of TOUCHED_KEYS) {
    const item = value[key];
    if (typeof item === 'boolean' || (typeof item === 'string' && item.length <= 40) || (typeof item === 'number' && Number.isFinite(item))) out[key] = item;
  }
  return out;
}

/**
 * Qué cambiar al activar un perfil.
 * restore guarda los valores de ANTES del primer perfil, aunque pases de uno a otro.
 */
function planApply(settings, profileId, previousRestore = {}) {
  const profile = PROFILES[profileId];
  if (!profile) return null;
  const restore = cleanRestore(previousRestore);
  const changes = {};
  // Lo que tocaba el perfil anterior y este no, vuelve a como estaba.
  for (const [key, value] of Object.entries(restore)) {
    if (!(key in profile.settings)) changes[key] = value;
  }
  const nextRestore = {};
  for (const [key, value] of Object.entries(profile.settings)) {
    nextRestore[key] = key in restore ? restore[key] : settings[key];
    changes[key] = value;
  }
  changes.activeProfile = profileId;
  changes.profileRestore = cleanRestore(nextRestore);
  return { changes, startFocus: profile.startFocus };
}

/** Volver a lo normal: los valores guardados y sin perfil. */
function planRestore(previousRestore = {}) {
  return { changes: { ...cleanRestore(previousRestore), activeProfile: 'none', profileRestore: {} } };
}

function describeProfiles(activeProfile) {
  const active = cleanProfile(activeProfile);
  return {
    active,
    profiles: PROFILE_IDS.map(id => ({ id, label: PROFILES[id].label, summary: PROFILES[id].summary, active: id === active })),
  };
}

module.exports = { PROFILES, PROFILE_IDS, TOUCHED_KEYS, cleanProfile, cleanRestore, planApply, planRestore, describeProfiles };
