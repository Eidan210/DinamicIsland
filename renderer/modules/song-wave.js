// =============================================================================
//  renderer/modules/song-wave.js — Silueta continua de canción e insignia de app
// =============================================================================

function hashString(input) {
  let hash = 2166136261;
  const text = String(input || 'Notch · Música');
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0 || 1;
}

function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function fmt(value) {
  return value.toFixed(4);
}

/**
 * Genera una silueta SVG continua (objectBoundingBox [0..1]) determinista
 * por canción, con base horizontal plana abajo y crestas orgánicas suaves arriba.
 */
/** Muestrea las crestas normalizadas [0.20..0.94] de la silueta de una canción. */
export function sampleSongWave(seedText, samples = 30) {
  const count = Math.max(8, samples);
  const rand = mulberry32(hashString(seedText));
  const phaseA = rand() * Math.PI * 2;
  const phaseB = rand() * Math.PI * 2;
  const raw = [];

  for (let i = 0; i < count; i += 1) {
    const t = i / (count - 1);
    const contour = 0.5 + 0.22 * Math.sin(t * Math.PI * 3.2 + phaseA) + 0.14 * Math.cos(t * Math.PI * 7.1 + phaseB);
    const detail = (rand() - 0.5) * 0.48;
    const edgeTaper = 0.72 + 0.28 * Math.sin(t * Math.PI);
    raw.push(clamp((contour + detail) * edgeTaper, 0.2, 0.94));
  }

  // Dos pasadas suaves para lograr crestas continuas tipo montaña sin picos bruscos.
  let smooth = raw.slice();
  for (let pass = 0; pass < 2; pass += 1) {
    smooth = smooth.map((val, idx, arr) => {
      const prev = arr[Math.max(0, idx - 1)];
      const next = arr[Math.min(arr.length - 1, idx + 1)];
      return prev * 0.24 + val * 0.52 + next * 0.24;
    });
  }
  return smooth;
}

/** Convierte muestras [0..1] en un path SVG Catmull-Rom, con ondulación opcional tipo ola. */
export function formatSongWavePath(samplesArray, { phase = 0, ripple = 0 } = {}) {
  const smooth = Array.isArray(samplesArray) && samplesArray.length >= 2 ? samplesArray : [0.44, 0.52];
  const count = smooth.length;
  const maxY = ripple ? 0.82 : 0.78;

  const pts = smooth.map((amp, idx) => {
    const t = idx / (count - 1);
    let delta = 0;
    if (ripple > 0) {
      const swell = Math.sin(t * Math.PI * 2.6 - phase) * 0.65
        + Math.cos(t * Math.PI * 4.4 - phase * 1.35) * 0.35;
      const taper = 0.28 + 0.72 * Math.sin(t * Math.PI);
      delta = swell * ripple * taper;
    }
    return {
      x: t,
      y: clamp(1 - (amp + delta), 0.06, maxY),
    };
  });

  let d = `M 0 1 L 0 ${fmt(pts[0].y)}`;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = clamp(p1.y + (p2.y - p0.y) / 6, 0.04, 0.86);
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = clamp(p2.y - (p3.y - p1.y) / 6, 0.04, 0.86);
    d += ` C ${fmt(cp1x)} ${fmt(cp1y)} ${fmt(cp2x)} ${fmt(cp2y)} ${fmt(p2.x)} ${fmt(p2.y)}`;
  }
  return `${d} L 1 1 Z`;
}

export function buildSongWavePath(seedText, samples = 30) {
  return formatSongWavePath(sampleSongWave(seedText, samples));
}

/** Resuelve la insignia de app para la esquina inferior derecha de la carátula. */
export function resolveMediaAppBadge(appName = '') {
  const lower = String(appName || '').trim().toLowerCase();
  if (!lower) return { app: 'music', href: '#i-app-music', label: 'Música' };
  if (lower.includes('spotify')) return { app: 'spotify', href: '#i-app-spotify', label: 'Spotify' };
  if (lower.includes('apple')) return { app: 'apple-music', href: '#i-app-apple-music', label: 'Apple Music' };
  if (lower.includes('youtube') || lower.includes('yt music')) return { app: 'youtube', href: '#i-app-youtube', label: appName };
  if (lower.includes('vlc')) return { app: 'vlc', href: '#i-app-vlc', label: 'VLC' };
  if (lower.includes('tidal')) return { app: 'tidal', href: '#i-app-music', label: 'Tidal' };
  if (lower.includes('deezer')) return { app: 'deezer', href: '#i-app-music', label: 'Deezer' };
  if (/chrome|edge|firefox|brave|opera|browser|arc/.test(lower)) {
    return { app: 'browser', href: '#i-app-browser', label: appName };
  }
  return { app: 'music', href: '#i-app-music', label: appName };
}
