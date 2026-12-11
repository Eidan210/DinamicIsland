// =============================================================================
//  renderer/casa-premium.js — Casa › Licencia y actualizaciones
// -----------------------------------------------------------------------------
//  Solo pinta lo que devuelve main/license.js y main/updater.js. La clave nunca
//  se muestra completa: el estado trae una referencia recortada del pedido.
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

function init() {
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
