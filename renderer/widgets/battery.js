// =============================================================================
//  renderer/widgets/battery.js — Widget Batería
// -----------------------------------------------------------------------------
//  Una batería, el porcentaje y un estado claro. El tamaño grande separa
//  el tiempo estimado; los datos ausentes conservan su estado desconocido.
//  Lo sabe battery.js (por eventos de Windows, sin preguntar cada X segundos).
// =============================================================================

import { $, setText } from '../modules/utils.js';
import { state } from '../modules/state.js';
import { CRITICAL_LEVEL, LOW_LEVEL, onBatteryUpdate } from '../modules/battery.js';
import { batteryPresentation } from '../modules/battery-model.js';

const widget = $('home-battery');
const levelEl = $('home-battery-level');
const noteEl = $('home-battery-note');

function render() {
  const view = batteryPresentation(state.battery);
  widget.dataset.state = view.kind;
  widget.dataset.charging = String(view.charging);
  widget.dataset.available = String(view.available);
  widget.style.setProperty('--battery-level', String(view.fraction));
  setText(levelEl, view.available ? String(view.percent) : '—');
  setText($('home-battery-caption'), view.kind === 'full' ? 'Conectado' : view.caption);
  const hasEstimate = view.available && view.estimate !== '—' && view.kind !== 'full';
  const compactNote = !view.available ? 'Sin datos' : view.kind === 'full' ? 'Carga completa'
    : hasEstimate ? `${view.estimate} restantes` : view.charging ? 'A la corriente' : 'Con batería';
  setText(noteEl, compactNote);
  noteEl.title = view.note;
  const detailPrimary = view.kind === 'full' ? 'Carga completa' : hasEstimate ? view.estimate : '—';
  const detailHint = view.kind === 'full' ? 'Conectado a la red eléctrica' : hasEstimate ? 'Estimado por Windows' : view.available ? 'Sin estimación' : 'Sin datos de Windows';
  setText($('home-battery-estimate'), detailPrimary);
  setText($('home-battery-estimate-label'), view.kind === 'full' ? 'ALIMENTACIÓN' : view.charging ? 'CARGA COMPLETA EN' : 'AUTONOMÍA ESTIMADA');
  setText($('home-battery-detail-note'), detailHint);
  widget.title = view.accessible;
  widget.setAttribute('aria-label', view.accessible);
  const gauge = $('home-battery-gauge');
  gauge.setAttribute('aria-valuetext', view.available ? `${view.percent} % · ${view.caption}` : 'Sin datos de Windows');
  if (view.available) gauge.setAttribute('aria-valuenow', String(view.percent));
  else gauge.removeAttribute('aria-valuenow');
}

export const batteryWidget = {
  type: 'battery',
  name: 'Batería',
  description: 'Carga, autonomía y conexión a la corriente',
  icon: 'i-battery',
  accent: 'var(--accent)',
  sizes: ['1x1', '2x1'],
  goto: null,
  init() {
    onBatteryUpdate(render);
  },
  render,
  // Novedad: queda poca (sin el cargador). Al 10 % vuelve a avisar.
  news() {
    const { level, charging } = state.battery;
    if (state.battery.available === false) return [];
    if (charging) return [];
    if (level <= CRITICAL_LEVEL) return ['critical'];
    if (level <= LOW_LEVEL) return ['low'];
    return [];
  },
};
