// =============================================================================
//  renderer/casa-michi.js — Ajustes con el aspecto del borrador
// -----------------------------------------------------------------------------
//  La ventana de Ajustes sigue siendo la de siempre (los mismos campos, que
//  guardan lo mismo); este archivo solo la viste como el borrador aprobado:
//   · barra lateral con buscador, tarjeta de Michi y secciones con su cuadrito
//     de color, agrupadas como en los ajustes del teléfono, y una selección
//     azul que se desliza con muelle;
//   · cada sección abre con su tarjeta de título y sus filas en grupos
//     redondeados que entran escalonadas;
//   · General con la isla de verdad dibujada en vivo («Así se ve tu isla
//     ahora») y cuatro accesos.
// =============================================================================

import { initSelectMenus } from './select-menu.js';
import { initCasaListas } from './casa-listas.js';
import { initClaudeCard, initWelcomeButton } from './casa-conexion.js';
import { initIaRows } from './casa-ias.js';

const $ = (id) => document.getElementById(id);
const M = window.MichiIsla || null;

// [sección, nombre en la barra, ícono, color] en el orden y los grupos del borrador
const NAV = [
  ['sec-general', 'General', 'i-gear', '#8E8E93'],
  ['sec-pantalla', 'Pantalla', 'i-monitor', '#0A84FF'],
  ['sec-apariencia', 'Apariencia', 'mi-half', '#BF5AF2'],
  ['sec-pildoras', 'Píldoras y páginas', 'mi-pill', '#FF9F0A'],
  ['sec-atajos', 'Atajos', 'mi-cmd', '#636366'],
  null,
  ['sec-musica', 'Música y letras', 'i-w-music', '#FF375F'],
  ['sec-widgets', 'Widgets de Inicio', 'mi-grid', '#64D2FF'],
  ['sec-horario', 'Horario', 'i-w-week', '#FF453A'],
  ['sec-tareas', 'Tareas', 'i-checklist', '#0A84FF'],
  ['sec-focus', 'Focus', 'i-timer', '#5E5CE6'],
  ['sec-agua', 'Agua', 'i-drop', '#32ADE6'],
  ['sec-bandeja', 'Bandeja', 'i-tray', '#AC8E68'],
  null,
  ['sec-avisos', 'Avisos', 'i-bell', '#FF453A'],
  ['sec-claude-code', 'Agentes', 'mi-term', '#3A3A3C'],
  ['sec-ia', 'Chat e IA', 'i-w-ai', 'GLOW'],
  ['sec-voz-acerca', 'Voz', 'i-mic', '#FF9F0A'],
  null,
  ['sec-plus', 'Funciones Premium', 'mi-star', '#FFB800'],
  ['sec-premium', 'Licencia', 'i-key', '#30D158'],
  ['sec-tienda', 'Tienda', 'mi-bag', '#FF9F0A'],
];
const INFO = Object.fromEntries(NAV.filter(Boolean).map(([id, name, icon, color]) => [id, { name, icon, color }]));

// Íconos del borrador que la ventana no tenía
const EXTRA_ICONS = `
<symbol id="mi-half" viewBox="0 0 24 24"><circle cx="12" cy="12" r="7.2"/><path class="icon-solid" d="M12 4.8a7.2 7.2 0 0 0 0 14.4Z"/></symbol>
<symbol id="mi-pill" viewBox="0 0 24 24"><rect class="icon-solid" x="3.8" y="8.9" width="16.4" height="6.2" rx="3.1"/></symbol>
<symbol id="mi-cmd" viewBox="0 0 24 24"><path d="M9 9V6.8A2.2 2.2 0 1 0 6.8 9H17.2A2.2 2.2 0 1 0 15 6.8V17.2A2.2 2.2 0 1 0 17.2 15H6.8A2.2 2.2 0 1 0 9 17.2Z"/></symbol>
<symbol id="mi-grid" viewBox="0 0 24 24"><rect class="icon-solid" x="5" y="5" width="6" height="6" rx="1.6"/><rect class="icon-solid" x="13" y="5" width="6" height="6" rx="1.6"/><rect class="icon-solid" x="5" y="13" width="6" height="6" rx="1.6"/><rect class="icon-solid" x="13" y="13" width="6" height="6" rx="1.6"/></symbol>
<symbol id="mi-term" viewBox="0 0 24 24"><path d="m5.5 8 4 4-4 4M12 16.5h6.5"/></symbol>
<symbol id="mi-star" viewBox="0 0 24 24"><path class="icon-solid" d="m12 3.6 2.5 5.4 5.9.7-4.4 4 1.2 5.8L12 16.6l-5.2 2.9L8 13.7l-4.4-4 5.9-.7Z"/></symbol>
<symbol id="mi-bag" viewBox="0 0 24 24"><path class="icon-solid" d="M5.6 8.6h12.8l-.8 10.2a1.8 1.8 0 0 1-1.8 1.7H8.2a1.8 1.8 0 0 1-1.8-1.7Z"/><path d="M9 8.6V7.4a3 3 0 0 1 6 0v1.2"/></symbol>`;

function tile(icon, color, size) {
  const el = document.createElement('span');
  el.className = 'mi-tile';
  if (size) el.style.setProperty('--s', `${size}px`);
  if (color === 'GLOW') el.dataset.glow = 'true';
  else el.style.setProperty('--c', color);
  el.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><use href="#${icon}"></use></svg>`;
  el.setAttribute('aria-hidden', 'true');
  return el;
}

// -----------------------------------------------------------------------------
//  Barra lateral
// -----------------------------------------------------------------------------
function buildSidebar() {
  const nav = document.querySelector('.casa-nav');
  if (!nav) return;
  const buttons = new Map([...nav.querySelectorAll('.nav-item')].map((b) => [b.dataset.section, b]));
  const order = [];
  for (const row of NAV) {
    if (!row) { const gap = document.createElement('span'); gap.className = 'mi-nav-gap'; gap.setAttribute('aria-hidden', 'true'); order.push(gap); continue; }
    const b = buttons.get(row[0]);
    if (!b) continue;
    b.prepend(tile(row[2], row[3]));
    const label = b.querySelector('.nav-label');
    if (label) label.textContent = row[1];
    order.push(b);
    buttons.delete(row[0]);
  }
  // si alguna sección no estaba en el borrador, se queda al final con un ícono neutro
  for (const b of buttons.values()) { b.prepend(tile('i-gear', '#636366')); order.push(b); }
  nav.replaceChildren(...order);
  // la selección azul que se desliza
  const hl = document.createElement('span');
  hl.className = 'mi-nav-hl';
  hl.setAttribute('aria-hidden', 'true');
  nav.prepend(hl);
  const place = (instant) => {
    const on = nav.querySelector('.nav-item.is-active:not([hidden])');
    if (!on) { hl.style.opacity = '0'; return; }
    if (instant) hl.style.transition = 'none';
    hl.style.opacity = '1';
    hl.style.transform = `translateY(${on.offsetTop}px)`;
    hl.style.height = `${on.offsetHeight}px`;
    if (instant) { void hl.offsetWidth; hl.style.transition = ''; }
  };
  new MutationObserver(() => place(false)).observe(nav, { subtree: true, attributes: true, attributeFilter: ['class', 'hidden'] });
  requestAnimationFrame(() => place(true));
  window.addEventListener('resize', () => place(true));

  // tarjeta de Michi: gatito, insignia de la licencia y versión
  const brand = document.querySelector('.casa-brand');
  const search = document.querySelector('.casa-search');
  if (brand && search) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'mi-card';
    card.setAttribute('aria-label', 'Michi: ver tu licencia');
    card.innerHTML = '<span class="mi-card-face"><canvas width="84" height="84"></canvas></span><span class="mi-card-copy"><strong>Michi</strong><span class="mi-card-meta"><span class="mi-badge" id="mi-badge" hidden></span><span id="mi-version"></span></span></span>';
    card.addEventListener('click', () => document.querySelector('.nav-item[data-section="sec-premium"]')?.click());
    brand.hidden = true;
    search.after(card);
    drawCardKitten(card.querySelector('canvas'));
    const version = $('sidebar-version');
    const syncVersion = () => { $('mi-version').textContent = version?.textContent || ''; };
    syncVersion();
    if (version) new MutationObserver(syncVersion).observe(version, { childList: true, characterData: true, subtree: true });
    const badge = (status) => {
      const el = $('mi-badge');
      const premium = status && (status.state === 'active' || status.buildPremium || status.trial?.state === 'active');
      el.textContent = premium ? 'PREMIUM' : 'GRATIS';
      el.dataset.premium = String(Boolean(premium));
      el.hidden = !status;
    };
    window.notch?.license?.get?.().then(badge).catch(() => {});
    window.notch?.license?.onChange?.(badge);
  }
  const input = $('settings-search');
  if (input) input.placeholder = 'Buscar';
}

function drawCardKitten(canvas) {
  const K = window.MichiKitten;
  const ctx = canvas?.getContext('2d');
  if (!ctx || !M) return;
  ctx.scale(2, 2);
  M.H.kitten(ctx, 'sentado', 21, 23, 30, 0);
}

// -----------------------------------------------------------------------------
//  Barra de arriba: atrás, adelante y el nombre de la sección
// -----------------------------------------------------------------------------
const history = { list: [], at: -1, moving: false };

function buildToolbar() {
  const bar = document.querySelector('.casa-toolbar');
  const where = bar?.querySelector('.toolbar-location');
  if (!bar || !where) return;
  const nav = document.createElement('span');
  nav.className = 'mi-arrows';
  nav.innerHTML = '<button type="button" id="mi-back" aria-label="Atrás" disabled><svg viewBox="0 0 24 24"><path d="m14.5 6-6 6 6 6"/></svg></button><button type="button" id="mi-fwd" aria-label="Adelante" disabled><svg viewBox="0 0 24 24"><path d="m9.5 6 6 6-6 6"/></svg></button>';
  where.prepend(nav);
  const go = (delta) => {
    const i = history.at + delta;
    if (i < 0 || i >= history.list.length) return;
    history.at = i;
    history.moving = true;
    document.querySelector(`.nav-item[data-section="${history.list[i]}"]`)?.click();
    history.moving = false;
    syncArrows();
  };
  $('mi-back').addEventListener('click', () => go(-1));
  $('mi-fwd').addEventListener('click', () => go(1));
}

function syncArrows() {
  const back = $('mi-back');
  const fwd = $('mi-fwd');
  if (back) back.disabled = history.at <= 0;
  if (fwd) fwd.disabled = history.at >= history.list.length - 1;
}

function remember(id) {
  if (history.moving || history.list[history.at] === id) return;
  history.list = history.list.slice(0, history.at + 1);
  history.list.push(id);
  history.at = history.list.length - 1;
  syncArrows();
}

// -----------------------------------------------------------------------------
//  Secciones: tarjeta de título y grupos redondeados
// -----------------------------------------------------------------------------
const ROW = ':scope > .form-group, :scope > .form-group-toggle';

function groupRows(section) {
  const kids = [...section.children];
  let run = [];
  const flush = () => {
    if (!run.length) return;
    const g = document.createElement('div');
    g.className = 'mi-group';
    run[0].before(g);
    g.append(...run);
    run = [];
  };
  for (const el of kids) {
    if (el.matches('.form-group, .form-group-toggle')) run.push(el);
    else flush();
  }
  flush();
  // escalonado de la entrada: cada bloque un poco después del anterior
  [...section.children].forEach((el, i) => el.style.setProperty('--mi-i', String(Math.min(i, 10))));
}

// Funciones Premium: más de cuarenta apartados. Van en grupos que se abren, como en los ajustes del teléfono.
const PLUS_GROUPS = [
  ['IA en tu equipo', 'i-w-ai', 'GLOW', ['IA en tu equipo', '¿Qué es esto?', 'Escribe por ti', 'Michi te conoce', 'Tus datos para formularios', 'Pasos de la IA en tu PC']],
  ['Voz y traducción', 'i-mic', '#FF9F0A', ['Tus comandos de voz', 'Dictado con puntuación', 'Escuchar con Whisper', 'Traductor por selección']],
  ['La isla y sus animaciones', 'mi-pill', '#BF5AF2', ['Isla al ritmo de la música', 'Actividades en vivo', 'Calendario en la isla', 'Gestos sobre la isla', 'Isla en varias pantallas', 'Widgets en el escritorio', 'Fondos según el clima', 'Diseño de la isla']],
  ['Estudio y bienestar', 'i-timer', '#5E5CE6', ['Focus sin distracciones', 'Racha de estudio', 'Perfiles', 'Bienestar', 'Nivel del Michi', 'Buscar en tu memoria y modo estudio']],
  ['Avisos y juegos', 'i-bell', '#FF453A', ['Avisos del teléfono', 'Respuesta rápida', 'Modo gamer']],
  ['Programar', 'mi-term', '#3A3A3C', ['GitHub', 'Racha de GitHub', 'Michi con personalidad', 'Terminal en la isla', 'Automatizaciones', 'Plugins']],
  ['Tu PC y tus copias', 'i-monitor', '#0A84FF', ['Tu PC', 'Grabador de pantalla', 'Sincronización entre PCs', 'Copia de seguridad de ajustes']],
  ['Tu día y tu privacidad', 'i-key', '#30D158', ['Historial de tu día', 'Línea de tiempo', 'Privacidad']],
];

function buildPlus(section) {
  // cada apartado es su título y todo lo que le sigue hasta el siguiente título
  const blocks = new Map();
  let current = null;
  for (const el of [...section.children]) {
    if (el.matches('h4.settings-heading')) { current = [el]; blocks.set(el.textContent.trim(), current); } else if (current) current.push(el);
  }
  const groups = [];
  const make = ([name, icon, color], names) => {
    const group = document.createElement('section');
    group.className = 'mi-acc';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'mi-acc-head';
    const copy = document.createElement('span');
    copy.className = 'mi-acc-copy';
    const strong = document.createElement('strong');
    strong.textContent = name;
    const small = document.createElement('small');
    small.textContent = names.filter((n) => n !== name).join(', ');
    copy.append(strong, small);
    button.append(tile(icon, color, 32), copy);
    button.insertAdjacentHTML('beforeend', '<svg class="mi-acc-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="m9.5 6 6 6-6 6"/></svg>');
    const body = document.createElement('div');
    body.className = 'mi-acc-body';
    body.id = `mi-acc-${groups.length}`;
    button.setAttribute('aria-controls', body.id);
    for (const n of names) body.append(...blocks.get(n));
    group.append(button, body);
    const set = (open) => { group.dataset.open = String(open); button.setAttribute('aria-expanded', String(open)); body.hidden = !open; };
    set(false);
    button.addEventListener('click', () => {
      const open = group.dataset.open !== 'true';
      groups.forEach((g) => { if (g.group !== group) g.set(false); });
      set(open);
      if (open) requestAnimationFrame(() => button.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
    });
    groups.push({ group, body, set });
    section.append(group);
  };
  const left = new Set(blocks.keys());
  for (const def of PLUS_GROUPS) {
    const names = def[3].filter((n) => blocks.has(n));
    names.forEach((n) => left.delete(n));
    if (names.length) make(def, names);
  }
  if (left.size) make(['Más funciones', 'mi-star', '#FFB800'], [...left]); // un apartado nuevo nunca se pierde
  // el buscador de Ajustes marca la fila: su grupo se abre antes de que se desplace hasta ella
  new MutationObserver(() => {
    const hit = section.querySelector('.setting-match');
    const home = hit && groups.find((g) => g.body.contains(hit));
    if (home && home.group.dataset.open !== 'true') groups.forEach((g) => g.set(g === home));
  }).observe(section, { subtree: true, attributes: true, attributeFilter: ['class'] });
}

function buildSection(section) {
  const info = INFO[section.id];
  let head = section.querySelector(':scope > .section-head');
  if (section.id === 'sec-general') {
    head = document.createElement('header');
    head.className = 'section-head';
    head.innerHTML = '<h3>General</h3><p>Lo más usado, a un toque.</p>';
    section.prepend(head);
    buildGeneral(section, head);
  }
  if (section.id === 'sec-apariencia') buildAppearance(section);
  if (head && info) {
    head.classList.add('mi-title');
    head.prepend(tile(info.icon, info.color, 48));
  }
  groupRows(section);
}

// General: la isla en vivo y cuatro accesos, como en el borrador
function buildGeneral(section, head) {
  section.querySelector('.casa-welcome')?.setAttribute('hidden', '');
  section.querySelector('.casa-shortcuts')?.setAttribute('hidden', '');
  const preview = document.createElement('div');
  preview.className = 'mi-preview';
  preview.innerHTML = '<canvas aria-hidden="true"></canvas><span></span>';
  const tiles = document.createElement('div');
  tiles.className = 'mi-tiles';
  const items = [
    ['Personalizar isla', 'mi-half', '#BF5AF2', () => document.querySelector('.nav-item[data-section="sec-apariencia"]')?.click()],
    ['Abrir bandeja', 'i-tray', '#AC8E68', () => document.querySelector('[data-open-file-tray]')?.click()],
    ['Chat e IA', 'i-w-ai', 'GLOW', () => document.querySelector('.nav-item[data-section="sec-ia"]')?.click()],
    ['Atajos', 'mi-cmd', '#636366', () => document.querySelector('.nav-item[data-section="sec-atajos"]')?.click()],
  ];
  for (const [label, icon, color, fn] of items) {
    const b = document.createElement('button');
    b.type = 'button';
    b.append(tile(icon, color, 26));
    const s = document.createElement('strong');
    s.textContent = label;
    b.append(s);
    b.addEventListener('click', fn);
    tiles.append(b);
  }
  head.after(preview, tiles);
  startPreview(preview.querySelector('canvas'));
}

// Apariencia: la isla de muestra cambia en vivo con la forma; tarjetas de forma como en el borrador
const STYLE_TOP = { attached: 0, notch: 8, floating: 22 };
const STYLE_NAME = { attached: ['Pegada al borde', 'Sale del borde de arriba'], notch: ['Cerca del borde', 'Separada unos píxeles'], floating: ['Flotante', 'Más separada del borde'] };

function buildAppearance(section) {
  const card = section.querySelector('.appearance-card');
  const screen = $('appearance-preview');
  const select = $('setting-islandStyle');
  if (!card || !screen || !select) return;
  screen.hidden = true;
  const preview = document.createElement('div');
  preview.className = 'mi-preview mi-preview-look';
  preview.innerHTML = '<canvas aria-hidden="true"></canvas>';
  card.before(preview);
  startPreview(preview.querySelector('canvas'), { top: () => STYLE_TOP[select.value] ?? 22, attached: () => select.value === 'attached' });
  groupRows(card.querySelector('.appearance-setting')?.parentElement || card);
  const label = $('island-style-label');
  if (label) label.textContent = 'Forma';
  const choices = section.querySelector('.island-choices');
  if (choices) {
    const by = (k) => choices.querySelector(`[data-island-choice="${k}"]`);
    const ordered = ['attached', 'notch', 'floating'].map(by).filter(Boolean);
    for (const b of ordered) {
      const k = b.dataset.islandChoice;
      const strong = b.querySelector('strong');
      const small = b.querySelector('small, span:not(.style-sketch)');
      if (strong) strong.textContent = STYLE_NAME[k][0];
      if (small && small !== strong) small.textContent = STYLE_NAME[k][1];
    }
    choices.append(...ordered);
  }
}

// -----------------------------------------------------------------------------
//  La isla de verdad: una foto de lo que hay ahora mismo arriba en tu pantalla,
//  varias veces por segundo y solo mientras miras esta sección. Si la isla está
//  escondida (un juego, pausa…), se dibuja una de muestra con tu hora.
// -----------------------------------------------------------------------------
const picture = { bitmap: null, info: null, asking: false, at: 0 };
async function askPicture() {
  if (picture.asking || !window.notch?.getIslandPicture) return;
  picture.asking = true;
  try {
    const shot = await window.notch.getIslandPicture();
    const old = picture.bitmap;
    picture.bitmap = shot?.png ? await createImageBitmap(new Blob([shot.png], { type: 'image/png' })) : null;
    picture.info = shot || null;
    old?.close?.();
  } catch { picture.bitmap = null; }
  picture.asking = false;
  picture.at = performance.now();
}

/** Dónde cae la foto dentro del recuadro: entera y centrada, un poco más grande que en la pantalla si cabe. */
export function pictureBox(info, w, h) {
  const k = Math.min(info.open ? 1 : 1.4, w / info.width, (h - 28) / info.height); // abajo queda sitio para la frase
  return { x: (w - info.width * k) / 2, y: 0, w: info.width * k, h: info.height * k };
}

const clockNow = () => {
  const d = new Date();
  const twelve = $('setting-hour12')?.checked;
  return `${twelve ? d.getHours() % 12 || 12 : d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
};

// La isla de muestra del borrador, pasando por sus estados
function startPreview(canvas, opts = {}) {
  if (!M || !canvas) return;
  const caption = canvas.parentElement.querySelector('span');
  const ctx = canvas.getContext('2d');
  const isl = new M.Island({ cx: 0, top: 0 });
  isl.noEdge = true;
  isl.noCursor = true;
  isl.data.budsL = 82;
  isl.data.budsR = 79;
  const shapes = ['reposo', 'musica', 'claude', 'audifonosMini'].filter((s) => M.SHAPES[s]);
  let i = 0;
  let next = 2.6;
  let last = 0;
  let w = 0;
  let h = 0;
  let topY = opts.top ? opts.top() : 26;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const frame = (ms) => {
    const dt = last ? Math.min(0.05, (ms - last) / 1000) : 1 / 60;
    last = ms;
    const r = canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (r.width && (Math.round(r.width * dpr) !== w || Math.round(r.height * dpr) !== h)) {
      w = canvas.width = Math.round(r.width * dpr);
      h = canvas.height = Math.round(r.height * dpr);
    }
    if (!document.hidden && r.width && canvas.closest('.casa-section.is-active')) {
      // con Ajustes detrás de otra ventana basta una foto por segundo
      if (ms - picture.at > (document.hasFocus() ? 80 : 1000)) void askPicture();
      if (picture.bitmap) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, r.width, r.height);
        ctx.imageSmoothingQuality = 'high';
        const b = pictureBox(picture.info, r.width, r.height);
        ctx.drawImage(picture.bitmap, b.x, b.y, b.w, b.h);
        if (caption) caption.textContent = 'Así se ve tu isla ahora';
        requestAnimationFrame(frame);
        return;
      }
      if (caption) caption.textContent = 'Así se ve la isla cuando no está escondida';
      isl.data.clock = clockNow();
      if (!reduced) {
        if (isl.t > next) { i = (i + 1) % shapes.length; isl.set(shapes[i]); next = isl.t + 2.6; }
        isl.step(dt);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, r.width, r.height);
      const k = 1.4;
      // la forma elegida: pegada arriba, cerca o flotante (con un muelle al cambiar)
      const goal = opts.top ? opts.top() : 26;
      topY += (goal - topY) * Math.min(1, dt * 12);
      isl.cx = r.width / 2;
      isl.top = topY;
      ctx.translate(r.width / 2, 0);
      ctx.scale(k, k);
      ctx.translate(-r.width / 2, 0);
      if (opts.attached && opts.attached()) {
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, r.width, 3 / k);
        const W = isl.w.x;
        ctx.fillRect(isl.cx - W / 2, 0, W, topY + Math.min(isl.r.x, isl.h.x / 2));
      }
      isl.draw(ctx);
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

// -----------------------------------------------------------------------------
export function initCasaMichi() {
  initSelectMenus(document.body);
  document.documentElement.dataset.michiSkin = 'on';
  // la ventana de Ajustes del borrador es oscura (el tema que elijas se aplica a la isla)
  const root = document.documentElement;
  const keepDark = () => { if (root.dataset.theme !== 'dark') root.dataset.theme = 'dark'; };
  keepDark();
  new MutationObserver(keepDark).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  const sprite = document.querySelector('svg.sprite');
  if (sprite) sprite.insertAdjacentHTML('beforeend', EXTRA_ICONS);
  buildSidebar();
  buildToolbar();
  initCasaListas();
  initClaudeCard();
  initIaRows();
  initWelcomeButton();
  document.querySelectorAll('.casa-section').forEach(buildSection);
  const plus = $('sec-plus');
  if (plus) buildPlus(plus);
  // recordar el camino para atrás/adelante
  const track = () => {
    const on = document.querySelector('.casa-section.is-active');
    if (on) remember(on.id);
  };
  new MutationObserver(track).observe(document.querySelector('.casa-content') || document.body, { subtree: true, attributes: true, attributeFilter: ['class'] });
  track();
}

initCasaMichi();
