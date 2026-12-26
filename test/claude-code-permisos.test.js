// Claude Code desde la isla: lo que apruebas se ve entero, las opciones se explican y el bloque que
// se enseña para conectarlo es el mismo que se copia.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const logic = require('../main/ai-logic');

function permission(tool, input) {
  const payload = { session_id: 's', cwd: 'C:\\p', tool_name: tool, tool_input: input };
  return logic.describeDecision('permission', payload, logic.createSession(payload, 'claude'));
}

test('un comando largo llega entero, no resumido', () => {
  const command = `echo ${'x'.repeat(3000)} && rm -rf build`;
  const p = permission('Bash', { command });
  assert.equal(p.detail, command);
  assert.equal(p.cut, false);
  const huge = permission('Bash', { command: 'y'.repeat(25000) });
  assert.equal(huge.cut, true);
});

test('los datos de un conector también se ven completos', () => {
  const p = permission('mcp__correo__enviar', { para: 'a@b.c', texto: 'z'.repeat(900) });
  assert.match(p.detail, /z{900}/);
});

test('un cambio que no cabe dice cuánto falta por ver', () => {
  const p = permission('Write', { file_path: 'C:\\p\\a.js', content: Array.from({ length: 200 }, (_, i) => `linea ${i}`).join('\n') });
  const shown = p.diff.lines.filter((line) => line.kind !== 'ctx').length;
  assert.equal(p.diff.hidden, 200 - shown);
  assert.ok(p.diff.hidden > 0);
});

test('la tarjeta pequeña es solo para lo que cabe en su línea', () => {
  const source = read('renderer/modules/ai.js');
  const body = source.slice(source.indexOf('export function isShortCommand'), source.indexOf('/** Cuántas líneas ocupa'));
  const isShortCommand = new Function(`${body.replace('export ', '')}; return isShortCommand;`)();
  assert.equal(isShortCommand('npm test'), true);
  assert.equal(isShortCommand('./gradlew clean build --no-daemon && rm -rf x'), false);
  assert.equal(isShortCommand('npm test\nrm -rf x'), false);
  assert.equal(isShortCommand('npm test', true, 'npm run lo-que-sea:largo'), false, '«Siempre» tiene que poder decir a qué');
});

test('Y no aprueba una petición que no estás viendo', () => {
  assert.match(read('renderer/modules/ai.js'), /decisionEl\.dataset\.kind && \$\('island'\)\?\.dataset\.michiCanvas !== 'on'/);
});

test('en Sesiones se dibuja la petición completa, y si no cabe ni así se manda a la terminal', () => {
  const panel = read('renderer/modules/michi-panel.js');
  assert.match(panel, /rows: permissionRows\(p\)/);
  assert.match(panel, /if \(proto === 'panelSesiones'\) return permWheel/);
  assert.match(read('renderer/vendor/michi-isla.js'), /key: perm\.cut \? 'terminal' : 'allow'/);
});

test('cada opción de una pregunta enseña su explicación', () => {
  const source = read('renderer/modules/ai.js');
  assert.match(source, /span\('choice-detail', option\.description\)/);
  assert.doesNotMatch(source, /choice\.title = option\.description/);
});

test('un paso de la IA que espera permiso enseña lo que va a escribir', () => {
  const core = require('../main/plus/agent-steps-core');
  assert.equal(core.stepDetail({ action: 'type', reason: 'Rellenar', text: 'hola mundo' }), 'hola mundo');
  assert.equal(core.stepDetail({ action: 'click', reason: 'Enviar' }), '');
});

test('Agentes enseña el mismo bloque que copia, con la clave tapada', () => {
  const server = read('main/ai-server.js');
  assert.match(server, /return getSetupText\(kind\)\.replaceAll\(getToken\(\), '•+'\)/);
  const casa = read('renderer/casa-clawd.js');
  assert.match(casa, /ai\?\.setupPreview\?\.\('claude'\)/);
  assert.doesNotMatch(casa, /http: \{\s*url:/);
});
