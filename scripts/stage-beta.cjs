'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { build, version } = require('../package.json');

const root = path.resolve(__dirname, '..');
const name = build.win.artifactName
  .replace('${version}', version)
  .replace('${arch}', 'x64')
  .replace('${ext}', 'exe');
const source = path.join(root, 'out', 'installer-release', name);
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
fs.copyFileSync(source, path.join(root, 'dist', name));
fs.copyFileSync(source, path.join(root, 'landing', 'assets', name));
console.log(`Instalador disponible en landing/assets/${name}`);
