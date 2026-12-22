// =============================================================================
//  renderer/modules/plus-commits.js — La racha de GitHub en la isla (Premium)
// -----------------------------------------------------------------------------
//  El proceso principal (main/plus/commits.js) cuenta los commits con git, en
//  este equipo. Aquí se ponen en palabras para el dibujo: el cuadrito junto a la
//  hora, la tarjeta al dejar el puntero sobre él, el aviso de la noche y la de cada
//  commit (vendor/michi-isla.js: «rachaAbierta», «rachaAviso», «commitNuevo»).
// =============================================================================

import { state } from './state.js';
import { showCommitNote } from './notices.js';
import { refreshLienzo } from './michi-lienzo.js';

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const FIRST_MS = 4600; // el que sube la racha se queda un poco más
const NEXT_MS = 3400;

/** Lo que cuenta el proceso principal → lo que dibuja la isla (null: sin carpetas o apagada). */
export function streakData(view) {
  if (!view?.show) return null;
  const { today, days, heat, repo, more, last } = view;
  return {
    show: true, today, days, heat: heat || [], last: last || null,
    sub: today ? `Hoy: ${count(today, 'commit', 'commits')} en ${repo}${more ? ` y ${more} más` : ''}` : 'Hoy aún no hay commits',
  };
}

/** La tarjeta de un commit. El título se lee en voz alta (lectores de pantalla): el dibujo pone el mensaje del commit. */
export function commitNote(card) {
  const title = card.first ? `${card.atNight ? 'Racha salvada' : 'Racha'}: ${count(card.days, 'día', 'días')}` : `${count(card.today, 'commit', 'commits')} hoy`;
  return { title, text: [card.last?.title, card.last?.repo].filter(Boolean).join(' · ') };
}

export function initPlusCommits() {
  const plus = window.notch?.plus;
  if (!plus?.commits) return;
  const take = (view) => {
    state.commits = streakData(view);
    refreshLienzo();
  };
  plus.onCommits(take);
  plus.onCommitsSaved((view) => {
    take(view);
    if (!state.commits || state.isExpanded || state.aiQuickOpen) return;
    state.commitCard = { ...state.commits, first: view.first === true, atNight: view.atNight === true };
    showCommitNote(commitNote(state.commitCard), state.commitCard.first ? FIRST_MS : NEXT_MS);
  });
  plus.commits().then(take).catch(() => {});
}
