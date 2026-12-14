// =============================================================================
//  renderer/widgets/shortcuts.js — Widget Carpetas y apps
// -----------------------------------------------------------------------------
//  Descargas, Documentos y Escritorio siempre; detrás, las apps que fijas
//  desde la paleta (Ctrl+K → «Fijar … en Accesos»), como mucho 8.
//  1x1: 4 huecos. 2x1: 8 huecos con el nombre debajo.
//  Main comprueba cada cosa antes de abrirla (main/island-search.js).
// =============================================================================

import { $ } from '../modules/utils.js';
import { state } from '../modules/state.js';

const widget = $('home-shortcuts');
const grid = $('home-shortcuts-grid');
const FOLDERS = [['downloads', 'Descargas'], ['documents', 'Documentos'], ['desktop', 'Escritorio']];
const SLOTS = { '1x1': 4, '2x1': 8 };
const SVG_NS = 'http://www.w3.org/2000/svg';

/** Lo que se dibuja, en orden: carpetas y luego apps fijadas. */
export function shortcutItems(pinned, size = '2x1') {
  const apps = Array.isArray(pinned) ? pinned.filter((app) => app && typeof app.name === 'string' && typeof app.appId === 'string') : [];
  const items = [
    ...FOLDERS.map(([id, label]) => ({ kind: 'folder', id, label })),
    ...apps.map((app) => ({ kind: 'app', id: app.appId, label: app.name })),
  ];
  return items.slice(0, SLOTS[size] || 8);
}

function initials(name) {
  const parts = String(name).replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(Boolean);
  return (parts.length > 1 ? parts[0][0] + parts[1][0] : (parts[0] || '?').slice(0, 2)).toUpperCase();
}

/** Un tono fijo por app (sale de su nombre), para que cada una tenga su color. */
export function appHue(name) {
  let hash = 0;
  for (const char of String(name)) hash = (hash * 31 + char.codePointAt(0)) % 360;
  return hash;
}

function createItem(item) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'shortcut-item';
  button.dataset.kind = item.kind;
  if (item.kind === 'folder') button.dataset.folder = item.id;
  else button.style.setProperty('--shortcut-hue', String(appHue(item.label)));
  button.title = item.kind === 'folder' ? `Abrir ${item.label}` : `Abrir ${item.label}`;
  const badge = document.createElement('span');
  badge.className = 'shortcut-badge';
  if (item.kind === 'folder') {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS(SVG_NS, 'use');
    use.setAttribute('href', '#i-folder');
    svg.append(use);
    badge.append(svg);
  } else {
    badge.textContent = initials(item.label);
  }
  const name = document.createElement('span');
  name.className = 'shortcut-name';
  name.textContent = item.label;
  button.append(badge, name);
  button.addEventListener('click', (event) => {
    event.stopPropagation(); // abrir algo no cuenta como tocar el widget
    if (item.kind === 'folder') void window.notch.search?.openFolder(item.id);
    else void window.notch.search?.openApp(item.id);
  });
  return button;
}

let drawn = '';

function render() {
  if (!widget || !grid) return;
  const size = widget.dataset.size || '2x1';
  const items = shortcutItems(state.settings?.pinnedApps, size);
  const key = `${size}|${items.map((item) => item.id).join(',')}`;
  if (key === drawn) return;
  drawn = key;
  grid.replaceChildren(...items.map(createItem));
}

export const shortcutsWidget = {
  type: 'shortcuts',
  name: 'Carpetas y apps',
  description: 'Descargas, Documentos y las apps que fijes',
  icon: 'i-folder',
  accent: 'var(--info)',
  sizes: ['2x1', '1x1'],
  goto: null,
  init() {
    window.notch.onSettingsChange?.(() => render());
  },
  render: () => render(),
  news: () => [],
};
