// =============================================================================
//  answer-reveal.js — La respuesta de la IA entra poco a poco y con su color
// -----------------------------------------------------------------------------
//  Cada palabra nueva aparece una tras otra, nace del color de la IA que
//  responde (Claude naranja, Gemini azul…) y se asienta en el color normal del
//  texto. Si la respuesta llega a trozos, solo se anima lo que llegó nuevo; si
//  llega de una vez, igual entra progresiva (como mucho en 1,2 s).
// =============================================================================

export const INK = { Claude: '#E8835A', Gemini: '#5B8CFF', ChatGPT: '#3FCF8E', Local: '#C8C8D2', 'Qwen3 local': '#C8C8D2', 'Gemini + Claude': '#B36BFF' };

function reducedMotion() {
  return document.documentElement.dataset.reduceMotion === 'true'
    || document.documentElement.dataset.animations === 'off'
    || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Envuelve en <span class="mi-ink"> las palabras que vienen después de `fromChars`
 * caracteres de texto visible, con un retraso escalonado.
 */
export function revealWords(root, fromChars = 0, ink = '', elapsedMs = 0) {
  if (!root || reducedMotion()) return;
  const color = ink || '#B36BFF';
  root.style.setProperty('--ink', color);
  root.style.setProperty('--ink-to', getComputedStyle(root).color);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n);
  let seen = 0;
  const fresh = [];
  for (const node of nodes) {
    const text = node.nodeValue || '';
    const start = seen;
    seen += text.length;
    if (seen <= fromChars || !text.trim()) continue;
    const keep = Math.max(0, fromChars - start);
    const frag = document.createDocumentFragment();
    if (keep) frag.append(text.slice(0, keep));
    for (const part of text.slice(keep).split(/(\s+)/)) {
      if (!part) continue;
      if (/^\s+$/.test(part)) { frag.append(part); continue; }
      const span = document.createElement('span');
      span.className = 'mi-ink';
      span.textContent = part;
      frag.append(span);
      fresh.push(span);
    }
    node.replaceWith(frag);
  }
  const step = fresh.length ? Math.min(32, 1200 / fresh.length) : 0;
  // si la misma respuesta se vuelve a pintar (por ejemplo al darle formato), sigue donde iba
  fresh.forEach((span, i) => span.style.setProperty('--d', `${Math.round(i * step - elapsedMs)}ms`));
}
