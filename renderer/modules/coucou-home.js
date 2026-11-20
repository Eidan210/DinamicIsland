// =============================================================================
//  renderer/modules/coucou-home.js — Escenario Coucou Inicio e indicadores 2x2
// -----------------------------------------------------------------------------
//  Conecta de forma puramente reactiva (cero temporizadores propios) la vista
//  protagonista de Inicio (mascota grande + 6 pills interactivas) y la cuadrícula
//  2×2 de puntos vivos en la muesca cerrada con los módulos propietarios reales.
// =============================================================================

import { $, formatCountdown, setText } from './utils.js';
import { state } from './state.js';
import { onMediaChange } from './music.js';
import { onPomodoroRender } from './pomodoro.js';
import { onAiChange } from './ai.js';
import { onClockTick } from './clock.js';
import { onPanelChange } from './panel.js';
import { onTabChange, showTab } from './tabs.js';
import { getClips, onClipsChange } from './clipboard.js';
import { getTray, onTrayChange } from './tray.js';
import { getNoteStatus, onNoteChange } from './note.js';

function pad2(value) {
  return String(value).padStart(2, '0');
}

function formatClockTime(now = new Date()) {
  const rawHours = now.getHours();
  const hours = state.settings?.hour12 ? (rawHours % 12 || 12) : rawHours;
  const suffix = state.settings?.hour12 ? (rawHours < 12 ? ' a. m.' : ' p. m.') : '';
  return `${pad2(hours)}:${pad2(now.getMinutes())}${suffix}`;
}

function formatShortDate(now = new Date()) {
  try {
    const label = new Intl.DateTimeFormat(state.settings?.locale || 'es-ES', {
      weekday: 'long',
      day: 'numeric',
      month: 'short',
    }).format(now);
    return label.charAt(0).toUpperCase() + label.slice(1);
  } catch {
    return $('home-greeting')?.textContent || 'Tu espacio';
  }
}

export function initCoucouHome() {
  const rootEl = $('coucou-home');
  const dotsRoot = $('coucou-mini-dots');
  if (!rootEl && !dotsRoot) return;

  const timeEl = $('coucou-home-time');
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

  const render = () => {
    const now = new Date();
    const nowMs = now.getTime();
    const mascotName = state.settings?.mascot === 'kitten' ? 'Gatito' : 'Clawd';

    // Hora y fecha del héroe
    setText(timeEl, formatClockTime(now));
    setText(dateEl, formatShortDate(now));

    // Estado real de módulos
    const media = state.media || {};
    const musicOn = media.available === 'ok' && Boolean(media.title) && ['playing', 'paused'].includes(media.status);
    const musicPlaying = musicOn && media.status === 'playing';

    const pomo = state.pomodoro || {};
    const pomoRunning = pomo.status === 'running';
    const pomoPaused = pomo.status === 'paused';
    const pomoMs = pomoRunning && pomo.endsAt ? Math.max(0, pomo.endsAt - nowMs) : Math.max(0, pomo.remainingMs ?? ((pomo.minutes || 25) * 60 * 1000));
    const pomoClock = formatCountdown(pomoMs);

    const pendingCount = Array.isArray(state.ai?.pending) ? state.ai.pending.length : 0;
    const liveSessions = Array.isArray(state.ai?.sessions)
      ? state.ai.sessions.filter((s) => s.status === 'working' || s.status === 'waiting')
      : [];
    const aiWorking = liveSessions.some((s) => s.status === 'working') || Boolean(state.chat?.busy);
    const aiWaiting = pendingCount > 0 || liveSessions.some((s) => s.status === 'waiting');

    const unreadNotices = parseInt(noticesCount?.textContent || '0', 10) || 0;
    const gamingActive = state.gaming?.phase === 'active';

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
    if (dotEl) dotEl.dataset.tone = statusTone;
    setText(stateEl, statusText);

    // Mini cuadrícula 2×2 en la muesca cerrada
    if (dotFocus) {
      dotFocus.dataset.on = String(pomoRunning || pomoPaused);
      dotFocus.dataset.tone = pomoRunning ? 'running' : pomoPaused ? 'paused' : 'off';
    }
    if (dotAi) {
      dotAi.dataset.on = String(aiWorking || aiWaiting);
      dotAi.dataset.tone = aiWaiting ? 'attention' : aiWorking ? 'working' : 'off';
    }
    if (dotMusic) {
      dotMusic.dataset.on = String(musicOn);
      dotMusic.dataset.tone = musicPlaying ? 'running' : musicOn ? 'paused' : 'off';
    }
    if (dotNotice) {
      dotNotice.dataset.on = String(unreadNotices > 0 || gamingActive);
      dotNotice.dataset.tone = gamingActive ? 'gaming' : unreadNotices > 0 ? 'attention' : 'off';
    }

    // 6 Pills interactivas de Inicio
    if (pillMusic) pillMusic.dataset.active = String(musicOn);
    setText(musicSub, musicOn ? `${musicPausedPrefix(media.status)}${media.title}` : 'En silencio');

    if (pillFocus) pillFocus.dataset.active = String(pomoRunning || pomoPaused);
    setText(focusSub, pomoRunning || pomoPaused ? `${pomo.phase === 'break' ? 'Descanso ' : ''}${pomoClock}` : `${pomo.minutes || 25}:00 · Listo`);

    if (pillAi) pillAi.dataset.active = String(aiWorking || aiWaiting || liveSessions.length > 0);
    setText(aiSub, pendingCount > 0 ? `Aprobar · ${pendingCount}` : liveSessions.length ? `${liveSessions.length} ${liveSessions.length === 1 ? 'sesión' : 'sesiones'}` : 'Chat listo');

    const ratioText = agendaRatio?.textContent?.trim();
    if (pillAgenda) pillAgenda.dataset.active = String(Boolean(ratioText && ratioText !== '0/0'));
    setText(agendaSub, ratioText ? `${ratioText} tareas` : 'Tu día');

    const clipCount = getClips()?.items?.length ?? 0;
    const trayCount = getTray()?.items?.length ?? 0;
    if (pillClipboard) pillClipboard.dataset.active = String(clipCount > 0 || trayCount > 0);
    setText(clipSub, `${clipCount} clips · ${trayCount} arch.`);

    if (gamingActive) {
      if (pillMore) pillMore.dataset.active = 'true';
      setText(extraTitle, 'Gaming');
      setText(extraSub, 'Modo Bestia activo');
    } else {
      const noteStatus = getNoteStatus();
      if (pillMore) pillMore.dataset.active = 'false';
      setText(extraTitle, 'Nota rápida');
      setText(extraSub, noteStatus || 'Lista para escribir');
    }
  };

  function musicPausedPrefix(status) {
    return status === 'paused' ? 'En pausa · ' : '';
  }

  rootEl?.addEventListener('click', (event) => {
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

  onMediaChange(render);
  onAiChange(render);
  onPomodoroRender(() => render());
  onClockTick(render);
  onPanelChange(render);
  onTabChange(render);
  onClipsChange?.(render);
  onTrayChange?.(render);
  onNoteChange?.(render);

  if (typeof MutationObserver === 'function') {
    const mo = new MutationObserver(render);
    if (agendaRatio) mo.observe(agendaRatio, { childList: true, characterData: true, subtree: true });
    if (noticesCount) mo.observe(noticesCount, { childList: true, characterData: true, attributes: true });
    const homeEl = $('home');
    if (homeEl) mo.observe(homeEl, { attributes: true, attributeFilter: ['data-editing'] });
  }

  render();
}
