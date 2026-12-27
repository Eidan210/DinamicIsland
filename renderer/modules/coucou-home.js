// =============================================================================
//  renderer/modules/coucou-home.js — Escenario Coucou Inicio e indicadores 2x2
// -----------------------------------------------------------------------------
//  Conecta de forma puramente reactiva (cero temporizadores propios) la vista
//  protagonista de Inicio (mascota + seis accesos rápidos) y la cuadrícula
//  2×2 de puntos vivos en la muesca cerrada con los módulos propietarios reales.
// =============================================================================

import { $, formatCountdown, setText } from './utils.js';
import { state } from './state.js';
import { getMediaArt, onMediaChange, toggleMedia } from './music.js';
import { onPomodoroRender } from './pomodoro.js';
import { onAiChange, verbOf } from './ai.js';
import { onChatBusyChange } from './chat.js';
import { onClockTick } from './clock.js';
import { onShapeChange } from './island.js';
import { getCurrentTab, onTabChange, showTab } from './tabs.js';
import { getClips, onClipsChange } from './clipboard.js';
import { getTray, onTrayChange } from './tray.js';
import { getNoteTileText, onNoteChange } from './note.js';

function pad2(value) {
  return String(value).padStart(2, '0');
}

/** Subtítulo del acceso IA de Inicio: lo que pide aprobación, el paso en vivo o el número de sesiones. */
export function aiTileText(pendingCount, liveSessions, workingSession, answer = null) {
  if (pendingCount > 0) return `Aprobar · ${pendingCount}`;
  if (answer) return answer.phase === 'ready' ? 'Respuesta lista' : answer.phase === 'error' ? 'No respondió' : 'Pensando…';
  if (workingSession && liveSessions.length === 1) {
    return `${verbOf(workingSession)} ${workingSession.tool?.target || ''}`.trim();
  }
  if (liveSessions.length) return `${liveSessions.length} ${liveSessions.length === 1 ? 'sesión' : 'sesiones'}`;
  return 'Chat listo';
}

function formatClockTime(now, hour12) {
  const rawHours = now.getHours();
  const hours = hour12 ? (rawHours % 12 || 12) : rawHours;
  return `${pad2(hours)}:${pad2(now.getMinutes())}`;
}

function setData(element, key, value) {
  const text = String(value);
  if (element && element.dataset[key] !== text) element.dataset[key] = text;
}

export function initCoucouHome() {
  const rootEl = $('coucou-home');
  const dotsRoot = $('coucou-mini-dots');
  if (!rootEl && !dotsRoot) return;

  const timeEl = $('coucou-home-time');
  const periodEl = $('coucou-home-period');
  const dateEl = $('coucou-home-date');
  const dotEl = $('coucou-home-dot');
  const stateEl = $('coucou-home-state');

  const pillMusic = rootEl?.querySelector('[data-coucou-pill="music"]');
  const pillFocus = rootEl?.querySelector('[data-coucou-pill="focus"]');
  const pillAi = rootEl?.querySelector('[data-coucou-pill="ai"]');
  const pillAgenda = rootEl?.querySelector('[data-coucou-pill="agenda"]');
  const pillClipboard = rootEl?.querySelector('[data-coucou-pill="clipboard"]');
  const pillMore = rootEl?.querySelector('[data-coucou-pill="more"]');

  const musicSub = $('coucou-pill-music-sub');
  const musicTileArt = $('coucou-pill-music-art');
  const nowEl = $('michi-home-now');
  const nowArt = $('michi-home-now-art');
  const nowTitle = $('michi-home-now-title');
  const nowArtist = $('michi-home-now-artist');
  const nowPlay = $('michi-home-now-play');
  let nowArtSrc = null;
  const focusSub = $('coucou-pill-focus-sub');
  const aiSub = $('coucou-pill-ai-sub');
  const agendaSub = $('coucou-pill-agenda-sub');
  const clipSub = $('coucou-pill-clip-sub');
  const extraTitle = $('coucou-pill-extra-title');
  const extraSub = $('coucou-pill-extra-sub');

  const dotFocus = dotsRoot?.querySelector('[data-dot="focus"]');
  const dotAi = dotsRoot?.querySelector('[data-dot="ai"]');
  const dotMusic = dotsRoot?.querySelector('[data-dot="music"]');
  const dotNotice = dotsRoot?.querySelector('[data-dot="notice"]');

  const agendaRatio = $('agenda-todo-ratio');
  const noticesCount = $('notices-count');
  const homeEl = $('home');
  const island = $('island');
  let formatter;
  let locale;
  let dateKey;
  let frame = null;
  let fullscreen = false;
  let paused = false;

  const showHome = () => rootEl && state.isExpanded && getCurrentTab() === 'home' && homeEl?.dataset.editing !== 'true';
  const showDots = () => dotsRoot && state.shape === 'pill' && island?.dataset.greeting !== 'true';
  const canRender = () => !document.hidden && !fullscreen && !paused && (showHome() || showDots());

  function renderDate(now) {
    const nextLocale = state.settings.locale || 'es-ES';
    if (locale !== nextLocale) {
      locale = nextLocale;
      dateKey = undefined;
      const options = { weekday: 'long', day: 'numeric', month: 'long' };
      try { formatter = new Intl.DateTimeFormat(locale, options); }
      catch { formatter = new Intl.DateTimeFormat('es-ES', options); }
    }
    const day = now.toDateString();
    if (dateKey === day) return;
    dateKey = day;
    const label = formatter.format(now);
    setText(dateEl, label.charAt(0).toUpperCase() + label.slice(1));
  }

  const render = () => {
    const { media, pomodoro: pomo } = state;
    const musicOn = media.available === 'ok' && Boolean(media.title) && ['playing', 'paused'].includes(media.status);
    const musicPlaying = musicOn && media.status === 'playing';
    const pomoRunning = pomo.status === 'running';
    const pomoPaused = pomo.status === 'paused';
    const pendingCount = state.ai.pending.length;
    const liveSessions = state.ai.sessions.filter(session => session.status === 'working' || session.status === 'waiting');
    const aiWorking = state.chat.busy || liveSessions.some(session => session.status === 'working');
    const aiWaiting = pendingCount > 0 || liveSessions.some(session => session.status === 'waiting');
    const gamingActive = state.gaming?.phase === 'active';

    if (showDots()) {
      const unreadNotices = parseInt(noticesCount?.textContent || '0', 10) || 0;
      setData(dotFocus, 'on', pomoRunning || pomoPaused);
      setData(dotFocus, 'tone', pomoRunning ? 'running' : pomoPaused ? 'paused' : 'off');
      setData(dotAi, 'on', aiWorking || aiWaiting);
      setData(dotAi, 'tone', aiWaiting ? 'attention' : aiWorking ? 'working' : 'off');
      setData(dotMusic, 'on', musicOn);
      setData(dotMusic, 'tone', musicPlaying ? 'running' : musicOn ? 'paused' : 'off');
      setData(dotNotice, 'on', unreadNotices > 0 || gamingActive);
      setData(dotNotice, 'tone', gamingActive ? 'gaming' : unreadNotices > 0 ? 'attention' : 'off');
    }
    if (!showHome()) return;

    const now = new Date();
    const mascotName = state.settings.mascot === 'kitten' ? 'Michi' : 'Clawd';
    const pomoMs = pomoRunning && pomo.endsAt ? pomo.endsAt - now.getTime() : pomo.remainingMs ?? (pomo.minutes || 25) * 60000;
    const pomoClock = formatCountdown(Math.max(0, pomoMs));
    const hour12 = state.settings.hour12 === true;
    setText(timeEl, formatClockTime(now, hour12));
    setText(periodEl, hour12 ? (now.getHours() < 12 ? 'a. m.' : 'p. m.') : '');
    if (periodEl && periodEl.hidden === hour12) periodEl.hidden = !hour12;
    renderDate(now);

    // Estado protagonista junto a la mascota
    let statusTone = 'ready';
    let statusText = `${mascotName} · Listo`;
    if (pendingCount > 0) {
      statusTone = 'attention';
      statusText = `IA espera aprobación (${pendingCount})`;
    } else if (aiWorking) {
      statusTone = 'working';
      statusText = `${mascotName} trabajando con IA`;
    } else if (pomoRunning) {
      statusTone = 'running';
      statusText = `${pomo.phase === 'break' ? 'Descanso' : 'Enfoque'} · ${pomoClock}`;
    } else if (musicPlaying) {
      statusTone = 'music';
      statusText = `Sonando · ${media.title}`;
    } else if (gamingActive) {
      statusTone = 'gaming';
      statusText = 'Modo Bestia activo';
    }
    setData(dotEl, 'tone', statusTone);
    setText(stateEl, statusText);
    if (stateEl && stateEl.title !== statusText) stateEl.title = statusText;

    // Lo que suena, dentro de la tarjeta de la hora (con la luz de la carátula)
    if (nowEl) {
      if (nowEl.hidden === musicOn) nowEl.hidden = !musicOn;
      setData(nowEl, 'playing', musicPlaying);
      if (rootEl) setData(rootEl, 'music', musicOn);
      setText(nowTitle, media.title || '');
      setText(nowArtist, media.artist || media.appName || '');
      const art = musicOn ? getMediaArt() : null;
      if (art !== nowArtSrc) {
        nowArtSrc = art;
        for (const img of [nowArt, musicTileArt]) {
          if (!img) continue;
          if (art) img.src = art; else img.removeAttribute('src');
          img.hidden = !art;
        }
        setData(nowEl, 'hasArt', Boolean(art));
        setData(pillMusic, 'hasArt', Boolean(art));
      }
      const label = musicPlaying ? 'Pausar' : 'Reproducir';
      if (nowPlay && nowPlay.getAttribute('aria-label') !== label) nowPlay.setAttribute('aria-label', label);
    }

    // Accesos rápidos de Inicio
    setData(pillMusic, 'active', musicOn);
    setText(musicSub, musicOn ? `${musicPausedPrefix(media.status)}${media.title}` : 'En silencio');

    setData(pillFocus, 'active', pomoRunning || pomoPaused);
    setText(focusSub, pomoRunning || pomoPaused ? `${pomo.phase === 'break' ? 'Descanso ' : ''}${pomoClock}` : `${pomo.minutes || 25} min · Listo`);

    setData(pillAi, 'active', aiWorking || aiWaiting);
    const workingSession = pendingCount === 0 ? liveSessions.find(session => session.status === 'working') : null;
    setText(aiSub, aiTileText(pendingCount, liveSessions, workingSession, state.answer));
    if (aiSub) aiSub.dataset.shimmer = String(Boolean(workingSession));

    const ratioText = agendaRatio?.textContent?.trim();
    const hasTasks = Boolean(ratioText && ratioText !== '0/0');
    setData(pillAgenda, 'active', hasTasks);
    setText(agendaSub, hasTasks ? `${ratioText} tareas` : 'Sin tareas');

    const clipCount = getClips()?.items?.length ?? 0;
    const trayCount = getTray()?.items?.length ?? 0;
    setData(pillClipboard, 'active', clipCount > 0 || trayCount > 0);
    setText(clipSub, [`${clipCount} ${clipCount === 1 ? 'clip' : 'clips'}`, trayCount ? `${trayCount} ${trayCount === 1 ? 'archivo' : 'archivos'}` : ''].filter(Boolean).join(' · '));

    setData(pillMore, 'active', gamingActive);
    setText(extraTitle, gamingActive ? 'Gaming' : 'Nota rápida');
    setText(extraSub, gamingActive ? 'Modo Bestia activo' : getNoteTileText());
  };

  function scheduleRender() {
    if (!canRender()) {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
      return;
    }
    if (frame !== null) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      if (canRender()) render();
    });
  }

  function musicPausedPrefix(status) {
    return status === 'paused' ? 'En pausa · ' : '';
  }

  rootEl?.addEventListener('click', (event) => {
    if (event.target?.closest?.('#michi-home-now-play')) {
      toggleMedia();
      return;
    }
    const pill = event.target?.closest?.('[data-coucou-pill]');
    if (pill) {
      const target = pill.dataset.coucouPill;
      if (target === 'more') showTab(state.gaming?.phase === 'active' ? 'gaming' : 'note');
      else showTab(target);
      return;
    }
    if (event.target?.closest?.('#coucou-quick-ask')) {
      if (window.notch.aiQuick?.open) window.notch.aiQuick.open();
      else showTab('ai');
      return;
    }
    if (event.target?.closest?.('#coucou-open-widgets')) {
      $('home-customize')?.click();
    }
  });

  onMediaChange(scheduleRender);
  onAiChange(scheduleRender);
  onChatBusyChange(scheduleRender);
  onPomodoroRender(scheduleRender);
  onClockTick(scheduleRender);
  onShapeChange(scheduleRender);
  onTabChange(scheduleRender);
  onClipsChange?.(scheduleRender);
  onTrayChange?.(scheduleRender);
  onNoteChange?.(scheduleRender);
  document.addEventListener('visibilitychange', scheduleRender);
  window.notch.onFullscreenChange?.(value => { fullscreen = value; scheduleRender(); });
  window.notch.onPausedChange?.(value => { paused = value; scheduleRender(); });

  if (typeof MutationObserver === 'function') {
    const mo = new MutationObserver(scheduleRender);
    if (agendaRatio) mo.observe(agendaRatio, { childList: true, characterData: true, subtree: true });
    if (noticesCount) mo.observe(noticesCount, { childList: true, characterData: true, attributes: true });
    if (homeEl) mo.observe(homeEl, { attributes: true, attributeFilter: ['data-editing'] });
  }

  scheduleRender();
}
