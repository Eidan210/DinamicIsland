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
        // Fondo según el clima (weather-scenes.css): dos capas decorativas.
        box.dataset.sky = card.scene.sky;
        box.dataset.night = String(card.scene.night === true);
        const sky = el('span', 'sky');
        sky.setAttribute('aria-hidden', 'true');
        sky.append(el('i', 'sky-a'), el('i', 'sky-b'));
        box.append(sky);
      }
      const top = el('div', 'w-row');
      top.append(el('p', 'w-city', card.city), icon(card.icon, 'w-icon w-weather-icon'));
      const big = el('p', 'w-temp', card.temp);
      box.append(top, big, el('p', 'w-sub', [card.label, card.range].filter(Boolean).join(' · ')));
      return box;
    },
    tasks(card) {
      const box = el('section', 'w-card w-tasks');
      box.append(head('Tareas', 'check'));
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
      box.append(el('p', 'w-title', card.title), el('p', 'w-sub', card.artist || ''));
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
