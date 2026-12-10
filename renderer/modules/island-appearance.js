export function getClosedIslandContent(settings) {
  const content = settings.closedIslandContent;
  if (['mascot', 'clock', 'date', 'both'].includes(content)) return content;
  return settings.islandClock === false ? 'mascot' : 'both';
}

export function createClosedDateFormatter(locale = 'es-ES') {
  const options = { weekday: 'short', day: 'numeric', month: 'short' };
  try {
    return new Intl.DateTimeFormat(locale, options);
  } catch {
    return new Intl.DateTimeFormat('es-ES', options);
  }
}

export function applyIslandPlacement(root, settings) {
  const style = ['notch', 'floating', 'attached'].includes(settings.islandStyle) ? settings.islandStyle : 'notch';
  const dockIdle = String(settings.dockWhenMinimized !== false);
  const closedContent = getClosedIslandContent(settings);
  if (root.dataset.islandStyle !== style) root.dataset.islandStyle = style;
  if (root.dataset.dockIdle !== dockIdle) root.dataset.dockIdle = dockIdle;
  if (root.dataset.closedContent !== closedContent) root.dataset.closedContent = closedContent;
  const gap = `${settings.topGap ?? 8}px`;
  if (root.style.getPropertyValue('--top-gap') !== gap) root.style.setProperty('--top-gap', gap);
}
