// Three little game worlds, drawn in the character's native SVG coordinates.
// Parts move only when clawd.js advances the existing shared animation clock.
export function initGamingScene(host) {
  const all = host.querySelector('.clawd-all');
  if (!all) return;
  const doc = host.ownerDocument;
  const node = (name, attrs, parent) => {
    const el = doc.createElementNS('http://www.w3.org/2000/svg', name);
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
    parent?.appendChild(el);
    return el;
  };
  const g = node('g', { class: 'clawd-gaming', 'aria-hidden': 'true' }, all);
  const monitor = node('g', { class: 'gaming-monitor', transform: 'translate(-1.5 -1.5) scale(1.07)' }, g);
  node('path', { class: 'gaming-rig-stand', d: 'M27.5 5v3m-3 0h6M0 10v2m35-2v2' }, g);
  node('rect', { class: 'gaming-rig', x: 20.5, y: -6.8, width: 16, height: 12, rx: .9 }, monitor);
  node('rect', { class: 'gaming-screen-glass', x: 21.3, y: -6, width: 14.4, height: 9.9, rx: .3 }, monitor);
  const world = node('g', { class: 'gaming-screen-world' }, monitor);
  node('circle', { class: 'gaming-screen-moon', cx: 32, cy: -3.8, r: 1.05 }, world);
  node('path', { class: 'gaming-screen-mountain', d: 'M21.5 2 25-1.5l2 2 3-3 5.3 4.5v1.5H21.5Z' }, world);
  node('path', { class: 'gaming-screen-floor', d: 'M21.5 2h14v1.7h-14Z' }, world);
  node('path', { class: 'gaming-screen-target', d: 'M27-2v1m0 2v1m-2-2h1m2 0h1M26.3-.7h1.4V.7h-1.4Z' }, world);
  node('path', { class: 'gaming-screen-hud', d: 'M22.3-4.9h3.6m-3.6 1h2.2m9.4-.9h.6m-1.7 0h.5' }, monitor);
  node('path', { class: 'gaming-led-strip', d: 'M22 4.6h12.5' }, monitor);
  node('rect', { class: 'gaming-desk', x: -1, y: 9.8, width: 40, height: .95, rx: .35 }, g);
  node('path', { class: 'gaming-led-strip', d: 'M0 10.55h38.5' }, g);
  node('path', { class: 'gaming-keyboard', d: 'M22.4 8.3h9.3l1 1.3H21.4l1-1.3Z' }, g);
  node('path', { class: 'gaming-screen-hud', d: 'M23 8.95h.7m1 0h.7m1 0h2.15m1 0h.7m1 0h.7' }, g);
  node('rect', { class: 'gaming-rig gaming-tower', x: 36.9, y: 4.3, width: 2.6, height: 5.4, rx: .45 }, g);
  node('path', { class: 'gaming-tower-lights', d: 'M37.65 6h1.1m-1.1 1.3h1.1m-1.1 1.3h1.1' }, g);
  const arcade = node('g', { class: 'gaming-arcade' }, monitor);
  node('path', { d: 'M21.6-4.2H35l-.4 7.9H22Z', class: 'gaming-arcade-screen' }, arcade);
  const ship = node('path', { class: 'gaming-pixel-ship', d: 'M26.5 1.5h1v-1h1v1h1v1h-3Z' }, arcade);
  for (const [x, y] of [[24,-2.2],[27,-2.2],[30,-2.2],[33,-2.2],[25.5,-.4],[28.5,-.4],[31.5,-.4]]) {
    node('path', { class: 'gaming-star', d: `M${x} ${y}h.7v.8h-.7Z` }, arcade);
  }
  const trophy = node('g', { class: 'gaming-trophy' }, monitor);
  node('path', { d: 'M26-4h5v3c0 3-5 3-5 0Zm0 .6h-1.5V-2c0 1.5 1 2 2 2m4.5-3.4h1.5V-2c0 1.5-1 2-2 2m-2 2v1.5m-2 0h4' }, trophy);
  const confetti = node('path', { class: 'gaming-confetti', d: 'm21.8-3 .4-.6m1 3-.5-.5m10.9-2 .5.7m.6 2.6-.6.5M25-5.2l.4.3m5.3-.7-.3.6' }, monitor);
  const controller = node('g', { class: 'gaming-controller' }, g);
  node('path', { d: 'M6 5.7h6.5l1.7 1.1 1.1 3.4c.2.8-.8 1.3-1.4.7l-2-1.8H7.3l-2 1.8c-.6.6-1.6.1-1.4-.7L5 6.8Z' }, controller);
  node('path', { class: 'gaming-controller-grip', d: 'm5.6 8-1.1 2.4.5.1 2-1.9Zm7.1 0 1.1 2.4-.5.1-2-1.9Z' }, controller);
  node('path', { class: 'gaming-dpad', d: 'M6.5 6.5h.7v.7h.7v.7h-.7v.7h-.7v-.7h-.7v-.7h.7Z' }, controller);
  node('circle', { class: 'gaming-key', cx: 12, cy: 6.9, r: .3 }, controller);
  node('circle', { class: 'gaming-key gaming-key-alt', cx: 12.9, cy: 7.6, r: .3 }, controller);
  node('circle', { class: 'gaming-key', cx: 11.2, cy: 7.6, r: .3 }, controller);
  node('circle', { class: 'gaming-key gaming-key-alt', cx: 12, cy: 8.3, r: .3 }, controller);
  node('path', { class: 'gaming-led-strip', d: 'M8.7 6.5h1.2' }, controller);
  return { controller, ship, trophy, confetti };
}
