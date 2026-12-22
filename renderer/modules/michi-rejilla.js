// =============================================================================
//  renderer/modules/michi-rejilla.js — Tarjetas en filas para el panel dibujado
// -----------------------------------------------------------------------------
//  Lo usan el Portapapeles y la Bandeja (michi-portapapeles.js, michi-bandeja.js):
//    • cada tarjeta va a su sitio con un muelle (al copiar algo, las demás se
//      corren en vez de saltar) y las nuevas entran una detrás de otra;
//    • la rueda mueve la lista y, al soltarla, queda en una fila entera.
//  Solo cuentas, sin página ni lienzo, para poder probarlo con Node.
//
//  `t` es siempre el reloj del dibujo (isl.t), que va por detrás del reloj del
//  sistema: mezclarlos dejaba las tarjetas invisibles hasta que se alcanzaban.
// =============================================================================

const CASCADE = 0.05; // s entre una tarjeta y la siguiente al entrar
const CASCADE_MAX = 6;
const SNAP_MS = 140; // sin rueda este rato: la lista se acomoda en una fila entera
const NOTCH = 100; // lo que mueve una muesca de la rueda (deltaY): una fila

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

/** Acerca s ({ x, v }) a su sitio con un muelle; en pasos cortos, para que un cuadro lento no lo dispare. */
export function pull(s, target, dt, k = 260, z = 0.82) {
  const n = Math.max(1, Math.ceil(dt / 0.012));
  const h = dt / n;
  const c = 2 * z * Math.sqrt(k);
  for (let i = 0; i < n; i++) {
    s.v += ((target - s.x) * k - s.v * c) * h;
    s.x += s.v * h;
  }
  if (Math.abs(target - s.x) < 1e-3 && Math.abs(s.v) < 1e-2) { s.x = target; s.v = 0; }
  return s.x;
}

/** La fila entera más cercana, hacia donde ibas (un empujón pequeño también cuenta). */
export function snapTo(value, step, dir = 0) {
  const lines = value / step;
  if (dir > 0) return Math.ceil(lines - 0.2) * step;
  if (dir < 0) return Math.floor(lines + 0.2) * step;
  return Math.round(lines) * step;
}

/**
 * @param {{ cols: number, step: number, visible: number }} size  cols: tarjetas por fila ·
 *   step: de una fila a la siguiente (px) · visible: filas que se ven a la vez
 */
export function createGrid({ cols, step, visible }) {
  const slots = new Map(); // id → { x, y (muelles, en columnas y filas), born }
  const scroll = { y: 0, target: 0, max: 0, wheelAt: 0, dir: 0 };

  return {
    slots,
    scroll,

    /** Se abre la sección: las tarjetas vuelven a entrar y la lista empieza arriba. */
    open() {
      slots.clear();
      this.top();
      scroll.y = 0;
    },

    /** Vuelve arriba (con su muelle). */
    top() {
      scroll.target = 0;
      scroll.wheelAt = 0;
    },

    /** Pone cada tarjeta en su sitio y mueve la lista. Una vez por cuadro. */
    place(ids, t, dt, { still = false, now = performance.now() } = {}) {
      const keep = new Set(ids);
      for (const id of slots.keys()) if (!keep.has(id)) slots.delete(id);
      let arriving = 0;
      ids.forEach((id, i) => {
        const col = i % cols;
        const row = Math.floor(i / cols);
        const slot = slots.get(id);
        if (!slot) {
          const born = still ? -Infinity : t + Math.min(arriving++, CASCADE_MAX) * CASCADE;
          slots.set(id, { x: { x: col, v: 0 }, y: { x: row, v: 0 }, born });
        } else if (still) {
          slot.x = { x: col, v: 0 };
          slot.y = { x: row, v: 0 };
          slot.born = -Infinity;
        } else {
          pull(slot.x, col, dt, 230, 0.86);
          pull(slot.y, row, dt, 230, 0.86);
        }
      });
      scroll.max = Math.max(0, (Math.ceil(ids.length / cols) - visible) * step);
      if (scroll.wheelAt && now - scroll.wheelAt >= SNAP_MS) {
        scroll.wheelAt = 0;
        scroll.target = snapTo(scroll.target, step, scroll.dir);
      }
      scroll.target = clamp(scroll.target, 0, scroll.max);
      if (still || Math.abs(scroll.target - scroll.y) < 0.2) scroll.y = scroll.target;
      else scroll.y += (scroll.target - scroll.y) * (1 - Math.exp(-dt * 16));
    },

    /** Cuánto lleva dentro esa tarjeta: 0 = aún no entra, 1 = ya está. */
    entered(id, t, seconds = 0.5) {
      const slot = slots.get(id);
      return slot ? clamp((t - slot.born) / seconds, 0, 1) : 0;
    },

    /** La rueda (o dos dedos). Devuelve si la usó. */
    wheel(dy, now = performance.now()) {
      if (!dy || scroll.max <= 0) return false;
      scroll.target = clamp(scroll.target + (dy * step) / NOTCH, 0, scroll.max);
      scroll.dir = Math.sign(dy);
      scroll.wheelAt = now;
      return true;
    },

    /** Mueve la lista lo justo para que se vea la tarjeta número `index`. */
    reveal(index) {
      const line = Math.floor(index / cols) * step;
      const last = line - (visible - 1) * step;
      scroll.wheelAt = 0;
      if (line < scroll.target) scroll.target = line;
      else if (last > scroll.target) scroll.target = last;
    },
  };
}

export { SNAP_MS };
