const TAU = Math.PI * 2;

/** Solución de un muelle amortiguado con velocidad inicial, en segundos. */
export function springState(seconds, { response = .5, damping = .72, position = 0, target = 1, velocity = 0 } = {}) {
  const time = Math.max(0, seconds);
  const omega = TAU / response;
  const offset = position - target;
  const decay = damping * omega;

  if (Math.abs(damping - 1) < .0001) {
    const slope = velocity + omega * offset;
    const envelope = Math.exp(-omega * time);
    const displacement = offset + slope * time;
    return { position: target + envelope * displacement, velocity: envelope * (slope - omega * displacement) };
  }

  if (damping > 1) {
    const split = omega * Math.sqrt(damping ** 2 - 1);
    const slow = -decay + split;
    const fast = -decay - split;
    const a = (velocity - fast * offset) / (slow - fast) * Math.exp(slow * time);
    const b = (offset - (velocity - fast * offset) / (slow - fast)) * Math.exp(fast * time);
    return { position: target + a + b, velocity: slow * a + fast * b };
  }

  const frequency = omega * Math.sqrt(1 - damping ** 2);
  const turn = frequency * time;
  const sine = Math.sin(turn);
  const cosine = Math.cos(turn);
  const slope = (velocity + decay * offset) / frequency;
  const envelope = Math.exp(-decay * time);
  const displacement = offset * cosine + slope * sine;
  return {
    position: target + envelope * displacement,
    velocity: envelope * (frequency * (-offset * sine + slope * cosine) - decay * displacement),
  };
}

/** Asienta el último tramo en el destino con una derivada continua. */
export function settledSpring(seconds, duration, options) {
  const target = options?.target ?? 1;
  if (seconds >= duration) return { position: target, velocity: 0 };
  const value = springState(seconds, options);
  const tail = Math.max(0, (seconds / duration - .8) / .2);
  if (!tail) return value;
  const remaining = 1 - tail ** 3 * (10 + tail * (-15 + 6 * tail));
  const remainingRate = -30 * tail ** 2 * (1 - tail) ** 2 / (.2 * duration);
  const displacement = value.position - target;
  return { position: target + displacement * remaining, velocity: value.velocity * remaining + displacement * remainingRate };
}

export function sampleSpring(progress, { response = .5, damping = .72, duration = 520, velocity = 0 } = {}) {
  return settledSpring(Math.max(0, Math.min(1, progress)) * duration / 1000, duration / 1000, { response, damping, velocity }).position;
}

const curves = new Map();

export function springEasing({ response = .5, damping = .72, duration = 520, velocity = 0 } = {}) {
  const key = `${response}/${damping}/${duration}/${velocity}`;
  if (curves.has(key)) return curves.get(key);
  const values = Array.from({ length: 33 }, (_, index) => Number(sampleSpring(index / 32, { response, damping, duration, velocity }).toFixed(4)));
  const curve = `linear(${values.join(', ')})`;
  if (curves.size >= 32) curves.delete(curves.keys().next().value);
  curves.set(key, curve);
  return curve;
}
