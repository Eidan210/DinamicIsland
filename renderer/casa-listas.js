// =============================================================================
//  renderer/casa-listas.js — Ajustes que antes había que saber escribir
// -----------------------------------------------------------------------------
//  El campo de texto de siempre sigue ahí (guarda lo mismo, con su «change»),
//  pero no se ve: encima va algo que se elige.
//   · listas para el modelo de Gemini y los idiomas, con «Otro…» por si acaso;
//   · ciudades para los relojes, buscándolas por su nombre;
//   · atajos que se graban pulsando las teclas.
// =============================================================================

import { geminiName } from './modelos.js';

const $ = (id) => document.getElementById(id);

/** Llama a `run` cada vez que el código escribe en el campo (al cargar tus ajustes). */
function onValue(input, run) {
  const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  Object.defineProperty(input, 'value', {
    configurable: true,
    get() { return desc.get.call(this); },
    set(v) { desc.set.call(this, v); run(); },
  });
}
const save = (input, value) => {
  if (input.value === value) return;
  input.value = value;
  input.dispatchEvent(new Event('change', { bubbles: true }));
};
const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
};

// -----------------------------------------------------------------------------
//  Listas
// -----------------------------------------------------------------------------
const languageName = (code) => {
  try {
    const name = new Intl.DisplayNames('es', { type: 'language', languageDisplay: 'standard' }).of(code);
    return name.charAt(0).toUpperCase() + name.slice(1);
  } catch { return code; }
};
const LANGS = ['es', 'en', 'pt', 'fr', 'it', 'de'];
export const LISTS = {
  'setting-geminiModel': () => [
    ['', 'Automático'],
    ['flash-lite', 'Gemini CLI: Flash Lite'],
    ['flash', 'Gemini CLI: Flash'],
    ['pro', 'Gemini CLI: Pro'],
  ],
  'setting-ocrLanguage': () => [['auto', 'Automático, el de tu Windows'], ...LANGS.map((code) => [code, languageName(code)])],
  'setting-voiceLanguage': () => LANGS.map((code) => [code, languageName(code)]),
  'setting-locale': () => ['es-CO', 'es-ES', 'es-MX', 'es-AR', 'es-CL', 'es-PE', 'es-US', 'en-US', 'en-GB', 'pt-BR', 'fr-FR', 'it-IT', 'de-DE'].map((code) => [code, languageName(code)]),
};
/** Los de tu Antigravity (main/agy-modelos.js), con nombres que se entienden. */
export const geminiChoices = (models = []) => {
  const [auto, ...cli] = LISTS['setting-geminiModel']();
  return [auto, ...models.map(({ id }) => [id, geminiName(id)]).filter(([, name]) => name), ...cli];
};
const OTHER = '\u0000otro';

function buildList(id, options, { other = true } = {}) {
  const input = $(id);
  if (!input) return;
  const wrap = el('span', 'select-wrap');
  const select = el('select', 'select-field');
  select.id = `${id}-lista`;
  select.setAttribute('aria-label', document.querySelector(`label[for="${id}"]`)?.textContent.trim() || '');
  const add = (value, text) => { const o = el('option', '', text); o.value = value; select.append(o); return o; };
  options.forEach(([value, text]) => add(value, text));
  const custom = other ? add(OTHER, 'Otro…') : null;
  wrap.append(select);
  input.before(wrap);
  input.hidden = true;
  const sync = () => {
    if (document.activeElement === input && !input.hidden) return; // lo estás escribiendo
    const value = input.value;
    const shown = id === 'setting-geminiModel' ? geminiName(value) || value : id === 'setting-locale' ? languageName(value) : value;
    if (![...select.options].some((o) => o.value === value)) {
      const o = el('option', '', shown); // lo que ya tenías puesto se queda
      o.value = value;
      if (custom) custom.before(o); else select.append(o);
    }
    select.value = value;
    input.hidden = true;
  };
  onValue(input, sync);
  sync();
  select.addEventListener('change', (event) => {
    event.stopPropagation();
    if (select.value === OTHER) { input.hidden = false; input.focus(); input.select(); return; }
    input.hidden = true;
    save(input, select.value);
  });
  input.addEventListener('blur', () => { if (!input.hidden) requestAnimationFrame(sync); });
  input.addEventListener('keydown', (event) => { if (event.key === 'Enter') input.blur(); });
  /** Otra lista de opciones, sin tocar lo elegido. */
  return (next) => {
    for (const option of [...select.options]) if (option !== custom) option.remove();
    for (const [value, text] of next) { const o = el('option', '', text); o.value = value; if (custom) custom.before(o); else select.append(o); }
    sync();
  };
}

/** Los modelos de Gemini y de Claude, al día (llegan con el estado de «Tus IAs»). */
function followModels(setGemini) {
  const claude = $('setting-claudeModel');
  let last = '';
  const learn = (ia) => {
    const text = JSON.stringify(ia?.models || null);
    if (!ia?.models || text === last) return;
    last = text;
    setGemini?.(geminiChoices(ia.models.gemini));
    if (!claude) return;
    for (const option of claude.options) if (ia.models.claude[option.value]) option.textContent = `Claude ${ia.models.claude[option.value]}`;
    claude.value = claude.value; // el botón que se ve copia el texto al ponerle valor
  };
  window.notch?.ia?.onChange(learn);
  void window.notch?.ia?.getState().then(learn).catch(() => {});
}

// -----------------------------------------------------------------------------
//  Relojes del mundo: escribes una ciudad y la eliges
// -----------------------------------------------------------------------------
const CITIES = {
  Bogotá: 'America/Bogota', Bucaramanga: 'America/Bogota', Medellín: 'America/Bogota', Cali: 'America/Bogota', 'Ciudad de México': 'America/Mexico_City', Lima: 'America/Lima', Quito: 'America/Guayaquil',
  Caracas: 'America/Caracas', 'Santiago de Chile': 'America/Santiago', 'Buenos Aires': 'America/Argentina/Buenos_Aires', Montevideo: 'America/Montevideo', Asunción: 'America/Asuncion', 'La Paz': 'America/La_Paz',
  Panamá: 'America/Panama', 'San José de Costa Rica': 'America/Costa_Rica', Guatemala: 'America/Guatemala', 'Santo Domingo': 'America/Santo_Domingo', 'La Habana': 'America/Havana', 'São Paulo': 'America/Sao_Paulo', 'Río de Janeiro': 'America/Sao_Paulo',
  'Nueva York': 'America/New_York', Miami: 'America/New_York', Chicago: 'America/Chicago', Denver: 'America/Denver', 'Los Ángeles': 'America/Los_Angeles', 'San Francisco': 'America/Los_Angeles', Toronto: 'America/Toronto', Vancouver: 'America/Vancouver',
  Madrid: 'Europe/Madrid', Barcelona: 'Europe/Madrid', Lisboa: 'Europe/Lisbon', Londres: 'Europe/London', Dublín: 'Europe/Dublin', París: 'Europe/Paris', Bruselas: 'Europe/Brussels', Ámsterdam: 'Europe/Amsterdam', Berlín: 'Europe/Berlin',
  Zúrich: 'Europe/Zurich', Roma: 'Europe/Rome', Milán: 'Europe/Rome', Viena: 'Europe/Vienna', Praga: 'Europe/Prague', Varsovia: 'Europe/Warsaw', Estocolmo: 'Europe/Stockholm', Oslo: 'Europe/Oslo', Copenhague: 'Europe/Copenhagen', Helsinki: 'Europe/Helsinki',
  Atenas: 'Europe/Athens', Estambul: 'Europe/Istanbul', Kiev: 'Europe/Kiev', Moscú: 'Europe/Moscow', 'El Cairo': 'Africa/Cairo', Nairobi: 'Africa/Nairobi', Johannesburgo: 'Africa/Johannesburg', Casablanca: 'Africa/Casablanca',
  Dubái: 'Asia/Dubai', Riad: 'Asia/Riyadh', Jerusalén: 'Asia/Jerusalem', Bombay: 'Asia/Kolkata', 'Nueva Delhi': 'Asia/Kolkata', Bangkok: 'Asia/Bangkok', Singapur: 'Asia/Singapore', 'Hong Kong': 'Asia/Hong_Kong', Pekín: 'Asia/Shanghai', Shanghái: 'Asia/Shanghai',
  Seúl: 'Asia/Seoul', Tokio: 'Asia/Tokyo', Manila: 'Asia/Manila', Yakarta: 'Asia/Jakarta', Sídney: 'Australia/Sydney', Melbourne: 'Australia/Melbourne', Auckland: 'Pacific/Auckland', Honolulu: 'Pacific/Honolulu',
};
const plain = (text) => String(text).normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
const zoneTail = (zone) => zone.split('/').pop().replace(/_/g, ' ');

/** Ciudades que casan con lo escrito: [nombre, zona]. Primero las que empiezan igual. */
export function findCities(query, zones = [], limit = 6) {
  const q = plain(query);
  if (!q) return [];
  const out = [];
  const seen = new Set();
  const push = (name, zone) => { const key = plain(name) + zone; if (!seen.has(key)) { seen.add(key); out.push([name, zone]); } };
  const known = Object.entries(CITIES).filter(([name, zone]) => plain(name).includes(q) || plain(zone) === q);
  known.sort((a, b) => Number(!plain(a[0]).startsWith(q)) - Number(!plain(b[0]).startsWith(q)));
  known.forEach(([name, zone]) => push(name, zone));
  const used = new Set(known.map(([, zone]) => zone));
  for (const zone of zones) if (!used.has(zone) && plain(zoneTail(zone)).includes(q)) push(zoneTail(zone), zone);
  return out.slice(0, limit);
}
/** El nombre con el que se enseña una zona guardada. */
export const cityName = (zone) => Object.entries(CITIES).find(([, z]) => z === zone)?.[0] || zoneTail(zone);

function buildClocks() {
  const input = $('setting-worldClockCities');
  if (!input) return;
  const row = input.closest('.form-group');
  const label = row?.querySelector('label');
  if (label) label.textContent = 'Relojes del mundo';
  row?.classList.add('mi-row-tall');
  input.hidden = true;
  const box = el('div', 'mi-clocks');
  const chips = el('div', 'mi-chips');
  const find = el('input', 'input-text');
  find.type = 'text';
  find.id = 'world-clock-find';
  find.placeholder = 'Añade una ciudad';
  find.autocomplete = 'off';
  find.spellcheck = false;
  find.setAttribute('aria-label', 'Añadir una ciudad a los relojes del mundo');
  if (label) label.htmlFor = find.id;
  const list = el('div', 'mi-suggest');
  list.hidden = true;
  box.append(chips, find, list);
  input.after(box);
  const zones = () => input.value.split(',').map((z) => z.trim()).filter(Boolean);
  const time = (zone) => { try { return new Intl.DateTimeFormat('es', { timeZone: zone, hour: 'numeric', minute: '2-digit' }).format(new Date()); } catch { return ''; } };
  const render = () => {
    const now = zones();
    chips.replaceChildren(...now.map((zone) => {
      const chip = el('span', 'mi-chip');
      chip.append(el('strong', '', cityName(zone)), el('span', '', time(zone)));
      const off = el('button', '', '×');
      off.type = 'button';
      off.setAttribute('aria-label', `Quitar ${cityName(zone)}`);
      off.addEventListener('click', () => save(input, zones().filter((z) => z !== zone).join(', ')));
      chip.append(off);
      return chip;
    }));
    chips.hidden = !now.length;
    find.disabled = now.length >= 4;
    find.placeholder = now.length >= 4 ? 'Ya tienes cuatro' : 'Añade una ciudad';
  };
  let supported = null;
  const suggest = () => {
    supported ||= Intl.supportedValuesOf?.('timeZone') || [];
    const found = findCities(find.value, supported).filter(([, zone]) => !zones().includes(zone));
    list.replaceChildren(...found.map(([name, zone]) => {
      const b = el('button');
      b.type = 'button';
      b.append(el('strong', '', name), el('span', '', time(zone)));
      b.addEventListener('mousedown', (event) => event.preventDefault()); // el campo no pierde el foco antes del clic
      b.addEventListener('click', () => { find.value = ''; list.hidden = true; save(input, [...zones(), zone].join(', ')); });
      return b;
    }));
    if (find.value.trim() && !found.length) list.append(el('p', '', 'No encuentro esa ciudad. Prueba con la capital o una grande cercana.'));
    list.hidden = !list.children.length;
  };
  find.addEventListener('input', suggest);
  find.addEventListener('blur', () => { list.hidden = true; });
  find.addEventListener('focus', suggest);
  find.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); list.querySelector('button')?.click(); }
    if (event.key === 'Escape' && !list.hidden) { event.stopPropagation(); list.hidden = true; }
  });
  onValue(input, render);
  render();
  setInterval(() => { if (!document.hidden && box.offsetParent) render(); }, 20000);
}

// -----------------------------------------------------------------------------
//  Atajos: tocas y pulsas las teclas
// -----------------------------------------------------------------------------
const CODES = {
  Space: 'Space', Enter: 'Enter', NumpadEnter: 'Enter', Tab: 'Tab', Backspace: 'Backspace', Delete: 'Delete', Insert: 'Insert', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown',
  ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', PrintScreen: 'PrintScreen',
};
/** La combinación pulsada como la entiende Electron («Control+Alt+T»), '' si aún solo hay modificadores. */
export function acceleratorOf(event) {
  const mods = [event.ctrlKey && 'Control', event.altKey && 'Alt', event.shiftKey && 'Shift', event.metaKey && 'Super'].filter(Boolean);
  const code = event.code || '';
  // letras y números por su sitio en el teclado: con Ctrl+Alt, la Q del teclado latino escribe @
  const key = /^Key([A-Z])$/.exec(code)?.[1] || /^Digit(\d)$/.exec(code)?.[1]
    || (/^Numpad(\d)$/.exec(code) ? `num${code.slice(6)}` : '') || (/^F([1-9]|1\d|2[0-4])$/.test(code) ? code : '') || CODES[code]
    || (/^[!-~]$/.test(event.key || '') && event.key !== '+' ? event.key : '');
  if (!key) return { mods, value: '' };
  return { mods, value: [...mods, key].join('+') };
}
const solo = (value) => /^F\d+$/.test(value); // F1…F24 valen sin nada más
const strong = (mods) => mods.some((m) => m !== 'Shift');
const KEY_NAMES = { Control: 'Ctrl', CommandOrControl: 'Ctrl', CmdOrCtrl: 'Ctrl', Shift: 'Mayús', Super: 'Win', Space: 'Espacio', Up: '↑', Down: '↓', Left: '←', Right: '→', Enter: 'Intro', Delete: 'Supr', PageUp: 'Re Pág', PageDown: 'Av Pág' };
export const keyNames = (value) => String(value || '').split('+').filter(Boolean).map((key) => KEY_NAMES[key] || key);
const canonical = (value) => keyNames(value).map((key) => key.toLowerCase()).sort().join('+');

function buildShortcuts() {
  const SELECTOR = '.shortcut-settings input, #setting-translateShortcut';
  const fields = [];
  const nameOf = (input) => document.querySelector(`label[for="${CSS.escape(input.id)}"]`)?.textContent.trim() || 'otra acción';
  let active = null;
  const add = (input) => {
    if (fields.includes(input)) return;
    fields.push(input);
    input.closest('.form-group')?.classList.add('mi-row-keys');
    input.hidden = true;
    const box = el('div', 'mi-keys');
    const button = el('button', 'mi-keys-main');
    button.type = 'button';
    const clear = el('button', 'mi-keys-clear', '×');
    clear.type = 'button';
    clear.setAttribute('aria-label', `Quitar el atajo de ${nameOf(input)}`);
    const say = el('p', 'mi-keys-say');
    say.setAttribute('role', 'status');
    say.hidden = true;
    box.append(clear, button);
    input.after(box, say);
    const caps = (names) => button.replaceChildren(...names.map((name) => el('kbd', '', name)));
    const render = () => {
      const names = keyNames(input.value);
      if (names.length) caps(names); else button.replaceChildren(el('span', '', 'Sin atajo'));
      button.setAttribute('aria-label', `${nameOf(input)}: ${names.join(' + ') || 'sin atajo'}. Pulsa para cambiarlo`);
      clear.hidden = input.required || !names.length;
    };
    const tell = (text) => { say.textContent = text; say.hidden = !text; };
    const stop = () => {
      if (active?.input !== input) return;
      active = null;
      clearTimeout(timer);
      box.dataset.recording = 'false';
      void window.notch?.recordShortcut?.(false);
      render();
    };
    let timer = 0;
    const start = () => {
      active?.stop();
      active = { input, stop };
      tell('');
      box.dataset.recording = 'true';
      button.replaceChildren(el('span', '', 'Pulsa las teclas…'));
      // mientras grabas, los atajos de Michi descansan: si no, Ctrl+Alt+T abriría la isla en vez de grabarse
      void window.notch?.recordShortcut?.(true);
      timer = setTimeout(stop, 15000);
    };
    button.addEventListener('click', () => { if (active?.input === input) stop(); else start(); });
    button.addEventListener('blur', stop);
    button.addEventListener('keydown', (event) => {
      if (active?.input !== input) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      const { mods, value } = acceleratorOf(event);
      if (!mods.length && event.key === 'Escape') { stop(); return; }
      if (!mods.length && (event.key === 'Backspace' || event.key === 'Delete') && !input.required) { stop(); save(input, ''); return; }
      if (!value) { caps([...mods.map((m) => KEY_NAMES[m] || m), '…']); return; }
      if (!strong(mods) && !solo(value)) { tell('Tiene que llevar Ctrl, Alt o Win para no estorbar al escribir.'); return; }
      const twin = fields.find((other) => other !== input && canonical(other.value) === canonical(value));
      if (twin) { tell(`Esa ya la usa «${nameOf(twin)}». Prueba con otra.`); return; }
      stop();
      tell('');
      save(input, value);
    });
    button.addEventListener('keyup', (event) => {
      if (active?.input !== input) return;
      const { mods } = acceleratorOf(event);
      if (!mods.length) button.replaceChildren(el('span', '', 'Pulsa las teclas…'));
      else caps([...mods.map((m) => KEY_NAMES[m] || m), '…']);
    });
    clear.addEventListener('click', () => { tell(''); save(input, ''); });
    onValue(input, () => { if (active?.input !== input) render(); });
    document.querySelectorAll(`label[for="${CSS.escape(input.id)}"]`).forEach((label) => label.addEventListener('click', (event) => { event.preventDefault(); button.focus(); }));
    render();
  };
  const scan = () => document.querySelectorAll(SELECTOR).forEach(add);
  scan();
  // los atajos de cada página los pinta casa-clawd.js cuando ya sabe qué páginas hay
  const pages = $('page-shortcuts');
  if (pages) new MutationObserver(scan).observe(pages, { childList: true, subtree: true });
  window.addEventListener('blur', () => active?.stop());
}

export function initCasaListas() {
  const update = {};
  for (const [id, options] of Object.entries(LISTS)) update[id] = buildList(id, options(), { other: id !== 'setting-locale' });
  followModels(update['setting-geminiModel']);
  buildClocks();
  buildShortcuts();
}
