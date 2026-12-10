'use strict';

// Electron y la web reproducen el CSS generado a partir de Motion y Anime.js.
const fs = require('node:fs');
const path = require('node:path');
const { spring } = require('motion-dom');
const { stagger } = require('animejs/utils');

const profiles = {
  '--spring-arrival': { duration: 390, bounce: .20 },
  '--spring-response': { duration: 290, bounce: .27 },
};
const islandProfiles = {
  '--spring-sheet': { duration: 375, bounce: .13 },
  '--spring-mark': { duration: 340, bounce: .30 },
};
const intervals = 32;
function springTokens(springs) {
  return Object.entries(springs).map(([name, profile]) => {
    const curve = spring({ ...profile, keyframes: [0, 1] });
    const stops = Array.from({ length: intervals + 1 }, (_, index) =>
      Number(curve.next(profile.duration * index / intervals).value.toFixed(4)));
    return `  ${name}: linear(${stops.join(', ')});`;
  }).join('\n');
}

function writeCurves(folder, springs, source, extra = '') {
  const css = `/* Generado con npm run motion:curves (${source}). */\n:root {\n${springTokens(springs)}\n}\n${extra}`;
  fs.writeFileSync(path.join(__dirname, '..', folder, 'motion-curves.css'), css);
}

const rows = Array.from({ length: 6 }, () => ({}));
const delay = stagger([34, 134], { ease: 'out(2)' });
const rowDelays = rows.map(delay).map((ms, index) =>
  `:is(.coucou-more-menu, .notices-list, .outputs-list) > :nth-child(${index + 1}) { --sheet-row-delay: ${ms}ms; }`);
const groups = ['start', 'center', 'end'].map(name => ({ name }));
const groupDelay = stagger([42, 112], { ease: 'out(2)', from: 'center' });
const headerDelays = groups.map(groupDelay).map((ms, index) =>
  `.topbar-${groups[index].name} { --topbar-open-delay: ${ms}ms; }`);
writeCurves('landing', profiles, 'Motion');
writeCurves('renderer', { ...profiles, ...islandProfiles }, 'Motion y Anime.js', `\n${[...rowDelays, ...headerDelays].join('\n')}\n`);
