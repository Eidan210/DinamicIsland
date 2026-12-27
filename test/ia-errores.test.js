// Cuando una IA falla: una frase en español, una sola vez, a la vista y con «Reintentar».
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { friendlyAiError, isErrorText } = require('../main/ai-errores');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('los fallos en inglés se dicen en español y con qué hacer', () => {
  for (const [raw, expected] of [
    ['Invalid API key · Please run /login', /no tiene la sesión iniciada/],
    ['Error: 401 Unauthorized. Please sign in', /no tiene la sesión iniciada/],
    ['API Error: 429 rate_limit_error', /límite de uso/],
    ['Overloaded', /saturado/],
    ['fetch failed: getaddrinfo ENOTFOUND api.example.com', /No hay conexión/],
    ['model gemini-9 not found', /no reconoce el modelo/],
    ['error: unknown option --json', /versión instalada .* es antigua/],
    ['Segmentation fault', /no pudo responder/],
  ]) {
    const { message, detail } = friendlyAiError(raw, 'Claude');
    assert.match(message, expected, raw);
    assert.equal(detail, raw, 'el texto original queda a mano');
  }
});

test('lo que ya viene en español no se toca', () => {
  for (const raw of ['Gemini necesita Antigravity para usar tu PC. Elige Claude o responde sin usar tu PC.', 'Claude tardó demasiado',
    'No encuentro Claude Code (el comando claude). Instálalo o revisa el PATH.', 'Se interrumpió la conexión con ChatGPT.']) {
    assert.deepEqual(friendlyAiError(raw, 'Gemini'), { message: raw, detail: '' });
  }
  assert.match(friendlyAiError('', 'Gemini').message, /Gemini no pudo responder/);
});

test('el error repetido como respuesta se reconoce; una respuesta de verdad, no', () => {
  assert.equal(isErrorText('Invalid API key · Please run /login\n', 'Invalid API key · Please run /login'), true);
  assert.equal(isErrorText('Un JWT es una credencial firmada', 'Invalid API key'), false);
  assert.equal(isErrorText('', 'Invalid API key'), false);
});

test('el chat aplica las dos cosas al terminar', () => {
  const chat = read('main/ai-chat.js');
  assert.match(chat, /if \(isErrorText\(reply\.text, result\.error\)\) reply\.text = '';/);
  assert.match(chat, /reply\.errorCode = 'needs-agent'/);
});

test('el panel dibujado enseña el fallo con sus botones, y la IA rápida no lo esconde', () => {
  const panel = read('renderer/modules/michi-panel.js');
  assert.match(panel, /const failed = busy \? null : chatFailure\(\)/);
  assert.match(panel, /Reintentar: \(\) => retryChat\(\)/);
  assert.match(panel, /fn: IA_FIX\[c\] \|\| /);
  // en IA rápida el aviso, con su Reintentar, baja en la hoja de debajo de la tarjeta
  assert.match(read('renderer/modules/michi-rapida.js'), /busy \? null : \$\('ai-input-status'\)/);
});

test('IA rápida con solo un aviso: Michi se queda en su hueco y no pegado a un botón', () => {
  const css = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'renderer', 'michi-luces.css'), 'utf8');
  assert.match(css, /\[data-michi-draw="iaRapida"\]\[data-michi-draw\] \.face[^{]*\{[^}]*left: var\(--quick-cat-x/);
});
