import { animate, cssEasing, getMotionScale } from './utils.js';

const settle = { translate: '0 0', scale: '1 1', opacity: 1 };
const gestures = {
  copy: [{ translate: '-4px 1px', scale: '.86 .9', opacity: .66 }, { translate: '1px -1px', scale: '1.07 1.07', offset: .56 }],
  cut: [{ scale: '1.12 .82', opacity: .75 }, { scale: '.9 1.08', offset: .54 }],
  paste: [{ translate: '0 -6px', scale: '.88 .97', opacity: .6 }, { translate: '0 1px', scale: '1.11 .89', offset: .62 }],
  'select-all': [{ scale: '.84 .84', opacity: .75 }, { scale: '1.08 1.08', offset: .6 }],
  label: [{ translate: '0 3px', opacity: .58 }],
};
const animations = new WeakMap();

export function playClipboardMotion(element, action = 'copy') {
  if (!element?.animate) return;
  stopClipboardMotion(element);
  if (element.closest?.('[data-light-suspended="true"]')) return;
  const scale = getMotionScale();
  if (!scale) return;
  const isLabel = action === 'label';
  const effect = animate(element, [...(gestures[action] || gestures.copy), settle], {
    duration: Math.round((isLabel ? 190 : 280) * scale),
    easing: cssEasing(isLabel ? '--spring-view' : '--spring-snappy'),
  });
  if (!effect) return;
  animations.set(element, effect);
  const clear = () => {
    if (animations.get(element) === effect) animations.delete(element);
  };
  effect.onfinish = effect.oncancel = clear;
}

export function stopClipboardMotion(element) {
  animations.get(element)?.cancel();
}
