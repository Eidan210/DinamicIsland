'use strict';
// Widgets en el escritorio (Premium). Solo pinta lo que manda main/plus/widgets.js.
(() => {
  const SVG = 'http://www.w3.org/2000/svg';
  const ICONS = {
    sun: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10Zm0-5v2m0 16v2M4.2 4.2l1.4 1.4m12.8 12.8 1.4 1.4M2 12h2m16 0h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4',
    cloud: 'M7 18h10a4 4 0 0 0 .6-8A6 6 0 0 0 6.2 9.5 4.3 4.3 0 0 0 7 18Z',
    rain: 'M7 15h10a4 4 0 0 0 .6-8A6 6 0 0 0 6.2 6.5 4.3 4.3 0 0 0 7 15Zm1 3-1 2m5-2-1 2m5-2-1 2',
    storm: 'M7 15h10a4 4 0 0 0 .6-8A6 6 0 0 0 6.2 6.5 4.3 4.3 0 0 0 7 15Zm5 0-2 4h3l-2 3',
    snow: 'M7 15h10a4 4 0 0 0 .6-8A6 6 0 0 0 6.2 6.5 4.3 4.3 0 0 0 7 15Zm1 4h.01M12 19h.01M16 19h.01',
    fog: 'M4 10h16M6 14h12M8 18h8',
    moon: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z',
    note: 'M9 18V6l10-2v12M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm10-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
    timer: 'M12 8v5l3 2M9 2h6M12 22a8 8 0 1 0 0-16 8 8 0 0 0 0 16Z',
    check: 'M20 6 9 17l-5-5',
  };
  // Iconos del clima a color, como los de la app Tiempo: [clase, trazo].
  const CLOUD = 'M7.4 19.5h9.4a4.3 4.3 0 0 0 .6-8.56 6.1 6.1 0 0 0-11.68 1.2A4.2 4.2 0 0 0 7.4 19.5Z';
  const CLOUD_UP = 'M7.4 15.5h9.4a4.3 4.3 0 0 0 .6-8.56 6.1 6.1 0 0 0-11.68 1.2A4.2 4.2 0 0 0 7.4 15.5Z';
  const SUN_CORE = 'M12 7.6a4.4 4.4 0 1 0 0 8.8 4.4 4.4 0 0 0 0-8.8Z';
  const SUN_RAYS = 'M12 2.6v1.8m0 15.2v1.8M4.4 4.4l1.3 1.3m12.6 12.6 1.3 1.3M2.6 12h1.8m15.2 0h1.8M4.4 19.6l1.3-1.3M18.3 5.7l1.3-1.3';
  const MOON = 'M19.6 14.6A7.9 7.9 0 0 1 9.4 4.4a7.9 7.9 0 1 0 10.2 10.2Z';
  const GLYPHS = {
    sun: [['g-sun', SUN_CORE], ['g-ray', SUN_RAYS]],
    moon: [['g-moon', MOON]],
    cloud: [['g-cloud', CLOUD]],
    partly: [['g-sun', 'M15.2 3.4a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z'], ['g-ray', 'M15.2 .9v1m5.1 1.1-.7.7m2.8 4.3h-1'], ['g-cloud', 'M6.6 20.5h9a4 4 0 0 0 .5-7.97 5.8 5.8 0 0 0-11.1 1.13A3.95 3.95 0 0 0 6.6 20.5Z']],
    'partly-night': [['g-moon', 'M21.4 9.6a4.6 4.6 0 0 1-6.1-6.1 4.6 4.6 0 1 0 6.1 6.1Z'], ['g-cloud', 'M6.6 20.5h9a4 4 0 0 0 .5-7.97 5.8 5.8 0 0 0-11.1 1.13A3.95 3.95 0 0 0 6.6 20.5Z']],
    rain: [['g-cloud', CLOUD_UP], ['g-drop', 'm8.2 18.2-.9 2.3m4.9-2.3-.9 2.3m4.9-2.3-.9 2.3']],
    storm: [['g-cloud', CLOUD_UP], ['g-bolt', 'm12.6 14.6-2.9 4.3h2.6l-1.7 3.6 4.1-5.1h-2.6l1.6-2.8Z']],
    snow: [['g-cloud', CLOUD_UP], ['g-flake', 'M8 19.2h.01M12 20.6h.01M16 19.2h.01M10 22h.01M14 22h.01']],
    fog: [['g-cloud', CLOUD_UP], ['g-mist', 'M5 18.6h14M7 21.4h10']],
  };
  const glyph = (name) => {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', 'w-glyph');
    for (const [cls, d] of GLYPHS[name] || GLYPHS.cloud) {
      const path = document.createElementNS(SVG, 'path');
      path.setAttribute('class', cls);
      path.setAttribute('d', d);
      svg.append(path);
    }
    return svg;
  };
  /** El icono a color: el del clima, con sol o luna detrás de la nube si está «algo nublado». */
  const glyphFor = (card) => {
    const sky = card.scene?.sky;
    const night = card.scene?.night === true;
    if (sky === 'partly') return night ? 'partly-night' : 'partly';
    if (sky === 'clear') return night ? 'moon' : 'sun';
    if (sky && GLYPHS[sky]) return sky;
    return GLYPHS[card.icon] ? card.icon : 'cloud';
  };
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = String(text);
    return node;
  };
  const icon = (name, cls) => {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', cls || 'w-icon');
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', ICONS[name] || ICONS.cloud);
    svg.append(path);
    return svg;
  };
  const head = (label, iconName) => {
    const row = el('div', 'w-head');
    row.append(icon(iconName), el('span', '', label));
    return row;
  };

  const make = {
    clock(card) {
      const box = el('section', 'w-card w-clock');
      const time = el('p', 'w-time', card.time);
      if (card.suffix) time.append(el('span', 'w-suffix', card.suffix));
      box.append(el('p', 'w-date', card.date), time);
      return box;
    },
    weather(card) {
      const box = el('section', 'w-card w-weather');
      box.dataset.icon = String(card.icon || 'cloud');
      if (card.empty) { box.append(head('Clima', 'cloud'), el('p', 'w-empty', card.empty)); return box; }
      if (card.scene && /^[a-z]+$/.test(String(card.scene.sky))) {
        // Fondo según el clima (weather-scenes.css): tres capas decorativas.
        box.dataset.sky = card.scene.sky;
        box.dataset.night = String(card.scene.night === true);
        const sky = el('span', 'sky');
        sky.setAttribute('aria-hidden', 'true');
        sky.append(el('i', 'sky-a'), el('i', 'sky-b'), el('i', 'sky-c'));
        box.append(sky);
      }
      // Como el widget de la app Tiempo: ciudad y temperatura grande arriba;
      // el icono a color, cómo está el cielo y las máximas abajo.
      const top = el('div', 'w-weather-top');
      const where = el('div', 'w-weather-where');
      where.append(el('p', 'w-city', card.city), el('p', 'w-temp', card.temp));
      top.append(where, glyph(glyphFor(card)));
      const bottom = el('div', 'w-weather-bottom');
      bottom.append(el('p', 'w-cond', card.label || ''), el('p', 'w-range', card.range || ''));
      box.append(top, bottom);
      return box;
    },
    tasks(card) {
      const box = el('section', 'w-card w-tasks');
      const top = el('div', 'w-row w-tasks-top');
      const total = (card.items || []).length + (Number(card.more) || 0);
      top.append(head('Tareas', 'check'), el('p', 'w-count', card.empty ? '' : total));
      box.append(top);
      if (card.empty) { box.append(el('p', 'w-empty', card.empty)); return box; }
      const list = el('ul', 'w-list');
      for (const item of card.items || []) {
        const li = el('li', item.urgent ? 'is-urgent' : '');
        li.append(el('span', 'w-dot'), el('span', 'w-text', item.text));
        list.append(li);
      }
      box.append(list);
      if (card.more) box.append(el('p', 'w-more', `y ${card.more} más`));
      return box;
    },
    music(card) {
      const box = el('section', 'w-card w-music');
      box.append(head(card.playing ? 'Sonando' : 'Música', 'note'));
      if (card.empty) { box.append(el('p', 'w-empty', card.empty)); return box; }
      box.dataset.playing = String(card.playing === true);
      const row = el('div', 'w-music-row');
      const art = el('span', 'w-art');
      art.append(icon('note', 'w-icon w-art-icon'));
      const copy = el('div', 'w-music-copy');
      copy.append(el('p', 'w-title', card.title), el('p', 'w-sub', card.artist || ''));
      row.append(art, copy);
      box.append(row);
      return box;
    },
    focus(card) {
      const box = el('section', 'w-card w-focus');
      box.append(head('Focus', 'timer'));
      if (card.empty) { box.append(el('p', 'w-empty', card.empty)); return box; }
      box.dataset.paused = String(card.paused === true);
      const row = el('div', 'w-row');
      row.append(el('p', 'w-focus-time', card.time), el('p', 'w-sub', card.detail));
      const bar = el('div', 'w-bar');
      const fill = el('span');
      fill.style.width = `${Math.round(Math.max(0, Math.min(1, Number(card.progress) || 0)) * 100)}%`;
      bar.append(fill);
      box.append(row, bar);
      return box;
    },
  };

  window.setWidgets = (view) => {
    if (!view || !Array.isArray(view.cards)) return;
    const root = document.getElementById('widgets');
    root.replaceChildren(...view.cards.filter(card => card && make[card.kind]).map(card => make[card.kind](card)));
  };
})();
