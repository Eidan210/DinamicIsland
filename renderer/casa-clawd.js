// =============================================================================
//  renderer/casa-clawd.js — Lógica de la ventana «Casa de Clawd» (M4)
// =============================================================================

import { createMotionGroup, cssEasing, finishMotion, getMotionScale } from './modules/utils.js';
import { applyIslandPlacement, createClosedDateFormatter } from './modules/island-appearance.js';

document.addEventListener('DOMContentLoaded', async () => {
  const navItems = [...document.querySelectorAll('.nav-item')];
  const sections = new Map([...document.querySelectorAll('.casa-section')].map((section) => [section.id, section]));
  const sectionOrder = navItems.map((button) => button.dataset.section);
  const inputFields = [...document.querySelectorAll('[data-key]')];
  const monitorSelect = document.getElementById('setting-monitor');
  const content = document.querySelector('.casa-content');
  const search = document.getElementById('settings-search');
  const welcomeScene = document.getElementById('welcome-scene');
  const welcomeClawd = document.getElementById('welcome-clawd');
  const root = document.documentElement;
  const pending = new Map();
  const failedSettings = new Map();
  const searchResults = document.getElementById('settings-results');
  const resultList = document.getElementById('settings-results-list');
  const sectionLabel = document.getElementById('toolbar-section');
  const chatMemoryList = document.getElementById('chat-memory-list');
  const chatMemoryStatus = document.getElementById('chat-memory-status');
  const sectionMotion = createMotionGroup();
  const reorderMotion = createMotionGroup();

  let sectionFrame = null;
  let gazeFrame = null;
  let revealSettingFrame = null;
  let reorderFocusFrame = null;
  let liveTimer = null;
  let cacheFeedbackTimer = null;
  let claudeFeedbackTimer = null;
  let matchClearTimer = null;
  let activeDragAbort = null;
  let unsubSettings = null;
  let unsubDisplays = null;
  let onSystemMediaChange = null;
  let cleanedUp = false;
  let chatMemoryRequest = 0;
  let chatMemoryBusy = false;

  const normalize = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const setText = (element, text) => { if (element && element.textContent !== text) element.textContent = text; };
  const setData = (element, key, value) => {
    const text = String(value);
    if (element.dataset[key] !== text) element.dataset[key] = text;
  };

  function createSpriteIcon(symbolId, className = '') {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    if (className) svg.setAttribute('class', className);
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', `#${symbolId}`);
    svg.appendChild(use);
    return svg;
  }

  function setInlineFeedback(el, ok, text) {
    if (!el) return;
    el.dataset.status = ok ? 'saved' : 'error';
    el.replaceChildren(
      createSpriteIcon(ok ? 'i-check-mark' : 'i-warning', 'feedback-icon'),
      document.createTextNode(` ${text}`),
    );
    el.hidden = false;
  }

  // Sincronización previa a la hidratación para evitar destello oscuro o movimiento antes de leer ajustes.
  const systemLight = window.matchMedia('(prefers-color-scheme: light)');
  const systemReduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  setData(root, 'theme', systemLight.matches ? 'light' : 'dark');
  setData(root, 'reduceMotion', systemReduced.matches);

  let saveQueue = Promise.resolve();
  let saveSequence = 0;
  let voiceCheck = 0;
  let currentSection = 'sec-general';
  let settings = {};
  const allowsMotion = () => !document.hidden && root.dataset.reduceMotion === 'false';

  const initialValues = Promise.allSettled([
    Promise.resolve().then(() => window.notch.getVersion?.()),
    Promise.resolve().then(() => window.notch.getSettings()),
  ]);
  const kittenModule = import('./modules/kitten.js');

  const navCatalog = {
    'sec-general': ['Isla', 'i-gear'],
    'sec-pantalla': ['Isla', 'i-monitor'],
    'sec-apariencia': ['Isla', 'i-palette'],
    'sec-pildoras': ['Isla', 'i-layouts'],
    'sec-atajos': ['Isla', 'i-keyboard'],
    'sec-widgets': ['Tu día', 'i-nav-home'],
    'sec-horario': ['Tu día', 'i-w-week'],
    'sec-tareas': ['Tu día', 'i-checklist'],
    'sec-focus': ['Tu día', 'i-timer'],
    'sec-agua': ['Tu día', 'i-drop'],
    'sec-musica': ['Integraciones', 'i-w-music'],
    'sec-bandeja': ['Integraciones', 'i-tray'],
    'sec-avisos': ['Integraciones', 'i-bell'],
    'sec-claude-code': ['Asistentes', 'i-k-code'],
    'sec-ia': ['Asistentes', 'i-w-ai'],
    'sec-voz-acerca': ['Asistentes', 'i-mic'],
    'sec-plus': ['Premium', 'i-monitor'],
    'sec-premium': ['Premium', 'i-key'],
    'sec-tienda': ['Premium', 'i-palette'],
  };

  const navGroups = new Map();
  for (const btn of navItems) {
    const [label, iconId] = navCatalog[btn.dataset.section];
    btn.prepend(createSpriteIcon(iconId));
    btn.id = `nav-${btn.dataset.section}`;
    btn.setAttribute('aria-controls', btn.dataset.section);
    document.getElementById(btn.dataset.section)?.setAttribute('aria-labelledby', btn.id);
    if (!navGroups.has(label)) {
      const heading = document.createElement('span');
      heading.className = 'nav-group';
      heading.textContent = label;
      heading.setAttribute('role', 'presentation');
      btn.before(heading);
      navGroups.set(label, { heading, items: [] });
    }
    navGroups.get(label).items.push(btn);
  }

  const clawdPreview = () => document.querySelector('.casa-clawd-icon svg').cloneNode(true);
  welcomeClawd.appendChild(clawdPreview());
  document.querySelector('[data-mascot-preview="clawd"]').appendChild(clawdPreview());

  function stopSectionMotion() {
    if (sectionFrame !== null) cancelAnimationFrame(sectionFrame);
    sectionFrame = null;
    sectionMotion.cancel();
    reorderMotion.cancel();
  }

  function revealSection(section, direction = 1, animateLabel = false) {
    stopSectionMotion();
    if (!allowsMotion()) return;
    sectionFrame = requestAnimationFrame(() => {
      sectionFrame = null;
      if (!allowsMotion() || !section.checkVisibility()) return;
      const rows = [...section.children].flatMap((child) =>
        child.matches('.casa-shortcuts, #settings-results-list') ? [...child.children] : [child]);
      const viewport = content.getBoundingClientRect();
      const visible = [];
      for (const row of rows) {
        if (row.hidden) continue;
        const rect = row.getBoundingClientRect();
        if (rect.height && rect.top < viewport.bottom && rect.bottom > viewport.top) visible.push(row);
        if (visible.length === 7) break;
      }
      const scale = getMotionScale();
      const spring = cssEasing('--spring-arrival');
      const from = { opacity: 0.52, translate: `0 ${direction * 12}px`, scale: 0.989 };
      const to = { opacity: 1, translate: '0 0', scale: 1 };
      if (animateLabel) {
        sectionMotion.play(sectionLabel, [{ opacity: 0.6, translate: '0 -4px' }, to], {
          duration: 215 * scale, easing: spring,
        });
      }
      visible.forEach((row, index) => {
        sectionMotion.play(row, [from, to], {
          duration: 290 * scale, delay: Math.min(index * 19, 88) * scale, easing: spring, fill: 'backwards',
        });
      });
    });
  }

  function clearSearchMatches() {
    if (matchClearTimer !== null) {
      clearTimeout(matchClearTimer);
      matchClearTimer = null;
    }
    document.querySelectorAll('.setting-match').forEach((row) => row.classList.remove('setting-match'));
  }

  function resetSearch({ reveal = true } = {}) {
    const wasSearching = !searchResults.hidden;
    search.value = '';
    search.setAttribute('aria-expanded', 'false');
    searchResults.hidden = true;
    content.dataset.searching = 'false';
    navItems.forEach((btn) => {
      btn.hidden = false;
      btn.tabIndex = btn.dataset.section === currentSection ? 0 : -1;
    });
    navGroups.forEach(({ heading }) => { heading.hidden = false; });
    document.getElementById('nav-empty').hidden = true;
    if (wasSearching && reveal) revealSection(sections.get(currentSection));
  }

  function showSection(targetId) {
    if (!sections.has(targetId)) return;
    const wasSearching = !searchResults.hidden;
    if (wasSearching || search.value) resetSearch({ reveal: false });
    clearSearchMatches();
    content.scrollTop = 0;
    if (targetId === currentSection) {
      if (wasSearching) revealSection(sections.get(targetId));
      return;
    }
    const direction = Math.sign(sectionOrder.indexOf(targetId) - sectionOrder.indexOf(currentSection));
    if (currentSection === 'sec-general') stopScene();
    sections.get(currentSection).classList.remove('is-active');
    currentSection = targetId;
    navItems.forEach((btn) => {
      const active = btn.dataset.section === targetId;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
      btn.tabIndex = active ? 0 : -1;
      if (active) setText(sectionLabel, btn.textContent.trim());
    });
    const section = sections.get(targetId);
    section.classList.add('is-active');
    revealSection(section, direction, true);
    if (targetId === 'sec-claude-code') updateAiServerStatus();
    if (targetId === 'sec-voz-acerca') updateVoiceStatus();
    if (targetId === 'sec-ia') void refreshChatMemory();
  }

  function chatMemoryButton(text, action, record) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn-secondary';
    button.textContent = text;
    button.setAttribute('aria-label', `${text}: ${record.title}`);
    button.addEventListener('click', () => void useChatMemory(button, action, record));
    return button;
  }

  async function useChatMemory(button, action, record) {
    if (chatMemoryBusy) return;
    if (action === 'forget' && !window.confirm(`¿Eliminar la conversación «${record.title}» de este equipo?`)) return;
    chatMemoryBusy = true;
    button.disabled = true;
    let feedback = '';
    try {
      const result = await window.notch.chat[action](record.id);
      feedback = result?.ok
        ? (action === 'forget' ? 'Conversación eliminada.' : 'Chat abierto en la isla.')
        : result?.reason === 'busy' ? 'Espera a que termine la respuesta actual.' : 'No se pudo completar la acción.';
    } catch { feedback = 'No se pudo acceder al historial.'; }
    finally {
      chatMemoryBusy = false;
      button.disabled = false;
    }
    await refreshChatMemory(feedback);
  }

  async function refreshChatMemory(feedback = '') {
    if (!chatMemoryList || !window.notch.chat?.getHistory || cleanedUp || chatMemoryBusy) return;
    const request = ++chatMemoryRequest;
    let records;
    try { records = await window.notch.chat.getHistory(); } catch { records = null; }
    if (cleanedUp || request !== chatMemoryRequest || chatMemoryBusy) return;
    const focusedButton = chatMemoryList.contains(document.activeElement) ? document.activeElement.getAttribute('aria-label') : '';
    const rows = document.createDocumentFragment();
    for (const record of records || []) {
      const item = document.createElement('li');
      const copy = document.createElement('div');
      const title = document.createElement('strong');
      title.textContent = record.title;
      const detail = document.createElement('span');
      const date = new Date(record.updatedAt).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' });
      detail.textContent = `${date} · ${record.count} ${record.count === 1 ? 'mensaje' : 'mensajes'}${record.active ? ' · Conversación actual' : ''}`;
      copy.append(title, detail);
      item.append(copy, chatMemoryButton(record.active ? 'Abrir' : 'Continuar', 'resume', record));
      if (!record.active) item.append(chatMemoryButton('Eliminar', 'forget', record));
      rows.appendChild(item);
    }
    chatMemoryList.replaceChildren(rows);
    if (focusedButton) {
      const target = [...chatMemoryList.querySelectorAll('button')].find(button => button.getAttribute('aria-label') === focusedButton);
      (target || navItems.find(button => button.dataset.section === 'sec-ia'))?.focus({ preventScroll: true });
    }
    setText(chatMemoryStatus, feedback || (records?.length ? '' : records ? 'Los chats aparecerán aquí cuando escribas el primer mensaje.' : 'No se pudo cargar el historial.'));
  }

  const onHouseFocus = () => { if (currentSection === 'sec-ia') void refreshChatMemory(); };
  window.addEventListener?.('focus', onHouseFocus);

  navItems.forEach((btn) => {
    btn.tabIndex = btn.classList.contains('is-active') ? 0 : -1;
    btn.addEventListener('click', () => showSection(btn.dataset.section));
    btn.addEventListener('keydown', (event) => {
      const visible = navItems.filter((item) => !item.hidden);
      const index = visible.indexOf(btn);
      const next = event.key === 'ArrowDown' ? visible[(index + 1) % visible.length]
        : event.key === 'ArrowUp' ? visible[(index - 1 + visible.length) % visible.length]
        : event.key === 'Home' ? visible[0]
        : event.key === 'End' ? visible.at(-1)
        : null;
      if (!next) return;
      event.preventDefault();
      showSection(next.dataset.section);
      next.focus();
    });
  });

  function extractCleanLabel(el, actionLabels) {
    if (el.id && actionLabels[el.id]) return actionLabels[el.id];
    if (el.dataset?.searchLabel) return el.dataset.searchLabel;
    const labelEl = el.labels?.[0];
    if (labelEl) {
      const strong = labelEl.querySelector('strong');
      const desc = labelEl.querySelector('span:not([id^="val-"])');
      if (strong && desc) {
        return `${strong.textContent.trim()} — ${desc.textContent.trim()}`;
      }
      const clone = labelEl.cloneNode(true);
      clone.querySelectorAll('[id^="val-"]').forEach((span) => span.remove());
      return clone.textContent.replace(/:\s*$/, '').trim();
    }
    return el.getAttribute('aria-label') || el.id || '';
  }

  const actionLabels = {
    'btn-check-voice': 'Micrófono y modelo de voz',
    'btn-clear-lyrics-cache': 'Borrar caché de letras',
    'btn-copy-claude-setup': 'Configurar Claude Code',
    'btn-open-appdata': 'Abrir carpeta de datos',
    'btn-reset-pages': 'Páginas (reordenar y ocultar)',
    'btn-open-file-tray': 'Convertir y enviar archivos',
    'btn-jump-pages': 'Orden y visibilidad de páginas',
    'btn-reset-offset': 'Restablecer desfase de letra a 0 s',
    'design-material': 'Material de la isla (sólido o vidrio)',
    'btn-setup-open': 'Asistente de inicio',
  };

  const DEFAULT_PAGE_ORDER = ['home', 'music', 'ai', 'focus', 'agenda', 'clipboard', 'note', 'gaming'];
  const PAGE_CATALOG = {
    home: {
      id: 'home',
      title: 'Inicio',
      subtitle: 'Widgets interactivos, reloj, clima y actividad en vivo',
      defaultShortcut: 'Ctrl+Alt+1',
      iconId: 'i-nav-home',
    },
    music: {
      id: 'music',
      title: 'Música',
      subtitle: 'Controles multimedia, carátula y letras sincronizadas',
      defaultShortcut: 'Ctrl+Alt+2',
      iconId: 'i-w-music',
    },
    ai: {
      id: 'ai',
      title: 'IA',
      subtitle: 'Sesiones de Claude Code, Antigravity y chat integrado',
      defaultShortcut: 'Ctrl+Alt+3',
      iconId: 'i-w-ai',
    },
    focus: {
      id: 'focus',
      title: 'Focus',
      subtitle: 'Temporizador Pomodoro, descansos y enlaces directos',
      defaultShortcut: 'Ctrl+Alt+4',
      iconId: 'i-timer',
    },
    agenda: {
      id: 'agenda',
      title: 'Agenda',
      subtitle: 'Calendario Google iCal (.ics), TodoList y línea horaria',
      defaultShortcut: 'Ctrl+Alt+8',
      iconId: 'i-w-event',
    },
    clipboard: {
      id: 'clipboard',
      title: 'Portapapeles',
      subtitle: 'Historial de textos copiados y bandeja de archivos',
      defaultShortcut: 'Ctrl+Alt+5',
      iconId: 'i-clipboard',
    },
    note: {
      id: 'note',
      title: 'Nota',
      subtitle: 'Bloc de notas en Markdown y lista de pendientes',
      defaultShortcut: 'Ctrl+Alt+6',
      iconId: 'i-w-note',
    },
    gaming: {
      id: 'gaming',
      title: 'Gaming',
      subtitle: 'Modo Bestia, telemetría de GPU/CPU y biblioteca',
      defaultShortcut: 'Ctrl+Alt+7',
      iconId: 'i-gaming',
    },
  };

  const pageShortcutList = document.getElementById('page-shortcuts');
  const pageShortcutInputs = new Map();
  for (const page of DEFAULT_PAGE_ORDER) {
    const meta = PAGE_CATALOG[page];
    const row = document.createElement('div');
    row.className = 'form-group';

    const input = document.createElement('input');
    input.type = 'text';
    input.id = `page-shortcut-${page}`;
    input.className = 'input-text';
    input.placeholder = 'Sin atajo';
    input.dataset.searchLabel = `Atajo de ${meta.title}`;
    input.setAttribute('aria-describedby', 'page-shortcuts-hint');

    const label = document.createElement('label');
    label.htmlFor = input.id;
    label.textContent = meta.title;
    row.append(label, input);
    pageShortcutList.appendChild(row);
    pageShortcutInputs.set(page, input);

    input.addEventListener('change', () => {
      const value = input.value.trim();
      input.value = value;
      const { pageShortcuts } = currentSettings();
      if (value === getPageShortcut(page, pageShortcuts)) return;
      void saveSetting('pageShortcuts', { ...pageShortcuts, [page]: value });
    });
  }

  for (const input of document.querySelectorAll('.shortcut-settings input')) {
    input.spellcheck = false;
    input.autocomplete = 'off';
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.preventDefault();
      input.blur();
    });
  }

  const mascotGroup = document.querySelector('.mascot-options');
  if (mascotGroup) mascotGroup.dataset.searchLabel = 'Elegir mascotas (Clawd o Gatito bebé)';
  const tasksCard = document.querySelector('#sec-tareas .info-card');
  if (tasksCard) tasksCard.dataset.searchLabel = 'Gestor de tareas rápidas y pendientes';
  const pagesManager = document.getElementById('casa-pages-manager');
  if (pagesManager) {
    pagesManager.dataset.searchKeywords = `${Object.values(PAGE_CATALOG).map((p) => p.title).join(' ')} Notas`;
  }

  function collectSpacedText(node) {
    if (!node) return '';
    const parts = [];
    const walk = (cur) => {
      if (cur.nodeType === 3) {
        const text = (cur.nodeValue ?? cur.textContent ?? '').trim();
        if (text) parts.push(text);
        return;
      }
      if (cur.childNodes?.length) {
        for (const child of cur.childNodes) walk(child);
      } else if (!cur.children?.length && cur.textContent) {
        const text = cur.textContent.trim();
        if (text) parts.push(text);
      }
    };
    walk(node);
    return parts.join(' ');
  }

  const searchActions = [
    ...Object.keys(actionLabels).map((id) => document.getElementById(id)),
    document.getElementById('setting-worldClockCities'),
    mascotGroup,
    tasksCard,
  ].filter(Boolean);

  // Apartado (h4) más cercano por encima de cada ajuste: así «privacidad» o
  // «formularios» encuentran lo que hay debajo, aunque la etiqueta no lo diga.
  // compareDocumentPosition: 4 = va después, 2 = va antes.
  const comesAfter = (a, b) => typeof a?.compareDocumentPosition === 'function' && Boolean(a.compareDocumentPosition(b) & 4);
  const comesBefore = (a, b) => typeof a?.compareDocumentPosition === 'function' && Boolean(a.compareDocumentPosition(b) & 2);
  const headingsOf = (section) => [...(section?.querySelectorAll?.('h4.settings-heading') || [])];
  const headingFor = (node, section) => {
    let found = null;
    for (const heading of headingsOf(section)) {
      if (comesAfter(heading, node)) found = heading;
      else break;
    }
    return found;
  };

  const searchFields = [...inputFields, ...pageShortcutInputs.values(), ...searchActions].map((input) => {
    const section = input.closest('.casa-section');
    const row = input.closest('.form-group, .form-group-toggle, .appearance-card, .voice-diagnostics, .form-actions-box, .claude-setup-box, .casa-pages-card, .casa-file-card, .mascot-options, .info-card') || input.parentElement;
    const label = extractCleanLabel(input, actionLabels);
    const sectionName = section.querySelector('h3').textContent;
    const rowClone = row.cloneNode(true);
    rowClone.querySelectorAll('[id^="val-"]').forEach((span) => span.remove());
    const extraKeywords = row.dataset?.searchKeywords || '';
    const heading = headingFor(input, section)?.textContent?.trim() || '';
    return {
      input,
      section,
      row,
      label,
      sectionName,
      heading,
      name: normalize(label),
      text: normalize(`${sectionName} ${heading} ${label} ${collectSpacedText(rowClone)} ${extraKeywords}`),
    };
  });

  // Apartados sin ningún ajuste propio (Privacidad, Tus datos para formularios…):
  // salen como resultado y llevan a su título.
  for (const section of sections.values()) {
    const headings = headingsOf(section);
    headings.forEach((heading, index) => {
      if (typeof heading.compareDocumentPosition !== 'function') return;
      const next = headings[index + 1];
      const hasField = searchFields.some((field) => field.section === section
        && comesAfter(heading, field.input)
        && (!next || comesBefore(next, field.input)));
      if (hasField) return;
      const label = (heading.textContent || '').trim();
      const sectionName = section.querySelector('h3')?.textContent || '';
      let body = '';
      for (let node = heading.nextElementSibling; node && node !== next; node = node.nextElementSibling) {
        if (!node.matches('ul, ol')) body += ` ${node.textContent}`;
      }
      searchFields.push({
        input: heading,
        section,
        row: heading,
        label,
        sectionName,
        heading: '',
        isHeading: true,
        name: normalize(label),
        text: normalize(`${sectionName} ${label} ${body}`),
      });
    });
  }

  function resolveSearchTarget(field) {
    if (field.input === mascotGroup) {
      return field.row.querySelector('[data-mascot-choice][aria-pressed="true"]')
        || field.row.querySelector('[data-mascot-choice]');
    }
    if (field.input.id === 'design-material') {
      return field.input.querySelector('[aria-checked="true"]') || field.input.querySelector('button');
    }
    if (field.isHeading) {
      field.input.tabIndex = -1;
      return field.input;
    }
    if (field.input === tasksCard) {
      const heading = field.section.querySelector('h3');
      if (heading) heading.tabIndex = -1;
      return heading;
    }
    if (field.input.hidden) {
      return field.row.querySelector('[data-island-choice][aria-pressed="true"]')
        || field.row.querySelector('button');
    }
    return field.input;
  }

  search.addEventListener('input', () => {
    const query = normalize(search.value.trim());
    if (!query) { resetSearch(); return; }
    const opening = searchResults.hidden;
    if (opening) stopScene();
    const words = query.split(/\s+/);
    const rank = (field) => field.name === query ? 0 : words.every((word) => field.name.includes(word)) ? 1 : 2;
    const matches = searchFields.filter((field) => words.every((word) => field.text.includes(word)))
      .sort((a, b) => rank(a) - rank(b));
    const matchingSections = new Set(matches.map((field) => field.section.id));
    navItems.forEach((btn) => {
      btn.hidden = !matchingSections.has(btn.dataset.section);
    });
    navGroups.forEach(({ heading, items }) => { heading.hidden = items.every((btn) => btn.hidden); });
    const visible = navItems.filter((btn) => !btn.hidden);
    document.getElementById('nav-empty').hidden = visible.length > 0;
    const focusable = visible.find((btn) => btn.dataset.section === currentSection) || visible[0];
    navItems.forEach((btn) => { btn.tabIndex = btn === focusable ? 0 : -1; });
    content.dataset.searching = 'true';
    searchResults.hidden = false;
    search.setAttribute('aria-expanded', 'true');
    content.scrollTop = 0;

    const countEl = document.getElementById('settings-results-count');
    countEl.textContent = matches.length
      ? `${matches.length} ${matches.length === 1 ? 'ajuste encontrado' : 'ajustes encontrados'}`
      : 'Sin coincidencias';

    if (!matches.length) {
      const emptyCard = document.createElement('div');
      emptyCard.className = 'search-empty-card';
      emptyCard.appendChild(createSpriteIcon('i-search', 'search-empty-icon'));
      const emptyHint = document.createElement('small');
      emptyHint.textContent = 'Prueba con «tema», «píldora» o «atajo». Pulsa Esc para volver.';
      emptyCard.append(emptyHint);
      resultList.replaceChildren(emptyCard);
    } else {
      resultList.replaceChildren(...matches.map((field) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'setting-result';
        const breadcrumb = document.createElement('span');
        breadcrumb.textContent = field.heading && normalize(field.heading) !== field.name
          ? `${field.sectionName} · ${field.heading}` : field.sectionName;
        const title = document.createElement('strong');
        title.textContent = field.label;
        const arrow = createSpriteIcon('i-arrow-up-right', 'setting-result-arrow');
        button.append(breadcrumb, title, arrow);
        button.addEventListener('click', () => {
          showSection(field.section.id);
          revealSetting(field.row, resolveSearchTarget(field));
        });
        return button;
      }));
    }

    if (opening) revealSection(searchResults);
  });

  function revealSetting(row, target) {
    clearSearchMatches();
    if (revealSettingFrame !== null) cancelAnimationFrame(revealSettingFrame);
    row.classList.add('setting-match');
    revealSettingFrame = requestAnimationFrame(() => {
      revealSettingFrame = null;
      if (!row.classList.contains('setting-match') || !row.checkVisibility()) return;
      row.scrollIntoView({ block: 'center', behavior: allowsMotion() ? 'smooth' : 'instant' });
      target?.focus({ preventScroll: true });
      matchClearTimer = setTimeout(() => {
        matchClearTimer = null;
        row.classList.remove('setting-match');
      }, 2400);
    });
  }

  function onDocumentKeyDown(event) {
    if ((event.ctrlKey || event.metaKey) && event.key?.toLowerCase() === 'k') {
      event.preventDefault();
      search.focus();
      search.select();
    } else if (event.key === 'Escape' && !searchResults.hidden) {
      event.preventDefault();
      resetSearch();
      search.focus();
    } else if (document.activeElement === search && !searchResults.hidden) {
      const first = resultList.querySelector('.setting-result');
      if (event.key === 'ArrowDown' && first) {
        event.preventDefault();
        first.focus();
      } else if (event.key === 'Enter' && first) {
        event.preventDefault();
        first.click();
      }
    } else if (!searchResults.hidden && resultList.contains(document.activeElement)) {
      const buttons = [...resultList.querySelectorAll('.setting-result')];
      const idx = buttons.indexOf(document.activeElement);
      if (idx === -1) return;
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        buttons[(idx + 1) % buttons.length]?.focus();
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        if (idx === 0) search.focus();
        else buttons[idx - 1]?.focus();
      } else if (event.key === 'Home') {
        event.preventDefault();
        buttons[0]?.focus();
      } else if (event.key === 'End') {
        event.preventDefault();
        buttons.at(-1)?.focus();
      }
    }
  }
  document.addEventListener('keydown', onDocumentKeyDown);

  document.querySelectorAll('[data-open-section]').forEach((btn) => btn.addEventListener('click', () => {
    showSection(btn.dataset.openSection);
    const heading = sections.get(currentSection).querySelector('h3');
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }));
  document.querySelectorAll('[data-open-file-tray]').forEach((btn) => btn.addEventListener('click', () => window.notch.openFileTray?.()));

  let cursorX = 0;
  let cursorY = 0;
  let gaze = '';
  let sceneSize;
  const sceneResizeObserver = new ResizeObserver(([entry]) => { sceneSize = entry.contentRect; });
  sceneResizeObserver.observe(welcomeScene);

  function stopGaze() {
    if (gazeFrame !== null) cancelAnimationFrame(gazeFrame);
    gazeFrame = null;
    if (!gaze) return;
    welcomeClawd.style.removeProperty('--look-x');
    welcomeClawd.style.removeProperty('--look-y');
    welcomeClawd.style.removeProperty('--casa-lean');
    gaze = '';
  }

  welcomeScene.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'touch' || !allowsMotion()) return;
    cursorX = event.offsetX;
    cursorY = event.offsetY;
    if (gazeFrame !== null) return;
    gazeFrame = requestAnimationFrame(() => {
      gazeFrame = null;
      if (!allowsMotion() || !sceneSize?.width || !sceneSize.height) return;
      const x = Math.round((cursorX / sceneSize.width - 0.5) * 10);
      const y = Math.round((cursorY / sceneSize.height - 0.5) * 6);
      const nextGaze = `${x},${y}`;
      if (gaze === nextGaze) return;
      welcomeClawd.style.setProperty('--look-x', `${x / 2}px`);
      welcomeClawd.style.setProperty('--look-y', `${y / 2}px`);
      welcomeClawd.style.setProperty('--casa-lean', `${x / 2}deg`);
      gaze = nextGaze;
    });
  }, { passive: true });
  welcomeScene.addEventListener('pointerleave', stopGaze);
  welcomeScene.addEventListener('pointercancel', stopGaze);

  function stopScene() {
    stopGaze();
    welcomeScene.classList.remove('is-greeting');
  }

  function onVisibilityChange() {
    root.dataset.animationSuspended = String(document.hidden);
    if (!document.hidden) return;
    stopScene();
    stopSectionMotion();
    finishMotion();
  }
  document.addEventListener('visibilitychange', onVisibilityChange);

  welcomeScene.addEventListener('click', () => {
    if (allowsMotion()) welcomeScene.classList.add('is-greeting');
  });
  for (const type of ['animationend', 'animationcancel']) {
    welcomeClawd.addEventListener(type, (event) => {
      if (event.target === welcomeClawd) welcomeScene.classList.remove('is-greeting');
    });
  }

  function cleanup() {
    if (cleanedUp) return;
    cleanedUp = true;

    activeDragAbort?.();

    if (sectionFrame !== null) cancelAnimationFrame(sectionFrame);
    if (gazeFrame !== null) cancelAnimationFrame(gazeFrame);
    if (revealSettingFrame !== null) cancelAnimationFrame(revealSettingFrame);
    if (reorderFocusFrame !== null) cancelAnimationFrame(reorderFocusFrame);
    sectionFrame = null;
    gazeFrame = null;
    revealSettingFrame = null;
    reorderFocusFrame = null;

    if (liveTimer !== null) clearTimeout(liveTimer);
    if (cacheFeedbackTimer !== null) clearTimeout(cacheFeedbackTimer);
    if (claudeFeedbackTimer !== null) clearTimeout(claudeFeedbackTimer);
    if (matchClearTimer !== null) clearTimeout(matchClearTimer);
    liveTimer = null;
    cacheFeedbackTimer = null;
    claudeFeedbackTimer = null;
    matchClearTimer = null;

    stopSectionMotion();
    stopScene();
    finishMotion();

    sceneResizeObserver.disconnect();
    unsubSettings?.();
    unsubDisplays?.();
    document.removeEventListener('keydown', onDocumentKeyDown);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    if (onSystemMediaChange) {
      systemLight.removeEventListener?.('change', onSystemMediaChange);
      systemReduced.removeEventListener?.('change', onSystemMediaChange);
    }
    window.removeEventListener?.('pagehide', cleanup);
    window.removeEventListener?.('beforeunload', cleanup);
    window.removeEventListener?.('focus', onHouseFocus);
  }

  window.addEventListener?.('pagehide', cleanup);
  window.addEventListener?.('beforeunload', cleanup);

  const [versionResult, settingsResult] = await initialValues;
  if (cleanedUp) return;
  const version = versionResult.value;
  if (version) {
    document.getElementById('sidebar-version').textContent = `v${version}`;
    document.getElementById('about-app-version').textContent = version;
  }
  settings = settingsResult.value || {};
  const { createKittenPreview } = await kittenModule;
  if (cleanedUp) return;
  document.querySelector('[data-mascot-preview="kitten"]').appendChild(createKittenPreview(document));
  // El logo de Ajustes es Michi (el dibujo de Clawd se queda oculto como molde de su vista previa).
  const brandIcon = document.querySelector('.casa-clawd-icon');
  if (brandIcon && !brandIcon.querySelector('.kitten-preview')) {
    brandIcon.appendChild(createKittenPreview(document, 'sentado'));
    brandIcon.dataset.michi = 'true';
  }

  // La Casa sigue el tema de Notch: "auto" = el de Windows, "light" o "dark" lo fijan.
  function applyTheme(data) {
    const choice = data && data.theme;
    const light = choice === 'light' || (choice !== 'dark' && systemLight.matches);
    setData(root, 'theme', light ? 'light' : 'dark');
    setData(root, 'christmas', data?.christmasDecor === true);
    const animMode = data?.animations || (systemReduced.matches ? 'system' : 'always');
    setData(root, 'animations', animMode);
    const reduced = animMode === 'off' || (animMode === 'system' && systemReduced.matches);
    setData(root, 'reduceMotion', reduced);
    if (reduced) {
      stopScene();
      stopSectionMotion();
      finishMotion();
    }
  }

  const preview = document.getElementById('appearance-preview');
  const previewFaces = preview.querySelectorAll('.preview-face');
  const previewTimes = preview.querySelectorAll('time');
  const previewMini = preview.querySelector('.preview-mini');
  const previewRestTime = previewMini.querySelector('time');
  const previewClosedLabel = document.getElementById('preview-closed-label');
  const mascotChoices = [...document.querySelectorAll('[data-mascot-choice]')];
  const islandChoices = [...document.querySelectorAll('[data-island-choice]')];
  let previewMascot = '';
  let previewClockKey = '';
  let previewMinute = -1;
  let clockFormatter;
  let closedDateFormatter;

  function updateMascotPreviews(data) {
    const mascot = data.mascot === 'kitten' ? 'kitten' : 'clawd';
    const previewKey = `${mascot}:${mascot === 'kitten' ? data.clawdCostume || 'none' : ''}`;
    if (previewMascot === previewKey) return;
    previewMascot = previewKey;
    for (const button of mascotChoices) {
      const pressed = String(button.dataset.mascotChoice === mascot);
      if (button.getAttribute('aria-pressed') !== pressed) button.setAttribute('aria-pressed', pressed);
    }
    stopScene();
    const kitten = mascot === 'kitten';
    for (const face of previewFaces) {
      face.replaceChildren(kitten ? createKittenPreview(document, 'sentado', { costume: data.clawdCostume }) : clawdPreview());
    }
    if (kitten || welcomeScene.dataset.mascot === 'kitten') {
      welcomeClawd.replaceChildren(kitten ? createKittenPreview(document, 'saludando', { costume: data.clawdCostume }) : clawdPreview());
    }
    setData(welcomeScene, 'mascot', mascot);
    const mascotName = kitten ? 'Gatito bebé' : 'Clawd';
    const greeting = kitten ? 'Saludar al gatito' : 'Saludar a Clawd';
    setText(document.getElementById('welcome-mascot-name'), greeting);
    welcomeScene.setAttribute('aria-label', greeting);
    setText(document.getElementById('mascot-current'), `${mascotName} seleccionado. Tócalo en la isla para cambiar de escena.`);
  }

  function updatePreview(data) {
    const previousStyle = root.dataset.islandStyle;
    applyIslandPlacement(root, data);
    if (previousStyle !== root.dataset.islandStyle) {
      for (const btn of islandChoices) btn.setAttribute('aria-pressed', String(btn.dataset.islandChoice === root.dataset.islandStyle));
    }
    const restShape = data.autoHideIdle ? 'bar' : data.autoHide === false ? 'pill' : 'mini';
    setData(previewMini, 'shape', restShape);
    setText(previewClosedLabel, { bar: 'Tras inactividad', mini: 'Isla cerrada', pill: 'Al cerrar el panel' }[restShape]);
    setData(preview, 'clock', data.islandClock !== false);
    setData(preview, 'glass', data.glass === true);
    setData(preview, 'face', data.clawd === false ? 'eyes' : 'clawd');
    updateMascotPreviews(data);
    const clockKey = `${data.locale || 'es-ES'}:${data.hour12 === true}:${root.dataset.closedContent}:${restShape}`;
    if (previewClockKey !== clockKey) {
      previewClockKey = clockKey;
      previewMinute = -1;
      const options = { hour: '2-digit', minute: '2-digit', hour12: data.hour12 === true };
      try { clockFormatter = new Intl.DateTimeFormat(data.locale || 'es-ES', options); }
      catch { clockFormatter = new Intl.DateTimeFormat('es-ES', options); }
      closedDateFormatter = root.dataset.closedContent === 'date' ? createClosedDateFormatter(data.locale) : null;
    }
    const now = new Date();
    const minute = Math.floor(now.getTime() / 60000);
    if (previewMinute === minute) return;
    previewMinute = minute;
    const parts = clockFormatter.formatToParts(now);
    const time = `${parts.find((part) => part.type === 'hour').value}:${parts.find((part) => part.type === 'minute').value}`;
    for (const node of previewTimes) setText(node, time);
    if (closedDateFormatter && restShape === 'mini') setText(previewRestTime, closedDateFormatter.format(now));
  }

  // El bloque que se ve es el que se copia (con la clave tapada): antes se enseñaba uno resumido que no servía
  let previewPort = null;
  async function updateClaudeConfigPreview(port) {
    const code = document.querySelector('#claude-config-preview code');
    const resolvedPort = Number(port) || 47823;
    if (!code || previewPort === resolvedPort) return;
    previewPort = resolvedPort;
    try {
      const text = await window.notch.ai?.setupPreview?.('claude');
      if (!text) throw new Error('sin bloque');
      if (previewPort === resolvedPort) setText(code, text);
    } catch {
      previewPort = null; // se vuelve a intentar la próxima vez
    }
  }

  function currentSettings() {
    return { ...settings, ...Object.fromEntries([...pending].map(([key, item]) => [key, item.value])) };
  }

  function setSelectedDisplay(monitor) {
    const id = String(monitor || 'primary');
    const previous = monitorSelect.querySelector('option[data-disconnected]');
    if (previous && previous.value !== id) previous.remove();
    if (id !== 'primary' && ![...monitorSelect.options].some(option => option.value === id)) {
      const option = new Option('Monitor desconectado · usando el principal', id);
      option.disabled = true;
      option.dataset.disconnected = '';
      monitorSelect.add(option);
    }
    if (monitorSelect.value !== id) monitorSelect.value = id;
  }

  function renderDisplayOptions(displays) {
    const primary = monitorSelect.options[0];
    monitorSelect.replaceChildren(primary, ...displays.map(({ id, label }) => new Option(label, id)));
    setSelectedDisplay(currentSettings().monitor);
  }

  function applySettingsToUI(data) {
    if (!data) return;
    applyTheme(data);
    updatePreview(data);
    updateClaudeConfigPreview(data.aiPort);
    const themeName = { dark: 'Oscuro', light: 'Claro', auto: 'Automático' }[data.theme] || 'Automático';
    const styleName = { notch: 'Clásica', attached: 'Integrada', floating: 'Flotante' }[data.islandStyle] || 'Clásica';
    setText(document.getElementById('summary-appearance'), `${themeName} · ${styleName}${data.glass === true ? ' · Cristal' : ''}`);
    setText(document.getElementById('summary-display'), data.autoHide !== false ? 'Isla compacta al cerrar' : 'Píldora al cerrar');
    setText(document.getElementById('summary-focus'), `${data.focusTargetMinutes || 120} min de objetivo diario`);

    // Campos con data-key directo
    setSelectedDisplay(data.monitor);
    inputFields.forEach((input) => {
      if (input === monitorSelect) return;
      const key = input.dataset.key;
      const val = data[key];
      if (val === undefined) return;

      if (input.type === 'checkbox') {
        if (input.checked !== Boolean(val)) input.checked = Boolean(val);
      } else {
        if (document.activeElement !== input && input.value !== String(val)) input.value = val;
      }
    });
    for (const [page, input] of pageShortcutInputs) {
      const value = getPageShortcut(page, data.pageShortcuts);
      if (document.activeElement !== input && input.value !== value) input.value = value;
    }

    // Etiquetas dinámicas
    const scale = data.scale ?? 100;
    setText(document.getElementById('val-scale'), `${scale}%`);

    const topGap = data.topGap ?? 8;
    setText(document.getElementById('val-topGap'), `${topGap} px`);

    // Fondo del panel abierto: solo se ven las opciones del modo elegido.
    const islandBg = ['color', 'image'].includes(data.islandBackground) ? data.islandBackground : 'default';
    const bgColorGroup = document.getElementById('island-bg-color');
    const bgImageGroup = document.getElementById('island-bg-image');
    if (bgColorGroup) bgColorGroup.hidden = islandBg !== 'color';
    if (bgImageGroup) bgImageGroup.hidden = islandBg !== 'image';
    setText(document.getElementById('val-islandImageDim'), `${data.islandImageDim ?? 45}%`);

    const lyricsOffset = Number(data.lyricsOffset ?? 0);
    setText(document.getElementById('val-lyricsOffset'), `${lyricsOffset > 0 ? '+' : ''}${lyricsOffset.toFixed(1)} s`);

    const cityField = document.getElementById('setting-weatherCity');
    if (cityField && document.activeElement !== cityField && cityField.value !== (data.weatherCity || '')) cityField.value = data.weatherCity || '';

    // Ciudades de reloj mundial (array a string)
    const worldClockInput = document.getElementById('setting-worldClockCities');
    if (worldClockInput && document.activeElement !== worldClockInput && Array.isArray(data.worldClockCities)) {
      const cities = data.worldClockCities.join(', ');
      if (worldClockInput.value !== cities) worldClockInput.value = cities;
    }

    renderPagesManager(data);
  }

  // ===========================================================================
  // Hito 3 · Gestión de «Páginas» (Reordenar y ocultar — Imagen 7)
  // ===========================================================================

  function normalizeCasaPageOrder(rawOrder) {
    const seen = new Set();
    const out = [];
    if (Array.isArray(rawOrder)) {
      for (const item of rawOrder) {
        if (PAGE_CATALOG[item] && !seen.has(item)) {
          seen.add(item);
          out.push(item);
        }
      }
    }
    for (const item of DEFAULT_PAGE_ORDER) {
      if (!seen.has(item)) {
        seen.add(item);
        out.push(item);
      }
    }
    return out;
  }

  function normalizeCasaHiddenPages(rawHidden, order) {
    const list = Array.isArray(rawHidden)
      ? rawHidden.filter((id) => PAGE_CATALOG[id])
      : [];
    const unique = Array.from(new Set(list));
    if (unique.length >= DEFAULT_PAGE_ORDER.length) {
      const keep = order[0] || 'home';
      return unique.filter((id) => id !== keep);
    }
    return unique;
  }

  function formatShortcutLabel(acc, fallback) {
    if (typeof acc === 'string' && acc.trim()) {
      return acc.trim().replace(/\b(CommandOrControl|CmdOrCtrl|Control)\b/gi, 'Ctrl');
    }
    return fallback;
  }

  function getPageShortcut(page, shortcuts) {
    const value = shortcuts?.[page];
    return typeof value === 'string' ? value : PAGE_CATALOG[page].defaultShortcut;
  }

  function moveDomItem(container, item, referenceNode) {
    if (!container || !item) return;
    if (item.parentNode === container && (referenceNode === item || item.nextElementSibling === referenceNode)) return;
    if (typeof container.moveBefore === 'function') {
      try {
        container.moveBefore(item, referenceNode || null);
        return;
      } catch {}
    }
    if (referenceNode) referenceNode.before(item);
    else container.appendChild(item);
  }

  function readPagePositions(list) {
    if (!allowsMotion() || currentSection !== 'sec-pildoras' || !searchResults.hidden) return null;
    return new Map([...list.children].map((card) => [card, card.getBoundingClientRect().top]));
  }

  function animatePageOrder(previous) {
    if (!previous || cleanedUp) return;
    reorderMotion.cancel();
    const offsets = [...previous].map(([card, top]) => [card, top - card.getBoundingClientRect().top]);
    const duration = 300 * getMotionScale();
    const easing = cssEasing('--spring-response');
    for (const [card, offset] of offsets) {
      if (Math.abs(offset) < 1) continue;
      reorderMotion.play(card, [{ translate: `0 ${offset}px` }, { translate: '0 0' }], { duration, easing });
    }
  }

  function announcePageMove(message) {
    if (cleanedUp) return;
    const liveEl = document.getElementById('casa-pages-live');
    if (!liveEl) return;
    if (liveTimer !== null) clearTimeout(liveTimer);
    liveEl.textContent = '';
    liveTimer = setTimeout(() => {
      liveTimer = null;
      if (!cleanedUp) liveEl.textContent = message;
    }, 60);
  }

  let activeDragPageId = null;
  let lastPagesRenderKey = '';

  function createPageCardElement(pageId) {
    const meta = PAGE_CATALOG[pageId];
    const li = document.createElement('li');
    li.className = 'casa-page-card';
    li.dataset.pageId = pageId;

    // 1. Asa de arrastre (con soporte de puntero y flechas de teclado)
    const handle = document.createElement('button');
    handle.type = 'button';
    handle.className = 'casa-page-handle';
    handle.setAttribute('aria-label', `Reordenar ${meta.title}`);
    handle.title = `Arrastra o usa flechas arriba/abajo para mover ${meta.title}`;
    handle.appendChild(createSpriteIcon('i-arrow-up-down'));

    // 2. Icono de la página
    const iconWrap = document.createElement('span');
    iconWrap.className = 'casa-page-icon';
    iconWrap.setAttribute('aria-hidden', 'true');
    iconWrap.appendChild(createSpriteIcon(meta.iconId));

    // 3. Título y descripción
    const copy = document.createElement('div');
    copy.className = 'casa-page-copy';
    const strong = document.createElement('strong');
    strong.textContent = meta.title;
    const small = document.createElement('small');
    small.textContent = meta.subtitle;
    copy.append(strong, small);

    // 4. Insignia de atajo
    const kbd = document.createElement('kbd');
    kbd.className = 'casa-page-shortcut';
    kbd.textContent = meta.defaultShortcut;

    // 5. Interruptor de visibilidad
    const toggle = document.createElement('input');
    toggle.type = 'checkbox';
    toggle.className = 'toggle-cb casa-page-toggle';
    toggle.dataset.pageToggle = pageId;
    toggle.setAttribute('aria-label', `Mostrar página ${meta.title}`);

    toggle.addEventListener('change', async () => {
      const cur = currentSettings();
      const order = normalizeCasaPageOrder(cur.pageOrder);
      const hiddenSet = new Set(normalizeCasaHiddenPages(cur.hiddenPages, order));
      if (toggle.checked) {
        hiddenSet.delete(pageId);
      } else {
        const visibleCount = order.filter((id) => !hiddenSet.has(id)).length;
        if (visibleCount <= 1) {
          toggle.checked = true;
          announcePageMove('Al menos una página debe permanecer activa en la isla.');
          return;
        }
        hiddenSet.add(pageId);
      }
      const nextHidden = Array.from(hiddenSet);
      await saveSetting('hiddenPages', nextHidden);
      announcePageMove(`${meta.title} ${toggle.checked ? 'visible en la barra' : 'oculta de la barra'}.`);
    });

    // Reordenación por teclado (flechas arriba / abajo sobre el asa)
    handle.addEventListener('keydown', async (ev) => {
      if (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown') return;
      ev.preventDefault();
      ev.stopPropagation();
      const cur = currentSettings();
      const order = [...normalizeCasaPageOrder(cur.pageOrder)];
      const idx = order.indexOf(pageId);
      if (idx === -1) return;
      const targetIdx = ev.key === 'ArrowUp' ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= order.length) return;
      const [moved] = order.splice(idx, 1);
      order.splice(targetIdx, 0, moved);
      await saveSetting('pageOrder', order);
      if (reorderFocusFrame !== null) cancelAnimationFrame(reorderFocusFrame);
      reorderFocusFrame = requestAnimationFrame(() => {
        reorderFocusFrame = null;
        const listEl = document.getElementById('casa-pages-list');
        const nextHandle = listEl?.querySelector(`.casa-page-card[data-page-id="${pageId}"] .casa-page-handle`);
        nextHandle?.focus({ preventScroll: true });
      });
      announcePageMove(`${meta.title} movida a la posición ${targetIdx + 1} de ${order.length}.`);
    });

    // Reordenación mediante arrastre con puntero sobre el asa
    handle.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0 || activeDragPageId) return;
      ev.preventDefault();
      const listEl = document.getElementById('casa-pages-list');
      if (!listEl) return;

      activeDragPageId = pageId;
      const pointerId = ev.pointerId;
      const startY = ev.clientY;
      let targetRefNode = li.nextElementSibling;
      let dragFrame = null;
      let dragY = startY;
      reorderMotion.cancel();

      const cardsSnapshot = [...listEl.children];
      const siblingBoxes = cardsSnapshot
        .filter((sibling) => sibling !== li)
        .map((sibling) => {
          const rect = sibling.getBoundingClientRect();
          return { el: sibling, midY: rect.top + rect.height / 2 };
        });

      try { handle.setPointerCapture(pointerId); } catch {}
      document.documentElement.classList.add('is-dragging-page');
      li.classList.add('is-dragging');
      handle.setAttribute('aria-pressed', 'true');

      const clearMarkers = () => {
        listEl.querySelectorAll('.casa-page-card').forEach((c) => {
          c.classList.remove('is-drop-before', 'is-drop-after');
        });
      };

      const updateDropSpot = (clientY) => {
        let foundBefore = null;
        for (const box of siblingBoxes) {
          if (clientY < box.midY) {
            foundBefore = box.el;
            break;
          }
        }
        li.style.translate = `0 ${Math.round(clientY - startY)}px`;
        if (targetRefNode === foundBefore) return;
        clearMarkers();
        targetRefNode = foundBefore;
        if (targetRefNode === li.nextElementSibling) return;
        if (targetRefNode) {
          targetRefNode.classList.add('is-drop-before');
        } else {
          cardsSnapshot.at(-1)?.classList.add('is-drop-after');
        }
      };

      const finishDrag = async (cancelled) => {
        if (dragFrame !== null) cancelAnimationFrame(dragFrame);
        dragFrame = null;
        document.removeEventListener('pointermove', onPointerMove);
        document.removeEventListener('pointerup', onPointerUp);
        document.removeEventListener('pointercancel', onPointerCancel);
        document.removeEventListener('keydown', onKeyDown, true);
        window.removeEventListener('blur', onWindowBlur);
        activeDragAbort = null;
        try {
          if (handle.hasPointerCapture?.(pointerId)) handle.releasePointerCapture(pointerId);
        } catch {}

        const previous = readPagePositions(listEl);
        clearMarkers();
        li.style.removeProperty('translate');
        li.classList.remove('is-dragging');
        handle.setAttribute('aria-pressed', 'false');
        document.documentElement.classList.remove('is-dragging-page');
        activeDragPageId = null;

        if (cancelled || targetRefNode === li || targetRefNode === li.nextElementSibling) {
          animatePageOrder(previous);
          if (cancelled) announcePageMove(`Reordenación de ${meta.title} cancelada.`);
          return;
        }

        lastPagesRenderKey = '';
        moveDomItem(listEl, li, targetRefNode);
        animatePageOrder(previous);
        handle.focus({ preventScroll: true });

        const nextOrder = [...listEl.querySelectorAll('.casa-page-card')]
          .map((c) => c.dataset.pageId)
          .filter(Boolean);
        const newPos = nextOrder.indexOf(pageId) + 1;
        await saveSetting('pageOrder', nextOrder);
        announcePageMove(`${meta.title} movida a la posición ${newPos} de ${nextOrder.length}.`);
      };

      const onPointerMove = (moveEv) => {
        if (moveEv.pointerId !== pointerId) return;
        dragY = moveEv.clientY;
        if (dragFrame !== null) return;
        dragFrame = requestAnimationFrame(() => {
          dragFrame = null;
          updateDropSpot(dragY);
        });
      };
      const onPointerUp = (upEv) => {
        if (upEv.pointerId !== pointerId) return;
        if (Math.abs(upEv.clientY - startY) > 3) updateDropSpot(upEv.clientY);
        finishDrag(false);
      };
      const onPointerCancel = (cancelEv) => {
        if (cancelEv.pointerId !== pointerId) return;
        finishDrag(true);
      };
      const onKeyDown = (keyEv) => {
        if (keyEv.key === 'Escape') {
          keyEv.preventDefault();
          keyEv.stopPropagation();
          finishDrag(true);
        }
      };
      const onWindowBlur = () => {
        finishDrag(true);
      };

      activeDragAbort = () => finishDrag(true);
      document.addEventListener('pointermove', onPointerMove);
      document.addEventListener('pointerup', onPointerUp);
      document.addEventListener('pointercancel', onPointerCancel);
      document.addEventListener('keydown', onKeyDown, true);
      window.addEventListener('blur', onWindowBlur);
    });

    li.append(handle, iconWrap, copy, kbd, toggle);
    return li;
  }

  function renderPagesManager(data) {
    const listEl = document.getElementById('casa-pages-list');
    if (!listEl || activeDragPageId) return;

    const order = normalizeCasaPageOrder(data?.pageOrder);
    const hidden = new Set(normalizeCasaHiddenPages(data?.hiddenPages, order));
    const resolvedShortcuts = order.map((id) => formatShortcutLabel(getPageShortcut(id, data.pageShortcuts), ''));
    const pagesKey = JSON.stringify([order, [...hidden].sort(), resolvedShortcuts]);
    if (lastPagesRenderKey === pagesKey && listEl.children.length === order.length) return;
    lastPagesRenderKey = pagesKey;

    const reordered = listEl.children.length === order.length
      && order.some((id, index) => listEl.children[index].dataset.pageId !== id);
    const previous = reordered ? readPagePositions(listEl) : null;
    const visibleCount = order.filter((id) => !hidden.has(id)).length;

    const existing = new Map();
    listEl.querySelectorAll('.casa-page-card').forEach((el) => {
      if (el.dataset.pageId) existing.set(el.dataset.pageId, el);
    });

    for (const [index, pageId] of order.entries()) {
      let card = existing.get(pageId);
      if (!card) {
        card = createPageCardElement(pageId);
      }
      const target = listEl.children[index];
      if (target !== card) moveDomItem(listEl, card, target || null);

      const enabled = !hidden.has(pageId);
      setData(card, 'enabled', enabled);

      const toggle = card.querySelector('.casa-page-toggle');
      if (toggle) {
        if (toggle.checked !== enabled) toggle.checked = enabled;
        const disabled = enabled && visibleCount <= 1;
        if (toggle.disabled !== disabled) toggle.disabled = disabled;
      }

      const kbd = card.querySelector('.casa-page-shortcut');
      if (kbd) {
        setText(kbd, resolvedShortcuts[index]);
        kbd.hidden = !resolvedShortcuts[index];
      }
    }
    animatePageOrder(previous);
  }

  document.getElementById('btn-reset-pages')?.addEventListener('click', async () => {
    await saveSetting('pageOrder', [...DEFAULT_PAGE_ORDER]);
    await saveSetting('hiddenPages', []);
    announcePageMove('Orden y visibilidad de páginas restablecidos.');
  });

  document.getElementById('btn-jump-pages')?.addEventListener('click', () => {
    showSection('sec-pildoras');
    const manager = document.getElementById('casa-pages-manager');
    if (manager) {
      revealSetting(manager, manager.querySelector('.casa-page-handle'));
    }
  });

  applySettingsToUI(settings);
  revealSection(sections.get(currentSection));
  onSystemMediaChange = () => applyTheme(currentSettings());
  systemLight.addEventListener?.('change', onSystemMediaChange);
  systemReduced.addEventListener?.('change', onSystemMediaChange);

  function setSaveStatus(status, text) {
    const el = document.getElementById('save-status');
    el.dataset.status = status;
    el.textContent = text;
    document.getElementById('retry-settings').hidden = status !== 'error';
  }

  // Una sola cola mantiene el orden incluso al alternar varios ajustes muy rápido.
  function saveSetting(key, value) {
    const sequence = ++saveSequence;
    pending.set(key, { sequence, value });
    applySettingsToUI(currentSettings());
    setSaveStatus('saving', 'Guardando…');
    saveQueue = saveQueue.then(async () => {
      try {
        const result = await window.notch.saveSetting(key, value);
        if (!result?.ok) throw new Error('No se pudo guardar el ajuste');
        settings = { ...settings, [key]: value };
        failedSettings.delete(key);
      } catch (err) {
        failedSettings.set(key, value);
        console.warn(`[casa-clawd] Error guardando ${key}:`, err);
      }
      if (pending.get(key)?.sequence === sequence) pending.delete(key);
      applySettingsToUI(currentSettings());
      if (!pending.size) {
        setSaveStatus(
          failedSettings.size ? 'error' : 'saved',
          failedSettings.size
            ? `${failedSettings.size} ${failedSettings.size === 1 ? 'ajuste sin guardar' : 'ajustes sin guardar'}`
            : 'Todo guardado',
        );
      }
      if (key.startsWith('voice')) updateVoiceStatus();
      if (key === 'ai' || key === 'aiPort') updateAiServerStatus();
    });
    return saveQueue;
  }

  document.getElementById('retry-settings').addEventListener('click', () => {
    for (const [key, value] of failedSettings) saveSetting(key, value);
  });

  document.querySelectorAll('[data-island-choice]').forEach((btn) => btn.addEventListener('click', () => {
    const style = btn.dataset.islandChoice;
    if (style !== currentSettings().islandStyle) saveSetting('islandStyle', style);
  }));

  document.querySelectorAll('[data-mascot-choice]').forEach((button) => button.addEventListener('click', () => {
    if (currentSettings().mascot === button.dataset.mascotChoice) return;
    saveSetting('mascot', button.dataset.mascotChoice);
  }));

  // Guardar configuración al cambiar campos
  inputFields.forEach((input) => {
    const key = input.dataset.key;

    input.addEventListener('change', async () => {
      let val;
      if (input.type === 'checkbox') {
        val = input.checked;
      } else if (input.type === 'number' || input.type === 'range') {
        val = Number(input.value);
      } else {
        val = input.value;
      }

      if (!input.checkValidity()) { input.reportValidity(); return; }
      await saveSetting(key, val);
    });

    // Actualización visual en vivo para sliders
    if (input.type === 'range') {
      input.addEventListener('input', () => {
        if (key === 'scale') {
          setText(document.getElementById('val-scale'), `${input.value}%`);
        } else if (key === 'topGap') {
          const topGap = Number(input.value);
          setText(document.getElementById('val-topGap'), `${topGap} px`);
          applyIslandPlacement(root, { ...currentSettings(), topGap });
        } else if (key === 'islandImageDim') {
          setText(document.getElementById('val-islandImageDim'), `${input.value}%`);
        } else if (key === 'lyricsOffset') {
          const num = Number(input.value);
          setText(document.getElementById('val-lyricsOffset'), `${num > 0 ? '+' : ''}${num.toFixed(1)} s`);
        }
      });
    }
  });

  // Fondo del panel abierto: elegir o quitar tu foto.
  const bgStatus = document.getElementById('island-bg-status');
  const BG_ERRORS = {
    format: 'Elige una imagen PNG, JPG o WebP.',
    size: 'La imagen supera los 12 MB.',
    decode: 'No se pudo abrir esa imagen.',
    read: 'No se pudo guardar la imagen.',
    busy: 'Espera a que termine la anterior.',
  };
  document.getElementById('btn-island-bg-pick')?.addEventListener('click', async () => {
    const result = await window.notch.islandBackground?.pick().catch(() => null);
    if (result?.canceled) return;
    setText(bgStatus, result?.ok ? 'Listo: abre la isla para verla.' : BG_ERRORS[result?.error] || 'No se pudo usar esa imagen.');
  });
  document.getElementById('btn-island-bg-clear')?.addEventListener('click', async () => {
    const result = await window.notch.islandBackground?.clear().catch(() => null);
    setText(bgStatus, result?.ok ? 'Imagen quitada.' : 'No se pudo quitar la imagen.');
  });

  // Ciudades de reloj mundial
  const worldClockInput = document.getElementById('setting-worldClockCities');
  if (worldClockInput) {
    worldClockInput.addEventListener('change', async () => {
      const cities = worldClockInput.value
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean);
      await saveSetting('worldClockCities', cities);
    });
  }

  // La ciudad del clima: se busca dónde queda y, si hay varias con ese nombre, se puede cambiar
  const cityInput = document.getElementById('setting-weatherCity');
  const cityStatus = document.getElementById('weather-city-status');
  const cityOptions = document.getElementById('weather-city-options');
  if (cityInput && cityStatus && cityOptions && window.notch.weather?.setCity) {
    const cityHint = cityStatus.textContent;
    let search = 0;
    const showPlaces = (place, places) => {
      setText(cityStatus, `${place.name}${place.where ? ` · ${place.where}` : ''}`);
      const others = places.filter((other) => other.where !== place.where || other.name !== place.name);
      cityOptions.hidden = !others.length;
      cityOptions.replaceChildren(...others.map((other) => {
        const option = document.createElement('button');
        option.type = 'button';
        option.className = 'city-option';
        option.textContent = `${other.name}${other.where ? ` · ${other.where}` : ''}`;
        option.addEventListener('click', async () => {
          const result = await window.notch.weather.setPlace(other).catch(() => null);
          if (!result?.ok) { setText(cityStatus, 'No se pudo guardar. Prueba otra vez.'); return; }
          cityInput.value = other.name;
          showPlaces(other, places);
        });
        return option;
      }));
    };
    cityInput.addEventListener('change', async () => {
      const text = cityInput.value.trim();
      cityOptions.hidden = true;
      if (!text) { cityInput.value = currentSettings().weatherCity || ''; setText(cityStatus, cityHint); return; }
      const mine = ++search;
      setText(cityStatus, 'Buscando…');
      const result = await window.notch.weather.setCity(text).catch(() => null);
      if (mine !== search) return;
      if (result?.ok) { cityInput.value = result.place.name; showPlaces(result.place, result.places || []); return; }
      setText(cityStatus, result?.reason === 'unknown' ? `No encuentro «${text}». Prueba con el país: «Cúcuta, Colombia».` : 'Sin conexión: no se pudo buscar. Tu ciudad sigue siendo la de antes.');
    });
    cityInput.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.preventDefault();
      cityInput.blur();
    });
    // al encender el clima por primera vez, lo siguiente es la ciudad
    document.getElementById('setting-weather')?.addEventListener('change', (event) => {
      if (event.target.checked && !currentSettings().weatherPlace) { cityInput.focus({ preventScroll: true }); cityInput.select(); }
    });
  }

  // Un aviso de la isla puede abrir la Casa en una sección («¿En qué ciudad estás?»)
  const openAt = (section) => {
    if (!sections.has(section)) return;
    showSection(section);
    if (section === 'sec-widgets') cityInput?.scrollIntoView({ block: 'center' });
  };
  window.notch.onCasaSection?.(openAt);
  if (location.hash.length > 1) openAt(location.hash.slice(1));

  // Restablecer desfase de letras a 0 s
  const btnResetOffset = document.getElementById('btn-reset-offset');
  if (btnResetOffset) {
    btnResetOffset.addEventListener('click', async () => {
      const slider = document.getElementById('setting-lyricsOffset');
      const valOffset = document.getElementById('val-lyricsOffset');
      if (slider) slider.value = '0.0';
      if (valOffset) setText(valOffset, '0.0 s');
      await saveSetting('lyricsOffset', 0);
    });
  }

  // Borrar caché de letras
  const btnClearLyrics = document.getElementById('btn-clear-lyrics-cache');
  const cacheFeedback = document.getElementById('lyrics-cache-feedback');
  if (btnClearLyrics) {
    btnClearLyrics.addEventListener('click', async () => {
      btnClearLyrics.disabled = true;
      if (cacheFeedbackTimer !== null) {
        clearTimeout(cacheFeedbackTimer);
        cacheFeedbackTimer = null;
      }
      try {
        const res = await window.notch.lyrics.clearCache();
        if (res?.ok === false) throw new Error(res.error || 'Error');
        if (cacheFeedback) {
          setInlineFeedback(cacheFeedback, true, 'Caché borrada');
          cacheFeedbackTimer = setTimeout(() => {
            cacheFeedbackTimer = null;
            cacheFeedback.hidden = true;
          }, 3000);
        }
      } catch {
        if (cacheFeedback) {
          setInlineFeedback(cacheFeedback, false, 'Error al borrar caché');
        }
      } finally {
        btnClearLyrics.disabled = false;
      }
    });
  }

  // Abrir carpeta %APPDATA%\Notch
  const btnOpenAppData = document.getElementById('btn-open-appdata');
  if (btnOpenAppData) {
    btnOpenAppData.addEventListener('click', () => {
      window.notch.openDataFolder();
    });
  }

  // Estado del servidor Claude Code / IA
  async function updateAiServerStatus() {
    const dot = document.getElementById('server-status-dot');
    const label = document.getElementById('server-status-label');
    if (!dot || !label) return;
    try {
      const aiState = await window.notch.ai?.getState?.();
      const listening = aiState?.server?.listening === true;
      const port = aiState?.server?.port || currentSettings().aiPort || 47823;
      updateClaudeConfigPreview(port);
      if (listening) {
        dot.style.background = 'var(--accent)';
        label.textContent = `Servidor activo en http://127.0.0.1:${port}`;
      } else {
        dot.style.background = 'var(--danger)';
        label.textContent = `Servidor inactivo o detenido (puerto ${port})`;
      }
    } catch {
      dot.style.background = 'var(--danger)';
      label.textContent = 'Servidor inactivo';
    }
  }

  async function updateVoiceStatus() {
    const request = ++voiceCheck;
    const card = document.getElementById('voice-diagnostics');
    const symbolWrap = card?.querySelector('.diagnostic-symbol');
    const title = document.getElementById('voice-status-title');
    const detail = document.getElementById('voice-status-detail');
    const button = document.getElementById('btn-check-voice');
    button.disabled = true;
    // que se note que comprobó: «Comprobando…» un momento y luego el resultado con la hora
    const label = button.textContent;
    button.textContent = 'Comprobando…';
    title.textContent = 'Comprobando el micrófono y el modelo…';
    card.dataset.status = 'checking';
    const started = performance.now();
    try {
      const status = await window.notch.voice?.getStatus?.();
      await new Promise((done) => setTimeout(done, Math.max(0, 650 - (performance.now() - started))));
      if (request !== voiceCheck) return;
      if (!status) throw new Error('Estado no disponible');
      const ready = status.modelAvailable && status.micAllowed && status.helperReady !== false;
      card.dataset.status = ready ? 'ready' : 'warning';
      symbolWrap?.replaceChildren(createSpriteIcon(ready ? 'i-mic' : 'i-warning'));
      const active = { recording: 'Escuchando', transcribing: 'Transcribiendo tu voz' };
      title.textContent = !status.micAllowed ? 'El micrófono está bloqueado' : !status.modelAvailable ? 'Falta el modelo de voz' : status.helperReady === false ? 'El dictado se está preparando' : active[status.state] || 'Listo para escucharte';
      detail.textContent = !status.micAllowed ? 'Permite el acceso al micrófono para aplicaciones de escritorio en Windows.' : !status.modelAvailable ? 'Descárgalo una vez con el botón de abajo.' : status.helperReady === false ? 'Espera a que se inicie el servicio de audio de la isla.' : 'Usa el botón del micrófono o tu atajo para iniciar y detener el dictado.';
      document.getElementById('voice-model-status').textContent = !status.modelAvailable ? 'Modelo no encontrado' : status.engine === 'precise' ? 'Dictado preciso' : 'Dictado básico';
      renderVoiceModels(status);
      document.getElementById('voice-mic-status').textContent = status.micAllowed ? 'Micrófono permitido' : 'Micrófono bloqueado';
      document.getElementById('voice-model-path').textContent = `Ruta actual: ${status.modelPath || 'Automática'}`;
      const at = new Date().toLocaleTimeString('es', { hour: 'numeric', minute: '2-digit' });
      detail.textContent += ` Comprobado a las ${at}.`;
      card.animate?.([{ transform: 'scale(0.985)' }, { transform: 'scale(1)' }], { duration: 260, easing: 'cubic-bezier(.2,.9,.3,1.3)' });
    } catch {
      if (request !== voiceCheck) return;
      card.dataset.status = 'warning';
      symbolWrap?.replaceChildren(createSpriteIcon('i-warning'));
      title.textContent = 'No se pudo comprobar el dictado';
      detail.textContent = 'Pulsa Comprobar para volver a consultar su estado.';
    } finally {
      if (request === voiceCheck) { button.disabled = false; button.textContent = label; }
    }
  }
  document.getElementById('btn-check-voice').addEventListener('click', updateVoiceStatus);

  /** Tarjeta «Dictado preciso»: qué modelo hay, el botón de descarga y su progreso. */
  function renderVoiceModels(status) {
    if (!status) return;
    const card = document.getElementById('voice-precise-card');
    const precise = document.getElementById('btn-voice-precise');
    const whisper = document.getElementById('btn-voice-whisper');
    const busy = status.downloading;
    card.dataset.state = busy ? 'downloading' : status.preciseReady ? 'ready' : 'missing';
    document.getElementById('voice-precise-title').textContent = status.preciseReady ? 'Dictado preciso, listo' : 'Dictado preciso';
    document.getElementById('voice-precise-detail').textContent = !status.preciseReady
      ? 'Un modelo mejor (Parakeet) que se equivoca mucho menos en español, sobre todo con ruido o si hablas bajito. Funciona en tu equipo, sin internet.'
      : status.engine === 'precise'
        ? 'Michi dicta con Parakeet, en tu equipo. Mientras dictas usa algo más de 1 GB de RAM y la suelta unos segundos después.'
        : 'Está descargado, pero ahora se usa Whisper por el idioma o por el modelo que elegiste abajo.';
    precise.hidden = status.preciseReady;
    // Los subtítulos en vivo y las notas de reunión siguen con Whisper
    whisper.hidden = status.whisperReady;
    precise.disabled = whisper.disabled = Boolean(busy);
    const progress = busy ? (busy.phase === 'extract' ? 'Descomprimiendo…' : `Descargando… ${busy.percent} %`) : '';
    precise.textContent = busy?.kind === 'precise' ? progress : 'Descargar dictado preciso (490 MB)';
    whisper.textContent = busy?.kind === 'whisper' ? progress : 'Descargar Whisper (148 MB)';
    if (!busy && !status.whisperReady && !document.getElementById('voice-precise-status').textContent) {
      document.getElementById('voice-precise-status').textContent = 'Whisper solo hace falta para los subtítulos en vivo, las notas de reunión y algunos idiomas.';
    }
  }

  async function downloadVoiceModel(kind) {
    const note = document.getElementById('voice-precise-status');
    note.textContent = '';
    const result = await window.notch.voice.downloadModel(kind).catch((error) => ({ ok: false, error: error.message }));
    note.textContent = result?.ok ? 'Modelo listo.' : result?.error === 'download_in_progress' ? 'Ya se está descargando.' : (result?.error || 'No se pudo descargar el modelo.');
    void updateVoiceStatus();
  }
  document.getElementById('btn-voice-precise').addEventListener('click', () => void downloadVoiceModel('precise'));
  document.getElementById('btn-voice-whisper').addEventListener('click', () => void downloadVoiceModel('whisper'));
  window.notch?.voice?.onDownloadProgress?.((progress) => {
    const button = document.getElementById(progress?.kind === 'whisper' ? 'btn-voice-whisper' : 'btn-voice-precise');
    if (progress?.phase === 'done') return void updateVoiceStatus();
    document.getElementById('voice-precise-card').dataset.state = 'downloading';
    button.disabled = true;
    button.textContent = progress?.phase === 'extract' ? 'Descomprimiendo… (tarda un minuto)' : `Descargando… ${progress?.percent ?? 0} %`;
  });

  // Botón para copiar bloque de configuración de Claude Code
  const btnCopyClaude = document.getElementById('btn-copy-claude-setup');
  const claudeFeedback = document.getElementById('claude-copy-feedback');
  if (btnCopyClaude) {
    btnCopyClaude.addEventListener('click', async () => {
      if (claudeFeedbackTimer !== null) {
        clearTimeout(claudeFeedbackTimer);
        claudeFeedbackTimer = null;
      }
      try {
        if (window.notch?.ai?.copySetup) {
          const res = await window.notch.ai.copySetup('claude');
          if (res === false) throw new Error('Error al copiar');
        } else throw new Error('No se pudo copiar');
        if (claudeFeedback) {
          setInlineFeedback(claudeFeedback, true, 'Copiado');
          claudeFeedbackTimer = setTimeout(() => {
            claudeFeedbackTimer = null;
            claudeFeedback.hidden = true;
          }, 3000);
        }
      } catch (err) {
        console.warn('[casa-clawd] Error copiando configuración:', err);
        if (claudeFeedback) {
          setInlineFeedback(claudeFeedback, false, 'Error al copiar');
        }
      }
    });
  }

  // Tocar el bloque, o copiarlo a mano, también lleva el bueno (el que se ve tiene la clave tapada)
  const claudePreview = document.getElementById('claude-config-preview');
  claudePreview?.addEventListener('copy', (event) => { event.preventDefault(); btnCopyClaude?.click(); });
  claudePreview?.addEventListener('click', () => { if (!String(window.getSelection?.() || '')) btnCopyClaude?.click(); });

  // Escuchar cambios de settings provenientes de main
  unsubSettings = window.notch.onSettingsChange?.((newSettings) => {
    settings = newSettings || {};
    applySettingsToUI(currentSettings());
    if (currentSection === 'sec-claude-code') updateAiServerStatus();
    if (currentSection === 'sec-voz-acerca') updateVoiceStatus();
  });
  let receivedDisplays = false;
  unsubDisplays = window.notch.onDisplayOptionsChange?.((displays) => {
    receivedDisplays = true;
    renderDisplayOptions(displays);
  });
  void window.notch.getDisplayOptions?.().then(displays => {
    if (!cleanedUp && !receivedDisplays && displays) renderDisplayOptions(displays);
  }).catch(err => console.warn('[casa-clawd] No se pudieron listar los monitores:', err));
});
