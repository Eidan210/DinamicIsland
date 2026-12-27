// =============================================================================
//  renderer/casa-conexion.js — Ajustes: «Conectar Claude Code» y «Ver la bienvenida»
// =============================================================================

import { createClaudeLink } from './claude-link.js';

/** Ajustes › General: volver a ver la bienvenida (sale en la isla). */
export function initWelcomeButton() {
  document.getElementById('btn-welcome')?.addEventListener('click', () => void window.notch?.showWelcome?.());
}

export function initClaudeCard() {
  const card = document.getElementById('claude-link-card');
  if (!card || !window.notch?.ai?.claudeStatus) return;
  const text = card.querySelector('.claude-link-text');
  const main = document.getElementById('claude-link-go');
  const other = document.getElementById('claude-link-off');
  const link = createClaudeLink(() => window.notch.ai, { onChange: draw });
  let timer = 0;

  function draw() {
    const v = link.view();
    card.dataset.tone = v.tone;
    text.textContent = v.text;
    main.hidden = !v.button;
    main.disabled = v.phase === 'busy';
    main.textContent = v.button;
    other.hidden = v.phase === 'busy' || (v.phase !== 'ask' && !v.canDisconnect);
    other.textContent = v.phase === 'ask' ? 'Ahora no' : 'Desconectar';
    clearTimeout(timer);
    if (v.phase === 'ask') timer = setTimeout(draw, 12200);
  }

  main.addEventListener('click', () => void link.press());
  other.addEventListener('click', () => { if (link.view().phase === 'ask') link.cancel(); else void link.disconnect(); });
  // cada vez que entras en Agentes (o vuelves a la ventana) se mira cómo está de verdad
  const section = document.getElementById('sec-claude-code');
  const look = () => { if (section?.classList.contains('is-active') && !document.hidden) void link.refresh(); };
  if (section) new MutationObserver(look).observe(section, { attributes: true, attributeFilter: ['class'] });
  window.addEventListener('focus', look);
  for (const id of ['setting-aiPort', 'setting-ai']) document.getElementById(id)?.addEventListener('change', () => setTimeout(look, 900));
  draw();
  void link.refresh();
}
