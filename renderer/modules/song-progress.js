import { createGlide } from './glide.js';
import { formatTime, isMotionReduced } from './utils.js';

/** Barra de reproducción independiente de los efectos luminosos. */
export function createSongProgress(element) {
  const fill = element?.querySelector('.song-progress-fill');
  const glide = createGlide(fill);
  let reduced = isMotionReduced();
  function sync(media, { visible = false, suspended = false } = {}) {
    if (!element) return;
    const available = media.duration > 0 && Boolean(media.title);
    const shown = visible && available && !suspended;
    element.dataset.visible = String(shown);
    element.setAttribute('aria-hidden', String(!shown));
    if (!shown) { glide.cancel();return; }
    const playing = media.status === 'playing';
    const rate = media.rate > 0 ? media.rate : 1;
    const elapsed = playing ? Math.max(0, (Date.now() - (media.timestamp || Date.now())) / 1000) * rate : 0;
    const position = Math.max(0, Math.min(media.duration, (Number(media.position) || 0) + elapsed));
    const label = `${formatTime(position)} de ${formatTime(media.duration)}`;
    element.title = label;
    element.setAttribute('aria-valuenow', String(Math.round(position / media.duration * 100)));
    element.setAttribute('aria-valuetext', label);
    if (reduced !== isMotionReduced()) { glide.cancel();reduced = isMotionReduced(); }
    glide.sync({ ...media, timestamp: media.timestamp || Date.now() }, { playing });
  }
  return { sync };
}
