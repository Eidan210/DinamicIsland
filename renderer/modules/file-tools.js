import { $, plural, setText } from './utils.js';
import { playClipboardMotion } from './clipboard-motion.js';
import { compressionOptions, LOSSY } from './compression-options.js';
import { attachChoicePills } from './choice-pills.js';
import { askRepaint } from './michi-fotos.js';

const LABELS = { png: 'PNG', jpg: 'JPG', webp: 'WebP', pdf: 'PDF' };
const ERROR_TEXT = {
  missing: 'El archivo ya no está disponible.',
  changed: 'El archivo cambió. Vuelve a seleccionarlo e inténtalo de nuevo.',
  format: 'Este formato no se puede convertir.',
  size: 'La imagen supera los 32 MB.',
  pixels: 'La imagen supera el tamaño máximo admitido de 32 megapíxeles o 16 384 px por lado.',
  read: 'No se pudo leer el archivo.',
  decode: 'No se pudo abrir la imagen. Comprueba que el archivo se pueda ver.',
  worker: 'No se pudo iniciar el conversor.',
  output: 'No se pudo generar la copia en ese formato.',
  busy: 'Espera a que termine la operación anterior.',
  original: 'Elige otro nombre para conservar el original.',
  extension: 'Elige la extensión del formato seleccionado.',
  write: 'No se pudo guardar la copia en esa ubicación.',
  'zip-size': 'Los archivos superan los 200 MB que admite un ZIP desde la bandeja.',
  network: 'No se pudo abrir el envío local. Comprueba la conexión a la red y el permiso de Michi en el firewall de Windows.',
};

const panel = $('file-tools');
const title = $('file-tools-name');
const meta = $('file-tools-meta');
const convert = $('file-tools-convert');
const send = $('file-tools-send');
const zip = $('file-tools-zip');
const qualityField = $('file-tools-quality');
const sizeField = $('file-tools-size');
const conversionRow = $('file-tools-conversion');
const shareRow = $('file-tools-share');
const formatField = $('file-tools-format');
const networkField = $('file-tools-network');
const save = $('file-tools-save');
const stop = $('file-tools-stop');
const status = $('file-tools-status');
// Pocas opciones: mejor una fila de píldoras que un desplegable.
attachChoicePills(formatField, { label: 'Formato' });
attachChoicePills(qualityField, { label: 'Calidad' });
attachChoicePills(sizeField, { label: 'Tamaño' });
let selection = [];
let selectionKey = '';
let targets = [];
let mode = '';
let busy = false;
let share = null;
let expiryTimer;
let statusAt = 0; // cuándo salió el último aviso (la isla dibujada lo quita al rato)

function feedback(message = '', error = false) {
  setText(status, message);
  status.dataset.error = String(error);
  status.hidden = !message;
  statusAt = performance.now();
  askRepaint();
}

function report(result) {
  feedback(result?.canceled ? '' : ERROR_TEXT[result?.error] || 'No se pudo completar la operación.', !result?.canceled);
}

function shareable(files) {
  return files.filter((file) => !file.isDir && !file.missing);
}

function sameShare() {
  return share?.key === shareable(selection).map(({ id }) => id).join(',');
}

function render() {
  askRepaint();
  panel.hidden = !selection.length && !share && !busy;
  if (panel.hidden) return;
  const canSend = shareable(selection).length > 0;
  convert.disabled = !targets.length || busy;
  send.disabled = (!canSend && !share) || busy;
  zip.disabled = !canSend || busy;
  zip.title = canSend ? 'Comprimir en un archivo ZIP' : 'Selecciona archivos para comprimirlos';
  $('file-tools-quality-label').hidden = !LOSSY.has(formatField.value);
  save.disabled = busy;
  stop.disabled = busy;
  conversionRow.hidden = mode !== 'convert' || !targets.length;
  shareRow.hidden = mode !== 'share' || !share;
  const selectedShare = share && (sameShare() || !canSend);
  panel.dataset.showQr = String(Boolean(selectedShare && !shareRow.hidden));
  convert.setAttribute('aria-expanded', String(!conversionRow.hidden));
  send.setAttribute('aria-expanded', String(!shareRow.hidden));
  setText($('file-tools-send-label'), selectedShare ? (shareRow.hidden ? 'Ver envío' : 'Ver archivos') : 'Enviar al celular');
  if (share) setText($('file-tools-transfer-name'), selectedShare ? 'Descarga por QR' : share.label);
}

export function setFileToolsSelection(files) {
  const key = JSON.stringify(files.map(({ id, name, formats, isDir, missing }) => [id, name, formats, isDir, missing]));
  if (selectionKey === key) return;
  selectionKey = key;
  selection = files;
  const [first] = files;
  targets = files.length === 1 ? (first.formats || []).filter((format) => Object.hasOwn(LABELS, format)) : [];
  formatField.replaceChildren(...targets.map((format) => new Option(LABELS[format], format)));
  title.title = files.map(({ name }) => name).join('\n');
  setText(title, files.length > 1 ? plural(files.length, 'archivo', 'archivos') : first?.name || 'Bandeja de archivos');
  let description = 'Selecciona un archivo';
  if (files.length > 1) description = 'Envíalos o comprímelos en un ZIP';
  else if (first?.missing) description = 'Archivo no disponible';
  else if (first?.isDir) description = 'Carpeta';
  else if (targets.length) description = `Imagen · ${first.ext.toUpperCase()}`;
  else if (first) description = 'Disponible para enviar o comprimir';
  setText(meta, description);
  if (!busy) {
    mode = share ? 'share' : '';
    feedback();
  }
  render();
}

function runConversion(source, format) {
  return new Promise((resolve) => {
    let worker;
    let timeout;
    function done(result) {
      clearTimeout(timeout);
      worker?.terminate();
      resolve(result);
    }
    try {
      worker = new Worker(new URL('./file-conversion-worker.js', import.meta.url));
      worker.onmessage = (event) => done(event.data);
      worker.onerror = () => done({ ok: false, error: 'worker' });
      timeout = setTimeout(() => done({ ok: false, error: 'worker' }), 45000);
      const bytes = source.bytes.slice().buffer;
      const { quality, maxSide } = compressionOptions(qualityField.value, sizeField.value);
      worker.postMessage({ bytes, mime: source.mime, format, quality, maxSide }, [bytes]);
    } catch {
      done({ ok: false, error: 'worker' });
    }
  });
}

async function convertFile() {
  if (busy || !targets.length) return;
  const [{ id, ext }] = selection;
  const format = formatField.value;
  busy = true;
  feedback(ext === 'gif' ? 'Convirtiendo el primer fotograma…' : 'Convirtiendo imagen…');
  render();
  try {
    const source = await window.notch.tray.readConversion(id, format);
    const result = source?.ok ? await runConversion(source, format) : source;
    if (!result?.ok) return report(result);
    const saved = await window.notch.tray.saveConversion(id, format, new Uint8Array(result.bytes));
    if (!saved?.ok) return report(saved);
    feedback(`Guardado · ${saved.name}`);
  } catch {
    report();
  } finally {
    busy = false;
    render();
  }
}

async function zipFiles() {
  if (busy) return;
  const files = shareable(selection);
  if (!files.length) return;
  busy = true;
  feedback(files.length > 1 ? `Comprimiendo ${plural(files.length, 'archivo', 'archivos')}…` : 'Comprimiendo archivo…');
  render();
  try {
    const result = await window.notch.tray.zip(files.map(({ id }) => id));
    if (!result?.ok) return report(result);
    feedback(`Guardado · ${result.name}`);
  } catch {
    report();
  } finally {
    busy = false;
    render();
  }
}

function networkLink() {
  return share?.links[Number(networkField.value)] || share?.links[0];
}

function showQr() {
  const link = networkLink();
  if (link) $('file-tools-qr').src = link.qr;
}

function closeShare(message) {
  clearTimeout(expiryTimer);
  share = null;
  if (mode === 'share') mode = '';
  $('file-tools-qr').removeAttribute('src');
  networkField.replaceChildren();
  feedback(message);
  render();
}

async function sendFiles() {
  if (busy) return;
  const files = shareable(selection);
  if (share && (sameShare() || !files.length)) {
    mode = mode === 'share' ? '' : 'share';
    render();
    return;
  }
  if (!files.length) return;
  busy = true;
  render();
  feedback('Creando enlace local…');
  const ids = files.map(({ id }) => id);
  try {
    const result = await window.notch.tray.startShare(ids);
    if (!result?.ok) return report(result);
    share = { ...result, key: ids.join(','), label: files.length === 1 ? files[0].name : plural(files.length, 'archivo', 'archivos') };
    mode = 'share';
    networkField.replaceChildren(...share.links.map((link, index) => new Option(link.name, String(index))));
    $('file-tools-network-label').hidden = share.links.length < 2;
    showQr();
    clearTimeout(expiryTimer);
    expiryTimer = setTimeout(() => closeShare('El enlace venció. Puedes generar otro.'), Math.max(0, share.expiresAt - Date.now()));
    feedback();
  } catch {
    report();
  } finally {
    busy = false;
    render();
  }
}

// -----------------------------------------------------------------------------
//  Para la bandeja dibujada en la isla (michi-bandeja.js)
// -----------------------------------------------------------------------------

const optionsOf = (select) => Array.from(select.options, (option) => ({ value: option.value, label: option.textContent.trim(), on: option.value === select.value }));

/** Lo que se ve ahora: qué se puede hacer con lo elegido y por dónde va. */
export function getFileToolsView() {
  const mine = Boolean(share) && sameShare();
  const convertible = targets.length > 0;
  return {
    mode: mode === 'convert' && convertible ? 'convert' : mode === 'share' && mine ? 'share' : '',
    busy,
    status: status.hidden ? '' : status.textContent,
    error: status.dataset.error === 'true',
    statusAt,
    canSend: shareable(selection).length > 0,
    canConvert: convertible,
    sharing: mine,
    link: mine ? networkLink() : null,
    networks: mine ? share.links.length : 0,
    formats: convertible ? optionsOf(formatField) : [],
    qualities: optionsOf(qualityField),
    sizes: optionsOf(sizeField),
    lossy: LOSSY.has(formatField.value),
  };
}

/** Elige formato, calidad o tamaño de la copia, como en su control de siempre. */
export function setFileOption(name, value) {
  const field = { format: formatField, quality: qualityField, size: sizeField }[name];
  if (!field || field.value === value) return;
  field.value = value;
  field.dispatchEvent(new Event('change', { bubbles: true }));
}

/** El PC está en varias redes: el QR pasa a la siguiente. */
export function nextNetwork() {
  if (!share || share.links.length < 2) return;
  networkField.value = String((Number(networkField.value) + 1) % share.links.length);
  networkField.dispatchEvent(new Event('change', { bubbles: true }));
}

export function initFileTools() {
  convert.addEventListener('click', () => {
    mode = mode === 'convert' ? (share ? 'share' : '') : 'convert';
    feedback();
    render();
    if (mode === 'convert') formatField.focus({ preventScroll: true });
  });
  save.addEventListener('click', convertFile);
  zip.addEventListener('click', zipFiles);
  formatField.addEventListener('change', render);
  send.addEventListener('click', sendFiles);
  networkField.addEventListener('change', () => { showQr(); askRepaint(); });
  $('file-tools-copy').addEventListener('click', async (event) => {
    const button = event.currentTarget;
    const link = networkLink();
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link.url);
      if (share) {
        feedback('Enlace copiado.');
        playClipboardMotion(button);
      }
    } catch {
      feedback('No se pudo copiar el enlace.', true);
    }
  });
  stop.addEventListener('click', async () => {
    try {
      if (!(await window.notch.tray.stopShare())?.ok) return report();
      closeShare('Envío detenido.');
      if (!send.disabled) send.focus({ preventScroll: true });
    } catch {
      report();
    }
  });
}
