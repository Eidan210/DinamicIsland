import { settledSpring } from './spring.js';

const CORNERS = ['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomRightRadius', 'borderBottomLeftRadius'];
const ISLAND_GEOMETRY = [
  'data-shape', 'data-activity', 'data-view-tab', 'data-tall', 'data-panel-mascot', 'data-greeting',
  'data-alert-variant', 'data-closing-variant', 'data-voice-state', 'data-ai-expanded', 'data-ai-mode',
  'data-calc-active', 'data-quick-phase', 'data-michi-canvas', 'style',
];
const ROOT_GEOMETRY = [
  'data-island-style', 'data-dock-idle', 'data-island-clock', 'data-closed-content', 'data-face',
  'data-reduce-motion', 'data-animation-suspended', 'data-animations', 'style',
];

const channel = (response, damping, delay = 0) => ({ response, damping, delay });
const PROFILES = {
  opening: { duration: 565, width: channel(.5, .72), height: channel(.52, .77, 32), radius: channel(.39, .79, 19) },
  closing: { duration: 350, width: channel(.30, .98, 22), height: channel(.27, 1), radius: channel(.26, 1.03) },
  expanding: { duration: 440, width: channel(.36, .75), height: channel(.39, .78, 20), radius: channel(.30, .82, 9) },
  contracting: { duration: 325, width: channel(.27, .93, 12), height: channel(.25, .95), radius: channel(.25, .93) },
  resize: { duration: 410, width: channel(.36, .80), height: channel(.38, .81), radius: channel(.29, .86) },
};

function limitCorners(width, height, corners) {
  const [a, b, c, d, e, f, g, h] = corners;
  const factor = Math.min(1, width / (a + c), width / (e + g), height / (b + h), height / (d + f));
  return factor < 1 ? corners.map(radius => radius * factor) : corners;
}

function readGeometry(element) {
  const style = getComputedStyle(element);
  const width = parseFloat(style.width);
  const height = parseFloat(style.height);
  if (!Number.isFinite(width + height) || width <= 0 || height <= 0) return null;
  const px = (value, axis) => (parseFloat(value) || 0) * (value.endsWith('%') ? axis / 100 : 1);
  const corners = CORNERS.flatMap(corner => {
    const [x, y = x] = style[corner].split(' ');
    return [px(x, width), px(y, height)];
  });
  return [width, height, ...limitCorners(width, height, corners)];
}

const matching = (before, after) => before && after && before.every((value, index) => Math.abs(value - after[index]) < .05);

function frameFor(values) {
  const [width, height, ...corners] = values;
  const [a, b, c, d, e, f, g, h] = corners.map(radius => `${radius.toFixed(3)}px`);
  return { width: `${width.toFixed(3)}px`, height: `${height.toFixed(3)}px`, borderRadius: `${a} ${c} ${e} ${g} / ${b} ${d} ${f} ${h}` };
}

export function createMorphTrack(from, to, speeds, type, scale = 1) {
  const profile = PROFILES[type] || PROFILES.resize;
  const duration = profile.duration * scale;
  const samples = Math.ceil(profile.duration / 12);
  const times = [...new Set([
    ...Array.from({ length: samples + 1 }, (_, step) => profile.duration * step / samples),
    profile.width.delay, profile.height.delay, profile.radius.delay,
  ])].sort((a, b) => a - b);
  const values = times.map(time => {
    if (time === 0) return from.slice();
    if (time === profile.duration) return to.slice();
    const [width, height, ...corners] = to.map((target, index) => {
      const config = index === 0 ? profile.width : index === 1 ? profile.height : profile.radius;
      const velocity = speeds[index] * scale;
      const delay = Math.abs(velocity) > .5 ? 0 : config.delay;
      return settledSpring((time - delay) / 1000, (profile.duration - delay) / 1000, {
        response: config.response, damping: config.damping, position: from[index], target, velocity,
      }).position;
    });
    return [Math.max(1, width), Math.max(1, height), ...corners.map(radius => Math.max(0, radius))];
  });

  return {
    duration,
    keyframes: values.map((value, index) => ({ ...frameFor(value), offset: times[index] / profile.duration })),
    at(time) {
      if (time >= duration) return { values: values.at(-1), speeds: to.map(() => 0) };
      const logicalTime = Math.max(0, time / scale);
      const left = Math.min(times.length - 2, times.findLastIndex(t => t <= logicalTime));
      const from = values[left];
      const next = values[left + 1];
      const step = times[left + 1] - times[left];
      const fraction = (logicalTime - times[left]) / step;
      return {
        values: from.map((value, index) => value + (next[index] - value) * fraction),
        speeds: from.map((value, index) => (next[index] - value) * 1000 / (step * scale)),
      };
    },
  };
}

function selectProfile(from, to, prior, next) {
  if (prior !== next) {
    if (next === 'expanded') return 'opening';
    if (prior === 'expanded') return 'closing';
    return to[0] * to[1] > from[0] * from[1] ? 'expanding' : 'contracting';
  }
  if (next === 'pill' && Math.abs(to[1] - from[1]) > 70) return to[1] > from[1] ? 'opening' : 'closing';
  return 'resize';
}

let handoffFrom = null;
function takeHandoff() {
  const h = handoffFrom;
  handoffFrom = null;
  return h && performance.now() < h.until ? h.values : null;
}

/** CSS sigue siendo la fuente de dimensiones. Cada objetivo nuevo se mide una vez, antes de pintar. */
export function initIslandMorph(element, { getMotionScale, onSettled }) {
  if (!element?.animate || typeof MutationObserver !== 'function') return;
  element.dataset.geometryMotion = 'waapi';
  let target = readGeometry(element);
  if (!target) {
    delete element.dataset.geometryMotion;
    return;
  }
  let shape = element.dataset.shape;
  let animation = null;
  let track = null;
  const readSizing = () => [
    element.style.getPropertyValue('--ai-quick-h'),
    element.style.getPropertyValue('--voice-card-h'),
    element.style.getPropertyValue('--music-banner-width'),
    document.documentElement.style.getPropertyValue('--motion-scale'),
  ].join('/');
  let sizing = readSizing();
  // Con la isla dibujada, sus medidas las pone el dibujo (setDomSize, !important) y esto solo lleva el tiempo:
  // la animación no toca el elemento. Si lo tocaba, a veces Chrome se quedaba con el ancho viejo (el del saludo)
  // y los clics en el panel recién abierto caían «fuera» y lo cerraban.
  const host = () => (element.dataset.michiCanvas === 'on' ? null : element);

  function settle() {
    animation?.cancel();
    animation = track = null;
    onSettled();
  }

  function sync() {
    const scale = getMotionScale();
    const running = animation;
    const effect = running?.effect;
    const elapsed = Number(running?.currentTime) || 0;
    // Desvincular vuelve a exponer el valor CSS final, sin forzar un fotograma entre ambos estados.
    if (effect) effect.target = null;
    const next = readGeometry(element);
    const nextShape = element.dataset.shape;
    if (!next || !scale) {
      const changed = running || !matching(target, next) || shape !== nextShape;
      target = next || target;
      shape = nextShape;
      if (changed) settle();
      return;
    }
    if (matching(target, next)) {
      shape = nextShape;
      if (effect) effect.target = host();
      return;
    }

    const current = running && track.at(elapsed);
    // «Copiar texto»: la isla sale de la píldora del escaneo (misma medida y sitio), no de su forma de reposo
    const handoff = takeHandoff();
    const from = handoff || current?.values || target;
    const type = selectProfile(target, next, shape, nextShape);
    target = next;
    shape = nextShape;
    running?.cancel();
    track = createMorphTrack(from, next, current?.speeds || from.map(() => 0), type, scale);
    animation = new Animation(new KeyframeEffect(host(), track.keyframes, { duration: track.duration, fill: 'both' }), document.timeline);
    animation.play();
    animation.id = 'island-morph';
    const active = animation;
    active.addEventListener('finish', () => {
      if (animation === active) settle();
    }, { once: true });
  }

  const observer = new MutationObserver(records => {
    const nextSizing = readSizing();
    if (sizing === nextSizing && records.every(record => record.attributeName === 'style')) return;
    sizing = nextSizing;
    sync();
  });
  observer.observe(element, { attributes: true, attributeFilter: ISLAND_GEOMETRY });
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ROOT_GEOMETRY });
  const voice = element.querySelector('.voice-banner');
  if (voice) observer.observe(voice, { attributes: true, attributeFilter: ['data-state'] });
  const battery = element.querySelector('.status-battery');
  if (battery) observer.observe(battery, { attributes: true, attributeFilter: ['class'] });
  const stage = element.parentElement;
  if (stage) observer.observe(stage, { attributes: true, attributeFilter: ['data-bubble-anchor'] });
  window.notch?.ocr?.onResult?.((payload) => {
    const f = payload?.from;
    if (f && f.w > 0 && f.h > 0) handoffFrom = { values: [f.w, f.h, ...Array(8).fill(f.r || f.h / 2)], until: performance.now() + 1500 };
  });
  document.addEventListener('visibilitychange', sync);
  window.addEventListener('resize', sync);
  return () => animation !== null;
}
