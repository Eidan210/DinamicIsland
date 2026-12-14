// =============================================================================
//  renderer/modules/choice-pills.js — Un <select> corto como control segmentado
// -----------------------------------------------------------------------------
//  Para elegir entre pocas opciones (formato, calidad, tamaño) se ve mejor una
//  fila de píldoras que un desplegable de Windows. El <select> sigue siendo la
//  fuente de verdad: las píldoras lo cambian y lanzan su «change», así que el
//  resto del código no se entera. Si las opciones del <select> cambian, las
//  píldoras se vuelven a dibujar solas.
// =============================================================================

/** Lo que se dibuja: [{ value, label, selected }]. */
export function pillModel(options, value) {
  return Array.from(options || [], (option) => ({
    value: String(option.value),
    label: String(option.label ?? option.textContent ?? option.value).trim(),
    selected: String(option.value) === String(value),
  }));
}

/** Mueve la selección con las flechas (como un grupo de radio). */
export function nextIndex(current, key, count) {
  if (count <= 0) return -1;
  if (key === 'ArrowRight' || key === 'ArrowDown') return (current + 1) % count;
  if (key === 'ArrowLeft' || key === 'ArrowUp') return (current - 1 + count) % count;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return current;
}

export function attachChoicePills(select, { label = '' } = {}) {
  if (!select || select.dataset.pills === 'true') return null;
  select.dataset.pills = 'true';
  const group = document.createElement('div');
  group.className = 'choice-pills';
  group.setAttribute('role', 'radiogroup');
  if (label) group.setAttribute('aria-label', label);
  const thumb = document.createElement('span');
  thumb.className = 'choice-pills-thumb';
  thumb.setAttribute('aria-hidden', 'true');
  select.classList.add('choice-pills-source');
  select.tabIndex = -1;
  select.setAttribute('aria-hidden', 'true');
  select.after(group);

  function moveThumb(animate = true) {
    const active = group.querySelector('[aria-checked="true"]');
    group.dataset.animate = String(animate);
    if (!active) { thumb.style.opacity = '0'; return; }
    thumb.style.opacity = '1';
    thumb.style.width = `${active.offsetWidth}px`;
    thumb.style.transform = `translateX(${active.offsetLeft - 3}px)`;
  }

  function choose(value) {
    if (select.value === value) return;
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    render(true);
  }

  function render(animate = false) {
    const items = pillModel(select.options, select.value);
    const buttons = items.map((item) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'choice-pill';
      button.setAttribute('role', 'radio');
      button.setAttribute('aria-checked', String(item.selected));
      button.tabIndex = item.selected ? 0 : -1;
      button.dataset.value = item.value;
      button.textContent = item.label;
      button.disabled = select.disabled;
      button.addEventListener('click', () => choose(item.value));
      return button;
    });
    group.replaceChildren(thumb, ...buttons);
    group.hidden = items.length === 0;
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => moveThumb(animate));
  }

  group.addEventListener('keydown', (event) => {
    const buttons = [...group.querySelectorAll('.choice-pill')];
    const current = buttons.findIndex((button) => button === document.activeElement);
    const index = nextIndex(current, event.key, buttons.length);
    if (index === current || index < 0) return;
    event.preventDefault();
    choose(buttons[index].dataset.value);
    group.querySelectorAll('.choice-pill')[index]?.focus();
  });

  select.addEventListener('change', () => render(true));
  if (typeof MutationObserver === 'function') new MutationObserver(() => render(false)).observe(select, { childList: true, attributes: true, attributeFilter: ['disabled'] });
  // Al abrirse la fila (estaba oculta) las medidas eran 0: se recolocan.
  if (typeof ResizeObserver === 'function') new ResizeObserver(() => moveThumb(false)).observe(group);
  render(false);
  return { render };
}
