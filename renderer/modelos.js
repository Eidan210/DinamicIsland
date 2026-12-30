// =============================================================================
//  renderer/modelos.js — Cómo se llaman los modelos en pantalla
// -----------------------------------------------------------------------------
//  Los de Gemini vienen de tu Antigravity (main/agy-modelos.js) y los de Claude, de
//  Claude Code (main/claude-modelos.js). Lo usan Ajustes, el chat y la IA rápida.
// =============================================================================

export const CLAUDE_NAMES = { sonnet: 'Sonnet 5.6', opus: 'Opus 5.6', haiku: 'Haiku 5.5', fable: 'Fable 5.2' }; // hasta que lleguen los de main
const EFFORT = { low: 'rápido', medium: 'equilibrado', high: 'alto', xhigh: 'a fondo', max: 'al máximo' };

/** 'gemini-helium-xhigh' → 'Gemini Helium, a fondo'. '' si no es de Gemini o no lleva nivel. */
export function geminiName(id) {
  const match = /^gemini-(?:4-)?([a-z0-9.-]+)-(low|medium|high|xhigh|max)$/.exec(String(id || ''));
  if (!match || /orchestrator/.test(match[1])) return '';
  const name = match[1].split('-').map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
  return `Gemini ${name}, ${EFFORT[match[2]]}`;
}

/** Los tres del chat: los del primer modelo de la lista de recomendados que tengas. */
export function geminiPicks(models = []) {
  const has = (id) => models.some((model) => model.id === id);
  for (const family of ['gemini-helium', 'gemini-4-hydrogen', 'gemini-3.8-flash']) {
    const ids = ['low', 'medium', 'xhigh'].map((effort) => `${family}-${effort}`).filter(has);
    if (ids.length) return ids;
  }
  return [];
}
