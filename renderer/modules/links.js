// =============================================================================
//  renderer/modules/links.js — Los links (pestaña Focus y widget de Home)
// -----------------------------------------------------------------------------
//  main.js nos manda nombre, inicial, color y logo de cada link (no las urls):
//  para abrir uno le decimos su número y main.js lo abre en tu navegador.
//  El logo (de Simple Icons) es un dibujo SVG de un solo color: va en blanco o
//  en negro sobre el círculo de su color. Sin logo, la inicial como siempre.
//  El widget de Home está en renderer/widgets/links.js.
// =============================================================================

import { $, animate } from './utils.js';
import { state } from './state.js';
import { getCurrentTab } from './tabs.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

const linksGrid = $('links-grid');
const linksEmpty = $('links-empty');
const search = $('links-search');
const editor = $('link-editor');
let query = '';
let editingId = '';
let editorToken = 0;
let selectedColor = '';
let saving = false;
let deleteArmed = false;
const ERRORS = { 'invalid-name': 'Escribe un nombre de hasta 80 caracteres.', 'invalid-url': 'Escribe una dirección web válida.', duplicate: 'Ya tienes un enlace con esa dirección.', full: 'Ya tienes 64 enlaces. Elimina uno para añadir otro.', 'invalid-file': 'No se pudo leer tu lista. Se ha conservado el archivo original.', 'not-found': 'Este enlace cambió. Cierra el editor y vuelve a abrirlo.', write: 'No se pudo guardar. Tus enlaces anteriores siguen disponibles.' };

let links = [];
const changeListeners = [];

/** Los links que hay ahora. */
export function getLinks() {
  return links;
}

/** Avisa a `listener()` cada vez que cambian los links (al guardar links.json). */
export function onLinksChange(listener) {
  changeListeners.push(listener);
}

/** Guarda la lista nueva y la dibuja. */
export function setLinks(newLinks) {
  links = Array.isArray(newLinks) ? newLinks : [];
  renderLinks();
  changeListeners.forEach((listener) => listener());
}

/** Pestaña Focus: todos los links. */
function renderLinks() {
  const needle = query.trim().toLocaleLowerCase();
  const visible = links.map((link,index)=>({link,index})).filter(({link})=>`${link.name} ${link.host}`.toLocaleLowerCase().includes(needle));
  linksGrid.replaceChildren(...visible.map(({link,index}) => createLinkButton(link, index)));
  linksEmpty.hidden = visible.length > 0;
  const linksEmptyText = $('links-empty-text') || linksEmpty;
  linksEmptyText.textContent = links.length ? 'No hay enlaces que coincidan. Prueba otro nombre.' : 'Tus sitios favoritos, a un toque. Añade tu primer enlace.';
  if ($('links-total')) $('links-total').textContent = links.length ? String(links.length) : '';
}

/** Botón redondo grande con el logo (o la inicial) y el nombre debajo (pestaña Focus). */
function createLinkButton(link, index) {
  const tile = document.createElement('div');
  tile.className = 'link-tile';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'link-btn';
  button.title = `${link.name} · ${link.host}`;
  paintLink(button, link, index);

  const circle = document.createElement('span');
  circle.className = 'link-circle';
  fillLinkCircle(circle, link);
  const name = document.createElement('span');
  name.className = 'link-name';
  name.textContent = link.name;
  const host = document.createElement('span');
  host.className = 'link-host';
  host.textContent = link.host;
  const text = document.createElement('span'); text.className = 'link-text'; text.append(name, host);
  button.append(circle, text);

  button.addEventListener('click', () => openLink(index, circle));
  tile.append(button);
  if (link.id) {
    const edit = document.createElement('button'); edit.type = 'button'; edit.className = 'link-edit';
    if (typeof document.createElementNS === 'function') {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('aria-hidden', 'true');
      const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
      use.setAttribute('href', '#i-compose');
      svg.appendChild(use);
      edit.appendChild(svg);
    }
    edit.title = `Editar ${link.name}`; edit.setAttribute('aria-label', `Editar ${link.name}`);
    edit.addEventListener('click', () => openEditor(link.id)); tile.append(edit);
  }
  return tile;
}

function showError(code) {
  const error = $('link-editor-error');
  error.textContent = ERRORS[code] || 'No se pudo completar el cambio. Vuelve a intentarlo.';
  error.hidden = false;
}

function chooseColor(color) {
  selectedColor = color;
  document.querySelectorAll('[data-link-color]').forEach(button => button.setAttribute('aria-pressed',String(button.dataset.linkColor === color)));
}

async function openEditor(id = '') {
  if (saving) return;
  const token = ++editorToken;
  editingId = id; deleteArmed = false;
  $('link-delete').textContent = 'Eliminar'; $('link-delete').hidden = !id;
  $('link-editor-title').textContent = id ? 'Editar enlace' : 'Nuevo enlace';
  $('link-editor-error').hidden = true;
  $('link-name').value = ''; $('link-url').value = ''; $('link-url').readOnly = false;
  chooseColor(''); editor.hidden = false;
  $('links-grid').inert = true; search.inert = true;
  $('link-save').disabled = Boolean(id);
  if (id) {
    try {
      const value = await window.notch.links.details(id);
      if (token !== editorToken || editor.hidden) return;
      if (!value) { showError('not-found'); return; }
      $('link-name').value = value.name; $('link-url').value = value.url; $('link-url').readOnly = value.local;
      chooseColor(value.color || ''); $('link-save').disabled = false;
    } catch { if (token === editorToken) showError('not-found'); return; }
  }
  if (state.isExpanded && getCurrentTab() === 'focus' && !editor.hidden) $('link-name').focus();
}

function closeEditor() {
  editorToken++; editor.hidden = true; $('links-grid').inert = false; search.inert = false;
  if (state.isExpanded && getCurrentTab() === 'focus') $('link-add').focus();
}

async function commitLink(remove = false) {
  if (saving) return;
  if (!remove && !editor.reportValidity()) return;
  const token = editorToken;
  saving = true; $('link-save').disabled = true; $('link-delete').disabled = true; $('link-editor-error').hidden = true;
  editor.querySelectorAll('input,[data-link-color]').forEach(input=>input.disabled=true);
  try {
    const result = remove ? await window.notch.links.remove(editingId) : await window.notch.links.save(editingId, { name: $('link-name').value, url: $('link-url').value, color: selectedColor });
    if (result?.ok) {
      if (result.links) setLinks(result.links);
      if (token === editorToken) closeEditor();
    } else if (token === editorToken) showError(result?.error);
  } catch { if (token === editorToken) showError('write'); }
  finally { saving = false; $('link-save').disabled = false; $('link-delete').disabled = false;editor.querySelectorAll('input,[data-link-color]').forEach(input=>input.disabled=false); }
}

/**
 * Pone dentro de `element` el logo del link (un <svg> con su dibujo) o, si
 * no tiene, su inicial. Siempre con createElementNS/textContent: nunca
 * innerHTML, así nada de links.json puede ejecutar código.
 */
export function fillLinkCircle(element, link) {
  if (link.logo?.path) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.classList.add('link-logo');
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', link.logo.path);
    svg.append(path);
    element.replaceChildren(svg);
    element.dataset.logo = 'true';
  } else {
    element.textContent = link.initial; // textContent (no innerHTML): nunca ejecuta nada
    element.dataset.logo = 'false';
  }
}

/** Color, color del dibujo y posición (para la entrada en cascada) como variables CSS. */
export function paintLink(element, link, index) {
  element.style.setProperty('--link-color', link.color);
  element.style.setProperty('--link-text', link.textColor);
  element.style.setProperty('--i', String(index));
}

/** Abre el link número `index` con un pequeño rebote de `circle`. */
export function openLink(index, circle) {
  animate(circle, [{ scale: '1' }, { scale: '0.85' }, { scale: '1.15' }, { scale: '1' }], {
    duration: 420,
    easing: 'ease-out',
  });
  window.notch.links.open(index);
}

export function initLinks() {
  // Al guardar config/links.json, main.js nos manda la lista nueva.
  window.notch.links.onChange(setLinks);
  $('link-add')?.addEventListener('click',()=>openEditor());
  search?.addEventListener('input',()=>{query=search.value;renderLinks()});
  $('link-editor-close')?.addEventListener('click',closeEditor);
  $('link-cancel')?.addEventListener('click',closeEditor);
  editor?.addEventListener('submit',event=>{event.preventDefault();commitLink()});
  $('link-delete')?.addEventListener('click',()=>{
    if (!deleteArmed) {deleteArmed=true;$('link-delete').textContent='Confirmar';return}
    commitLink(true);
  });
  document.querySelectorAll('[data-link-color]').forEach(button=>{
    if(button.dataset.linkColor)button.style.setProperty('--choice-color',button.dataset.linkColor);
    button.addEventListener('click',()=>chooseColor(button.dataset.linkColor));
  });
  document.addEventListener('keydown',event=>{
    if (!state.isExpanded || getCurrentTab()!=='focus')return;
    if (event.key==='Escape'&&!editor.hidden){event.preventDefault();event.stopPropagation();closeEditor()}
    else if ((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='f'&&editor.hidden){event.preventDefault();search.focus();search.select()}
  },true);
}
