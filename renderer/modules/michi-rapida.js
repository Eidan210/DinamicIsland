// =============================================================================
//  modules/michi-rapida.js — IA rápida crece sin cambiar de aspecto
//
//  La tarjeta dibujada (fichas, campo, ideas y Michi) se queda siempre igual y en su sitio.
//  Lo que llega después (la captura, un cálculo, un aviso o la respuesta) baja en una hoja
//  debajo: es el HTML de siempre, que se puede seleccionar, copiar y desplazar.
// =============================================================================

const $ = (id) => document.getElementById(id);
const shown = (el) => Boolean(el && !el.hidden);
export const QUICK_BASE = 150; // el alto de la tarjeta sola
export const QUICK_MAX = 440;
const SHEET_TOP = 130, PAD_BOTTOM = 18, GAP = 10;

// «IA rápida» › el nombre que se ve: el que elegiste, y no cambia al responder (quién respondió lo dice la respuesta)
export const QUICK_NAMES = { auto: 'Automático', gemini: 'Gemini', claude: 'Claude', chatgpt: 'ChatGPT', local: 'Local', both: 'Ambos' };
const GENERIC = /^(Eligiendo modelo|Conectando con|Preparando la respuesta)/;
let picking = false;
const slide = { x: 0, to: 0, max: 0 };

/** Los pedazos de la hoja que toca enseñar ahora. Mientras responde, el avance va en el campo. */
function pieces() {
  const busy = ['working', 'writing'].includes($('island')?.dataset.quickPhase);
  return [$('ai-screen-preview-wrap'), $('ai-calc-card'), busy ? null : $('ai-input-status'), $('ai-input-response-wrap')].filter(shown);
}

function natural(el) {
  const style = getComputedStyle(el), margins = parseFloat(style.marginTop) + parseFloat(style.marginBottom);
  if (el.id !== 'ai-input-response-wrap') return el.offsetHeight + margins;
  // la respuesta mide lo que mide su texto, no lo que ahora le cabe
  const body = $('ai-input-response');
  let h = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom) + margins;
  for (const part of el.children) {
    if (part.hidden || getComputedStyle(part).display === 'none') continue;
    const s = getComputedStyle(part);
    h += (part === body ? body.scrollHeight : part.offsetHeight) + (parseFloat(s.marginTop) || 0) + (parseFloat(s.marginBottom) || 0);
  }
  return h;
}

/** Una vez por cuadro: cuánto debe medir la tarjeta entera. `now` es lo que mide en este cuadro. */
export function quickSheet(now) {
  const view = $('ai-input-view');
  const list = view ? pieces() : [];
  if (!list.length) { hideSheet(); return QUICK_BASE; }
  if (!view.dataset.michiHoja) {
    view.dataset.michiHoja = 'on';
    // el lienzo tapa toda la isla: la hoja va en la capa de arriba del navegador, como el buscador
    view.popover = 'manual';
    if (view.isConnected && !view.matches(':popover-open')) view.showPopover?.();
  }
  const box = $('island').getBoundingClientRect();
  view.style.setProperty('--hoja-x', `${box.left + 18}px`);
  view.style.setProperty('--hoja-y', `${box.top + SHEET_TOP}px`);
  view.style.setProperty('--hoja-w', `${box.width - 36}px`);
  const wanted = 6 + list.reduce((sum, el) => sum + natural(el), 0) + GAP * (list.length - 1);
  const target = Math.round(Math.min(QUICK_MAX, SHEET_TOP + wanted + PAD_BOTTOM));
  // la hoja se recorta con el dibujo mientras crece: nada se asoma por fuera
  view.style.setProperty('--hoja-h', `${Math.max(0, Math.min(now, target) - SHEET_TOP - PAD_BOTTOM + 6).toFixed(1)}px`);
  view.style.setProperty('--hoja-k', String(Math.max(0, Math.min(1, (now - QUICK_BASE + 6) / Math.max(24, Math.min(90, target - QUICK_BASE))))));
  return target;
}

export function hideSheet() {
  const view = $('ai-input-view');
  if (!view?.dataset.michiHoja) return;
  delete view.dataset.michiHoja;
  if (view.matches(':popover-open')) view.hidePopover();
  view.popover = null;
}

/** Lo que cambia de la tarjeta: el nombre, la fila de abajo (ideas o IAs) y lo que va diciendo mientras piensa. */
export function quickRow(ideas, rowMax = 0) {
  slide.max = rowMax;
  const select = $('ai-quick-provider'), value = select?.value || 'auto';
  const options = select ? [...select.options].filter((o) => !o.disabled && !o.hidden) : [];
  if (picking && !options.length) picking = false;
  const row = picking ? options.map((o) => ({ key: `ia:${o.value}`, label: QUICK_NAMES[o.value] || o.textContent, on: o.value === value })) : [];
  if (!picking) {
    const app = $('ai-input-app-chip');
    if (shown(app)) row.push({ key: 'app', label: ($('ai-chip-label')?.textContent || 'App').trim(), x: true, on: true });
    if (shown($('quick-explain'))) row.push({ key: 'explica', label: '¿Qué es esto?' });
    for (const label of ideas) row.push({ key: `idea:${label}`, label });
  }
  const step = ($('ai-status-text')?.textContent || '').trim();
  slide.to = Math.min(slide.to, slide.max);
  slide.x += (slide.to - slide.x) * 0.24;
  return { rowX: slide.x, model: QUICK_NAMES[value] || 'Automático', row, note: step && !GENERIC.test(step) ? step : 'Michi está pensando…' };
}

/** Los clics propios de esa fila y del nombre de la IA. Devuelve si el clic era suyo. */
export function quickRowHit(key) {
  if (key === 'modelo') { picking = !picking; slide.x = slide.to = 0; return true; }
  if (key.startsWith('ia:')) {
    picking = false;
    const select = $('ai-quick-provider');
    if (select && select.value !== key.slice(3)) { select.value = key.slice(3); select.dispatchEvent(new Event('change', { bubbles: true })); }
    $('ai-quick-input')?.focus({ preventScroll: true });
    return true;
  }
  if (key === 'app') { $('ai-chip-remove')?.click(); return true; }
  if (key === 'explica') { $('quick-explain')?.click(); return true; }
  return false;
}

/** La rueda sobre la fila de ideas, cuando no caben todas. */
export function quickRowWheel(event, top) {
  if (slide.max <= 0 || event.clientY < top + 92 || event.clientY > top + 132) return false;
  slide.to = Math.max(0, Math.min(slide.max, slide.to + (event.deltaY || event.deltaX)));
  return true;
}

export function closeQuickRow() { picking = false; slide.x = slide.to = 0; }
