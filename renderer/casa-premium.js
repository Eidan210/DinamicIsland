// =============================================================================
//  renderer/casa-premium.js — Casa › Licencia y actualizaciones
// -----------------------------------------------------------------------------
//  Solo pinta lo que devuelve main/license.js y main/updater.js. La clave nunca
//  se muestra completa: el estado trae una referencia recortada del pedido.
//  También pinta en Casa › Avisos qué apps de Windows pasan a la isla, en
//  Casa › Horario los calendarios conectados, en Casa › Focus la semana y en
//  Casa › Tienda los temas y accesorios del gatito y en Casa › Voz el estado
//  de Hey Michi.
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
    none: ['Michi Premium', 'Pega el código que te llegó al correo.'],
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
  renderTrial(status);
}

// Prueba gratis de 7 días: solo se ofrece si no hay Premium por licencia ni por compilación.
function renderTrial(status) {
  const card = $('trial-card');
  if (!card) return;
  const trial = status.trial || { state: 'pending' };
  const premiumByKey = status.state === 'active' || status.buildPremium;
  card.hidden = premiumByKey || trial.state === 'pending';
  card.dataset.state = trial.state;
  const days = trial.days || 7;
  const start = $('btn-trial-start');
  const meter = $('trial-meter');
  const badge = $('trial-days');
  if (trial.state === 'active') {
    $('trial-title').textContent = 'Prueba de Premium';
    $('trial-detail').textContent = 'Termina el ' + when(trial.endsAt) + '. Luego vuelves a la versión básica y tus ajustes se quedan; puedes activar tu licencia cuando quieras.';
    badge.textContent = trial.daysLeft === 1 ? 'Queda 1 día' : 'Quedan ' + trial.daysLeft + ' días';
    $('trial-meter-fill').style.width = Math.round(((days - trial.daysLeft) / days) * 100) + '%';
  } else if (trial.state === 'used') {
    $('trial-title').textContent = 'La prueba gratis terminó';
    $('trial-detail').textContent = 'Ya usaste los ' + days + ' días en este equipo. Con tu licencia, Premium vuelve con todo como lo dejaste.';
  } else {
    $('trial-title').textContent = 'Prueba Premium gratis';
    $('trial-detail').textContent = days + ' días con todas las funciones. Después vuelves a la versión básica y tus ajustes se quedan como estaban.';
  }
  badge.hidden = trial.state !== 'active';
  meter.hidden = trial.state !== 'active';
  start.hidden = trial.state !== 'available';
}

async function startTrial() {
  const button = $('btn-trial-start');
  button.disabled = true;
  $('trial-status').textContent = 'Empezando la prueba…';
  try {
    const result = await notch.license.startTrial();
    $('trial-status').textContent = result?.ok ? 'Listo: tienes Premium durante 7 días. Si alguna función no aparece, reinicia Michi.' : (result?.error || 'No se pudo empezar la prueba.');
    if (result?.status) renderLicense(result.status);
  } catch {
    $('trial-status').textContent = 'No se pudo empezar la prueba.';
  } finally {
    button.disabled = false;
  }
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
  if (!text) { $('license-status').textContent = 'Pega el código del correo (MICHI-XXXX-XXXX-XXXX) o la clave completa.'; input.focus(); return; }
  button.disabled = true;
  $('license-status').textContent = 'Comprobando…';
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

// -----------------------------------------------------------------------------
// Casa › Horario › Outlook y Google (Premium)
// -----------------------------------------------------------------------------

const timeFormat = new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

function renderCalendarAccounts(status) {
  const list = $('calendar-accounts');
  if (!list || !status) return;
  $('calendar-accounts-card').dataset.premium = String(status.premium === true);
  const accounts = Array.isArray(status.accounts) ? status.accounts : [];
  const detail = $('calendar-accounts-detail');
  if (!status.premium) detail.textContent = 'Con Premium conectas Outlook o Google y creas, editas o borras eventos desde la Agenda.';
  else if (status.connecting) detail.textContent = 'Termina el inicio de sesión en el navegador que se abrió.';
  else if (!accounts.length) detail.textContent = 'Conecta tu calendario para ver, crear y editar eventos desde la Agenda.';
  else detail.textContent = 'Michi sincroniza cada 15 minutos. Los cambios que hagas en la Agenda van directo a tu calendario.';

  list.replaceChildren(...accounts.map(account => {
    const item = document.createElement('li');
    item.className = 'calendar-account';
    item.dataset.error = String(Boolean(account.lastError));
    const info = document.createElement('div');
    info.className = 'calendar-account-info';
    const name = document.createElement('strong');
    name.textContent = `${account.label} · ${account.email || 'cuenta conectada'}`;
    const meta = document.createElement('small');
    if (account.syncing) meta.textContent = 'Sincronizando…';
    else if (account.lastError) meta.textContent = account.lastError;
    else if (account.lastSyncAt) meta.textContent = `${account.count} eventos · última sincronización ${timeFormat.format(new Date(account.lastSyncAt))}`;
    else meta.textContent = 'Aún sin sincronizar';
    if (account.persisted === false) meta.textContent += ' · Windows no permitió cifrar el acceso, así que habrá que conectar otra vez al reiniciar.';
    info.append(name, meta);
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'btn-secondary';
    remove.textContent = 'Desconectar';
    remove.addEventListener('click', async () => {
      remove.disabled = true;
      try { renderCalendarAccounts(await notch.calendarAccounts.disconnect(account.id)); }
      finally { remove.disabled = false; }
    });
    item.append(info, remove);
    return item;
  }));

  for (const provider of ['microsoft', 'google']) {
    const button = $(`btn-calendar-connect-${provider}`);
    const info = status.providers?.[provider];
    button.disabled = !status.premium || !info?.configured || Boolean(status.connecting);
    button.title = info?.configured ? '' : 'Esta versión aún no trae el id de cliente para este calendario.';
  }
  $('btn-calendar-accounts-sync').hidden = !accounts.length;
  renderMailReply(status);
}

// Casa › Avisos › responder correos: pide a la cuenta conectada el permiso de correo.
function renderMailReply(status) {
  const list = $('mail-reply-accounts');
  if (!list || !status) return;
  $('mail-reply-card').dataset.premium = String(status.premium === true);
  const accounts = Array.isArray(status.accounts) ? status.accounts : [];
  if (!status.premium) $('mail-reply-detail').textContent = 'Con Premium respondes correos de Outlook y Gmail sin salir de la isla.';
  else if (!accounts.length) $('mail-reply-detail').textContent = 'Primero conecta Outlook o Google en la sección Horario.';
  else $('mail-reply-detail').textContent = 'Michi lee solo el correo del aviso que vas a responder y te enseña a quién va antes de enviar.';
  list.replaceChildren(...accounts.map(account => {
    const item = document.createElement('li');
    item.className = 'calendar-account';
    const info = document.createElement('div');
    info.className = 'calendar-account-info';
    const name = document.createElement('strong');
    name.textContent = `${account.provider === 'google' ? 'Gmail' : 'Outlook'} · ${account.email || 'cuenta conectada'}`;
    const meta = document.createElement('small');
    meta.textContent = account.mail ? 'Puede responder desde los avisos' : 'Solo calendario';
    info.append(name, meta);
    item.append(info);
    if (!account.mail) {
      const allow = document.createElement('button');
      allow.type = 'button';
      allow.className = 'btn-secondary';
      allow.textContent = 'Permitir correo';
      allow.disabled = !status.premium || Boolean(status.connecting);
      allow.addEventListener('click', async () => {
        allow.disabled = true;
        $('mail-reply-status').textContent = 'Se abrió el navegador: acepta leer y enviar correo con la misma cuenta.';
        const result = await notch.calendarAccounts.connect(account.provider, { mail: true }).catch(() => null);
        if (result?.status) renderCalendarAccounts(result.status);
        $('mail-reply-status').textContent = result?.ok ? 'Listo: ya puedes responder desde los avisos.' : (result?.error || 'No se pudo dar el permiso.');
      });
      item.append(allow);
    }
    return item;
  }));
}

async function connectCalendar(provider) {
  const statusLine = $('calendar-accounts-status');
  statusLine.textContent = 'Se abrió el navegador para iniciar sesión…';
  const result = await notch.calendarAccounts.connect(provider).catch(() => ({ ok: false, error: 'No se pudo conectar el calendario.' }));
  if (result?.status) renderCalendarAccounts(result.status);
  statusLine.textContent = result?.ok ? 'Calendario conectado.' : (result?.error || 'No se pudo conectar el calendario.');
}

function loadCalendarAccounts() {
  if (!notch?.calendarAccounts) return;
  void notch.calendarAccounts.get().then(renderCalendarAccounts).catch(() => {});
}

// -----------------------------------------------------------------------------
// Casa › Focus › la semana en barras
// -----------------------------------------------------------------------------

const hourLabel = hour => new Intl.DateTimeFormat('es-CO', { hour: 'numeric' }).format(new Date(2000, 0, 1, hour));
const minutesLabel = minutes => (minutes >= 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60 ? (minutes % 60) + ' min' : ''}`.trim() : `${minutes} min`);

function renderFocusInsights(data) {
  const week = $('focus-week');
  if (!week || !data || !Array.isArray(data.week)) return;
  const top = Math.max(data.dailyTargetMinutes || 0, ...data.week.map(day => day.minutes), 1);
  week.replaceChildren(...data.week.map(day => {
    const item = document.createElement('li');
    item.className = 'focus-day';
    item.dataset.today = String(day.isToday);
    item.dataset.future = String(day.isFuture);
    item.dataset.target = String(data.dailyTargetMinutes > 0 && day.minutes >= data.dailyTargetMinutes);
    item.setAttribute('aria-label', `${day.label}: ${minutesLabel(day.minutes)}`);
    const track = document.createElement('div');
    track.className = 'focus-day-track';
    const bar = document.createElement('div');
    bar.className = 'focus-day-bar';
    bar.style.height = `${Math.round((day.minutes / top) * 100)}%`;
    track.append(bar);
    const label = document.createElement('span');
    label.textContent = day.label;
    item.append(track, label);
    return item;
  }));
  $('focus-insights-summary').textContent = data.weekTotal > 0
    ? `${minutesLabel(data.weekTotal)} esta semana; ${data.daysOnTarget} ${data.daysOnTarget === 1 ? 'día llegó' : 'días llegaron'} a la meta.`
    : 'Aún no hay bloques de Focus esta semana.';
  $('focus-streak').textContent = data.streak > 0 ? `${data.streak} ${data.streak === 1 ? 'día' : 'días'}` : '—';
  $('focus-best-hour').textContent = data.bestHour === null || data.bestHour === undefined ? '—' : hourLabel(data.bestHour);
  $('focus-change').textContent = data.change === null || data.change === undefined
    ? '—'
    : `${data.change > 0 ? '+' : ''}${data.change} %`;
}

function loadFocusInsights() {
  if (!notch?.focusStats?.insights) return;
  void notch.focusStats.insights().then(renderFocusInsights).catch(() => {});
}

// -----------------------------------------------------------------------------
// Casa › Tienda (Premium): temas de color y accesorios del gatito
// -----------------------------------------------------------------------------

const money = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });
const shopModules = Promise.all([import('./modules/shop-look.js'), import('./modules/kitten.js')]);
let shopState = null;
let shopTrying = { theme: null, accessory: null, pack: null };
let shopBuying = null;

async function renderShopPreview() {
  const [{ applyShopColors }, { createKittenPreview }] = await shopModules;
  const items = shopState?.items || [];
  const pick = kind => shopTrying[kind]
    || items.find(item => item.kind === kind && item.equipped) || null;
  const pack = pick('pack');
  const theme = pick('theme');
  const accessory = pick('accessory');
  // Igual que en la isla: el pack manda sobre el tema y, si trae accesorio, sobre el suelto.
  applyShopColors($('shop-preview'), pack?.colors || theme?.colors || null);
  $('shop-preview').dataset.storeIsland = pack?.island?.style || '';
  $('shop-preview-kitten').replaceChildren(createKittenPreview(document, 'sentado', { accessory: pack?.accessory || accessory?.accessory || null }));
  const names = [pack?.name, pack ? null : theme?.name, pack?.accessory ? null : accessory?.name].filter(Boolean);
  const trying = shopTrying.theme || shopTrying.accessory || shopTrying.pack;
  $('shop-preview-caption').textContent = trying
    ? 'Probando: ' + names.join(' y ') + '. Nada cambia en la isla hasta que lo compres y lo uses.'
    : names.length ? 'Tienes puesto: ' + names.join(' y ') + '.' : 'Vista previa con el aspecto de siempre.';
}

function shopButton(label, onClick, primary = false) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = primary ? 'btn-primary' : 'btn-secondary';
  button.textContent = label;
  button.addEventListener('click', onClick);
  return button;
}

function shopSwatches(item) {
  const swatches = document.createElement('span');
  swatches.className = 'shop-swatches';
  swatches.setAttribute('aria-hidden', 'true');
  for (const color of [item.colors?.accent, item.colors?.eye, item.colors?.kittenEye]) {
    if (!/^#[0-9a-f]{6}$/i.test(color || '')) continue;
    const dot = document.createElement('span');
    dot.className = 'shop-swatch';
    dot.style.backgroundColor = color;
    swatches.appendChild(dot);
  }
  return swatches;
}

function renderShopItem(item) {
  const kind = ['theme', 'pack'].includes(item.kind) ? item.kind : 'accessory';
  const row = document.createElement('li');
  row.className = 'shop-item';
  row.dataset.owned = String(item.owned);
  row.dataset.equipped = String(item.equipped);
  const info = document.createElement('div');
  info.className = 'shop-item-info';
  const name = document.createElement('strong');
  name.textContent = item.name;
  if (item.equipped) {
    const tag = document.createElement('span');
    tag.className = 'premium-tag';
    tag.textContent = 'Puesto';
    name.appendChild(tag);
  } else if (item.inSeason) {
    const tag = document.createElement('span');
    tag.className = 'premium-tag shop-season-tag';
    tag.textContent = 'De temporada';
    name.appendChild(tag);
  }
  const meta = document.createElement('small');
  meta.textContent = [item.description, item.owned ? 'Ya es tuyo' : money.format(item.amount / 100) + ' COP, IVA incluido'].filter(Boolean).join(' · ');
  info.append(name, meta);
  const actions = document.createElement('div');
  actions.className = 'shop-item-actions';
  const trying = shopTrying[kind]?.id === item.id;
  actions.appendChild(shopButton(trying ? 'Dejar de probar' : 'Probar', () => {
    shopTrying[kind] = trying ? null : item;
    renderShop(shopState);
  }));
  if (item.owned) {
    actions.appendChild(shopButton(item.equipped ? 'Quitar' : 'Usar', async () => {
      const result = await notch.store.equip(kind, item.equipped ? '' : item.id);
      if (result?.ok === false) $('shop-status').textContent = result.error;
      else {
        shopTrying[kind] = null;
        renderShop(result.status);
      }
    }, !item.equipped));
  } else {
    const buy = shopButton('Comprar', () => openShopBuy(item), true);
    buy.disabled = !shopState?.premium || !shopState?.available || Boolean(shopState?.pending);
    actions.appendChild(buy);
  }
  if (kind !== 'accessory') row.appendChild(shopSwatches(item));
  row.append(info, actions);
  return row;
}

function renderShop(status) {
  if (!status || !$('shop-themes')) return;
  shopState = status;
  const items = Array.isArray(status.items) ? status.items : [];
  for (const kind of ['theme', 'accessory', 'pack']) {
    const current = shopTrying[kind];
    if (current) shopTrying[kind] = items.find(item => item.id === current.id) || null;
  }
  const themes = items.filter(item => item.kind === 'theme');
  const accessories = items.filter(item => item.kind === 'accessory');
  // Los packs de temporada que tocan hoy van primero.
  const packs = items.filter(item => item.kind === 'pack').sort((a, b) => Number(b.inSeason) - Number(a.inSeason));
  const empty = text => {
    const row = document.createElement('li');
    row.className = 'shop-empty';
    row.textContent = text;
    return row;
  };
  $('shop-themes').replaceChildren(...(themes.length ? themes.map(renderShopItem) : [empty('Aún no hay temas en la tienda.')]));
  $('shop-packs')?.replaceChildren(...(packs.length ? packs.map(renderShopItem) : [empty('Aún no hay packs de temporada en la tienda.')]));
  $('shop-accessories').replaceChildren(...(accessories.length ? accessories.map(renderShopItem) : [empty('Aún no hay accesorios en la tienda.')]));
  let message = status.error || '';
  if (!message && status.loading) message = 'Buscando novedades en la tienda…';
  else if (!message && status.pending) message = 'Cuando Wompi confirme el pago, el artículo aparece aquí solo. Puedes cerrar esta ventana.';
  else if (!message && !status.configured) message = 'Esta versión aún no trae la clave pública de Michi.';
  else if (!message && !status.server) message = 'Esta versión no tiene la dirección del servidor de Michi.';
  else if (!message && !status.premium) message = 'Puedes probar todo aquí. Para comprar y usar artículos, activa Premium en Licencia y actualizaciones.';
  else if (!message && !status.available && items.length) message = 'La venta de artículos aún no está abierta. Lo que ya compraste sigue funcionando.';
  $('shop-status').textContent = message;
  $('btn-shop-refresh').disabled = Boolean(status.loading);
  void renderShopPreview();
}

function openShopBuy(item) {
  shopBuying = item;
  $('shop-buy').hidden = false;
  $('shop-buy-title').textContent = 'Comprar ' + item.name;
  $('shop-buy-price').textContent = money.format(item.amount / 100) + ' COP en un solo pago, IVA incluido (' + money.format(item.vat / 100) + ' COP). Pagas en Wompi desde tu navegador.';
  $('shop-buy-terms').checked = false;
  $('shop-buy-data').checked = false;
  $('shop-buy-feedback').textContent = '';
  $('shop-buy-email').focus();
}

function closeShopBuy() {
  shopBuying = null;
  $('shop-buy').hidden = true;
}

async function submitShopBuy(event) {
  event.preventDefault();
  if (!shopBuying) return;
  const feedback = $('shop-buy-feedback');
  const email = $('shop-buy-email').value.trim();
  if (!$('shop-buy-email').checkValidity() || !email) { feedback.textContent = 'Escribe el correo con el que compraste Premium.'; return; }
  if (!$('shop-buy-terms').checked || !$('shop-buy-data').checked) { feedback.textContent = 'Marca las dos casillas para seguir.'; return; }
  const pay = $('btn-shop-pay');
  pay.disabled = true;
  feedback.textContent = 'Creando tu pedido…';
  try {
    const result = await notch.store.buy({ item: shopBuying.id, email, acceptedTerms: true, authorizedData: true });
    if (result?.ok) {
      closeShopBuy();
      $('shop-status').textContent = 'Abrimos tu comprobante en el navegador. Paga desde ahí con Wompi y vuelve: el artículo aparece solo.';
    } else feedback.textContent = result?.error || 'No se pudo crear el pedido.';
  } finally { pay.disabled = false; }
}

function loadShop() {
  if (!notch?.store?.get) return;
  void notch.store.get().then(renderShop).catch(() => {});
}

const HEY_ERRORS = {
  mic_permission_denied: 'Windows no deja usar el micrófono. Actívalo en Configuración › Privacidad › Micrófono.',
  no_microphone: 'No hay ningún micrófono conectado.',
  model_missing: 'Falta el modelo de dictado para entender la orden. Descárgalo aquí arriba.',
  helper_not_ready: 'El ayudante de Windows de Michi no está listo.',
  busy: 'El micrófono estaba ocupado con otro dictado.',
};

function renderHeyMichi(status) {
  if (!status) return;
  const card = $('hey-michi-card');
  const button = $('btn-hey-michi-model');
  card.dataset.state = status.state || 'off';
  const reasons = {
    disabled: ['Hey Michi está apagado', 'Actívalo abajo y di «Hey Michi» seguido de tu orden. Por escrito funciona siempre, en la paleta de la isla (Ctrl+K).'],
    premium: ['Hey Michi es de Premium', 'Activa tu licencia en Licencia y actualizaciones para usarlo.'],
    model: ['Falta el modelo de activación', 'Es un archivo pequeño (33 MB) que reconoce «Hey Michi» en español y sin internet. Descárgalo una vez.'],
    helper: ['Esperando el ayudante de Windows', 'Hey Michi necesita el ayudante de Windows en marcha.'],
    gaming: ['En pausa por el modo juego', 'Vuelve a escuchar al salir del juego.'],
    dictation: ['En pausa mientras dictas', 'Vuelve a escuchar al terminar el dictado.'],
  };
  const states = {
    starting: ['Preparando Hey Michi…', 'Abriendo el micrófono.'],
    listening: ['Hey Michi te escucha', 'Di «Hey Michi» y luego tu orden.'],
    hearing: ['Michi te escucha…', 'Di tu orden y calla para terminar.'],
    thinking: ['Entendiendo la orden…', status.heard ? '«' + status.heard + '»' : ''],
    reply: ['Michi respondió', status.reply || ''],
    error: ['Hey Michi no pudo escuchar', status.reply || HEY_ERRORS[status.reason] || 'Revisa el micrófono. Michi lo vuelve a intentar en un minuto.'],
  };
  const [title, detail] = states[status.state] || reasons[status.reason] || reasons.disabled;
  $('hey-michi-title').textContent = title;
  $('hey-michi-detail').textContent = detail;
  const downloading = Number.isFinite(status.downloading);
  button.hidden = status.modelReady || (!downloading && status.reason !== 'model');
  button.disabled = downloading;
  button.textContent = downloading ? 'Descargando… ' + status.downloading + ' %' : 'Descargar modelo de activación';
}

async function downloadHeyMichiModel() {
  $('hey-michi-status').textContent = '';
  const result = await notch.heyMichi.downloadModel().catch(error => ({ ok: false, error: error.message }));
  $('hey-michi-status').textContent = result?.ok ? 'Modelo listo.' : (result?.error || 'No se pudo descargar el modelo.');
  void notch.heyMichi.status().then(renderHeyMichi).catch(() => {});
}

function init() {
  if ($('notification-apps')) {
    loadNotificationApps();
    $('btn-notification-apps-refresh').addEventListener('click', loadNotificationApps);
    document.querySelector('[data-section="sec-avisos"]')?.addEventListener('click', loadNotificationApps);
    notch?.onEditionChange?.(loadNotificationApps);
  }

  if ($('calendar-accounts') && notch?.calendarAccounts) {
    loadCalendarAccounts();
    for (const provider of ['microsoft', 'google']) {
      $(`btn-calendar-connect-${provider}`).addEventListener('click', () => void connectCalendar(provider));
    }
    $('btn-calendar-accounts-sync').addEventListener('click', () => void notch.calendarAccounts.sync().then(renderCalendarAccounts).catch(() => {}));
    notch.calendarAccounts.onChange(renderCalendarAccounts);
    notch?.onEditionChange?.(loadCalendarAccounts);
  }

  if ($('focus-week')) {
    loadFocusInsights();
    notch?.focusStats?.onChange?.(loadFocusInsights);
    document.querySelector('[data-section="sec-focus"]')?.addEventListener('click', loadFocusInsights);
  }

  if ($('shop-themes') && notch?.store) {
    loadShop();
    notch.store.onChange(renderShop);
    $('btn-shop-refresh').addEventListener('click', () => void notch.store.refresh().then(renderShop).catch(() => {}));
    $('shop-buy').addEventListener('submit', event => void submitShopBuy(event));
    $('btn-shop-cancel').addEventListener('click', closeShopBuy);
    $('btn-shop-terms').addEventListener('click', () => void notch.store.openTerms());
    $('shop-buy-email').addEventListener('keydown', event => event.stopPropagation());
    document.querySelector('[data-section="sec-tienda"]')?.addEventListener('click', loadShop);
  }

  if ($('hey-michi-card') && notch?.heyMichi) {
    notch.heyMichi.onState(renderHeyMichi);
    $('btn-hey-michi-model').addEventListener('click', () => void downloadHeyMichiModel());
    void notch.heyMichi.status().then(renderHeyMichi).catch(() => {});
  }

  if (!notch?.license || !$('sec-premium')) return;
  $('btn-license-activate').addEventListener('click', () => void activateLicense());
  $('license-input').addEventListener('keydown', event => { if (event.key === 'Enter') void activateLicense(); });
  $('btn-license-deactivate').addEventListener('click', () => void deactivateLicense());
  $('btn-trial-start')?.addEventListener('click', () => void startTrial());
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
