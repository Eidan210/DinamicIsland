import { sampleSpring } from './spring.js';

const SETTLED = Object.freeze({ x: 0, y: 0, scaleX: 1, scaleY: 1, opacity: 1 });
const clamp = value => Math.min(1, Math.max(0, value));
const mix = (from, to, fraction) => from + (to - from) * fraction;
const out = value => 1 - (1 - value) ** 3;
const fields = Object.keys(SETTLED);

const PAN = { response: .40, damping: .80, duration: 415 };
const PANEL_EXIT_MS = 160;
const PANEL_OVERLAP_MS = 42;
const MOVE_INDICATOR_MS = 345;

function frame(pose, offset) {
  return {
    offset,
    translate: `${pose.x}px ${pose.y}px`,
    scale: `${pose.scaleX} ${pose.scaleY}`,
    opacity: pose.opacity,
  };
}

// Playback and handoff sampling use the same offsets. Retargets therefore read
// the exact rendered transform with no style or layout measurement.
function track(duration, poseAt, marks = []) {
  const count = Math.ceil(duration / 14);
  const times = [...new Set([0, ...marks, ...Array.from({ length: count }, (_, i) => duration * (i + 1) / count)])]
    .filter(time => time >= 0 && time <= duration)
    .sort((a, b) => a - b);
  const poses = times.map(poseAt);
  const keyframes = poses.map((pose, index) => frame(pose, times[index] / duration));

  function at(elapsed) {
    if (!elapsed || elapsed < 0) return poses[0];
    if (elapsed >= duration) return poses.at(-1);
    const to = times.findIndex(time => time >= elapsed);
    const from = to - 1;
    const fraction = (elapsed - times[from]) / (times[to] - times[from]);
    return Object.fromEntries(fields.map(key => [key, mix(poses[from][key], poses[to][key], fraction)]));
  }

  return { keyframes, duration, at };
}

export function planPanelHandoff(direction, previous = SETTLED, returning) {
  const delay = returning ? 0 : Math.round((PANEL_EXIT_MS - PANEL_OVERLAP_MS) * clamp(previous.opacity));
  const origin = returning ?? { x: 29 * direction, y: 12, scaleX: .965, scaleY: .94, opacity: 0 };
  const outDuration = Math.round(mix(75, PANEL_EXIT_MS, clamp(previous.opacity)));
  const departureX = previous.x + -18 * direction;
  const departureY = previous.y - 9;
  const exit = track(outDuration, time => {
    const t = time / outDuration;
    const pull = t * t;
    return {
      x: mix(previous.x, departureX, pull), y: mix(previous.y, departureY, pull),
      scaleX: mix(previous.scaleX, .965, pull), scaleY: mix(previous.scaleY, .96, pull),
      opacity: previous.opacity * (1 - pull),
    };
  });
  const entry = track(delay + PAN.duration, time => {
    const elapsed = Math.max(0, time - delay);
    const spring = sampleSpring(elapsed / PAN.duration, PAN);
    return {
      x: mix(origin.x, 0, spring), y: mix(origin.y, 0, spring),
      scaleX: mix(origin.scaleX, 1, spring), scaleY: mix(origin.scaleY, 1, spring),
      opacity: mix(origin.opacity, 1, out(clamp(elapsed / 255))),
    };
  }, [delay, delay + 255]);

  return { direction, delay, entry, exit, returning: Boolean(returning) };
}

export function planTabMarker(from, to) {
  const distance = to.x + to.width / 2 - (from.x + from.width / 2);
  const direction = Math.sign(distance);
  const stretch = Math.min(Math.abs(distance) * .2, 22);
  const shape = { response: .39, damping: .92, duration: MOVE_INDICATOR_MS };

  return track(MOVE_INDICATOR_MS, time => {
    const t = time / MOVE_INDICATOR_MS;
    const glide = clamp(sampleSpring(t, shape));
    const belly = t === 0 || t === 1 ? 0 : Math.sin(t * Math.PI) ** 2;
    const extra = stretch * belly;
    const width = mix(from.width, to.width, glide) + extra;
    return {
      x: mix(from.x, to.x, glide) - (direction < 0 ? extra : 0), y: 0,
      scaleX: width / to.width, scaleY: mix(from.vertical ?? 1, 1, glide) - .115 * belly,
      opacity: 1,
    };
  }, [MOVE_INDICATOR_MS / 2]);
}

export function planPanelPiece(pose, { response = .36, damping = .82, duration = 355 } = {}) {
  const spring = { response, damping, duration };
  const finish = { ...SETTLED, opacity: pose.opacity === undefined ? undefined : 1 };
  const keyframes = Array.from({ length: 17 }, (_, i) => {
    const t = i / 16;
    const progress = sampleSpring(t, spring);
    const current = Object.fromEntries(fields.map(key => [key, mix(pose[key] ?? SETTLED[key], SETTLED[key], progress)]));
    const keyframe = frame({ ...current, opacity: pose.opacity === undefined ? undefined : mix(pose.opacity, 1, out(t)) }, t);
    if (keyframe.opacity === undefined) delete keyframe.opacity;
    return keyframe;
  });
  keyframes[16] = frame(finish, 1);
  if (finish.opacity === undefined) delete keyframes[16].opacity;
  return { keyframes, duration };
}
