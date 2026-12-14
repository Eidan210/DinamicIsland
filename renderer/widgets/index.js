// =============================================================================
//  renderer/widgets/index.js — El catálogo de widgets de Home
// -----------------------------------------------------------------------------
//  Cada widget vive en su archivo de esta carpeta y exporta su "ficha":
//    type          su nombre interno (el que se guarda en home.json)
//    name          el nombre que ves en el catálogo
//    description   una frase para el catálogo
//    icon          su icono (un <symbol> de index.html)
//    accent        su color (el halo, el brillo de novedades, el catálogo)
//    sizes         los tamaños que admite: '1x1' (1 celda) y/o '2x1' (2 celdas);
//                  el primero es el que se usa al añadirlo
//    goto          la página que abre al tocarlo (null = ninguna)
//    tap()         (opcional) qué hace al tocarlo, en lugar de abrir la página
//    init(context) se llama una vez al arrancar; context.isVisible() dice si
//                  el widget se ve ahora (panel abierto en Home y colocado)
//    render()      lo dibuja (al ver Home y cuando cambian sus datos)
//    news()        sus novedades ahora mismo, como una lista de "motivos"
//                  (textos). Si hay alguno que aún no viste, el widget brilla.
//
//  ⚠️ Los tipos y tamaños, iguales que en main/home.js.
// =============================================================================

import { clockWidget } from './clock.js';
import { musicWidget } from './music.js';
import { focusWidget } from './focus.js';
import { aiWidget } from './ai.js';
import { linksWidget } from './links.js';
import { batteryWidget } from './battery.js';
import { noteWidget } from './note.js';
import { clipboardWidget } from './clipboard.js';
import { weekWidget } from './week.js';
import { nextEventWidget } from './next-event.js';
import { focusTodayWidget } from './focus-today.js';
import { waterWidget } from './water.js';
import { tasksWidget } from './tasks.js';
import { worldClockWidget } from './world-clock.js';
import { countdownWidget } from './countdown.js';
import { weatherWidget } from './weather.js';
import { shortcutsWidget } from './shortcuts.js';
import { monthWidget } from './month.js';
import { weatherHoursWidget } from './weather-hours.js';

/** Todos los widgets, en el orden del catálogo. */
export const WIDGETS = [
  clockWidget,
  musicWidget,
  focusWidget,
  aiWidget,
  linksWidget,
  batteryWidget,
  noteWidget,
  clipboardWidget,
  weekWidget,
  nextEventWidget,
  focusTodayWidget,
  waterWidget,
  tasksWidget,
  worldClockWidget,
  countdownWidget,
  weatherWidget,
  shortcutsWidget,
  monthWidget,
  weatherHoursWidget,
];

export const WIDGET_BY_TYPE = new Map(WIDGETS.map((widget) => [widget.type, widget]));

/** Diseños completos que se pueden explorar antes de aplicarlos. */
export const LAYOUT_PRESETS = [
  {
    name: 'Clásico',
    description: 'Música, foco e ideas a mano',
    widgets: [
      { type: 'music', size: '2x1' },
      { type: 'focus', size: '1x1' },
      { type: 'ai', size: '1x1' },
      { type: 'links', size: '2x1' },
      { type: 'note', size: '2x1' },
    ],
  },
  {
    name: 'Trabajo',
    description: 'Más espacio para IA y notas',
    widgets: [
      { type: 'ai', size: '2x1' },
      { type: 'focus', size: '2x1' },
      { type: 'note', size: '2x1' },
      { type: 'clock', size: '1x1' },
      { type: 'links', size: '1x1' },
    ],
  },
  {
    name: 'Todo a la vista',
    description: 'Lo esencial en un solo vistazo',
    widgets: [
      { type: 'clock', size: '1x1' },
      { type: 'music', size: '2x1' },
      { type: 'battery', size: '1x1' },
      { type: 'focus', size: '1x1' },
      { type: 'ai', size: '1x1' },
      { type: 'links', size: '1x1' },
      { type: 'note', size: '1x1' },
    ],
  },
  {
    name: 'Concentración',
    description: 'Tu sesión, tareas y progreso',
    widgets: [
      { type: 'focus', size: '2x1' },
      { type: 'tasks', size: '2x1' },
      { type: 'focus-today', size: '1x1' },
      { type: 'water', size: '1x1' },
      { type: 'note', size: '2x1' },
    ],
  },
  {
    name: 'Mi día',
    description: 'Tu agenda y lo que viene',
    widgets: [
      { type: 'clock', size: '1x1' },
      { type: 'weather', size: '1x1' },
      { type: 'next-event', size: '2x1' },
      { type: 'week', size: '2x1' },
      { type: 'tasks', size: '2x1' },
    ],
  },
  {
    name: 'En calma',
    description: 'Tiempo, música y una idea',
    widgets: [
      { type: 'clock', size: '1x1' },
      { type: 'music', size: '2x1' },
      { type: 'battery', size: '1x1' },
      { type: 'note', size: '2x1' },
      { type: 'water', size: '1x1' },
    ],
  },
];

/** Home la primera vez (el mismo que main/home.js). */
export const DEFAULT_LAYOUT = LAYOUT_PRESETS[0].widgets;
