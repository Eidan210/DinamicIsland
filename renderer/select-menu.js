// =============================================================================
//  renderer/select-menu.js — menús desplegables con el estilo nuevo
// -----------------------------------------------------------------------------
//  Windows dibuja los <select> con su lista azul de siempre. Aquí cada <select>
//  visible se queda en la página (guarda el valor y avisa con «change» como
//  antes), pero se ve y se usa un botón propio que abre un menú como el «Más» de
//  la isla: fondo oscuro translúcido, esquinas redondas, un resaltado que sigue
//  al puntero, la marca en la opción elegida y una animación corta al abrir.
//  Funciona con el ratón y con el teclado (flechas, Intro, Esc y Tab).
// =============================================================================

const SVG = 'http://www.w3.org/2000/svg';
const enhanced = new WeakMap();
let open = null; // { select, button, menu, items, index, close }

function svgIcon(d, cls) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  if (cls) svg.setAttribute('class', cls);
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', d);
  svg.append(path);
  return svg;
}

function labelOf(select) {
  const option = select.selectedOptions?.[0] || select.options[select.selectedIndex];
  return option ? option.textContent.trim() : '';
}

function sync(select) {
  const entry = enhanced.get(select);
  if (!entry) return;
  const { button, text } = entry;
  text.textContent = labelOf(select) || '—';
  button.disabled = select.disabled;
  // si el <select> se esconde (o su caja), el botón también
  button.hidden = select.hidden || select.dataset.pills === 'true';
  button.title = text.textContent;
}

/** Cambiar el valor desde el código también actualiza el botón. */
function watchValue(select) {
  for (const prop of ['value', 'selectedIndex']) {
    const desc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, prop);
    if (!desc?.set) continue;
    Object.defineProperty(select, prop, {
      configurable: true,
      get() { return desc.get.call(this); },
      set(v) { desc.set.call(this, v); sync(this); },
    });
  }
}

function closeMenu({ focus = true, instant = false } = {}) {
  if (!open) return;
  const { menu, button } = open;
  open = null;
  button.setAttribute('aria-expanded', 'false');
  button.classList.remove('is-open');
  window.removeEventListener('pointerdown', onOutside, true);
  window.removeEventListener('click', onOutside, true);
  window.removeEventListener('blur', onBlur);
  window.removeEventListener('resize', onBlur);
  document.removeEventListener('scroll', onScroll, true);
  if (instant) menu.remove();
  else {
    menu.classList.remove('is-open');
    menu.classList.add('is-closing');
    setTimeout(() => menu.remove(), 140);
  }
  if (focus) button.focus({ preventScroll: true });
}

function onOutside(event) {
  if (!open) return;
  if (open.menu.contains(event.target) || open.button.contains(event.target)) return;
  closeMenu({ focus: false });
}
function onBlur() { closeMenu({ focus: false, instant: true }); }
function onScroll(event) { if (open && !open.menu.contains(event.target)) closeMenu({ focus: false, instant: true }); }

function moveHighlight(index, { scroll = true } = {}) {
  if (!open) return;
  const { items, hl, list } = open;
  if (!items.length) return;
  const i = Math.max(0, Math.min(items.length - 1, index));
  open.index = i;
  const el = items[i];
  items.forEach((it, k) => it.classList.toggle('is-active', k === i));
  hl.style.transform = `translateY(${el.offsetTop}px)`;
  hl.style.height = `${el.offsetHeight}px`;
  hl.style.opacity = '1';
  if (scroll) {
    const top = el.offsetTop, bottom = top + el.offsetHeight;
    if (top < list.scrollTop) list.scrollTop = top - 4;
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight + 4;
  }
}

function choose(select, option) {
  if (!option || option.disabled) return;
  if (select.value !== option.value) {
    select.value = option.value;
    select.dispatchEvent(new Event('input', { bubbles: true }));
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }
  sync(select);
  closeMenu();
}

function openMenu(select, button) {
  if (open) closeMenu({ focus: false, instant: true });
  const menu = document.createElement('div');
  menu.className = 'mi-menu';
  menu.setAttribute('role', 'listbox');
  menu.setAttribute('aria-label', button.getAttribute('aria-label') || '');
  const list = document.createElement('div');
  list.className = 'mi-menu-list';
  const hl = document.createElement('div');
  hl.className = 'mi-menu-hl';
  list.append(hl);
  const items = [];
  const addOption = (option) => {
    if (option.hidden) return;
    const item = document.createElement('div');
    item.className = 'mi-menu-item';
    item.setAttribute('role', 'option');
    const selected = option.selected;
    item.setAttribute('aria-selected', String(selected));
    if (option.disabled) item.setAttribute('aria-disabled', 'true');
    const check = svgIcon('M5 12.5l4.2 4.2L19 7', 'mi-menu-check');
    if (!selected) check.style.visibility = 'hidden';
    const span = document.createElement('span');
    span.textContent = option.textContent.trim();
    item.append(check, span);
    item.addEventListener('pointermove', () => { const k = items.indexOf(item); if (k !== open?.index) moveHighlight(k, { scroll: false }); });
    item.addEventListener('click', () => choose(select, option));
    list.append(item);
    items.push(item);
  };
  for (const child of select.children) {
    if (child.tagName === 'OPTGROUP') {
      const head = document.createElement('div');
      head.className = 'mi-menu-group';
      head.textContent = child.label;
      list.append(head);
      for (const option of child.children) addOption(option);
    } else if (child.tagName === 'OPTION') addOption(child);
  }
  menu.append(list);
  document.body.append(menu);

  // dónde abrir: debajo del botón (o encima si no cabe), alineado a su borde derecho
  const r = button.getBoundingClientRect();
  const vw = window.innerWidth, vh = window.innerHeight;
  const width = Math.min(Math.max(r.width + 24, menu.offsetWidth, 180), vw - 16);
  menu.style.minWidth = `${width}px`;
  const mh = Math.min(menu.offsetHeight, 320);
  const below = vh - r.bottom - 8, above = r.top - 8;
  const up = below < mh && above > below;
  const left = Math.max(8, Math.min(vw - width - 8, r.right - width));
  menu.style.left = `${left}px`;
  if (up) { menu.style.bottom = `${vh - r.top + 6}px`; menu.classList.add('is-up'); }
  else menu.style.top = `${r.bottom + 6}px`;
  list.style.maxHeight = `${Math.max(120, Math.min(320, (up ? above : below) - 8))}px`;

  open = { select, button, menu, list, hl, items, index: -1 };
  button.setAttribute('aria-expanded', 'true');
  button.classList.add('is-open');
  const current = items.findIndex((it) => it.getAttribute('aria-selected') === 'true');
  moveHighlight(current >= 0 ? current : 0);
  requestAnimationFrame(() => menu.classList.add('is-open'));
  window.addEventListener('pointerdown', onOutside, true);
  window.addEventListener('click', onOutside, true);
  window.addEventListener('blur', onBlur);
  window.addEventListener('resize', onBlur);
  document.addEventListener('scroll', onScroll, true);
}

function onKey(event, select, button) {
  const key = event.key;
  if (!open || open.select !== select) {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(key)) { event.preventDefault(); openMenu(select, button); }
    return;
  }
  const options = [...select.options].filter((o) => !o.hidden);
  if (key === 'ArrowDown') { event.preventDefault(); moveHighlight(open.index + 1); }
  else if (key === 'ArrowUp') { event.preventDefault(); moveHighlight(open.index - 1); }
  else if (key === 'Home') { event.preventDefault(); moveHighlight(0); }
  else if (key === 'End') { event.preventDefault(); moveHighlight(open.items.length - 1); }
  else if (key === 'Enter' || key === ' ') { event.preventDefault(); choose(select, options[open.index]); }
  else if (key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeMenu(); }
  else if (key === 'Tab') closeMenu({ focus: false });
}

function enhance(select) {
  if (enhanced.has(select) || select.multiple || select.size > 1 || select.dataset.native === 'true') return;
  // los que ya tienen su propio control (píldoras, el selector de IA rápida) o están escondidos a propósito
  if (select.dataset.pills === 'true' || select.classList.contains('choice-pills-source') || select.id === 'ai-quick-provider') return;
  if (select.hidden && !select.closest('[hidden]')) return;
  if (select.style.display === 'none' || (select.isConnected && getComputedStyle(select).display === 'none' && !select.closest('[hidden]'))) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `mi-select ${select.className.split(/\s+/).filter(Boolean).map((c) => `mi-select--${c}`).join(' ')}`.trim();
  button.setAttribute('aria-haspopup', 'listbox');
  button.setAttribute('aria-expanded', 'false');
  const labelled = select.getAttribute('aria-label') || (select.id && document.querySelector(`label[for="${CSS.escape(select.id)}"]`)?.textContent.trim()) || '';
  if (labelled) button.setAttribute('aria-label', labelled);
  const text = document.createElement('span');
  text.className = 'mi-select-text';
  button.append(text, svgIcon('M7 10l5 5 5-5', 'mi-select-chevron'));
  select.classList.add('mi-select-native');
  select.tabIndex = -1;
  select.setAttribute('aria-hidden', 'true');
  select.after(button);
  // la etiqueta «for» del select ahora abre el menú
  if (select.id) document.querySelectorAll(`label[for="${CSS.escape(select.id)}"]`).forEach((label) => label.addEventListener('click', (e) => { e.preventDefault(); button.focus(); }));
  enhanced.set(select, { button, text });
  watchValue(select);
  button.addEventListener('click', () => { if (open?.select === select) closeMenu(); else openMenu(select, button); });
  button.addEventListener('keydown', (e) => onKey(e, select, button));
  select.addEventListener('change', () => sync(select));
  new MutationObserver(() => sync(select)).observe(select, { childList: true, attributes: true, attributeFilter: ['disabled', 'hidden'] });
  sync(select);
}

/** Viste todos los <select> de la página (y los que aparezcan después). */
export function initSelectMenus(root = document.body, { watch = true } = {}) {
  if (!root) return;
  root.querySelectorAll('select').forEach(enhance);
  // la isla cambia su HTML a cada rato (letras, reloj…): ahí no se vigila el árbol entero
  if (!watch) return;
  new MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node.nodeType !== 1) continue;
        if (node.tagName === 'SELECT') enhance(node);
        else node.querySelectorAll?.('select').forEach(enhance);
      }
    }
  }).observe(root, { childList: true, subtree: true });
}
