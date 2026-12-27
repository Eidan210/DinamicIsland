'use strict';

// Michi no trae datos de nadie: ni ciudad ni cuenta atrás. Y quien ya la usaba conserva las suyas.
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
let dir;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'michi-fabrica-')); });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

/** Arranca como lo hace main.js, con esa carpeta de configuración, y devuelve lo que queda. */
function start(saved) {
  const file = path.join(dir, 'config', 'settings.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (saved !== undefined) fs.writeFileSync(file, typeof saved === 'string' ? saved : JSON.stringify(saved));
  const out = execFileSync(process.execPath, ['-e', `
    const Module = require('node:module'); const load = Module._load;
    Module._load = function (id, ...rest) { return id === 'electron' ? { app: { isPackaged: true, getPath: () => ${JSON.stringify(dir)}, commandLine: { hasSwitch: () => false } } } : load.call(this, id, ...rest); };
    process.resourcesPath = ${JSON.stringify(path.join(dir, 'recursos'))};
    const config = require(${JSON.stringify(path.join(ROOT, 'main', 'config.js'))});
    console.warn = console.log = () => {};
    config.keepOldDefaultsOnce(); config.applyDraftLookOnce(); config.keepOldDefaultsOnce();
    const s = config.loadSettings();
    process.stdout.write(JSON.stringify([s.countdownTitle, s.countdownDate, s.weatherCity, s.weatherLat, s]));`], { encoding: 'utf8' });
  const values = JSON.parse(out.slice(out.indexOf('["')));
  return { settings: values.pop(), values, file };
}

test('una instalación nueva sale sin ciudad ni cuenta atrás', () => {
  assert.deepEqual(start().values, ['', '', '', null]);
});

test('quien ya usaba Michi conserva lo que tenía, también lo que nunca llegó a guardarse', () => {
  assert.deepEqual(start({ michiRedesignLook: 1, scale: 100 }).values, ['Fin de Campuslands', '2026-12-31', 'Bucaramanga', 7.1193]);
  assert.deepEqual(start({ michiRedesignLook: 1, michiEmptyDefaults: 0, weatherCity: 'Floridablanca', weatherLat: 7.06, weatherLon: -73.09, countdownTitle: 'Vacaciones', countdownDate: '2027-01-05' }).values, ['Vacaciones', '2027-01-05', 'Floridablanca', 7.06]);
});

const tastes = ({ geminiModel, geminiCli, worldClockCities, aiUseComputer }) => ({ geminiModel, geminiCli, worldClockCities, aiUseComputer });

test('una instalación nueva no trae los gustos de nadie y «Usar mi PC» viene apagado', () => {
  assert.deepEqual(tastes(start().settings), { geminiModel: '', geminiCli: 'auto', worldClockCities: [], aiUseComputer: false });
  assert.match(fs.readFileSync(path.join(ROOT, 'renderer/index.html'), 'utf8'), /id="chat-computer" type="checkbox" switch \/>/);
  const { extraResources } = require('../package.json').build;
  assert.deepEqual(extraResources.find((r) => r.from === 'config').filter, ['links.json'], 'el instalador no lleva tu settings.json');
});

test('quien ya usaba Michi conserva su IA, sus relojes y «Usar mi PC» como estaban', () => {
  const old = { geminiModel: 'gemini-4-helium-xhigh', geminiCli: 'agy', worldClockCities: ['America/Bogota', 'Europe/Madrid'], aiUseComputer: true };
  assert.deepEqual(tastes(start({ michiRedesignLook: 1 }).settings), old);
  assert.deepEqual(tastes(start({ michiEmptyDefaults: 1, countdownTitle: '' }).settings), old, 'también desde la etapa 1');
  const chosen = { geminiModel: 'gemini-3-pro', geminiCli: 'gemini', worldClockCities: ['Asia/Tokyo'], aiUseComputer: false };
  assert.deepEqual(tastes(start({ michiRedesignLook: 1, michiEmptyDefaults: 1, ...chosen }).settings), chosen, 'lo elegido no se toca');
  assert.equal(start({ michiRedesignLook: 1, michiEmptyDefaults: 1, michiCleanDefaults: 1 }).settings.aiUseComputer, false, 'pasa una sola vez');
});

test('si luego lo borras, no vuelve; y un archivo mal escrito no se toca', () => {
  assert.deepEqual(start({ michiRedesignLook: 1, michiEmptyDefaults: 1, countdownTitle: '', weatherCity: '' }).values, ['', '', '', null]);
  const { file } = start('{ "scale": 100, ');
  assert.equal(fs.readFileSync(file, 'utf8'), '{ "scale": 100, ');
});

test('los textos dicen Ajustes, no «la Casa», y ninguno lleva datos personales', () => {
  const files = execFileSync('git', ['ls-files', 'main', 'renderer', 'main.js', 'preload.js'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter((f) => /\.(js|html)$/.test(f) && !f.includes('vendor'));
  const old = [];
  for (const file of files) {
    fs.readFileSync(path.join(ROOT, file), 'utf8').split('\n').forEach((line, i) => {
      const code = line.trim();
      if (/^(\/\/|\*|\/\*|<!--)/.test(code)) return;
      const visible = code.replace(/ \/\/ .*$/, '').replace(/\/\*.*?\*\//g, '');
      if (/\b(en|desde|de|a) la Casa\b|Casa ›/.test(visible)) old.push(`${file}:${i + 1}`);
      if (/placeholder="[^"]*(Campuslands|Bucaramanga)|>[^<]*(Campuslands|Bucaramanga)</.test(visible)) old.push(`${file}:${i + 1}`);
    });
  }
  assert.deepEqual(old, []);
});
