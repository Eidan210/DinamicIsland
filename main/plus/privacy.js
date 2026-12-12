'use strict';

// =============================================================================
//  main/plus/privacy.js — Panel de privacidad (Premium)
// -----------------------------------------------------------------------------
//  Una lista de todo lo que Michi recuerda en este PC, cuánto hay de cada cosa
//  y un botón para olvidarlo. Lo que es tuyo (tus notas de Memoria, tus
//  conversaciones) solo se cuenta: se borra desde su propio sitio, una a una.
// =============================================================================

function defaultDeps() {
  return {
    premium: () => { try { return require('../edition').isPremiumEdition(); } catch { return false; } },
    settings: () => require('../state').state.settings || {},
    knowMe: () => require('./know-me'),
    timeline: () => require('./timeline'),
    day: () => require('./day'),
    clipboard: () => require('../clipboard'),
    chats: async () => { try { return (await require('../ai-chat').listChatMemory()).length; } catch { return 0; } },
    notes: async () => { try { const result = await require('../memory-vault').getNotchVault().list(); return Array.isArray(result?.notes) ? result.notes.length : 0; } catch { return 0; } },
    clearForms: () => {
      const config = require('../config');
      const { state } = require('../state');
      if (config.saveSetting('formProfile', {}) === false) return false;
      state.settings = config.validateSettings({ ...state.settings, formProfile: {} });
      return true;
    },
  };
}

let deps = null;
const d = () => deps || (deps = defaultDeps());

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const safe = (fn, fallback) => { try { return fn(); } catch { return fallback; } };

async function describe() {
  const settings = d().settings();
  const day = safe(() => d().day().describe(), null);
  const dayDays = Array.isArray(day?.week) ? day.week.filter(item => item.ms > 0).length : 0;
  const forms = Object.values(settings.formProfile || {}).filter(value => typeof value === 'string' && value).length;
  const [chats, notes] = await Promise.all([d().chats(), d().notes()]);
  const knowMe = safe(() => d().knowMe().count(), 0);
  const timeline = safe(() => d().timeline().count(), 0);
  const clips = safe(() => d().clipboard().countClips(), 0);
  return {
    premium: d().premium(),
    items: [
      { id: 'knowMe', title: 'Lo que Michi sabe de ti', detail: plural(knowMe, 'cosa que le pediste recordar', 'cosas que le pediste recordar'), on: settings.knowMe !== false, count: knowMe, clear: 'Olvidar todo' },
      { id: 'timeline', title: 'Línea de tiempo', detail: `${plural(timeline, 'momento', 'momentos')} de los últimos 7 días`, on: settings.timeline !== false, count: timeline, clear: 'Olvidar todo' },
      { id: 'day', title: 'Tiempo por app', detail: `Solo el nombre de la app · ${plural(dayDays, 'día', 'días')} esta semana`, on: settings.dayHistory !== false, count: dayDays, clear: 'Borrar' },
      { id: 'clips', title: 'Lo que copiaste', detail: `${plural(clips, 'cosa', 'cosas')} · se borra al cerrar Michi`, on: settings.clipboard !== false, count: clips, clear: 'Borrar, menos lo fijado' },
      { id: 'forms', title: 'Tus datos para formularios', detail: forms ? plural(forms, 'dato guardado', 'datos guardados') : 'Nada guardado', on: true, count: forms, clear: 'Borrar' },
      { id: 'chats', title: 'Conversaciones con Michi', detail: `${plural(chats, 'conversación', 'conversaciones')} · se olvidan una a una en el chat`, on: true, count: chats, clear: '' },
      { id: 'notes', title: 'Tus notas de Memoria', detail: `${plural(notes, 'nota', 'notas')} · son tuyas, se borran desde Memoria`, on: true, count: notes, clear: '' },
    ],
  };
}

/** Olvidar una de las cosas de la lista. */
async function clear(id) {
  const done = {
    knowMe: () => d().knowMe().forgetAll(),
    timeline: () => d().timeline().forgetAll(),
    day: () => d().day().clearHistory(),
    clips: () => d().clipboard().clearClips(),
    forms: () => d().clearForms(),
  }[String(id)];
  if (!done) return { ok: false };
  const result = safe(done, false);
  return { ok: result !== false, view: await describe() };
}

function configureForTests(overrides) {
  deps = overrides ? { ...defaultDeps(), ...overrides } : null;
}

module.exports = { describe, clear, configureForTests };
