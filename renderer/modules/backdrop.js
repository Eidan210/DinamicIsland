// Static ambient color: no decorative animation clock, polling or GPU layers.
import { state } from './state.js';
import { onPanelChange } from './panel.js';
import { getCurrentTab, onTabChange } from './tabs.js';
import { hasTrack, onMediaChange } from './music.js';

let musicBackdrop = null;
function updateBackdrop() {
  const lyricsOff = state.settings.lyricsVisible === false
    || document.getElementById('lyrics')?.dataset.status === 'off';
  if (musicBackdrop) musicBackdrop.dataset.solo = String(hasTrack() && lyricsOff);
}
export function updateAiBackdrop() {
  const ai = document.getElementById('ai');
  if (ai) ai.dataset.ambientVisible = String(state.isExpanded && getCurrentTab() === 'ai');
}
export function initBackdrop() {
  musicBackdrop = document.querySelector('.music-backdrop');
  onPanelChange(updateAiBackdrop);
  onTabChange(updateAiBackdrop);
  onMediaChange(updateBackdrop);
  if (typeof MutationObserver !== 'undefined') {
    const observer = new MutationObserver(updateBackdrop);
    const player = document.getElementById('player');
    const lyrics = document.getElementById('lyrics');
    if (player) observer.observe(player, { attributes: true, attributeFilter: ['data-lyrics-visible'] });
    if (lyrics) observer.observe(lyrics, { attributes: true, attributeFilter: ['data-status'] });
  }
  updateBackdrop();
  updateAiBackdrop();
}
