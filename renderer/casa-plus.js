// =============================================================================
//  renderer/casa-plus.js — Casa › Funciones Premium
// -----------------------------------------------------------------------------
//  Pinta el estado de los modelos de IA en el equipo (Qwen y Qwen3-VL) que
//  devuelve main/plus/ipc.js y deja descargarlos o detener la descarga.
//  También enciende y apaga los subtítulos en vivo y las notas de reunión.
// =============================================================================

import { curvesFor } from './modules/spring-feel.js';

const $ = id => document.getElementById(id);
const notch = window.notch;

const gb = bytes => (bytes / 1e9).toFixed(1).replace('.', ',') + ' GB';

/** Respondes con un modelo de antes: cómo va el cambio al nuevo. Mientras tanto, todo sigue igual. */
function describeUpgrade({ name: answering, upgrade }) {
  // `faster`: es el mismo modelo en una versión que escribe más rápido, así que el nombre no los distingue.
  const next = upgrade.faster ? 'la versión rápida' : upgrade.name.replace(/ \d+B$/, '');
  const name = upgrade.faster ? 'la de ahora' : answering;
  switch (upgrade.phase) {
    case 'downloading': {
      if (upgrade.verifying) return { detail: `Comprobando que ${next} está ${upgrade.faster ? 'completa' : 'completo'}… Mientras, responde ${name}.`, button: null };
      const percent = upgrade.total ? Math.min(100, Math.floor((Number(upgrade.received) || 0) / upgrade.total * 100)) : 0;
      return { detail: `Descargando ${next}… ${percent} % de ${gb(upgrade.total)}. Mientras, responde ${name}.`, button: 'Detener' };
    }
    case 'error': return { detail: `${upgrade.error || 'No se pudo completar la descarga.'} Mientras, responde ${name}.`, button: 'Reintentar' };
    case 'failed': return { detail: upgrade.faster ? `La versión rápida de ${upgrade.name.replace(/ \d+B$/, '')} no pudo abrirse en este PC, así que responde la de antes.` : `${next} no pudo abrirse en este PC, así que responde ${name}.`, button: 'Probar otra vez' };
    default: return {
      detail: `${upgrade.faster ? 'Hay una versión de este modelo que escribe más rápido con tarjeta gráfica dedicada: un 40 % más en un portátil con RTX 3050.' : `${next} acertó más en las pruebas de Michi: 77 de 93, contra 71.`} ${upgrade.reuse ? `Ya ${upgrade.faster ? 'la' : 'lo'} bajaste para la prueba de modelos: no hay que descargar nada.` : `Se descarga una vez (${gb(upgrade.total)}).`}`,
      button: `Cambiar a ${next}`,
    };
  }
}

/** Los de antes que ya no se usan: cuánto ocupan y el botón para borrarlos. */
function describeOld({ names, bytes }) {
  const list = names.join(' y ');
  const text = list[0].toUpperCase() + list.slice(1);
  if (names.length > 1) return { detail: `Listo. Responde, resume y traduce en tu equipo. ${text} ya no se usan y ocupan ${gb(bytes)}.`, button: 'Borrar los dos' };
  return { detail: `Listo. Responde, resume y traduce en tu equipo. ${text} ya no se usa y ocupa ${gb(bytes)}.`, button: /^Qwen/.test(list) ? `Borrar ${list}` : 'Borrar la anterior' };
}

/** Texto y botón de una tarjeta según la fase de su descarga. */
export function describePack(status, { premium = true, vision = false } = {}) {
  const total = Number(status?.total) || 0;
  if (!vision && status?.phase === 'ready' && status.upgrade) return describeUpgrade(status);
  if (!vision && status?.phase === 'ready' && status.old) return describeOld(status.old);
  if (vision && !premium) return { detail: 'Es parte de Michi Premium. Activa tu licencia para descargarlo.', button: null };
  switch (status?.phase) {
    case 'ready':
      return { detail: vision ? 'Listo. «¿Qué es esto?» ya puede ver tu pantalla.' : 'Listo. Responde, resume y traduce en tu equipo.', button: null };
    case 'downloading': {
      if (status.verifying) return { detail: 'Comprobando que los archivos llegaron completos…', button: null };
      const percent = total ? Math.min(100, Math.floor((Number(status.received) || 0) / total * 100)) : 0;
      return { detail: `Descargando… ${percent} % de ${gb(total)}`, button: 'Detener' };
    }
    case 'unavailable':
      return { detail: 'Esta versión de Michi no trae el motor de IA local.', button: null };
    case 'error':
      return { detail: status.error || 'No se pudo completar la descarga.', button: 'Reintentar' };
    default:
      return {
        detail: vision ? `Para «¿Qué es esto?». Se descarga una vez (${gb(total)}) y funciona sin internet.`
          : `Para responder sin internet. Se descarga una vez (${gb(total)}).`,
        button: 'Descargar',
      };
  }
}

function renderCard(pack, status, premium) {
  const card = $(`plus-ai-${pack}`);
  if (!card || !status) return;
  card.dataset.state = (status.phase === 'ready' && status.upgrade?.phase) || status.phase || 'missing';
  const { detail, button } = describePack(status, { premium, vision: pack === 'vision' });
  $(`plus-ai-${pack}-detail`).textContent = detail;
  const action = $(`btn-plus-ai-${pack}`);
  action.hidden = !button;
  if (button) action.textContent = button;
  action.className = /^(?:Detener|Borrar)/.test(button) ? 'btn-secondary' : 'btn-primary';
  if (pack !== 'text') return;
  $('plus-ai-text-title').textContent = `${status.name} · texto`;
  if (action.dataset.sure) action.textContent = 'Sí, borrar';
  action.dataset.act = status.old && !status.upgrade ? 'remove' : '';
}

let premium = false;
function render(snapshot) {
  if (!snapshot) return;
  if (typeof snapshot.premium === 'boolean') premium = snapshot.premium;
  renderCard('text', snapshot.text, premium);
  renderCard('vision', snapshot.vision, premium);
}

/** Texto y botón de las tarjetas de escucha. */
export function describeListen(status, mode, now = Date.now()) {
  const active = status?.mode === mode && status.phase !== 'idle';
  const minutes = active && status.startedAt ? Math.max(0, Math.floor((now - status.startedAt) / 60_000)) : 0;
  if (mode === 'subtitles') {
    if (!active) return { detail: 'Texto de lo que suena en videos y llamadas, abajo en la pantalla.', button: 'Activar', state: 'idle', disabled: busyElsewhere(status, mode) };
    return { detail: status.phase === 'starting' ? 'Abriendo el audio del equipo…' : 'Activos. Salen abajo cuando suena algo.', button: 'Quitar', state: 'running' };
  }
  if (!active) {
    const last = status?.note ? ` Última: «${status.note}».` : '';
    return { detail: `Escucha la llamada y tu micrófono, y al terminar guarda en Memoria el resumen, las tareas y la transcripción.${last}`, button: 'Empezar', state: 'idle', disabled: busyElsewhere(status, mode) };
  }
  if (status.phase === 'saving') return { detail: 'Resumiendo con Qwen y guardando en Memoria…', button: 'Guardando…', state: 'saving', disabled: true };
  const count = Number(status.segments) || 0;
  return { detail: `Tomando notas · ${minutes} min · ${count} ${count === 1 ? 'frase' : 'frases'}.`, button: 'Terminar y guardar', state: 'running' };
}

function busyElsewhere(status, mode) {
  return Boolean(status && status.phase !== 'idle' && status.mode && status.mode !== mode);
}

let listenStatus = null;
function renderListen(status) {
  if (status) listenStatus = status;
  if (!listenStatus) return;
  for (const mode of ['subtitles', 'meeting']) {
    const view = describeListen(listenStatus, mode);
    $(`plus-listen-${mode}`).dataset.state = view.state;
    $(`plus-listen-${mode}-detail`).textContent = view.detail;
    const button = $(`btn-plus-listen-${mode}`);
    button.textContent = view.button;
    button.disabled = Boolean(view.disabled) || listenStatus.premium === false;
    button.className = view.state === 'idle' ? 'btn-primary' : 'btn-secondary';
  }
}

// ---------- Tanda 4: nivel, GitHub y automatizaciones ----------

export function describeXp(view) {
  if (!view) return null;
  const percent = Math.round(Math.max(0, Math.min(1, Number(view.progress) || 0)) * 100);
  const streak = view.streak > 1 ? ` · racha de ${view.streak} días` : '';
  const off = view.enabled === false ? 'Los niveles están apagados o sin Premium. ' : '';
  return {
    title: `Nivel ${view.level} · ${view.title}`,
    detail: `${off}${view.into} de ${view.needed} puntos para el nivel ${view.level + 1} · hoy ${view.today} de ${view.dailyCap}${streak}`,
    percent,
  };
}

function renderXp(view) {
  const text = describeXp(view);
  if (!text) return;
  $('plus-xp-title').textContent = text.title;
  $('plus-xp-detail').textContent = text.detail;
  $('plus-xp-fill').style.width = `${text.percent}%`;
}

export function describeGithub(view) {
  if (!view) return { state: 'off', title: 'Sin conectar', detail: '' };
  if (!view.premium) return { state: 'off', title: 'Michi Premium', detail: 'El panel de GitHub es parte de Michi Premium.' };
  if (!view.hasToken) return { state: 'off', title: 'Sin conectar', detail: 'Pega un token personal de GitHub de solo lectura. Michi verá las revisiones que te piden y tus PR abiertos.' };
  if (view.phase === 'error') return { state: 'error', title: 'No se pudo leer GitHub', detail: view.error };
  const who = view.user?.login ? `@${view.user.login}` : 'tu cuenta';
  const reviews = (view.reviews || []).length;
  const mine = (view.mine || []).length;
  const kept = view.canEncrypt === false ? ' Windows no pudo cifrar el token: tendrás que pegarlo otra vez al reiniciar Michi.' : '';
  return {
    state: 'ready',
    title: `Conectado como ${who}`,
    detail: `${reviews} ${reviews === 1 ? 'revisión pendiente' : 'revisiones pendientes'} · ${mine} ${mine === 1 ? 'PR abierto' : 'PR abiertos'}. Ábrelo con el botón de PR arriba en la isla.${kept}`,
  };
}

function renderGithub(view) {
  const text = describeGithub(view);
  $('plus-github-card').dataset.state = text.state;
  $('plus-github-title').textContent = text.title;
  if (text.detail) $('plus-github-detail').textContent = text.detail;
  const connected = Boolean(view?.hasToken);
  $('btn-plus-github-remove').hidden = !connected;
  $('btn-plus-github-save').textContent = connected ? 'Cambiar token' : 'Conectar';
}

let rules = [];
function renderRules(list) {
  if (Array.isArray(list)) rules = list;
  const ul = $('plus-auto-list');
  ul.replaceChildren(...rules.map((rule) => {
    const li = document.createElement('li');
    li.dataset.on = String(rule.on !== false);
    const text = document.createElement('span');
    text.className = 'plus-auto-text';
    text.textContent = rule.text;
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'btn-secondary';
    toggle.textContent = rule.on === false ? 'Activar' : 'Pausar';
    toggle.addEventListener('click', () => saveRules(rules.map((r) => (r.id === rule.id ? { ...r, on: r.on === false } : r))));
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'btn-secondary';
    remove.textContent = 'Quitar';
    remove.setAttribute('aria-label', `Quitar «${rule.text}»`);
    remove.addEventListener('click', () => saveRules(rules.filter((r) => r.id !== rule.id)));
    li.append(text, toggle, remove);
    return li;
  }));
  $('plus-auto-empty').hidden = rules.length > 0;
}

async function saveRules(next) {
  const result = await notch.plus.saveAutomations(next.map(({ id, on, when, do: action }) => ({ id, on, when, do: action })));
  if (result?.ok) renderRules(result.rules);
  $('plus-auto-status').textContent = result?.ok ? '' : (result?.error || 'No se pudo guardar.');
  return result;
}

/** Lo que se eligió en el formulario → una regla. */
export function ruleFromForm(values) {
  const [whenType, whenValue = ''] = String(values.when).split(':');
  const [doType, doValue = ''] = String(values.do).split(':');
  const when = { type: whenType, value: whenType === 'app' ? values.app.trim() : whenType === 'time' ? values.time : whenValue };
  const action = { type: doType, value: doType === 'volume' ? Number(values.volume) : doType === 'notice' ? values.text.trim() : doType === 'open' ? values.url.trim() : doValue };
  if (when.type === 'app' && !when.value) return { error: 'Escribe el nombre de la app.' };
  if (action.type === 'notice' && !action.value) return { error: 'Escribe el texto del recordatorio.' };
  if (action.type === 'open' && !action.value) return { error: 'Escribe la dirección de la página.' };
  return { rule: { on: true, when, do: action } };
}

function syncForm() {
  const when = $('plus-auto-when').value;
  const action = $('plus-auto-do').value;
  $('plus-auto-when-app').hidden = when !== 'app';
  $('plus-auto-when-time').hidden = when !== 'time';
  $('plus-auto-do-volume').hidden = action !== 'volume';
  $('plus-auto-do-text').hidden = action !== 'notice';
  $('plus-auto-do-url').hidden = action !== 'open';
}

function initTanda4() {
  if (!$('plus-xp-card') || !notch.plus.xp) return;
  notch.plus.onXp?.(renderXp);
  notch.plus.onGithub?.(renderGithub);
  $('btn-plus-github-save').addEventListener('click', async () => {
    const input = $('plus-github-token');
    const button = $('btn-plus-github-save');
    button.disabled = true;
    $('plus-github-title').textContent = 'Comprobando el token…';
    const result = await notch.plus.setGithubToken(input.value).catch(() => null);
    button.disabled = false;
    if (result?.ok) { input.value = ''; renderGithub(result); }
    else { $('plus-github-card').dataset.state = 'error'; $('plus-github-title').textContent = 'No se pudo conectar'; $('plus-github-detail').textContent = result?.error || 'Inténtalo otra vez.'; }
  });
  $('btn-plus-github-remove').addEventListener('click', async () => { renderGithub(await notch.plus.setGithubToken('').catch(() => null)); });
  $('plus-auto-when').addEventListener('change', syncForm);
  $('plus-auto-do').addEventListener('change', syncForm);
  $('btn-plus-auto-add').addEventListener('click', async () => {
    const built = ruleFromForm({
      when: $('plus-auto-when').value, app: $('plus-auto-when-app').value, time: $('plus-auto-when-time').value,
      do: $('plus-auto-do').value, volume: $('plus-auto-do-volume').value, text: $('plus-auto-do-text').value, url: $('plus-auto-do-url').value,
    });
    if (built.error) { $('plus-auto-status').textContent = built.error; return; }
    if (rules.length >= 20) { $('plus-auto-status').textContent = 'Puedes tener hasta 20 reglas.'; return; }
    const before = rules.length;
    const result = await saveRules([...rules, built.rule]);
    if (result?.ok && result.rules.length === before) $('plus-auto-status').textContent = 'Esa regla no es válida. Revisa la hora o la dirección.';
    else if (result?.ok) { $('plus-auto-do-text').value = ''; $('plus-auto-when-app').value = ''; }
  });
  syncForm();
}

// ---------- Tanda 5: plugins y sincronización entre PCs ----------
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const PLUGIN_STATE = { on: 'Activado', off: 'Apagado', changed: 'Cambió: revísalo y actívalo otra vez' };
function renderPlugins(view) {
  if (!view || !$('plus-plugin-list')) return;
  const plugins = Array.isArray(view.plugins) ? view.plugins : [];
  $('plus-plugin-list').replaceChildren(...plugins.map((plugin) => {
    const li = el('li');
    li.dataset.status = plugin.status;
    const head = el('div', 'plus-plugin-head');
    const name = el('span', 'plus-plugin-name', `${plugin.name}${plugin.version ? ` ${plugin.version}` : ''}`);
    const stateLabel = el('span', 'plus-plugin-state', PLUGIN_STATE[plugin.status] || '');
    const toggle = el('button', 'btn-secondary', plugin.status === 'on' ? 'Desactivar' : 'Activar');
    toggle.type = 'button';
    toggle.disabled = !view.premium;
    toggle.addEventListener('click', async () => {
      toggle.disabled = true;
      renderPlugins(await notch.plus.togglePlugin(plugin.id, plugin.status !== 'on').catch(() => null) || view);
    });
    head.append(name, stateLabel, toggle);
    li.append(head);
    if (plugin.description) li.append(el('p', 'plus-plugin-desc', plugin.description));
    const cmds = el('ul', 'plus-plugin-cmds');
    for (const command of plugin.commands) {
      const row = el('li', '', `${command.title} `);
      row.append(el('code', '', command.kind === 'open' ? `abre ${command.target}` : `ejecuta ${command.target}`));
      cmds.append(row);
    }
    li.append(cmds);
    return li;
  }));
  $('plus-plugin-empty').hidden = plugins.length > 0;
  $('plus-plugin-errors').replaceChildren(...(view.errors || []).map((error) => el('li', '', `${error.folder}: ${error.error}`)));
}

let syncView = null;
function renderSync(view) {
  if (!view || !$('plus-sync-card')) return;
  syncView = view;
  const hasFolder = Boolean(view.folder);
  $('plus-sync-card').dataset.state = view.error ? 'error' : view.enabled && hasFolder ? 'on' : 'off';
  $('plus-sync-title').textContent = !hasFolder ? 'Sin carpeta' : view.enabled ? `Activada en ${view.device}` : 'En pausa';
  $('plus-sync-detail').textContent = hasFolder ? `${view.folder} · ${view.status}` : view.status;
  $('btn-plus-sync-choose').textContent = hasFolder ? 'Cambiar carpeta' : 'Elegir carpeta';
  $('btn-plus-sync-choose').disabled = !view.premium;
  $('btn-plus-sync-now').hidden = !(hasFolder && view.enabled);
  $('btn-plus-sync-toggle').hidden = !hasFolder;
  $('btn-plus-sync-toggle').textContent = view.enabled ? 'Pausar' : 'Reanudar';
  const box = $('plus-sync-sections');
  box.replaceChildren(...(hasFolder ? view.all : []).map(({ key, label }) => {
    const wrap = el('label');
    const input = el('input');
    input.type = 'checkbox';
    input.checked = view.sections.includes(key);
    input.addEventListener('change', async () => {
      const sections = syncView.all.map((s) => s.key).filter((k) => (k === key ? input.checked : syncView.sections.includes(k)));
      renderSync(await notch.plus.syncSet({ sections }).catch(() => null) || syncView);
    });
    wrap.append(input, document.createTextNode(label));
    return wrap;
  }));
}

function initTanda5() {
  if (!$('plus-plugin-list') || !notch.plus.plugins) return;
  notch.plus.onPlugins?.(renderPlugins);
  notch.plus.onSync?.(renderSync);
  $('btn-plus-plugins-folder').addEventListener('click', () => { void notch.plus.pluginsFolder(); });
  $('btn-plus-plugins-example').addEventListener('click', async () => {
    const result = await notch.plus.pluginsExample().catch(() => null);
    if (result) renderPlugins(result);
  });
  $('btn-plus-sync-choose').addEventListener('click', async () => {
    const result = await notch.plus.syncChoose().catch(() => null);
    if (result?.ok || result?.cancelled) renderSync(result);
    else if (result?.error) $('plus-sync-detail').textContent = result.error;
  });
  $('btn-plus-sync-now').addEventListener('click', async () => {
    $('btn-plus-sync-now').disabled = true;
    renderSync(await notch.plus.syncNow().catch(() => null));
    $('btn-plus-sync-now').disabled = false;
  });
  $('btn-plus-sync-toggle').addEventListener('click', async () => {
    renderSync(await notch.plus.syncSet({ enabled: !syncView?.enabled }).catch(() => null));
  });
}

// ---------- 12 funciones más · tanda A: personalidad y copia de seguridad ----------
// Las carpetas de proyecto valen para celebrar tus commits y para la racha de GitHub: la misma lista en los dos sitios.
const reposParts = (part) => document.querySelectorAll(`[data-repos${part}]`);
function renderMood(view) {
  if (!view || !$('plus-mood-repos')) return;
  const repos = Array.isArray(view.repos) ? view.repos : [];
  for (const list of reposParts('')) list.replaceChildren(...repos.map((repo) => {
    const li = el('li');
    const info = el('div', 'plus-repo-info');
    info.append(el('strong', '', repo.name), el('small', '', repo.ok ? repo.path : `${repo.path} · ya no tiene git`));
    const remove = el('button', 'btn-secondary', 'Quitar');
    remove.type = 'button';
    remove.addEventListener('click', async () => { renderMood(await notch.plus.moodRemoveRepo(repo.path).catch(() => null)); });
    li.append(info, remove);
    return li;
  }));
  for (const empty of reposParts('-empty')) empty.hidden = repos.length > 0;
  for (const add of reposParts('-add')) add.disabled = !view.premium;
  for (const status of reposParts('-status')) status.textContent = view.error || '';
}

const dateLabel = (ms) => (ms ? new Date(ms).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' }) : 'fecha desconocida');
let backupOpen = null;
function showBackup(stateName, title, detail) {
  $('plus-backup-card').dataset.state = stateName;
  $('plus-backup-title').textContent = title;
  $('plus-backup-detail').textContent = detail;
  const choosing = stateName === 'review';
  $('plus-backup-sections').hidden = !choosing;
  $('btn-plus-backup-restore').hidden = !choosing;
  $('btn-plus-backup-cancel').hidden = !choosing;
  $('btn-plus-backup-export').hidden = choosing;
  $('btn-plus-backup-open').hidden = choosing;
}

function reviewBackup(result) {
  backupOpen = result;
  const box = $('plus-backup-sections');
  box.replaceChildren(...result.sections.map(({ key, label }) => {
    const wrap = el('label');
    const input = el('input');
    input.type = 'checkbox';
    input.checked = true;
    input.value = key;
    wrap.append(input, document.createTextNode(label));
    return wrap;
  }));
  const from = result.device ? ` de ${result.device}` : '';
  const skipped = result.skipped?.length ? ` No se pudo leer: ${result.skipped.join(', ').toLowerCase()}.` : '';
  showBackup('review', `Copia${from} del ${dateLabel(result.createdAt)}`, `Elige qué restaurar de ${result.file}.${skipped}`);
}

function initTandaA() {
  if (!$('plus-mood-repos') || !notch.plus.mood) return;
  for (const add of reposParts('-add')) add.addEventListener('click', async () => {
    add.disabled = true;
    renderMood(await notch.plus.moodAddRepo().catch(() => null));
    add.disabled = false;
  });
  $('btn-plus-backup-export').addEventListener('click', async () => {
    const result = await notch.plus.backupExport().catch(() => null);
    if (result?.ok) showBackup('done', 'Copia guardada', `${result.file} · ${result.sections.join(', ')}.`);
    else if (result?.error) showBackup('error', 'No se pudo exportar', result.error);
  });
  $('btn-plus-backup-open').addEventListener('click', async () => {
    const result = await notch.plus.backupOpen().catch(() => null);
    if (result?.ok) reviewBackup(result);
    else if (result?.error) showBackup('error', 'No se pudo abrir la copia', result.error);
  });
  $('btn-plus-backup-cancel').addEventListener('click', () => {
    void notch.plus.backupCancel();
    backupOpen = null;
    showBackup('idle', 'Tus ajustes en un archivo', 'Nada cambió.');
  });
  $('btn-plus-backup-restore').addEventListener('click', async () => {
    if (!backupOpen) return;
    const keys = [...$('plus-backup-sections').querySelectorAll('input:checked')].map((input) => input.value);
    const result = await notch.plus.backupRestore(keys).catch(() => null);
    backupOpen = null;
    if (result?.ok) showBackup('done', 'Copia restaurada', `${result.restored.join(', ')}.`);
    else showBackup('error', 'La copia no se restauró entera', result?.error || `Falló: ${(result?.failed || []).join(', ')}.`);
  });
}

// ---------- 12 funciones más · tanda B: historial de tu día ----------
function renderDay(view) {
  if (!view || !$('plus-day-apps')) return;
  $('plus-day-total').textContent = !view.premium ? 'El historial de tu día es parte de Michi Premium.'
    : view.total ? `Hoy: ${view.totalText} con el PC` : 'Hoy aún no hay tiempo contado';
  const top = Math.max(1, ...view.apps.map((app) => app.ms));
  $('plus-day-apps').replaceChildren(...view.apps.slice(0, 5).map((app) => {
    const li = el('li');
    li.style.setProperty('--day-share', String(Math.round((app.ms / top) * 100) / 100));
    li.append(el('strong', '', app.label), el('span', '', app.text), el('i'));
    return li;
  }));
  $('btn-plus-day-clear').disabled = !view.premium;
}

function initTandaB() {
  if (!$('plus-day-apps') || !notch.plus.day) return;
  $('btn-plus-day-clear').addEventListener('click', async () => {
    const result = await notch.plus.dayClear().catch(() => null);
    if (result?.ok) renderDay(await notch.plus.day().catch(() => null));
  });
}

// Tanda E · perfiles
const PROFILE_LABELS = { clase: 'Clase', gaming: 'Gaming', noche: 'Noche' };
function renderProfiles(info) {
  const box = $('plus-profiles');
  if (!box || !info) return;
  const active = info.active || 'none';
  for (const button of box.querySelectorAll('.plus-profile')) {
    const on = button.dataset.profile === active;
    button.setAttribute('aria-pressed', String(on));
    button.disabled = info.premium === false;
  }
  $('plus-profile-bar').hidden = active === 'none';
  $('plus-profile-status').textContent = active === 'none' ? '' : `Perfil ${PROFILE_LABELS[active] || ''} activo`;
}

function initTandaE() {
  const box = $('plus-profiles');
  if (!box || !notch.plus.profileApply) return;
  box.addEventListener('click', async (event) => {
    const button = event.target.closest('.plus-profile');
    if (!button || button.disabled) return;
    const pressed = button.getAttribute('aria-pressed') === 'true';
    const result = await (pressed ? notch.plus.profileRestore() : notch.plus.profileApply(button.dataset.profile)).catch(() => null);
    if (result) renderProfiles(result);
    if (result && !result.ok) $('plus-profile-status').textContent = result.error || 'No se pudo cambiar el perfil.';
  });
  $('btn-profile-restore').addEventListener('click', async () => {
    const result = await notch.plus.profileRestore().catch(() => null);
    if (result) renderProfiles(result);
  });
  notch.onSettingsChange?.(() => { void notch.plus.profilesGet().then(renderProfiles).catch(() => {}); });
}


// --- Premium · tanda F: tus comandos de voz y los widgets del escritorio ---
const ROUTINE_SAY = {
  'profile:clase': 'Perfil Clase', 'profile:gaming': 'Perfil Juego', 'profile:noche': 'Perfil Noche', 'profile:restore': 'Volver a lo normal',
  'focus:start': 'Empezar Focus', 'focus:stop': 'Parar Focus', 'media:play': 'Poner música', 'media:pause': 'Pausar música', 'media:next': 'Siguiente canción',
};
let routines = [];

function stepLabel(step) {
  if (step.type === 'open') return `Abrir ${step.value}`;
  if (step.type === 'say') return `Responde «${step.value}»`;
  return ROUTINE_SAY[`${step.type}:${step.value}`] || '';
}

function renderRoutines(list) {
  routines = Array.isArray(list) ? list : [];
  const box = $('plus-routines');
  if (!box) return;
  box.replaceChildren(...routines.map((routine, index) => {
    const li = document.createElement('li');
    li.className = 'routine-row';
    const text = document.createElement('div');
    text.className = 'routine-text';
    const phrase = document.createElement('strong');
    phrase.textContent = `«${routine.phrase}»`;
    const steps = document.createElement('span');
    steps.className = 'routine-steps';
    steps.textContent = routine.steps.map(stepLabel).filter(Boolean).join(' → ');
    text.append(phrase, steps);
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'routine-remove';
    remove.textContent = 'Quitar';
    remove.setAttribute('aria-label', `Quitar el comando ${routine.phrase}`);
    remove.addEventListener('click', () => { void saveRoutines(routines.filter((_, i) => i !== index)); });
    li.append(text, remove);
    return li;
  }));
  $('plus-routines-empty').hidden = routines.length > 0;
}

async function saveRoutines(next) {
  const result = await notch.saveSetting?.('voiceRoutines', next).catch(() => null);
  const settings = await notch.getSettings?.().catch(() => null);
  renderRoutines(settings?.voiceRoutines || next);
  return result;
}

function renderWidgetItems(items) {
  const set = new Set(Array.isArray(items) ? items : []);
  for (const box of document.querySelectorAll('#plus-widget-items input[type="checkbox"]')) box.checked = set.has(box.value);
}

function initTandaF() {
  if (!$('plus-routines')) return;
  for (const n of [1, 2, 3]) {
    $(`routine-step-${n}`).addEventListener('change', (event) => {
      $(`routine-step-${n}-app`).hidden = event.target.value !== 'open:';
    });
  }
  $('btn-routine-save').addEventListener('click', async () => {
    const status = $('routine-status');
    const phrase = $('routine-phrase').value.trim();
    const steps = [];
    for (const n of [1, 2, 3]) {
      const [type, value] = $(`routine-step-${n}`).value.split(':');
      if (!type) continue;
      const app = $(`routine-step-${n}-app`).value.trim();
      if (type === 'open') { if (app) steps.push({ type, value: app }); } else steps.push({ type, value });
    }
    const say = $('routine-say').value.trim();
    if (say) steps.push({ type: 'say', value: say });
    if (phrase.length < 3) { status.textContent = 'Escribe la frase que dirás (3 letras o más).'; return; }
    if (!steps.some(step => step.type !== 'say')) { status.textContent = 'Elige al menos un paso.'; return; }
    const without = routines.filter(routine => routine.phrase.toLowerCase() !== phrase.toLowerCase());
    await saveRoutines([...without, { phrase, steps }]);
    status.textContent = `Listo. Di «Hey Michi, ${phrase}».`;
    $('routine-phrase').value = '';
    $('routine-say').value = '';
    for (const n of [1, 2, 3]) { $(`routine-step-${n}`).value = ''; $(`routine-step-${n}-app`).value = ''; $(`routine-step-${n}-app`).hidden = true; }
  });
  $('plus-widget-items').addEventListener('change', () => {
    const items = [...document.querySelectorAll('#plus-widget-items input[type="checkbox"]')].filter(box => box.checked).map(box => box.value);
    void notch.saveSetting?.('desktopWidgetItems', items);
  });
  notch.onSettingsChange?.((settings) => {
    if (settings?.voiceRoutines) renderRoutines(settings.voiceRoutines);
    if (settings?.desktopWidgetItems) renderWidgetItems(settings.desktopWidgetItems);
  });
}

function loadTandaF() {
  void notch.getSettings?.().then((settings) => {
    renderRoutines(settings?.voiceRoutines || []);
    renderWidgetItems(settings?.desktopWidgetItems || []);
  }).catch(() => {});
}

// --- Premium · tanda G: racha de estudio ---
const dayWord = n => `${n} ${n === 1 ? 'día' : 'días'}`;

function renderStreak(view) {
  const card = $('plus-streak');
  if (!card || !view) return;
  card.dataset.done = String(view.todayDone === true);
  card.dataset.enabled = String(view.enabled !== false);
  $('streak-current').textContent = String(view.current || 0);
  $('streak-unit').textContent = view.current === 1 ? 'día seguido' : 'días seguidos';
  $('streak-best').textContent = dayWord(view.best || 0);
  $('streak-today').textContent = view.todayDone ? `Cumplido · ${view.todayMinutes} min` : `${view.todayMinutes} de ${view.goal} min`;
  const grid = $('streak-grid');
  grid.replaceChildren(...(view.weeks || []).map((week) => {
    const column = document.createElement('div');
    column.className = 'streak-week';
    for (const day of week) {
      const cell = document.createElement('i');
      cell.dataset.level = String(day.level);
      if (day.future) cell.dataset.future = 'true';
      if (day.today) cell.dataset.today = 'true';
      cell.title = `${day.date} · ${day.minutes} min`;
      column.append(cell);
    }
    return column;
  }));
  grid.setAttribute('aria-label', `Racha de ${dayWord(view.current || 0)}. Mejor racha: ${dayWord(view.best || 0)}. Días que cumpliste la meta: ${view.studiedDays || 0}.`);
}

function loadStreak() {
  void notch.plus.streakGet?.().then(renderStreak).catch(() => {});
}

// ---------------------------------------------------------------------------
//  Tanda H · tus datos para formularios (solo en este PC)
// ---------------------------------------------------------------------------
function formInputs() {
  return [...document.querySelectorAll('#form-profile [data-field]')];
}

function loadFormProfile() {
  void notch.getSettings?.().then((settings) => {
    const profile = settings?.formProfile || {};
    for (const input of formInputs()) {
      if (document.activeElement !== input) input.value = profile[input.dataset.field] || '';
    }
  }).catch(() => {});
}

function initTandaH() {
  const save = $('btn-form-profile-save');
  if (!save) return;
  const status = $('form-profile-status');
  const store = async (profile, done) => {
    const result = await notch.saveSetting('formProfile', profile).catch(() => null);
    status.textContent = result?.ok === false ? 'No se pudo guardar.' : done;
    loadFormProfile();
  };
  save.addEventListener('click', () => {
    const profile = Object.fromEntries(formInputs().map(input => [input.dataset.field, input.value.trim()]));
    const email = $('form-email');
    if (email.value.trim() && !email.checkValidity()) { status.textContent = 'Revisa el correo.'; return; }
    void store(profile, 'Guardado en este PC.');
  });
  $('btn-form-profile-clear').addEventListener('click', () => {
    for (const input of formInputs()) input.value = '';
    void store({}, 'Tus datos se borraron.');
  });
}

// ---------------------------------------------------------------------------
//  Tanda I · Michi te conoce, línea de tiempo y privacidad (todo en este PC)
// ---------------------------------------------------------------------------
function rowEl(title, detail, buttonText, label) {
  const li = document.createElement('li');
  li.className = 'routine-row';
  const text = document.createElement('div');
  text.className = 'routine-text';
  const strong = document.createElement('strong');
  strong.textContent = title;
  text.append(strong);
  if (detail) {
    const small = document.createElement('span');
    small.className = 'routine-steps';
    small.textContent = detail;
    text.append(small);
  }
  li.append(text);
  if (buttonText) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'routine-remove';
    button.textContent = buttonText;
    if (label) button.setAttribute('aria-label', label);
    li.append(button);
  }
  return li;
}

/** Un toque arma el botón y el segundo borra (se desarma a los 4 s). */
function twoStep(button, idle, action) {
  let timer = null;
  button.addEventListener('click', () => {
    if (!timer) {
      button.textContent = '¿Seguro? Toca otra vez';
      button.dataset.armed = '';
      timer = setTimeout(() => { timer = null; button.textContent = idle; delete button.dataset.armed; }, 4000);
      return;
    }
    clearTimeout(timer);
    timer = null;
    button.textContent = idle;
    delete button.dataset.armed;
    void action();
  });
}

function renderKnowMe(view) {
  const list = $('know-me-list');
  if (!list || !view) return;
  list.replaceChildren(...(view.facts || []).map((fact) => {
    const li = rowEl(fact.text, fact.source === 'auto' ? 'Lo aprendió del chat' : 'Lo escribiste tú', 'Olvidar', `Olvidar: ${fact.text}`);
    li.querySelector('button').addEventListener('click', async () => {
      const result = await notch.plus.knowMeForget(fact.id).catch(() => null);
      if (result?.ok) { renderKnowMe(result.view); setText('know-me-status', 'Olvidado.'); loadPrivacy(); }
    });
    return li;
  }));
  $('know-me-empty').hidden = (view.facts || []).length > 0;
  $('btn-know-me-add').disabled = view.premium === false;
}

function setText(id, text) {
  const node = $(id);
  if (node) node.textContent = text;
}

function renderPrivacy(view) {
  const list = $('privacy-list');
  if (!list || !view) return;
  list.replaceChildren(...view.items.map((item) => {
    const detail = item.on === false ? `${item.detail} · apagado` : item.detail;
    const li = rowEl(item.title, detail, item.clear && item.count ? item.clear : '', item.clear ? `${item.clear}: ${item.title}` : '');
    li.dataset.id = item.id;
    const button = li.querySelector('button');
    if (button) twoStep(button, item.clear, async () => {
      const result = await notch.plus.privacyClear(item.id).catch(() => null);
      if (result?.view) renderPrivacy(result.view);
      if (item.id === 'knowMe') void notch.plus.knowMe?.().then(renderKnowMe).catch(() => {});
      if (item.id === 'forms') loadFormProfile();
    });
    return li;
  }));
}

function loadPrivacy() {
  void notch.plus.privacy?.().then(renderPrivacy).catch(() => {});
}

function initTandaI() {
  if (!$('know-me-form') || !notch.plus.knowMe) return;
  $('know-me-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const input = $('know-me-input');
    if (!input.value.trim()) return;
    const result = await notch.plus.knowMeAdd(input.value).catch(() => null);
    if (!result?.ok) { setText('know-me-status', result?.error || 'No se pudo guardar.'); return; }
    input.value = '';
    renderKnowMe(result.view);
    setText('know-me-status', 'Listo. Michi lo tendrá en cuenta en el chat.');
    loadPrivacy();
  });
  twoStep($('btn-timeline-forget-hour'), 'Olvidar la última hora', async () => {
    const result = await notch.plus.timelineForgetHour().catch(() => null);
    if (!result?.ok) return;
    const clips = result.clips ? ` y ${result.clips} ${result.clips === 1 ? 'cosa copiada' : 'cosas copiadas'}` : '';
    setText('timeline-status', `Olvidé la última hora: ${result.entries} ${result.entries === 1 ? 'momento' : 'momentos'}${clips}.`);
    loadPrivacy();
  });
  notch.plus.onKnowMe?.(renderKnowMe);
  notch.plus.onTimeline?.(() => loadPrivacy());
}

// --- Tanda J: rebote y asistente de inicio -------------------------

let designSettings = {};

function renderDesign(settings) {
  designSettings = settings || designSettings;
  const bounce = designSettings.springBounce || 'normal';
  document.querySelectorAll('.bounce-option').forEach((button) => {
    button.setAttribute('aria-checked', String(button.dataset.bounce === bounce));
  });
  document.querySelectorAll('[data-setup-key]').forEach((box) => { box.checked = designSettings[box.dataset.setupKey] !== false; });
}

async function saveMany(values) {
  for (const [key, value] of Object.entries(values)) {
    await notch.saveSetting?.(key, value).catch(() => null);
  }
  designSettings = { ...designSettings, ...values };
  renderDesign(designSettings);
}

const motionOff = () => document.documentElement.dataset.animations === 'off'
  || (document.documentElement.dataset.animations !== 'always' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

/** La pastilla de muestra cruza su carril con la curva del modo elegido. */
function playBounce(mode) {
  const easing = curvesFor(mode)?.['--spring-island-open']
    || getComputedStyle(document.documentElement).getPropertyValue('--spring-island-open').trim() || 'linear';
  document.querySelectorAll('.bounce-demo').forEach((demo) => {
    if (!demo.checkVisibility?.()) return;
    const pill = demo.querySelector('.bounce-demo-pill');
    const travel = Math.max(0, demo.clientWidth - pill.offsetWidth - 16);
    pill.getAnimations().forEach((animation) => animation.cancel());
    if (motionOff()) return;
    pill.animate([{ transform: 'translateX(0) scaleX(1)' }, { transform: `translateX(${travel}px) scaleX(1)` }],
      { duration: 900, easing, fill: 'forwards' });
  });
}

function openIslandEditor() {
  $('setup-wizard')?.open && closeSetup(true);
  document.querySelector('[data-section="sec-pildoras"]')?.click();
  setTimeout(() => {
    const manager = document.getElementById('casa-pages-manager');
    manager?.scrollIntoView({ block: 'center' });
    manager?.querySelector('.casa-page-handle')?.focus({ preventScroll: true });
  }, 300);
}

let setupStep = 0;
const SETUP_LAST = 3;

function showSetupStep(step) {
  setupStep = Math.max(0, Math.min(SETUP_LAST, step));
  const wizard = $('setup-wizard');
  wizard.querySelectorAll('.setup-step').forEach((section) => { section.hidden = Number(section.dataset.step) !== setupStep; });
  wizard.querySelectorAll('.setup-dots span').forEach((dot, index) => { dot.dataset.on = String(index <= setupStep); });
  $('setup-back').hidden = setupStep === 0;
  $('setup-skip').hidden = setupStep === SETUP_LAST;
  $('setup-next').textContent = setupStep === 0 ? 'Empezar' : setupStep === SETUP_LAST ? 'Terminar' : 'Siguiente';
  wizard.querySelector(`.setup-step[data-step="${setupStep}"] h2`)?.focus?.();
  if (setupStep === 1) requestAnimationFrame(() => playBounce(designSettings.springBounce || 'normal'));
}

function openSetup() {
  const wizard = $('setup-wizard');
  if (!wizard || wizard.open) return;
  renderDesign(designSettings);
  wizard.showModal();
  showSetupStep(0);
}

function closeSetup(done) {
  const wizard = $('setup-wizard');
  if (wizard?.open) wizard.close();
  if (done && designSettings.setupDone !== true) void saveMany({ setupDone: true });
}

function initTandaJ() {
  document.querySelectorAll('.bounce-option').forEach((button) => {
    button.addEventListener('click', () => {
      void saveMany({ springBounce: button.dataset.bounce });
      playBounce(button.dataset.bounce);
    });
  });
  document.querySelectorAll('[data-bounce-try]').forEach((button) => {
    button.addEventListener('click', () => playBounce($('setting-springBounce')?.value || designSettings.springBounce || 'normal'));
  });
  $('setting-springBounce')?.addEventListener('change', (event) => playBounce(event.target.value));
  document.querySelectorAll('[data-setup-key]').forEach((box) => {
    box.addEventListener('change', () => { void saveMany({ [box.dataset.setupKey]: box.checked }); });
  });
  document.querySelectorAll('[data-open-island-editor]').forEach((button) => button.addEventListener('click', openIslandEditor));
  $('btn-setup-open')?.addEventListener('click', openSetup);
  $('setup-next')?.addEventListener('click', () => {
    if (setupStep === SETUP_LAST) closeSetup(true);
    else showSetupStep(setupStep + 1);
  });
  $('setup-back')?.addEventListener('click', () => showSetupStep(setupStep - 1));
  $('setup-skip')?.addEventListener('click', () => closeSetup(true));
  $('setup-wizard')?.addEventListener('cancel', () => closeSetup(true));
  notch.onSettingsChange?.((settings) => renderDesign(settings));
  void Promise.all([notch.getSettings?.(), notch.plus.knowMe?.()]).then(([settings, view]) => {
    renderDesign(settings);
    // con el recorrido de la isla ya visto (modules/recorrido.js) no salta solo: sigue en su botón
    if (view?.premium && settings && settings.setupDone !== true && settings.premiumTourDone !== true) openSetup();
  }).catch(() => {});
}

function load() {
  loadTandaF();
  void notch.plus.knowMe?.().then(renderKnowMe).catch(() => {});
  loadPrivacy();
  loadFormProfile();
  loadStreak();
  void notch.plus.profilesGet?.().then(renderProfiles).catch(() => {});
  void notch.plus.listenState?.().then(renderListen).catch(() => {});
  void notch.plus.aiState().then(render).catch(() => {});
  void notch.plus.xp?.().then(renderXp).catch(() => {});
  void notch.plus.github?.().then(renderGithub).catch(() => {});
  void notch.plus.automations?.().then((value) => renderRules(value?.rules)).catch(() => {});
  void notch.plus.plugins?.().then(renderPlugins).catch(() => {});
  void notch.plus.sync?.().then(renderSync).catch(() => {});
  void notch.plus.mood?.().then(renderMood).catch(() => {});
  void notch.plus.day?.().then(renderDay).catch(() => {});
}

function init() {
  if (!$('sec-plus') || !notch?.plus) return;
  for (const pack of ['text', 'vision']) {
    $(`btn-plus-ai-${pack}`).addEventListener('click', (event) => {
      const button = event.currentTarget;
      if (button.dataset.act === 'remove') {
        // Borrar pide un segundo clic: son gigas que habría que volver a bajar.
        if (!button.dataset.sure) {
          button.dataset.sure = '1';
          button.textContent = 'Sí, borrar';
          setTimeout(() => { delete button.dataset.sure; void load(); }, 5000);
          return;
        }
        button.disabled = true;
        void notch.plus.removeOldAi().catch(() => {}).then(() => { button.disabled = false; delete button.dataset.sure; load(); });
        return;
      }
      if ($(`plus-ai-${pack}`).dataset.state === 'downloading') notch.plus.cancelAi(pack);
      else void notch.plus.downloadAi(pack).then(load).catch(load);
    });
  }
  notch.plus.onAi(render);
  $('setting-localAiGpu')?.addEventListener('change', () => setTimeout(load, 400)); // la versión rápida no se ofrece con «solo el procesador»
  for (const mode of ['subtitles', 'meeting']) {
    $(`btn-plus-listen-${mode}`).addEventListener('click', () => { void notch.plus.toggleListen(mode).then(load).catch(load); });
  }
  notch.plus.onListen?.(renderListen);
  initTanda4();
  initTanda5();
  initTandaA();
  initTandaB();
  initTandaE();
  initTandaF();
  initTandaH();
  initTandaI();
  initTandaJ();
  notch.plus.onStreak?.(renderStreak);
  notch.onSettingsChange?.(() => loadStreak());
  setInterval(() => { if (listenStatus?.mode === 'meeting' && listenStatus.phase === 'listening') renderListen(); }, 30_000);
  notch.onEditionChange?.(load);
  document.querySelector('[data-section="sec-plus"]')?.addEventListener('click', load);
  load();
}

init();
