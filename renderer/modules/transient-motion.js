import { springEasing } from './spring.js';

// Each cue gives spatial motion and readability separate curves. The text
// settles early in opacity while the surface is still finding its position.
const cues = {
  header:    { y: -7, scale: '.98 1', duration: 300, response: .28, damping: .82 },
  editor:    { y: 16, scale: '.985 .938', duration: 430, delay: 48, response: .40, damping: .8 },
  mode:      { y: 4, scale: '.976 .98', duration: 365, response: .36, damping: .82 },
  label:     { y: 8, scale: '1', duration: 305, response: .28, damping: .82 },
  signal:    { y: 1, scale: '.8 .86', duration: 345, response: .25, damping: .69 },
  result:    { y: 15, scale: '.99 .946', duration: 430, delay: 64, response: .40, damping: .8 },
  action:    { y: 7, scale: '.91 .94', duration: 310, delay: 96, stagger: 28, response: .28, damping: .75 },
  cover:     { y: 4, scale: '.89 .92', duration: 470, response: .40, damping: .72 },
  transport: { y: 5, scale: '.961 .94', duration: 330, delay: 106, response: .28, damping: .82 },
};

export function transientCue(role, { x = 0, tilt = 0, index = 0 } = {}) {
  const { y, scale, duration, response, damping, delay = 0, stagger = 0 } = cues[role];
  return {
    frames: [
      { translate: `${x}px ${y}px`, scale, rotate: `${tilt}deg`, easing: springEasing({ response, damping, duration }) },
      { translate: '0 0', scale: '1', rotate: '0deg' },
    ],
    opacity: [{ opacity: .35 }, { opacity: 1 }],
    options: { duration, delay: delay + stagger * Math.min(index, 5), fill: 'backwards' },
  };
}
