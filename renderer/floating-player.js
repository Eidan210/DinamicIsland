import { lyricPositionAt, msUntil, settleDrift, songPositionAt } from './modules/song-clock.js';

// Reproductor flotante de Michi: pinta lo que manda main/floating-player.js y
// pide las órdenes de su lista. La letra sigue la canción con la hora local.
(() => {
  const $ = (id) => document.getElementById(id);
  const root = $('fp');
  let view = null;
  let lineIndex = -2;
  let frame = 0;

  const position = (now = Date.now()) => (view ? songPositionAt(view, now) : 0);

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

  /**
   * Los colores de la carátula, como Música en iPhone: el medio da el tinte y
   * tres zonas (izquierda, centro, derecha) dan el fondo de color que se mueve.
   */
  function tintFromArt(img) {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 6;
      canvas.height = 6;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      context.drawImage(img, 0, 0, 6, 6);
      const data = context.getImageData(0, 0, 6, 6).data;
      const zones = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
      const all = [0, 0, 0, 0];
      for (let i = 0; i < data.length; i += 4) {
        const zone = zones[Math.min(2, Math.floor(((i / 4) % 6) / 2))];
        for (const sum of [zone, all]) { sum[0] += data[i]; sum[1] += data[i + 1]; sum[2] += data[i + 2]; sum[3] += 1; }
      }
      const rgb = (sum) => `${Math.round(sum[0] / sum[3])} ${Math.round(sum[1] / sum[3])} ${Math.round(sum[2] / sum[3])}`;
      root.style.setProperty('--fp-tint', `rgb(${rgb(all)} / 0.32)`);
      zones.forEach((zone, index) => root.style.setProperty(`--fp-c${index + 1}`, rgb(zone)));
      root.dataset.hasArt = 'true';
      syncMesh();
    } catch {
      clearArtColors();
    }
  }
  function clearArtColors() {
    for (const name of ['--fp-tint', '--fp-c1', '--fp-c2', '--fp-c3']) root.style.removeProperty(name);
    root.dataset.hasArt = 'false';
    syncMesh();
  }

  // Fondo vivo: cada mancha da su vuelta (wobble entero: cierra sin salto). Lo
  // mueve el compositor con Web Animations; más lento en pausa, quieto con
  // movimiento reducido o con la ventana oculta.
  const MESH_DRIFT = [
    { seconds: 23, phase: 0, x: 22, y: 18, spin: 34, zoom: 0.16, wobble: 2 },
    { seconds: 17, phase: 0.31, x: 18, y: 22, spin: -44, zoom: 0.2, wobble: 3 },
    { seconds: 29, phase: 0.62, x: 26, y: 16, spin: 26, zoom: 0.14, wobble: 2 },
    { seconds: 19, phase: 0.83, x: 16, y: 20, spin: -30, zoom: 0.18, wobble: 3 },
  ];
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const blobs = [...document.querySelectorAll('.fp-mesh i')];
  let meshEffects = [];
  function meshPose({ phase, x, y, spin, zoom, wobble }, fraction) {
    const a = 2 * Math.PI * (fraction + phase);
    const sin = Math.sin(a);
    return `translate(${(x * sin).toFixed(2)}%, ${(y * Math.sin(wobble * a + 1.3)).toFixed(2)}%) rotate(${(spin * sin).toFixed(2)}deg) scale(${(1 + zoom * Math.cos(a)).toFixed(4)})`;
  }
  function syncMesh() {
    const on = Boolean(view?.hasTrack) && root.dataset.hasArt === 'true' && !reduceMotion.matches && !document.hidden;
    if (!on) {
      meshEffects.forEach((effect) => effect.pause());
      if (reduceMotion.matches) { meshEffects.forEach((effect) => effect.cancel()); meshEffects = []; }
      return;
    }
    if (!meshEffects.length) {
      meshEffects = blobs.map((blob, index) => {
        const drift = MESH_DRIFT[index % MESH_DRIFT.length];
        const frames = Array.from({ length: 49 }, (_, step) => ({ transform: meshPose(drift, step / 48) }));
        return blob.animate(frames, { duration: drift.seconds * 1000, iterations: Infinity });
      });
    }
    for (const effect of meshEffects) {
      effect.playbackRate = view.playing ? 1 : 0.3;
      if (effect.playState !== 'running') effect.play();
    }
  }
  // La ola de lo ya escuchado: dos capas que deslizan un periodo en bucle, la de
  // detrás más lenta. Solo mientras suena y se ve; en pausa se quedan donde
  // estaban y el CSS las hunde en la línea.
  const WAVES = [{ id: 'fp-wave-line', period: 24, ms: 2600 }, { id: 'fp-wave-back', period: 36, ms: 4200 }];
  const waveEffects = new Map();
  function syncWave() {
    const moving = Boolean(view?.hasTrack && view.playing) && !reduceMotion.matches && !document.hidden;
    for (const { id, period, ms } of WAVES) {
      const line = $(id);
      if (!line?.animate) continue;
      let effect = waveEffects.get(id);
      if (!moving) {
        if (reduceMotion.matches) { effect?.cancel(); waveEffects.delete(id); }
        else if (effect?.playState === 'running') effect.pause();
        continue;
      }
      if (!effect) waveEffects.set(id, line.animate([{ translate: '0 0' }, { translate: `${period}px 0` }], { duration: ms, iterations: Infinity, easing: 'linear' }));
      else if (effect.playState !== 'running') effect.play();
    }
  }
  reduceMotion.addEventListener('change', () => { syncMesh(); syncWave(); });
  document.addEventListener('visibilitychange', () => { syncMesh(); syncWave(); });
  $('fp-art').addEventListener('load', (event) => tintFromArt(event.currentTarget));

  function tick() {
    frame = 0;
    if (!view?.hasTrack) return;
    const at = position();
    const fraction = view.duration > 0 ? Math.min(1, Math.max(0, at / view.duration)) : 0;
    $('fp-progress').style.translate = `${((fraction - 1) * 100).toFixed(3)}% 0`;
    $('fp-elapsed').textContent = clock(at);
    $('fp-remaining').textContent = view.duration > 0 ? `-${clock(view.duration - at)}` : '';
    const lines = view.lyrics.status === 'synced' ? view.lyrics.lines : [];
    let wait = 200;
    if (view.showLyrics && lines.length) {
      const index = findLine(lines, lyricPositionAt(view, view.lyricsOffset));
      if (index !== lineIndex) {
        lineIndex = index;
        const items = $('fp-lines').children;
        for (let i = 0; i < items.length; i++) items[i].dataset.state = i < index ? 'past' : i === index ? 'now' : 'next';
        const current = items[Math.max(0, index)];
        if (current) $('fp-lines').style.transform = `translateY(${-Math.max(0, current.offsetTop - 30)}px)`;
      }
      // La línea siguiente se enciende en su momento, no en la vuelta siguiente del reloj.
      const next = lines[index + 1];
      if (next) wait = Math.min(wait, Math.max(15, msUntil(view, next.time - lyricPositionAt({}, view.lyricsOffset)) + 5));
    }
    if (view.playing) frame = setTimeout(tick, wait);
  }

  function render(next) {
    if (!next || typeof next !== 'object') return;
    const lyricsChanged = JSON.stringify(view?.lyrics) !== JSON.stringify(next.lyrics) || view?.title !== next.title || view?.showLyrics !== next.showLyrics;
    next.status = next.playing ? 'playing' : 'paused';
    view = { ...next, ...settleDrift(view, next) };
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
      clearArtColors();
    }
    $('fp-toggle').disabled = !view.canToggle;
    $('fp-toggle').setAttribute('aria-label', view.playing ? 'Pausar' : 'Reproducir');
    $('fp-next').disabled = !view.canNext;
    $('fp-prev').disabled = !view.canPrevious;
    $('fp-lyrics').setAttribute('aria-pressed', String(view.showLyrics));
    if (lyricsChanged) renderLyrics();
    syncMesh();
    syncWave();
    clearTimeout(frame);
    if (!view.hasTrack) {
      $('fp-progress').style.translate = '-100% 0';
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
