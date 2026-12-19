// =============================================================================
//  renderer/modules/voice-ribbons.js — Las cintas de luz del dictado
// -----------------------------------------------------------------------------
//  Cinco cintas de colores que se cruzan y crecen con tu voz, un hilo blanco
//  fino en el centro y unas chispitas que saltan cuando hablas, como en el
//  borrador. Se dibuja en un lienzo dentro de la onda del dictado y solo
//  mientras grabas (voice.js lo llama en su mismo reloj). El tamaño se lee
//  una vez y cuando cambia, nunca en cada cuadro.
// =============================================================================

const COLORS = ['255,154,60', '255,94,138', '179,107,255', '91,140,255', '54,209,230'];
const STEPS = 64;

export function createVoiceRibbons(container) {
  if (!container || typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
  const canvas = document.createElement('canvas');
  canvas.className = 'michi-voice-ribbons';
  canvas.setAttribute('aria-hidden', 'true');
  container.prepend(canvas);
  const ctx = canvas.getContext?.('2d');
  if (!ctx) return null;
  let width = 0;
  let height = 0;
  let ratio = 1;

  const measure = () => {
    ratio = Math.min(2, globalThis.devicePixelRatio || 1);
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    canvas.width = Math.max(1, Math.round(width * ratio));
    canvas.height = Math.max(1, Math.round(height * ratio));
  };
  if (typeof ResizeObserver === 'function') new ResizeObserver(measure).observe(canvas);

  function draw(level, now) {
    if (!width) measure();
    if (!width || !height) return;
    const t = now / 1000;
    const lvl = Math.max(0, Math.min(1, level));
    const cy = height / 2;
    const amp0 = height * 0.1;
    const ampK = height * 0.38;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.globalCompositeOperation = 'lighter';
    COLORS.forEach((color, i) => {
      const fq = 1.6 + i * 0.55;
      const sp = 2.2 + i * 0.9;
      const ph = i * 1.7;
      const amp = (amp0 + ampK * lvl) * (0.6 + 0.4 * Math.sin(t * (0.9 + i * 0.37) + i * 2.1) ** 2);
      const center = 0.5 + 0.18 * Math.sin(t * 0.7 + i * 1.3);
      const yAt = (u) => amp * Math.exp(-(((u - center) / 0.3) ** 2)) * Math.sin(u * Math.PI) * Math.sin(u * Math.PI * 2 * fq + t * sp + ph);
      ctx.beginPath();
      ctx.moveTo(0, cy);
      for (let k = 0; k <= STEPS; k++) { const u = k / STEPS; ctx.lineTo(u * width, cy - Math.abs(yAt(u))); }
      for (let k = STEPS; k >= 0; k--) { const u = k / STEPS; ctx.lineTo(u * width, cy + Math.abs(yAt(u)) * 0.85); }
      ctx.closePath();
      ctx.fillStyle = `rgba(${color},0.16)`;
      ctx.fill();
      ctx.beginPath();
      for (let k = 0; k <= STEPS; k++) { const u = k / STEPS; const y = cy + yAt(u); if (k) ctx.lineTo(u * width, y); else ctx.moveTo(0, y); }
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = `rgba(${color},0.55)`;
      ctx.stroke();
    });
    const core = ctx.createLinearGradient(0, 0, width, 0);
    core.addColorStop(0, 'rgba(255,255,255,0)');
    core.addColorStop(0.5, `rgba(255,255,255,${0.2 + 0.2 * lvl})`);
    core.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = core;
    ctx.fillRect(0, cy - 0.6, width, 1.2);
    for (let i = 0; i < 9; i++) {
      const p = (t * 0.8 + i * 0.37) % 1;
      const u = ((i * 0.618) % 1) * 0.8 + 0.1;
      const side = i % 2 ? -1 : 1;
      ctx.globalAlpha = Math.sin(p * Math.PI) * lvl * 0.45;
      ctx.fillStyle = `rgb(${COLORS[i % COLORS.length]})`;
      ctx.beginPath();
      ctx.arc(u * width + Math.sin(p * 4 + i) * 3, cy + side * (height * 0.12 + p * height * 0.36 * lvl), 1.1 + (1 - p) * 0.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  function clear() {
    if (width) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }

  return { draw, clear };
}
