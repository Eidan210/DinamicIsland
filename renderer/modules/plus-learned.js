// =============================================================================
//  renderer/modules/plus-learned.js — «Memoria actualizada» (Premium)
// -----------------------------------------------------------------------------
//  Cuando Michi aprende algo de lo que cuentas en el chat, corrige un recuerdo
//  o lo olvida porque se lo pides, debajo de tu mensaje aparece una línea
//  discreta, como en los asistentes conocidos: qué cambió, «Deshacer» y
//  «Gestionar» para ver todo. La IA de tu equipo decide después de responder,
//  así que la línea llega un momento más tarde y abre su hueco con suavidad.
//  Todo vive en este PC (main/plus/know-me.js).
// =============================================================================

const SVG_NS = 'http://www.w3.org/2000/svg';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function icon(href) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'msg-learned-icon');
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', href);
  svg.append(use);
  return svg;
}

/** «Vive en Cali» al pasar a «Vive en Medellín» se queda en «Cali»: lo que empieza igual no se repite. */
function onlyDifferent(before, now) {
  const old = before.split(' ');
  const next = now.split(' ');
  let same = 0;
  while (same < old.length - 1 && old[same] === next[same]) same += 1;
  return old.slice(same).join(' ');
}

/** El texto de la línea: qué recordó, qué corrigió y qué olvidó. */
export function learnedSummary(learned) {
  const kept = (learned?.learned || []).map(fact => fact.text).filter(Boolean);
  const gone = (learned?.forgotten || []).map(fact => fact.text).filter(Boolean);
  const fixed = (learned?.updated || []).filter(fact => fact.text).map(fact => (fact.before ? `${fact.text} (antes: ${onlyDifferent(fact.before, fact.text)})` : fact.text));
  const title = kept.length || fixed.length ? 'Memoria actualizada' : 'Michi lo olvidó';
  const detail = [...fixed, ...kept, ...gone.map(text => `Olvidó: ${text}`)].join(' · ');
  return { title, detail };
}

/** La línea bajo tu mensaje. null si no aprendió, corrigió ni olvidó nada. */
export function learnedNode(learned) {
  const { title, detail } = learnedSummary(learned);
  if (!detail) return null;
  const plus = window.notch?.plus;
  const node = el('div', 'msg-learned');
  node.setAttribute('role', 'status');
  const copy = el('div', 'msg-learned-copy');
  copy.append(el('strong', 'msg-learned-title', title), el('span', 'msg-learned-text', detail));
  copy.title = detail;
  const actions = el('div', 'msg-learned-actions');
  if (learned?.undo && plus?.knowMeUndo) {
    const undo = el('button', 'msg-learned-btn', 'Deshacer');
    undo.type = 'button';
    undo.setAttribute('aria-label', `Deshacer: ${detail}`);
    undo.addEventListener('click', async () => {
      undo.disabled = true;
      const result = await plus.knowMeUndo(learned.undo).catch(() => null);
      if (result?.ok) {
        node.dataset.undone = '';
        copy.querySelector('.msg-learned-title').textContent = 'Quedó como estaba';
        undo.remove();
      } else undo.disabled = false;
    });
    actions.append(undo);
  }
  const manage = el('button', 'msg-learned-btn', 'Gestionar');
  manage.type = 'button';
  manage.addEventListener('click', () => window.dispatchEvent(new CustomEvent('michi:know-me-open')));
  actions.append(manage);
  node.append(icon('#i-sparkles'), copy, actions);
  return node;
}
