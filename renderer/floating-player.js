'use strict';
// Reproductor flotante de Michi: pinta lo que manda main/floating-player.js y
// pide las órdenes de su lista. La letra sigue la canción con la hora local.
(() => {
  const $ = (id) => document.getElementById(id);
  const root = $('fp');
  let view = null;
  let lineIndex = -2;
  let frame = 0;

  const position = (now = Date.now()) => {
    if (!view) return 0;
    let at = view.position;
    if (view.playing) at += ((now - view.timestamp) / 1000) * view.rate;
    return view.duration > 0 ? Math.min(Math.max(at, 0), view.duration) : Math.max(at, 0);
  };

  function findLine(lines, at) {
    let low = 0;
    let high = lines.length - 1;
    let found = -1;
    while (low <= high) {
      const middle = (low + high) >> 1;
      if (lines[middle].time <= at) { found = middle; low = middle + 1; } else high = middle - 1;
    }
    return found;
  }

  const NOTES = {
    loading: 'Buscando la letra…', none: 'Esta canción no tiene letra.', error: 'No se pudo descargar la letra.',
    off: 'Las letras están apagadas en Ajustes.', idle: '',
  };

  function renderLyrics() {
    const lyrics = view?.lyrics || { status: 'idle', lines: [], plain: '' };
    const lines = $('fp-lines');
    root.dataset.plain = String(lyrics.status === 'plain');
    lineIndex = -2;
    lines.style.transform = '';
    if (lyrics.status === 'synced' && lyrics.lines.length) {
      lines.replaceChildren(...lyrics.lines.map((line) => {
        const element = document.createElement('p');
        element.className = 'fp-line';
        element.textContent = line.text || '♪';
        return element;
      }));
      $('fp-note').textContent = '';
    } else if (lyrics.status === 'plain') {
      const element = document.createElement('p');
      element.className = 'fp-plain';
      element.textContent = lyrics.plain;
      lines.replaceChildren(element);
      $('fp-note').textContent = '';
    } else {
      lines.replaceChildren();
      $('fp-note').textContent = view?.hasTrack ? NOTES[lyrics.status] || '' : '';
    }
  }

  /** 3:07 */
  const clock = (seconds) => {
    const total = Math.max(0, Math.floor(seconds));
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
  };

  /** Un tinte suave sacado del color medio de la carátula (como Música en iPhone). */
  function tintFromArt(img) {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 6;
      canvas.height = 6;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      context.drawImage(img, 0, 0, 6, 6);
      const data = context.getImageData(0, 0, 6, 6).data;
      let r = 0; let g = 0; let b = 0;
      for (let i = 0; i < data.length; i += 4) { r += data[i]; g += data[i + 1]; b += data[i + 2]; }
      const n = data.length / 4;
      root.style.setProperty('--fp-tint', `rgb(${Math.round(r / n)} ${Math.round(g / n)} ${Math.round(b / n)} / 0.32)`);
    } catch {
      root.style.removeProperty('--fp-tint');
    }
  }
  $('fp-art').addEventListener('load', (event) => tintFromArt(event.currentTarget));

  function tick() {
    frame = 0;
    if (!view?.hasTrack) return;
    const at = position();
    $('fp-progress').style.transform = `scaleX(${view.duration > 0 ? (at / view.duration).toFixed(4) : 0})`;
    $('fp-elapsed').textContent = clock(at);
    $('fp-remaining').textContent = view.duration > 0 ? `-${clock(view.duration - at)}` : '';
    const lines = view.lyrics.status === 'synced' ? view.lyrics.lines : [];
    if (view.showLyrics && lines.length) {
      const index = findLine(lines, at + 0.15);
      if (index !== lineIndex) {
        lineIndex = index;
        const items = $('fp-lines').children;
        for (let i = 0; i < items.length; i++) items[i].dataset.state = i < index ? 'past' : i === index ? 'now' : 'next';
        const current = items[Math.max(0, index)];
        if (current) $('fp-lines').style.transform = `translateY(${-Math.max(0, current.offsetTop - 30)}px)`;
      }
    }
    if (view.playing) frame = setTimeout(tick, 200);
  }

  function render(next) {
    if (!next || typeof next !== 'object') return;
    const lyricsChanged = JSON.stringify(view?.lyrics) !== JSON.stringify(next.lyrics) || view?.title !== next.title || view?.showLyrics !== next.showLyrics;
    view = next;
    root.dataset.hasTrack = String(view.hasTrack);
    root.dataset.playing = String(view.playing);
    root.dataset.lyrics = String(view.showLyrics);
    $('fp-title').textContent = view.hasTrack ? view.title : 'Nada sonando';
    $('fp-artist').textContent = view.hasTrack ? [view.artist, view.app].filter(Boolean).join(' · ') : 'Pon música y aparecerá aquí';
    const art = $('fp-art');
    if (view.art) {
      if (art.getAttribute('src') !== view.art) art.src = view.art;
      art.hidden = false;
    } else {
      art.removeAttribute('src');
      art.hidden = true;
      root.style.removeProperty('--fp-tint');
    }
    $('fp-toggle').disabled = !view.canToggle;
    $('fp-toggle').setAttribute('aria-label', view.playing ? 'Pausar' : 'Reproducir');
    $('fp-next').disabled = !view.canNext;
    $('fp-prev').disabled = !view.canPrevious;
    $('fp-lyrics').setAttribute('aria-pressed', String(view.showLyrics));
    if (lyricsChanged) renderLyrics();
    clearTimeout(frame);
    if (!view.hasTrack) {
      $('fp-progress').style.transform = 'scaleX(0)';
      $('fp-elapsed').textContent = '0:00';
      $('fp-remaining').textContent = '';
    }
    tick();
  }

  for (const [id, command] of [['fp-toggle', 'toggle'], ['fp-next', 'next'], ['fp-prev', 'previous'], ['fp-lyrics', 'lyrics'], ['fp-close', 'close']]) {
    $(id).addEventListener('click', () => window.player?.command(command));
  }
  window.player?.onState(render);
})();
