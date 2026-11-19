// Studio progress: one HTML compositor animation instead of rebuilding an SVG
// wave at 24 Hz. No frame callbacks, geometry reads or resize observers.
import { createGlide } from './glide.js';
import { isMotionReduced } from './utils.js';

export function createWave(bar, { getProgress, getMedia, isPlaying, isVisible, getNow }) {
  const played = bar.querySelector('.bar-progress-fill');
  const glide = createGlide(played);
  let reduced = isMotionReduced();
  function refresh() {
    if (!isVisible()) { glide.cancel(); return; }
    if (reduced !== isMotionReduced()) { glide.cancel(); reduced = isMotionReduced(); }
    const now = getNow ? getNow() : Date.now();
    const media = getMedia?.();
    if (media) glide.sync(media, { playing: isPlaying(), now });
    else {
      glide.cancel();
      const value = getProgress();
      const fraction = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
      played.style.translate = `${(fraction - 1) * 100}% 0`;
    }
  }
  function init() {
    new MutationObserver(refresh).observe(document.documentElement, {
      attributes: true, attributeFilter: ['data-reduce-motion'],
    });
    document.addEventListener('visibilitychange', refresh);
    refresh();
  }
  return { init, refresh, cancel: () => glide.cancel() };
}
