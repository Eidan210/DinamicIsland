'use strict';
// Mini isla de las otras pantallas (Premium). Solo pinta lo que manda main/plus/screens.js.
(() => {
  const $ = id => document.getElementById(id);
  window.setMini = (state) => {
    if (!state || typeof state !== 'object') return;
    $('mini-time').textContent = String(state.time || '');
    const track = state.track && typeof state.track.title === 'string' ? state.track : null;
    $('mini').dataset.hasTrack = String(Boolean(track));
    $('mini').dataset.playing = String(Boolean(track?.playing));
    $('mini-track-text').textContent = track ? (track.artist ? `${track.title} · ${track.artist}` : track.title) : '';
    const focus = typeof state.focus === 'string' ? state.focus : '';
    $('mini').dataset.hasFocus = String(Boolean(focus));
    $('mini').dataset.paused = String(state.paused === true);
    $('mini-focus').textContent = focus;
  };
})();
