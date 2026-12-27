// =============================================================================
//  main/claude-connect-core.js — Los avisos de Michi dentro de settings.json de Claude Code
// -----------------------------------------------------------------------------
//  Poner, reconocer y quitar SOLO lo de Michi. Todo lo demás que tengas en ese
//  archivo (permisos, otros hooks, comentarios de otras apps…) queda igual.
//  Sin Electron ni disco: se prueba en test/claude-connect.test.js.
// =============================================================================

const MINE = /^http:\/\/127\.0\.0\.1:\d+\/claude$/;

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const isMine = (hook) => hook?.type === 'http' && MINE.test(String(hook.url || ''));

/** Lee el archivo tal como lo guardan los editores (con o sin BOM). null: no es un JSON con llaves. */
function parseSettings(text) {
  const clean = String(text ?? '').replace(/^\uFEFF/, '');
  if (!clean.trim()) return {};
  try {
    const data = JSON.parse(clean);
    return isObject(data) ? data : null;
  } catch {
    return null;
  }
}

/** El mismo contenido sin nada de Michi. */
function withoutMichi(settings) {
  if (!isObject(settings.hooks)) return { ...settings };
  const hooks = {};
  for (const [event, groups] of Object.entries(settings.hooks)) {
    if (!Array.isArray(groups)) { hooks[event] = groups; continue; }
    const kept = [];
    for (const group of groups) {
      if (!Array.isArray(group?.hooks) || !group.hooks.some(isMine)) { kept.push(group); continue; }
      const others = group.hooks.filter((hook) => !isMine(hook));
      if (others.length) kept.push({ ...group, hooks: others });
    }
    if (kept.length || !groups.length) hooks[event] = kept;
  }
  const { hooks: _old, ...rest } = settings;
  return Object.keys(hooks).length ? { ...settings, hooks } : rest;
}

/** El mismo contenido con los avisos de Michi al día (los viejos de Michi se cambian, no se repiten). */
function withMichi(settings, config) {
  const clean = withoutMichi(settings);
  const hooks = isObject(clean.hooks) ? { ...clean.hooks } : {};
  for (const [event, groups] of Object.entries(config.hooks)) hooks[event] = [...(Array.isArray(hooks[event]) ? hooks[event] : []), ...groups];
  return { ...clean, hooks };
}

/** 'on' (al día) · 'old' (de Michi, pero con otra clave u otro puerto) · 'off' */
function connectionOf(settings, config) {
  const mine = (source, event) => (Array.isArray(source?.hooks?.[event]) ? source.hooks[event] : [])
    .flatMap((group) => (Array.isArray(group?.hooks) ? group.hooks : [])).filter(isMine);
  const found = Object.keys(isObject(settings?.hooks) ? settings.hooks : {}).some((event) => mine(settings, event).length);
  if (!found) return 'off';
  const same = Object.keys(config.hooks).every((event) => {
    const want = mine(config, event)[0];
    const have = mine(settings, event);
    return have.length === 1 && have[0].url === want.url && have[0].headers?.Authorization === want.headers.Authorization;
  });
  return same ? 'on' : 'old';
}

/** Ajustes tuyos de Claude Code que harían que no llegara nada: Michi lo dice, no los cambia. */
function blockedBy(settings, url) {
  if (settings?.disableAllHooks === true) return 'disabled';
  const allowed = settings?.allowedHttpHookUrls;
  if (!Array.isArray(allowed)) return '';
  const fits = allowed.some((pattern) => new RegExp(`^${String(pattern).split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`).test(url));
  return fits ? '' : 'urls';
}

/** Con la sangría que ya tenía el archivo. */
function serialize(settings, previousText = '') {
  const indent = /\n([ \t]+)"/.exec(previousText)?.[1] || '  ';
  return `${JSON.stringify(settings, null, indent)}\n`;
}

module.exports = { parseSettings, withMichi, withoutMichi, connectionOf, blockedBy, serialize };
