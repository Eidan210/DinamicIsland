// =============================================================================
//  renderer/modules/plus-learned.js — «Memoria actualizada» (Premium)
// -----------------------------------------------------------------------------
//  Cuando Michi aprende algo de lo que cuentas en el chat (o lo olvida porque
//  se lo pides), debajo de tu mensaje aparece una línea discreta, como en los
//  asistentes conocidos: qué recordó, «Deshacer» y «Gestionar» para ver todo.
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

/** El texto de la línea: qué recordó y qué olvidó. */
export function learnedSummary(learned) {
  const kept = (learned?.learned || []).map(fact => fact.text).filter(Boolean);
  const gone = (learned?.forgotten || []).map(fact => fact.text).filter(Boolean);
  const title = kept.length ? 'Memoria actualizada' : 'Michi lo olvidó';
  const detail = [...kept, ...gone.map(text => `Olvidó: ${text}`)].join(' · ');
  return { title, detail };
}

/** La línea bajo tu mensaje. null si no aprendió ni olvidó nada. */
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
  const ids = (learned?.learned || []).map(fact => fact.id).filter(Boolean);
  if (ids.length && plus?.knowMeForget) {
    const undo = el('button', 'msg-learned-btn', 'Deshacer');
    undo.type = 'button';
    undo.setAttribute('aria-label', `No recordar: ${detail}`);
    undo.addEventListener('click', async () => {
      undo.disabled = true;
      const results = await Promise.all(ids.map(id => plus.knowMeForget(id).catch(() => null)));
      if (results.some(result => result?.ok)) {
        node.dataset.undone = '';
        copy.querySelector('.msg-learned-title').textContent = 'No lo recordará';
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
