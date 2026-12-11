// =============================================================================
//  renderer/casa-premium.js — Casa › Licencia y actualizaciones
// -----------------------------------------------------------------------------
//  Solo pinta lo que devuelve main/license.js y main/updater.js. La clave nunca
//  se muestra completa: el estado trae una referencia recortada del pedido.
//  También pinta en Casa › Avisos qué apps de Windows pasan a la isla.
// =============================================================================

const $ = id => document.getElementById(id);
const notch = window.notch;

const dateFormat = new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'long', year: 'numeric' });
const when = ms => (Number.isFinite(ms) ? dateFormat.format(new Date(ms)) : '');

function renderLicense(status) {
  if (!status) return;
  const card = $('license-card');
  card.dataset.state = status.state;
  const input = $('license-input');
  const activate = $('btn-license-activate');
  const deactivate = $('btn-license-deactivate');
  const texts = {
    none: ['Michi Premium', 'Pega la clave que llegó en el correo de compra.'],
    pending: ['Licencia guardada', 'Falta confirmar este equipo con el servidor de Michi. Revisa tu conexión.'],
    active: ['Premium activo', 'Pedido ' + (status.reference || '') + '. Funciona sin internet hasta el ' + when(status.expires) + ' y se renueva solo.'],
    expired: ['Premium en pausa', 'El permiso de este equipo venció. Conéctate a internet para renovarlo.'],
    invalid: ['Licencia no válida', 'La clave guardada no corresponde a esta versión de Michi.'],
  };
  let [title, detail] = texts[status.state] || texts.none;
  if (!status.configured) detail = 'Esta versión aún no trae la clave pública de licencias.';
  else if (!status.server && status.state !== 'active') detail += ' Esta versión no tiene la dirección del servidor de Michi.';
  if (status.buildPremium && status.state !== 'active') [title, detail] = ['Edición Premium', 'Esta copia se compiló como Premium y no necesita clave.'];
  $('license-title').textContent = title;
  $('license-detail').textContent = detail;
  const hasKey = status.state !== 'none';
  input.closest('.form-group').hidden = hasKey;
  activate.hidden = hasKey && status.state !== 'invalid';
  activate.disabled = !status.configured;
  deactivate.hidden = !hasKey;
  $('license-status').textContent = status.error || '';
}

function renderUpdate(status) {
  if (!status) return;
  const card = $('update-card');
  card.dataset.state = status.state;
  const install = $('btn-update-install');
  const check = $('btn-update-check');
  const version = 'Versión instalada: ' + (status.version || '—');
  const detail = {
    disabled: status.reason === 'key' ? 'Las actualizaciones necesitan la clave pública de Michi en esta versión.' : 'Esta versión no tiene la dirección del servidor de actualizaciones.',
    idle: 'Michi busca versiones nuevas cada 6 horas.',
    checking: 'Buscando una versión nueva…',
    current: 'Tienes la versión más reciente.',
    downloading: 'Descargando ' + status.available + ' · ' + (status.progress || 0) + ' %',
    ready: 'La versión ' + status.available + ' está lista. Michi se cerrará unos segundos para instalarla.',
    installing: 'Instalando…',
    error: status.error || 'No se pudo buscar actualizaciones.',
  }[status.state] || '';
  $('update-title').textContent = version;
  $('update-detail').textContent = detail;
  install.hidden = status.state !== 'ready';
  check.disabled = ['disabled', 'checking', 'downloading', 'installing'].includes(status.state);
}

async function activateLicense() {
  const button = $('btn-license-activate');
  const input = $('license-input');
  const text = input.value.trim();
  if (!text) { $('license-status').textContent = 'Pega la clave completa, empieza por MICHI1-.'; input.focus(); return; }
  button.disabled = true;
  $('license-status').textContent = 'Comprobando la licencia…';
  try {
    const result = await notch.license.activate(text);
    if (result?.status) renderLicense(result.status);
    $('license-status').textContent = result?.ok ? 'Listo: Premium está activo en este equipo.' : (result?.error || 'No se pudo activar.');
    if (result?.ok) input.value = '';
  } catch {
    $('license-status').textContent = 'No se pudo activar. Inténtalo de nuevo.';
  } finally {
    button.disabled = false;
  }
}

async function deactivateLicense() {
  const button = $('btn-license-deactivate');
  button.disabled = true;
  try { renderLicense(await notch.license.deactivate()); }
  finally { button.disabled = false; }
}

// -----------------------------------------------------------------------------
// Casa › Avisos › Qué apps pasan a la isla (Premium)
// -----------------------------------------------------------------------------

let notificationApps = [];

function renderNotificationApps(result) {
  const list = $('notification-apps');
  if (!list || !result) return;
  notificationApps = Array.isArray(result.apps) ? result.apps : [];
  $('notification-apps-card').dataset.premium = String(result.premium === true);
  const detail = $('notification-apps-detail');
  if (!result.premium) detail.textContent = 'Con Premium eliges qué apps pasan a la isla y abres cada una al tocar su aviso.';
  else if (!notificationApps.length) detail.textContent = 'Las apps aparecen aquí cuando mandan su primer aviso.';
  else detail.textContent = 'Apaga las apps cuyos avisos no quieres ver en la isla. Los mensajes no se guardan en el equipo.';
  list.replaceChildren(...notificationApps.map((app, index) => {
    const item = document.createElement('li');
    item.className = 'form-group-toggle notification-app';
    const id = `notification-app-${index}`;
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.className = 'toggle-cb';
    input.id = id;
    input.checked = !app.muted;
    input.disabled = !result.premium;
    input.addEventListener('change', () => void setAppMuted(app, !input.checked, input));
    const label = document.createElement('label');
    label.htmlFor = id;
    if (typeof app.icon === 'string' && app.icon.startsWith('data:image/')) {
      const img = document.createElement('img');
      img.className = 'notification-app-icon';
      img.src = app.icon;
      img.alt = '';
      label.append(img);
    }
    label.append(document.createTextNode(app.name || app.id));
    item.append(input, label);
    return item;
  }));
}

async function setAppMuted(app, muted, input) {
  app.muted = muted;
  const next = notificationApps.filter(item => item.muted).map(item => ({ id: item.id, name: item.name || item.id }));
  input.disabled = true;
  try {
    const result = await notch.saveSetting('mutedNotificationApps', next);
    if (result && result.ok === false) throw new Error('save');
  } catch {
    app.muted = !muted;
    input.checked = !app.muted;
  } finally {
    input.disabled = false;
  }
}

function loadNotificationApps() {
  if (!notch?.notices?.apps) return;
  void notch.notices.apps().then(renderNotificationApps).catch(() => {});
}

function init() {
  if ($('notification-apps')) {
    loadNotificationApps();
    $('btn-notification-apps-refresh').addEventListener('click', loadNotificationApps);
    document.querySelector('[data-section="sec-avisos"]')?.addEventListener('click', loadNotificationApps);
    notch?.onEditionChange?.(loadNotificationApps);
  }

  if (!notch?.license || !$('sec-premium')) return;
  $('btn-license-activate').addEventListener('click', () => void activateLicense());
  $('license-input').addEventListener('keydown', event => { if (event.key === 'Enter') void activateLicense(); });
  $('btn-license-deactivate').addEventListener('click', () => void deactivateLicense());
  $('btn-update-check').addEventListener('click', () => void notch.updates.check().then(renderUpdate));
  $('btn-update-install').addEventListener('click', async () => {
    const result = await notch.updates.install();
    if (result && !result.ok) $('update-detail').textContent = result.error;
  });
  notch.license.onChange(renderLicense);
  notch.updates.onChange(renderUpdate);
  void notch.license.get().then(renderLicense);
  void notch.updates.get().then(renderUpdate);
}

init();
