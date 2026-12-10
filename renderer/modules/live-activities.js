// A glance at background activity, using the owners' events and existing clock.
// No polling, private timers, media commands or permission decisions here.
import { state } from './state.js';
import { onMediaChange } from './music.js';
import { onPomodoroRender } from './pomodoro.js';
import { onAiChange } from './ai.js';
import { onClockTick } from './clock.js';
import { onPanelChange } from './panel.js';
import { getCurrentTab, showTab } from './tabs.js';
import { formatCountdown, setText } from './utils.js';

/** Derive display text from real state; paused work stays available to resume. */
export function describeActivities(snapshot, now = Date.now()) {
  const activities = {};
  const settings = snapshot.settings;
  const media = snapshot.media;
  const hasMusic = media.available === 'ok' && media.title && ['playing', 'paused'].includes(media.status);
  if (settings?.musicActivity !== false && hasMusic) {
    const paused = media.status === 'paused';
    activities.music = {
      label: media.title, status: paused ? 'paused' : 'running',
      description: `${paused ? 'En pausa' : 'Sonando'}: ${media.title}${media.artist ? ` · ${media.artist}` : ''}`,
    };
  }
  const timer = snapshot.pomodoro;
  if (settings?.focusActivity !== false && ['running', 'paused'].includes(timer.status)) {
    const remaining = timer.status === 'running' && timer.endsAt ? timer.endsAt - now : timer.remainingMs;
    const time = formatCountdown(Number.isFinite(remaining) ? Math.max(0, remaining) : 0);
    const paused = timer.status === 'paused';
    const name = timer.phase === 'break' ? 'Descanso' : 'Enfoque';
    activities.focus = {
      label: time, status: paused ? 'paused' : 'running',
      phase: timer.phase === 'break' ? 'break' : 'focus',
      description: `${name}${paused ? ' en pausa' : ''} · ${time} restantes`,
    };
  }
  const pending = snapshot.ai.pending.length;
  const sessions = !pending && settings?.aiActivity !== false
    ? snapshot.ai.sessions.filter(session => ['working', 'waiting'].includes(session.status))
    : [];
  if (pending || sessions.length) {
    const working = sessions.some(session => session.status === 'working');
    activities.ai = {
      label: pending ? `Revisar · ${pending}` : working ? `IA · ${sessions.length}` : 'En espera',
      status: pending ? 'attention' : working ? 'running' : 'paused',
      description: pending ? `IA · ${pending} ${pending === 1 ? 'decisión pendiente' : 'decisiones pendientes'}`
        : `IA · ${sessions.length} ${sessions.length === 1 ? 'sesión' : 'sesiones'}${working ? ' en curso' : ' en espera'}`,
    };
  }
  return activities;
}

export function initLiveActivities() {
  const group = document.getElementById('live-activities');
  if (!group) return;
  const copy = group.closest('.topbar-copy');
  const buttons = [...group.querySelectorAll('[data-live-activity]')];
  const tabs = new Map(buttons.map(button => [button.dataset.liveActivity,
    document.querySelector(`.tab[data-tab="${button.dataset.liveActivity}"]`)]));
  const labels = { music: 'Música', focus: 'Focus', ai: 'IA' };
  let fullscreen = false;
  let paused = false;
  const isVisible = () => state.isExpanded && !document.hidden && !fullscreen && !paused;

  function render() {
    if (!isVisible()) return;
    const activities = describeActivities(state);
    for (const button of buttons) {
      const name = button.dataset.liveActivity;
      const activity = activities[name];
      const tab = tabs.get(name);
      if (!activity && button.contains(document.activeElement)) {
        const currentTab = document.querySelector(`.tab[data-tab="${getCurrentTab()}"]`);
        const target = currentTab?.classList.contains('is-overflow')
          ? document.getElementById('coucou-more-btn') : currentTab;
        (target && !target.hidden ? target : document.getElementById('topbar-casa'))?.focus({ preventScroll: true });
      }
      if (button.hidden !== !activity) button.hidden = !activity;
      if (!activity) {
        if (tab.dataset.activity) {
          delete tab.dataset.activity;
          tab.removeAttribute('aria-label');
        }
        continue;
      }
      setText(button.querySelector('.live-activity-label'), activity.label);
      if (button.dataset.status !== activity.status) button.dataset.status = activity.status;
      if (button.dataset.phase !== (activity.phase || '')) button.dataset.phase = activity.phase || '';
      const description = `${activity.description} · Abrir ${labels[name]}`;
      if (button.title !== description) {
        button.title = description;
        button.setAttribute('aria-label', description);
      }
      if (tab.dataset.activity !== activity.status) tab.dataset.activity = activity.status;
      // The countdown is readable on the capsule. Avoid rewriting the tab's
      // accessible name each second while someone is navigating with a reader.
      const tabDescription = name === 'focus' ? `${activity.phase === 'break' ? 'Descanso' : 'Enfoque'} ${activity.status === 'paused' ? 'en pausa' : 'en curso'}` : activity.description;
      const tabLabel = `${labels[name]}, ${tabDescription}`;
      if (tab.getAttribute('aria-label') !== tabLabel) tab.setAttribute('aria-label', tabLabel);
    }
    const any = Object.keys(activities).length > 0;
    if (group.hidden !== !any) group.hidden = !any;
    if (copy.dataset.live !== String(any)) copy.dataset.live = String(any);
  }

  for (const button of buttons) {
    button.addEventListener('click', () => {
      showTab(button.dataset.liveActivity);
      tabs.get(button.dataset.liveActivity)?.focus({ preventScroll: true });
    });
  }
  onMediaChange(render);
  onAiChange(render);
  onPomodoroRender(({ tick }) => { if (!tick) render(); });
  onClockTick(() => { if (state.pomodoro.status === 'running') render(); });
  onPanelChange(render);
  document.addEventListener('visibilitychange', render);
  window.notch.onFullscreenChange?.(hidden => { fullscreen = hidden; render(); });
  window.notch.onPausedChange?.(value => { paused = value; render(); });
  render();
  return render;
}
