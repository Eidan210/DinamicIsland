// =============================================================================
//  renderer/casa-clawd.js — Lógica de la ventana «Casa de Clawd» (Fase 16)
// =============================================================================

'use strict';

document.addEventListener('DOMContentLoaded', async () => {
  const navItems = [...document.querySelectorAll('.nav-item')];
  const sections = new Map([...document.querySelectorAll('.casa-section')].map((section) => [section.id, section]));
  const inputFields = [...document.querySelectorAll('[data-key]')];
  const content = document.querySelector('.casa-content');
  const search = document.getElementById('settings-search');
  const pending = new Map();
  const failedSettings = new Map();
  const searchResults = document.getElementById('settings-results');
  const resultList = document.getElementById('settings-results-list');
  const normalize = text => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  let saveQueue = Promise.resolve();
  let saveSequence = 0;
  let voiceCheck = 0;
  let currentSection = 'sec-general';
  let settings = {};
  const initialValues = Promise.allSettled([
    Promise.resolve().then(() => window.notch.getVersion?.()),
    Promise.resolve().then(() => window.notch.getSettings()),
  ]);
  const kittenModule = import('./modules/kitten.js');
  const iconPaths = [
    'M4 3h12v14H4z M7 7h6 M7 10h6 M7 13h3',
    'M2 3h16v11H2z M6 18h8 M10 14v4',
    'M10 2a8 8 0 1 0 8 8c0-2-3-1-4-2s0-6-4-6z M5 9h.1 M8 5h.1 M5 13h.1',
    'M8 14V4l8-2v10 M8 7l8-2 M8 14c0 3-5 3-5 0s5-3 5 0 M16 12c0 3-5 3-5 0s5-3 5 0',
    'M2 2h6v6H2z M12 2h6v6h-6z M2 12h6v6H2z M12 12h6v6h-6z',
    'M3 4h14v14H3z M3 8h14 M6 2v4 M14 2v4 M6 11h2 M12 11h2 M6 14h2',
    'M8 5h10 M8 10h10 M8 15h10 M2 5l1 1 2-3 M2 10l1 1 2-3 M2 15l1 1 2-3',
    'M10 3a7 7 0 1 0 7 7 M10 6v4l3 2 M8 1h4 M15 3l2 2',
    'M10 2S4 9 4 12a6 6 0 0 0 12 0c0-3-6-10-6-10z M7 12a3 3 0 0 0 3 3',
    'M2 4h16v13H2z M2 11h5l1 3h4l1-3h5',
    'M4 13V8a6 6 0 0 1 12 0v5l2 2H2z M8 18h4',
    'M7 5 2 10l5 5 M13 5l5 5-5 5 M11 3 9 17',
    'm10 2 2.2 5.8L18 10l-5.8 2.2L10 18l-2.2-5.8L2 10l5.8-2.2z',
    'M7 5a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0z M4 9v1a6 6 0 0 0 12 0V9 M10 16v3 M7 19h6',
  ];
  navItems.forEach((btn, index) => {
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('viewBox', '0 0 20 20');
    icon.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(icon.namespaceURI, 'path');
    path.setAttribute('d', iconPaths[index]);
    icon.appendChild(path);
    btn.prepend(icon);
    btn.id = `nav-${btn.dataset.section}`;
    btn.setAttribute('aria-controls', btn.dataset.section);
    document.getElementById(btn.dataset.section)?.setAttribute('aria-labelledby', btn.id);
  });
  const navGroups = [];
  for (const [start, end, label] of [[0, 5, 'TU ISLA'], [5, 9, 'TU DÍA'], [9, 11, 'A MANO'], [11, 14, 'ASISTENTES']]) {
    const heading = document.createElement('span');
    heading.className = 'nav-group';heading.textContent = label;heading.setAttribute('role', 'presentation');
    navItems[start].before(heading);
    navGroups.push({ heading, items: navItems.slice(start, end) });
  }
  const clawdPreview = () => document.querySelector('.casa-clawd-icon svg').cloneNode(true);
  document.getElementById('welcome-clawd').appendChild(clawdPreview());
  document.querySelector('[data-mascot-preview="clawd"]').appendChild(clawdPreview());

  function resetSearch() {
    search.value = '';
    searchResults.hidden = true;
    content.dataset.searching = 'false';
    navItems.forEach(btn => {
      btn.hidden = false;
      btn.tabIndex = btn.dataset.section === currentSection ? 0 : -1;
    });
    navGroups.forEach(({ heading }) => { heading.hidden = false; });
    document.getElementById('nav-empty').hidden = true;
  }

  function showSection(targetId) {
    if (!sections.has(targetId)) return;
    if (!searchResults.hidden || search.value) resetSearch();
    document.querySelectorAll('.setting-match').forEach(row => row.classList.remove('setting-match'));
    content.scrollTop = 0;
    if (targetId === currentSection) return;
    sections.get(currentSection).classList.remove('is-active');
    currentSection = targetId;
    navItems.forEach((btn) => {
      const active = btn.dataset.section === targetId;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
      btn.tabIndex = active ? 0 : -1;
      if (active) document.getElementById('toolbar-section').textContent = btn.textContent.trim();
    });
    sections.get(targetId).classList.add('is-active');
    if (targetId === 'sec-claude-code') updateAiServerStatus();
    if (targetId === 'sec-voz-acerca') updateVoiceStatus();
  }
  navItems.forEach((btn) => {
    btn.tabIndex = btn.classList.contains('is-active') ? 0 : -1;
    btn.addEventListener('click', () => showSection(btn.dataset.section));
    btn.addEventListener('keydown', event => {
      const visible = navItems.filter(item => !item.hidden);
      const index = visible.indexOf(btn);
      const next = event.key === 'ArrowDown' ? visible[(index + 1) % visible.length]
        : event.key === 'ArrowUp' ? visible[(index - 1 + visible.length) % visible.length]
        : event.key === 'Home' ? visible[0] : event.key === 'End' ? visible.at(-1) : null;
      if (!next) return;
      event.preventDefault();
      showSection(next.dataset.section);
      next.focus();
    });
  });
  const actionLabels = {
    'btn-check-voice': 'Micrófono y modelo de voz',
    'btn-clear-lyrics-cache': 'Borrar caché de letras',
    'btn-copy-claude-setup': 'Configurar Claude Code',
    'btn-open-appdata': 'Abrir carpeta de datos',
    'btn-reset-pages': 'Páginas (reordenar y ocultar)',
    'btn-open-file-tray': 'Convertir y enviar archivos',
  };
  const searchActions = [...Object.keys(actionLabels).map((id) => document.getElementById(id)), document.getElementById('setting-worldClockCities')];
  const searchFields = [...inputFields, ...searchActions].map(input => {
    const section = input.closest('.casa-section');
    const row = input.closest('.form-group, .form-group-toggle, .appearance-card, .voice-diagnostics, .form-actions-box, .claude-setup-box, .casa-pages-card, .casa-file-card') || input.parentElement;
    const label = actionLabels[input.id] || input.labels?.[0]?.textContent.trim() || input.getAttribute('aria-label') || input.id;
    const sectionName = section.querySelector('h3').textContent;
    return { input, section, row, label, sectionName, text: normalize(`${sectionName} ${label} ${row.textContent}`) };
  });
  search.addEventListener('input', () => {
    const query = normalize(search.value.trim());
    if (!query) { resetSearch(); return; }
    const words = query.split(/\s+/);
    const matches = searchFields.filter(field => words.every(word => field.text.includes(word)));
    const matchingSections = new Set(matches.map(field => field.section.id));
    navItems.forEach(btn => {
      btn.hidden = !matchingSections.has(btn.dataset.section);
    });
    navGroups.forEach(({ heading, items }) => { heading.hidden = items.every(btn => btn.hidden); });
    const visible = navItems.filter(btn => !btn.hidden);
    document.getElementById('nav-empty').hidden = visible.length > 0;
    const focusable = visible.find(btn => btn.dataset.section === currentSection) || visible[0];
    navItems.forEach(btn => { btn.tabIndex = btn === focusable ? 0 : -1; });
    content.dataset.searching = 'true';searchResults.hidden = false;content.scrollTop = 0;
    document.getElementById('settings-results-count').textContent = matches.length ? `${matches.length} ${matches.length === 1 ? 'ajuste encontrado' : 'ajustes encontrados'} · Elige uno para abrirlo` : 'Sin resultados. Prueba con «tema», «Focus» o «micrófono».';
    resultList.replaceChildren(...matches.map(field => {
      const button = document.createElement('button');button.type = 'button';button.className = 'setting-result';
      const breadcrumb = document.createElement('span');breadcrumb.textContent = field.sectionName;
      const title = document.createElement('strong');title.textContent = field.label;
      const arrow = document.createElement('i');arrow.textContent = '↗';arrow.setAttribute('aria-hidden', 'true');
      button.append(breadcrumb, title, arrow);
      button.addEventListener('click', () => {
        showSection(field.section.id);field.row.classList.add('setting-match');
        requestAnimationFrame(() => {
          field.row.scrollIntoView({ block: 'center' });
          const target = field.input.hidden ? field.row.querySelector('button') : field.input;
          target?.focus({ preventScroll: true });
        });
      });
      return button;
    }));
  });
  document.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault(); search.focus(); search.select();
    } else if (event.key === 'Escape' && !searchResults.hidden) {
      event.preventDefault();
      resetSearch();
      search.focus();
    } else if (document.activeElement === search && !searchResults.hidden) {
      const first = resultList.firstElementChild;
      if (event.key === 'ArrowDown' && first) {
        event.preventDefault();
        first.focus();
      } else if (event.key === 'Enter' && first) {
        event.preventDefault();
        first.click();
      }
    }
  });
  document.querySelectorAll('[data-open-section]').forEach(btn => btn.addEventListener('click', () => {
    showSection(btn.dataset.openSection);
    const heading = sections.get(currentSection).querySelector('h3');
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }));
  document.querySelectorAll('[data-open-file-tray]').forEach(btn => btn.addEventListener('click', () => window.notch.openFileTray?.()));

  const [versionResult, settingsResult] = await initialValues;
  const version = versionResult.value;
  if (version) {
    document.getElementById('sidebar-version').textContent = `v${version}`;
    document.getElementById('about-app-version').textContent = version;
  }
  settings = settingsResult.value || {};
  const { createKittenPreview } = await kittenModule;
  document.querySelector('[data-mascot-preview="kitten"]').appendChild(createKittenPreview(document));

  // La Casa sigue el tema de Notch: "auto" = el de Windows, "light" o "dark" lo fijan.
  const systemLight = window.matchMedia('(prefers-color-scheme: light)');
  const systemReduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  function applyTheme(data) {
    const choice = data && data.theme;
    const light = choice === 'light' || (choice !== 'dark' && systemLight.matches);
    document.documentElement.dataset.theme = light ? 'light' : 'dark';
    document.documentElement.dataset.christmas = String(data.christmasDecor === true);
    document.documentElement.dataset.reduceMotion = String(data.animations === 'off' || (data.animations === 'system' && systemReduced.matches));
  }

  const preview = document.getElementById('appearance-preview');
  const previewFace = preview.querySelector('.preview-face');
  previewFace.appendChild(document.querySelector('.casa-clawd-icon svg').cloneNode(true));
  let previewMascot = '';
  function updateMascotPreviews(data) {
    const mascot = data.mascot === 'kitten' ? 'kitten' : 'clawd';
    document.querySelectorAll('[data-mascot-choice]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.mascotChoice === mascot)));
    const previewKey = `${mascot}:${data.clawdCostume || 'none'}`;
    if (previewMascot === previewKey) return;
    previewMascot = previewKey;
    const kitten = mascot === 'kitten';
    previewFace.replaceChildren(kitten ? createKittenPreview(document, 'sentado', { costume: data.clawdCostume }) : clawdPreview());
    document.getElementById('welcome-clawd').replaceChildren(kitten ? createKittenPreview(document, 'saludando', { costume: data.clawdCostume }) : clawdPreview());
    document.querySelector('.welcome-scene > span').textContent = kitten ? 'Gatito bebé' : 'Clawd';
    document.getElementById('mascot-current').textContent = `${kitten ? 'Gatito bebé' : 'Clawd'} seleccionado. Tócalo en la isla para cambiar de escena.`;
  }
  function updatePreview(data) {
    preview.dataset.style = data.islandStyle || 'notch';
    preview.dataset.clock = String(data.islandClock !== false);
    preview.dataset.docked = String(data.dockWhenMinimized !== false);
    preview.querySelector('.preview-desktop span:last-child').textContent = data.dockWhenMinimized !== false ? 'Minimizada · al borde' : 'Minimizada · flotante';
    preview.dataset.face = data.clawd === false ? 'eyes' : 'clawd';
    updateMascotPreviews(data);
    let formatter;
    try { formatter = new Intl.DateTimeFormat(data.locale || 'es-ES', { hour: '2-digit', minute: '2-digit', hour12: data.hour12 === true }); }
    catch { formatter = new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit' }); }
    const parts = formatter.formatToParts(new Date());
    preview.querySelector('time').textContent = `${parts.find(part => part.type === 'hour').value}:${parts.find(part => part.type === 'minute').value}`;
    document.querySelectorAll('[data-island-choice]').forEach(btn => btn.setAttribute('aria-pressed', String(btn.dataset.islandChoice === preview.dataset.style)));
  }

  function currentSettings() {
    return { ...settings, ...Object.fromEntries([...pending].map(([key, item]) => [key, item.value])) };
  }

  function applySettingsToUI(data) {
    if (!data) return;
    applyTheme(data);
    updatePreview(data);
    const themeName = { dark: 'Oscuro', light: 'Claro', auto: 'Automático' }[data.theme] || 'Automático';
    const styleName = { notch: 'Clásica', attached: 'Integrada', floating: 'Flotante' }[data.islandStyle] || 'Clásica';
    document.getElementById('summary-appearance').textContent = `${themeName} · ${styleName}`;
    document.getElementById('summary-display').textContent = data.autoHide !== false ? 'Muesca automática' : 'Píldora visible';
    document.getElementById('summary-focus').textContent = `${data.focusTargetMinutes || 120} min de objetivo diario`;

    // Campos con data-key directo
    inputFields.forEach((input) => {
      const key = input.dataset.key;
      const val = data[key];
      if (val === undefined) return;

      if (input.type === 'checkbox') {
        input.checked = Boolean(val);
      } else {
        // Un cambio de otro ajuste no interrumpe lo que se está escribiendo.
        if (document.activeElement !== input) input.value = val;
      }
    });

    // Etiquetas dinámicas
    const scale = data.scale ?? 100;
    const valScale = document.getElementById('val-scale');
    if (valScale) valScale.textContent = `${scale}%`;

    const topGap = data.topGap ?? 8;
    const valTopGap = document.getElementById('val-topGap');
    if (valTopGap) valTopGap.textContent = `${topGap} px`;

    const lyricsOffset = Number(data.lyricsOffset ?? 0);
    const valOffset = document.getElementById('val-lyricsOffset');
    if (valOffset) valOffset.textContent = `${lyricsOffset > 0 ? '+' : ''}${lyricsOffset.toFixed(1)} s`;

    // Ciudades de reloj mundial (array a string)
    const worldClockInput = document.getElementById('setting-worldClockCities');
    if (worldClockInput && Array.isArray(data.worldClockCities)) {
      worldClockInput.value = data.worldClockCities.join(', ');
    }

    renderPagesManager(data);
  }

  // ===========================================================================
  // Hito 3 · Gestión de «Páginas» (Reordenar con ↕ y ocultar — Imagen 7)
  // ===========================================================================
  const DEFAULT_PAGE_ORDER = ['home', 'music', 'ai', 'focus', 'agenda', 'clipboard', 'note', 'gaming'];
  const PAGE_CATALOG = {
    home: {
      id: 'home',
      title: 'Inicio',
      subtitle: 'Widgets interactivos, reloj, clima y actividad en vivo',
      defaultShortcut: 'Ctrl+Alt+1',
      iconPath: 'M3.5 10l8.5-7 8.5 7M5.5 9.2V19h13V9.2',
    },
    music: {
      id: 'music',
      title: 'Música',
      subtitle: 'Controles multimedia, carátula y letras sincronizadas',
      defaultShortcut: 'Ctrl+Alt+2',
      iconPath: 'M9 17V6l11-2v11M9 9l11-2M6 17.5a2.5 2.5 0 1 0 0 .1M17 15.5a2.5 2.5 0 1 0 0 .1',
    },
    ai: {
      id: 'ai',
      title: 'IA',
      subtitle: 'Sesiones de Claude Code, Antigravity y chat integrado',
      defaultShortcut: 'Ctrl+Alt+3',
      iconPath: 'm10 3 2.2 5.8L18 11l-5.8 2.2L10 19l-2.2-5.8L2 11l5.8-2.2z',
    },
    focus: {
      id: 'focus',
      title: 'Focus',
      subtitle: 'Temporizador Pomodoro, descansos y enlaces directos',
      defaultShortcut: 'Ctrl+Alt+4',
      iconPath: 'M12 13a7 7 0 1 0 0 .1M12 9v4l2.5 2M9 3h6',
    },
    agenda: {
      id: 'agenda',
      title: 'Agenda',
      subtitle: 'Calendario Google iCal (.ics), TodoList y línea horaria',
      defaultShortcut: 'Ctrl+Alt+8',
      iconPath: 'M4 5h16v15H4zM4 9h16M8 3v4M16 3v4M8 13h3M8 16h5',
    },
    clipboard: {
      id: 'clipboard',
      title: 'Portapapeles',
      subtitle: 'Historial de textos copiados y bandeja de archivos',
      defaultShortcut: 'Ctrl+Alt+5',
      iconPath: 'M8 3h8v4H8zM6 5H5v15h14V5h-1',
    },
    note: {
      id: 'note',
      title: 'Nota',
      subtitle: 'Bloc de notas en Markdown y lista de pendientes',
      defaultShortcut: 'Ctrl+Alt+6',
      iconPath: 'M14 4H6v16h12v-8M18 3l3 3-8 8H10v-3z',
    },
    gaming: {
      id: 'gaming',
      title: 'Gaming',
      subtitle: 'Modo Bestia, telemetría de GPU/CPU y biblioteca',
      defaultShortcut: 'Ctrl+Alt+7',
      iconPath: 'm8 5-4 2-2 10 3 3 6-5h2l6 5 3-3-2-10-4-2zM6 11h4m-2-2v4m8-3h.01m2 3h.01',
    },
  };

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

  function announcePageMove(message) {
    const liveEl = document.getElementById('casa-pages-live');
    if (!liveEl) return;
    liveEl.textContent = '';
    setTimeout(() => {
      liveEl.textContent = message;
    }, 60);
  }

  let activeDragPageId = null;

  function createPageCardElement(pageId) {
    const meta = PAGE_CATALOG[pageId];
    const li = document.createElement('li');
    li.className = 'casa-page-card';
    li.dataset.pageId = pageId;

    // 1. Asa de arrastre ↕ (con soporte de puntero y flechas de teclado)
    const handle = document.createElement('button');
    handle.type = 'button';
    handle.className = 'casa-page-handle';
    handle.setAttribute('aria-label', `Reordenar ${meta.title}`);
    handle.title = `Arrastra o usa ↑ ↓ para mover ${meta.title}`;
    const handleSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    handleSvg.setAttribute('viewBox', '0 0 20 20');
    handleSvg.setAttribute('aria-hidden', 'true');
    const handlePath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    handlePath.setAttribute('d', 'M10 3v14M6.5 6.5 10 3l3.5 3.5M6.5 13.5 10 17l3.5-3.5');
    handleSvg.appendChild(handlePath);
    handle.appendChild(handleSvg);

    // 2. Icono de la página
    const iconWrap = document.createElement('span');
    iconWrap.className = 'casa-page-icon';
    iconWrap.setAttribute('aria-hidden', 'true');
    const iconSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    iconSvg.setAttribute('viewBox', '0 0 24 24');
    const iconPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    iconPath.setAttribute('d', meta.iconPath);
    iconSvg.appendChild(iconPath);
    iconWrap.appendChild(iconSvg);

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

    // Reordenación por teclado (↑ / ↓ sobre el asa)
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
      requestAnimationFrame(() => {
        const listEl = document.getElementById('casa-pages-list');
        const nextHandle = listEl?.querySelector(`.casa-page-card[data-page-id="${pageId}"] .casa-page-handle`);
        nextHandle?.focus({ preventScroll: true });
      });
      announcePageMove(`${meta.title} movida a la posición ${targetIdx + 1} de ${order.length}.`);
    });

    // Reordenación mediante arrastre con puntero sobre el asa ↕
    handle.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0 || activeDragPageId) return;
      ev.preventDefault();
      const listEl = document.getElementById('casa-pages-list');
      if (!listEl) return;

      activeDragPageId = pageId;
      const pointerId = ev.pointerId;
      const startY = ev.clientY;
      let targetRefNode = li.nextElementSibling;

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
        const dy = clientY - startY;
        li.style.translate = `0 ${Math.round(dy)}px`;
        clearMarkers();

        const cards = [...listEl.querySelectorAll('.casa-page-card')];
        let foundBefore = null;
        for (const sibling of cards) {
          const rect = sibling.getBoundingClientRect();
          const midY = rect.top + rect.height / 2;
          if (clientY < midY) {
            foundBefore = sibling;
            break;
          }
        }
        targetRefNode = foundBefore;
        if (targetRefNode === li || targetRefNode === li.nextElementSibling) return;
        if (targetRefNode) {
          targetRefNode.classList.add('is-drop-before');
        } else {
          cards.at(-1)?.classList.add('is-drop-after');
        }
      };

      const finishDrag = async (cancelled) => {
        document.removeEventListener('pointermove', onPointerMove);
        document.removeEventListener('pointerup', onPointerUp);
        document.removeEventListener('pointercancel', onPointerCancel);
        document.removeEventListener('keydown', onKeyDown, true);
        try {
          if (handle.hasPointerCapture?.(pointerId)) handle.releasePointerCapture(pointerId);
        } catch {}

        clearMarkers();
        li.style.removeProperty('translate');
        li.classList.remove('is-dragging');
        handle.setAttribute('aria-pressed', 'false');
        document.documentElement.classList.remove('is-dragging-page');
        activeDragPageId = null;

        if (cancelled || targetRefNode === li || targetRefNode === li.nextElementSibling) {
          if (cancelled) announcePageMove(`Reordenación de ${meta.title} cancelada.`);
          return;
        }

        moveDomItem(listEl, li, targetRefNode);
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
        updateDropSpot(moveEv.clientY);
      };
      const onPointerUp = (upEv) => {
        if (upEv.pointerId !== pointerId) return;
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

      document.addEventListener('pointermove', onPointerMove);
      document.addEventListener('pointerup', onPointerUp);
      document.addEventListener('pointercancel', onPointerCancel);
      document.addEventListener('keydown', onKeyDown, true);
    });

    li.append(handle, iconWrap, copy, kbd, toggle);
    return li;
  }

  function renderPagesManager(data) {
    const listEl = document.getElementById('casa-pages-list');
    if (!listEl || activeDragPageId) return;

    const order = normalizeCasaPageOrder(data?.pageOrder);
    const hidden = new Set(normalizeCasaHiddenPages(data?.hiddenPages, order));
    const shortcuts = data?.pageShortcuts || {};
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
      card.dataset.enabled = String(enabled);

      const toggle = card.querySelector('.casa-page-toggle');
      if (toggle) {
        toggle.checked = enabled;
        toggle.disabled = enabled && visibleCount <= 1;
      }

      const kbd = card.querySelector('.casa-page-shortcut');
      if (kbd) {
        const meta = PAGE_CATALOG[pageId];
        kbd.textContent = formatShortcutLabel(shortcuts[pageId], meta.defaultShortcut);
      }
    }
  }

  document.getElementById('btn-reset-pages')?.addEventListener('click', async () => {
    await saveSetting('pageOrder', [...DEFAULT_PAGE_ORDER]);
    await saveSetting('hiddenPages', []);
    announcePageMove('Orden y visibilidad de páginas restablecidos.');
  });

  document.getElementById('btn-jump-pages')?.addEventListener('click', () => {
    showSection('sec-general');
    const manager = document.getElementById('casa-pages-manager');
    if (manager) {
      manager.classList.add('setting-match');
      requestAnimationFrame(() => {
        manager.scrollIntoView({ block: 'center' });
        manager.querySelector('.casa-page-handle')?.focus({ preventScroll: true });
      });
    }
  });

  applySettingsToUI(settings);
  systemLight.addEventListener('change', () => applyTheme(currentSettings()));
  systemReduced.addEventListener('change', () => applyTheme(currentSettings()));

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
      if (!pending.size) setSaveStatus(failedSettings.size ? 'error' : 'saved', failedSettings.size ? `${failedSettings.size} ${failedSettings.size === 1 ? 'ajuste sin guardar' : 'ajustes sin guardar'}` : 'Todo guardado');
      if (key.startsWith('voice')) updateVoiceStatus();
      if (key === 'ai' || key === 'aiPort') updateAiServerStatus();
    });
    return saveQueue;
  }
  document.getElementById('retry-settings').addEventListener('click', () => {
    for (const [key, value] of failedSettings) saveSetting(key, value);
  });

  document.querySelectorAll('[data-island-choice]').forEach(btn => btn.addEventListener('click', () => {
    const select = document.getElementById('setting-islandStyle');
    select.value = btn.dataset.islandChoice;
    select.dispatchEvent(new Event('change'));
  }));
  document.querySelectorAll('[data-mascot-choice]').forEach(button => button.addEventListener('click', () => {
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
          const valScale = document.getElementById('val-scale');
          if (valScale) valScale.textContent = `${input.value}%`;
        } else if (key === 'topGap') {
          const valTopGap = document.getElementById('val-topGap');
          if (valTopGap) valTopGap.textContent = `${input.value} px`;
        } else if (key === 'lyricsOffset') {
          const valOffset = document.getElementById('val-lyricsOffset');
          const num = Number(input.value);
          if (valOffset) valOffset.textContent = `${num > 0 ? '+' : ''}${num.toFixed(1)} s`;
        }
      });
    }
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

  // Restablecer desfase de letras a 0 s
  const btnResetOffset = document.getElementById('btn-reset-offset');
  if (btnResetOffset) {
    btnResetOffset.addEventListener('click', async () => {
      const slider = document.getElementById('setting-lyricsOffset');
      const valOffset = document.getElementById('val-lyricsOffset');
      if (slider) slider.value = '0.0';
      if (valOffset) valOffset.textContent = '0.0 s';
      await saveSetting('lyricsOffset', 0);
    });
  }

  // Borrar caché de letras
  const btnClearLyrics = document.getElementById('btn-clear-lyrics-cache');
  const cacheFeedback = document.getElementById('lyrics-cache-feedback');
  if (btnClearLyrics) {
    btnClearLyrics.addEventListener('click', async () => {
      btnClearLyrics.disabled = true;
      try {
        await window.notch.lyrics.clearCache();
        if (cacheFeedback) {
          cacheFeedback.textContent = '✓ Caché borrada';
          cacheFeedback.hidden = false;
          setTimeout(() => {
            cacheFeedback.hidden = true;
          }, 3000);
        }
      } catch (err) {
        if (cacheFeedback) {
          cacheFeedback.textContent = 'Error al borrar caché';
          cacheFeedback.hidden = false;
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
      const port = aiState?.server?.port || settings.aiPort || 47823;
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
    const title = document.getElementById('voice-status-title');
    const detail = document.getElementById('voice-status-detail');
    const button = document.getElementById('btn-check-voice');
    button.disabled = true;
    try {
      const status = await window.notch.voice?.getStatus?.();
      if (request !== voiceCheck) return;
      if (!status) throw new Error('Estado no disponible');
      const ready = status.modelAvailable && status.micAllowed && status.helperReady !== false;
      card.dataset.status = ready ? 'ready' : 'warning';
      const active = { recording: 'Escuchando', transcribing: 'Transcribiendo tu voz' };
      title.textContent = !status.micAllowed ? 'El micrófono está bloqueado' : !status.modelAvailable ? 'Falta el modelo de voz' : status.helperReady === false ? 'El dictado se está preparando' : active[status.state] || 'Listo para escucharte';
      detail.textContent = !status.micAllowed ? 'Permite el acceso al micrófono para aplicaciones de escritorio en Windows.' : !status.modelAvailable ? 'Indica la ruta de un modelo Whisper .bin o colócalo en la carpeta de modelos.' : status.helperReady === false ? 'Espera a que se inicie el servicio de audio de la isla.' : 'Usa el botón del micrófono o tu atajo para iniciar y detener el dictado.';
      document.getElementById('voice-model-status').textContent = status.modelAvailable ? 'Modelo disponible' : 'Modelo no encontrado';
      document.getElementById('voice-mic-status').textContent = status.micAllowed ? 'Micrófono permitido' : 'Micrófono bloqueado';
      document.getElementById('voice-model-path').textContent = `Ruta actual: ${status.modelPath || 'Automática'}`;
    } catch {
      if (request !== voiceCheck) return;
      card.dataset.status = 'warning';
      title.textContent = 'No se pudo comprobar el dictado';
      detail.textContent = 'Pulsa Comprobar para volver a consultar su estado.';
    } finally {
      if (request === voiceCheck) button.disabled = false;
    }
  }
  document.getElementById('btn-check-voice').addEventListener('click', updateVoiceStatus);

  // Botón para copiar bloque de configuración de Claude Code
  const btnCopyClaude = document.getElementById('btn-copy-claude-setup');
  const claudeFeedback = document.getElementById('claude-copy-feedback');
  if (btnCopyClaude) {
    btnCopyClaude.addEventListener('click', async () => {
      try {
        if (window.notch?.ai?.copySetup) {
          await window.notch.ai.copySetup('claude');
        } else {
          const preview = document.getElementById('claude-config-preview');
          if (preview) await navigator.clipboard.writeText(preview.textContent);
        }
        if (claudeFeedback) {
          claudeFeedback.hidden = false;
          setTimeout(() => {
            claudeFeedback.hidden = true;
          }, 3000);
        }
      } catch (err) {
        console.warn('[casa-clawd] Error copiando configuración:', err);
      }
    });
  }

  // Escuchar cambios de settings provenientes de main
  window.notch.onSettingsChange?.((newSettings) => {
    settings = newSettings || {};
    applySettingsToUI(currentSettings());
    if (currentSection === 'sec-claude-code') updateAiServerStatus();
  });
});
