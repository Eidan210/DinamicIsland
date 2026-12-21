// =============================================================================
//  main/plus/translate-sel.js — Traductor por selección (Premium)
// -----------------------------------------------------------------------------
//  Seleccionas un texto en cualquier app y pulsas el atajo (Ctrl+Alt+R): la
//  isla se abre con la traducción. «Reemplazar» la pega en lugar del texto
//  seleccionado y «Copiar» la deja en el portapapeles. Traduce con el mismo
//  proveedor que el traductor de Notch (Qwen3 en tu equipo, si lo elegiste).
//  Tu portapapeles se restaura después de leer la selección.
// =============================================================================

'use strict';

const core = require('./translate-sel-core');

let deps = null;
function defaultDeps() {
  return {
    premium: () => { try { return require('../edition').isPremiumEdition(); } catch { return false; } },
    settings: () => require('../state').state.settings || {},
    readClipboard: () => require('../clip-io').readText(), // async en Electron 44
    writeClipboard: (text) => require('electron').clipboard.writeText(String(text)),
    copySelection: () => require('../helper').sendToHelper('copy-selection'),
    paste: () => require('../helper').sendToHelper('paste-to-app'),
    translate: (payload) => require('../ai-translate').translateText(payload),
    cancel: () => require('../ai-translate').cancelTranslation(),
    expand: () => require('../window').setExpanded(true),
    collapse: () => require('../window').setExpanded(false, { restoreFocus: false }),
    addNotice: require('../notices').addNotice,
    send: (channel, value) => { try { require('../bridge').sendToRenderer(channel, value); } catch { } },
    wait: (ms) => new Promise(resolve => setTimeout(resolve, ms)),
  };
}
function d() {
  if (!deps) deps = defaultDeps();
  return deps;
}

let current = { phase: 'idle' };
let seq = 0;
let busy = false;

function publish(next) {
  current = next;
  d().send('plus:translate-sel', current);
  return current;
}

function describe() {
  return { premium: d().premium(), shortcut: d().settings().translateShortcut || '', target: core.cleanTarget(d().settings().translateTarget), ...current };
}

/** Lee lo seleccionado con Ctrl+C y deja el portapapeles como estaba. */
async function grabSelection() {
  let original = '';
  try { original = (await d().readClipboard()) || ''; } catch { }
  try { await d().writeClipboard(''); } catch { }
  d().copySelection();
  let selected = '';
  for (let tries = 0; tries < 4 && !selected; tries += 1) {
    await d().wait(70);
    try { selected = (await d().readClipboard()) || ''; } catch { }
  }
  try { d().writeClipboard(original); } catch { }
  return selected;
}

async function translate(original, to, cut) {
  const mine = ++seq;
  publish({ phase: 'translating', original, cut, to });
  const result = await d().translate({ text: original, from: 'auto', to }).catch(error => ({ ok: false, error: error.message }));
  if (mine !== seq || result?.cancelled) return current;
  if (!result?.ok || !String(result.text || '').trim()) {
    return publish({ phase: 'error', original, cut, to, error: result?.error || 'No se pudo traducir el texto.' });
  }
  return publish({
    phase: 'done', original, cut, to,
    translation: String(result.text).trim(),
    from: result.detectedLanguage || '',
    fromLabel: result.detectedLabel || '',
    providerLabel: result.providerLabel || '',
  });
}

/** El atajo: lee la selección, abre la isla y traduce. */
async function run() {
  if (busy) return current;
  if (!d().premium()) {
    d().addNotice({ key: 'translate-sel', kind: 'info', tone: 'info', title: 'Traductor por selección', text: 'Es parte de Michi Premium.', alert: true });
    return current;
  }
  busy = true;
  try {
    const { text, cut } = core.cleanSelection(await grabSelection());
    if (!text) {
      d().addNotice({ key: 'translate-sel', kind: 'info', tone: 'info', variant: 'notch-drop', title: 'No vi texto seleccionado', text: 'Selecciona un texto en cualquier app y vuelve a pulsar el atajo.', alert: true });
      return current;
    }
    d().expand();
    return await translate(text, core.pickTarget(text, d().settings().translateTarget), cut);
  } finally {
    busy = false;
  }
}

/** Traduce lo mismo a otro idioma (el selector del panel). */
async function retarget(to) {
  if (!d().premium() || !current.original) return current;
  const code = core.cleanTarget(to);
  return translate(current.original, code === 'auto' ? core.pickTarget(current.original, 'auto') : code, current.cut);
}

function copy() {
  if (current.phase !== 'done') return { ok: false };
  d().writeClipboard(current.translation);
  return { ok: true };
}

/** Pega la traducción donde estaba la selección y restaura tu portapapeles. */
async function replace() {
  if (current.phase !== 'done') return { ok: false, error: 'Aún no hay traducción.' };
  let original = '';
  try { original = (await d().readClipboard()) || ''; } catch { }
  await d().writeClipboard(current.translation);
  d().collapse();
  await d().wait(120);
  d().paste();
  await d().wait(700);
  try { d().writeClipboard(original); } catch { }
  return { ok: true };
}

function close() {
  seq += 1;
  try { d().cancel(); } catch { }
  current = { phase: 'idle' };
  return current;
}

function configureForTests(overrides) {
  deps = overrides ? { ...defaultDeps(), ...overrides } : null;
  current = { phase: 'idle' };
  busy = false;
}

module.exports = { run, retarget, copy, replace, close, describe, grabSelection, configureForTests };
