(() => {
  'use strict';

  const preferenceKeys = ['michi-landing-theme', 'michi-landing-festive'];
  const consentName = 'michi_privacy';
  const readChoice = () => {
    try {
      const cookie = document.cookie.split(';').map(value => value.trim()).find(value => value.startsWith(consentName + '='));
      const choice = cookie?.split('=')[1];
      return ['necessary', 'preferences'].includes(choice) ? choice : '';
    } catch { return ''; }
  };
  let choice = readChoice();

  function read(key) {
    if (choice !== 'preferences') return null;
    try { return localStorage.getItem(key); } catch { return null; }
  }

  function save(key, value) {
    if (choice !== 'preferences') return;
    try { localStorage.setItem(key, value); } catch {}
  }

  window.michiPrivacy = { read, save };
  const root = document.documentElement;
  const theme = read(preferenceKeys[0]);
  const festive = read(preferenceKeys[1]);
  if (theme === 'light' || theme === 'dark') root.dataset.theme = theme;
  if (festive === 'on' || festive === 'off') root.dataset.festive = festive;

  function element(tag, attributes, ...children) {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    node.append(...children);
    return node;
  }

  document.addEventListener('DOMContentLoaded', () => {
    const cookiePage = location.protocol === 'file:' ? 'legal.html#cookies' : '/legal.html#cookies';
    const necessaryButton = () => element('button', { type: 'button', class: 'btn-outline', 'data-choice': 'necessary' }, 'Solo necesarias');
    const banner = element('aside', { class: 'privacy-banner', 'aria-label': 'Preferencias de cookies' },
      element('div', {},
        element('h2', {}, 'Tu privacidad'),
        element('p', {}, 'Puedes permitir que recordemos el tema y la decoración. ', element('a', { href: cookiePage }, 'Ver uso de cookies'))),
      element('div', { class: 'privacy-actions' },
        necessaryButton(),
        element('button', { type: 'button', class: 'btn-outline', 'data-choice': 'preferences' }, 'Guardar preferencias')));
    banner.hidden = Boolean(choice);
    document.body.append(banner);

    const remember = element('input', { id: 'remember-appearance', type: 'checkbox' });
    const dialog = element('dialog', { class: 'checkout-dialog privacy-dialog', 'aria-labelledby': 'privacy-dialog-title' },
      element('div', { class: 'checkout-surface' },
        element('header', { class: 'checkout-head' },
          element('h2', { id: 'privacy-dialog-title' }, 'Preferencias de privacidad'),
          element('form', { method: 'dialog' },
            element('button', { class: 'dialog-close', type: 'submit', 'aria-label': 'Cerrar preferencias' }, '×'))),
        element('p', {}, 'Las cookies necesarias guardan tu elección y permiten acceder a tus pedidos.'),
        element('label', { class: 'commerce-check' }, remember, element('span', {}, 'Recordar tema y decoración en este navegador')),
        element('p', {}, element('a', { href: cookiePage }, 'Consultar el uso de almacenamiento')),
        element('div', { class: 'privacy-actions' },
          necessaryButton(),
          element('button', { type: 'button', class: 'commerce-primary', 'data-save-preferences': '' }, 'Guardar elección'))));
    document.body.append(dialog);
    let trigger;

    function decide(value) {
      choice = value;
      try {
        document.cookie = consentName + '=' + value + '; Path=/; Max-Age=15552000; SameSite=Lax'
          + (location.protocol === 'https:' ? '; Secure' : '');
      } catch {}
      if (value === 'preferences') {
        save(preferenceKeys[0], root.dataset.theme || 'auto');
        save(preferenceKeys[1], root.dataset.festive || 'on');
      } else {
        try { for (const key of preferenceKeys) localStorage.removeItem(key); } catch {}
      }
      banner.hidden = true;
      if (dialog.open) dialog.close();
    }

    document.querySelectorAll('[data-privacy-settings]').forEach(control => control.addEventListener('click', () => {
      trigger = control;
      remember.checked = choice === 'preferences';
      if (!dialog.open) dialog.showModal();
    }));
    dialog.addEventListener('close', () => trigger?.focus({ preventScroll: true }));
    banner.querySelectorAll('[data-choice]').forEach(control => control.addEventListener('click', () => decide(control.dataset.choice)));
    dialog.querySelector('[data-choice]').addEventListener('click', () => decide('necessary'));
    dialog.querySelector('[data-save-preferences]').addEventListener('click', () => decide(remember.checked ? 'preferences' : 'necessary'));
  });
})();
