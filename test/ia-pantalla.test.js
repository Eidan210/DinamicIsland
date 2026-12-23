'use strict';

// IA rápida con «Pantalla»: leer la respuesta con la rueda no la cierra (abría el buscador encima) y la
// captura llega de verdad a quien contesta. Los programas son de mentira y apuntan qué reciben.

const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');
const { loadFreshAiChat } = require('./e2e/harness');
const { quickBackendOrder } = require('../main/quick-ai-models');
const { fitSize } = require('../main/plus/explain-core');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
/** Un módulo de la página como función, con lo que importa puesto a mano. */
const page = (file, names, exported) => new Function(...names, `${read(file).replace(/^import [^;]*;\n/gm, '').replace(/^export (?=function|const|async)/gm, '')}\nreturn { ${exported} };`);

describe('IA rápida: leer la respuesta no la cierra', () => {
  function island() {
    const { state, hasOwnControls } = page('renderer/modules/state.js', [], 'state, hasOwnControls')();
    const on = {}; const log = []; let clock = 1000; let changed;
    const element = { addEventListener: (name, fn) => { on[name] = fn; }, setPointerCapture() {} };
    const { initPlusGestures } = page('renderer/modules/plus-gestures.js',
      ['state', 'hasOwnControls', 'onPanelChange', 'document', 'window', 'performance', 'Element', 'setTimeout', 'clearTimeout'], 'initPlusGestures')(
      state, hasOwnControls, fn => { changed = fn; }, { getElementById: () => element },
      { notch: { expand: () => { log.push('panel'); state.isExpanded = true; changed(true); } }, addEventListener() {}, removeEventListener() {} },
      { now: () => clock }, class {}, (fn, ms) => { if (ms === 380) fn(); return 1; }, () => {});
    state.settings = { gestureDown: 'palette', gestureHold: 'palette' };
    initPlusGestures({ openPalette: () => log.push('buscador') });
    const wheel = (times = 6, deltaY = 40) => { for (let i = 0; i < times; i++) { clock += 40; on.wheel({ deltaX: 0, deltaY }); } };
    const drag = () => { const e = { button: 0, pointerId: 1, target: null, clientX: 0 }; on.pointerdown({ ...e, clientY: 0 }); on.pointermove({ ...e, clientY: 10 }); on.pointermove({ ...e, clientY: 60 }); on.pointerup({ ...e, type: 'pointerup' }); };
    return { state, log, wheel, drag, pause: ms => { clock += ms; } };
  }

  it('en la IA rápida, el dictado y una decisión, ni la rueda ni arrastrar abren nada', () => {
    for (const shape of ['ai-input', 'voice', 'decision']) {
      const isl = island(); isl.state.shape = shape; isl.state.aiQuickOpen = shape === 'ai-input';
      isl.wheel(20); isl.drag();
      assert.deepEqual(isl.log, [], shape);
    }
  });

  it('con la isla en reposo el gesto sigue abriendo el buscador', () => {
    for (const move of ['wheel', 'drag']) {
      const isl = island(); isl.state.shape = 'pill'; isl[move]();
      assert.deepEqual(isl.log, ['panel', 'buscador'], move);
    }
  });

  it('si la IA se cierra a media rueda, lo que queda de ese gesto no cuenta; el siguiente sí', () => {
    const isl = island(); isl.state.shape = 'ai-input'; isl.state.aiQuickOpen = true; isl.wheel(3);
    isl.state.shape = 'pill'; isl.state.aiQuickOpen = false; isl.wheel(10);
    assert.deepEqual(isl.log, []);
    isl.pause(400); isl.wheel(3);
    assert.deepEqual(isl.log, ['panel', 'buscador']);
  });

  it('tampoco la tapan el clic ni «abrir al pasar el puntero»', () => {
    assert.match(read('renderer/modules/panel.js'), /if \(state\.isExpanded \|\| hasOwnControls\(\)\) return;/);
    const code = read('renderer/modules/island.js');
    assert.match(code, /state\.settings\.hoverToOpen && element !== timerPill && !state\.isExpanded && !hasOwnControls\(\)/);
    assert.match(code, /if \(!state\.isExpanded && !hasOwnControls\(\) && isPointerOnIsland\(\)/, 'también si la IA se abre con el puntero ya encima');
  });
});

describe('IA rápida: la captura llega con la pregunta', { skip: process.platform === 'win32' }, () => {
  const pixels = Buffer.from(Array.from({ length: 6000 }, (_, i) => (i * 31) % 256));
  const image = `data:image/jpeg;base64,${pixels.toString('base64')}`;
  const NAMES = ['CLAUDE', 'GEMINI', 'AGY', 'CODEX'];
  let dir, seen, chat, saved;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'michi-ia-')); seen = path.join(dir, 'visto.txt'); saved = {};
    // Contesta como cada programa y apunta argumentos, entrada, carpeta y la captura si está.
    fs.writeFileSync(path.join(dir, 'falso.cjs'), `const fs=require('fs'),path=require('path');const name=process.argv[2],args=process.argv.slice(3);let s='';process.stdin.on('data',d=>{s+=d});process.stdin.on('end',()=>{
      const see=f=>{try{return fs.readFileSync(f).toString('base64')}catch{return ''}};const json=f=>{try{return JSON.parse(fs.readFileSync(f,'utf8'))}catch{return null}};const at=n=>args[args.indexOf(n)+1];
      fs.appendFileSync(${JSON.stringify(seen)},JSON.stringify({name,args,stdin:s,cwd:process.cwd(),file:see('captura.jpg'),trust:process.env.GEMINI_CLI_TRUST_WORKSPACE||'',gemini:json('.gemini/settings.json'),agy:args.includes('--settings')?json(at('--settings')):null,system:args.includes('--system-prompt-file')?fs.readFileSync(at('--system-prompt-file'),'utf8'):''})+'\\n');
      if(fs.existsSync(path.join(${JSON.stringify(dir)},'falla-'+name))){process.stderr.write('roto');process.exit(3)}
      const out=o=>process.stdout.write(JSON.stringify(o)+'\\n');
      if(name==='claude')out({type:'result',subtype:'success',result:'Lo veo'});else if(name==='codex')out({type:'item.completed',item:{type:'agent_message',text:'Lo veo'}});
      else if(name==='gemini')out({type:'message',role:'assistant',content:'Lo veo',delta:true});else process.stdout.write('Lo veo\\n');});`);
    for (const name of NAMES) saved[name] = process.env[`NOTCH_${name}_CMD`];
    chat = loadFreshAiChat();
    chat.state.settings = { chatProvider: 'gemini', geminiCli: 'auto', geminiModel: 'gemini-2.5-flash', claudeModel: 'sonnet' };
  });
  afterEach(() => {
    chat.aiChat.cancelChat();
    for (const name of NAMES) if (saved[name] === undefined) delete process.env[`NOTCH_${name}_CMD`]; else process.env[`NOTCH_${name}_CMD`] = saved[name];
    fs.rmSync(dir, { recursive: true, force: true });
  });

  /** Deja instalados solo estos programas. */
  function install(...names) {
    for (const NAME of NAMES) {
      const name = NAME.toLowerCase(); const file = path.join(dir, names.includes(name) ? name : `no-${name}`);
      if (names.includes(name)) fs.writeFileSync(file, `#!/bin/sh\nexec "${process.execPath}" "${path.join(dir, 'falso.cjs')}" ${name} "$@"\n`, { mode: 0o755 });
      process.env[`NOTCH_${NAME}_CMD`] = names.includes(name) ? file : '';
    }
    // sin la variable se buscaría en el PATH: aquí no hay ninguno
    if (!names.includes('codex')) process.env.NOTCH_CODEX_CMD = '';
  }
  async function ask(options, text = '¿Qué ves aquí?') {
    const result = await chat.aiChat.sendChat(text, { quickTask: 'ask', image, ...options });
    if (!result.ok) return { result, runs: [] };
    for (let i = 0; i < 400 && chat.aiChat.getChatState().busy; i++) await wait(20);
    const runs = fs.readFileSync(seen, 'utf8').trim().split('\n').map(line => JSON.parse(line));
    return { result, runs, replies: chat.aiChat.getChatState().messages.filter(m => m.role === 'assistant') };
  }
  /** La carpeta de este turno, con la captura, se borra al terminar. */
  function cleaned(run) {
    assert.match(path.basename(run.cwd), /^captura-/);
    assert.equal(fs.existsSync(run.cwd), false, 'la captura no se queda en el disco');
  }

  it('Claude: la imagen y la pregunta en el mismo mensaje, sin archivos', async () => {
    install('claude');
    const { runs: [run], replies } = await ask({ provider: 'claude' });
    const { message } = JSON.parse(run.stdin);
    assert.deepEqual(message.content.map(part => part.type), ['image', 'text']);
    assert.deepEqual(message.content[0].source, { type: 'base64', media_type: 'image/jpeg', data: pixels.toString('base64') });
    assert.equal(message.content[1].text, '¿Qué ves aquí?');
    assert.equal(run.args[run.args.indexOf('--input-format') + 1], 'stream-json');
    assert.match(run.system, /adjuntó una captura/);
    assert.doesNotMatch(run.system, /no puedes leer/);
    assert.equal(run.args[run.args.indexOf('--tools') + 1], '', 'sigue sin herramientas');
    assert.equal(replies.at(-1).text, 'Lo veo');
    assert.equal(run.file, '');
    assert.doesNotMatch(run.cwd, /captura-/);
  });

  it('ChatGPT: como imagen adjunta del turno', async () => {
    install('codex');
    const { runs: [run], replies } = await ask({ provider: 'chatgpt' });
    assert.deepEqual(run.args.slice(0, 3), ['exec', '--image', 'captura.jpg']);
    assert.equal(run.args.at(-1), '-');
    assert.equal(run.file, pixels.toString('base64'));
    assert.match(run.stdin, /adjuntó una captura[^]*¿Qué ves aquí\?$/);
    assert.equal(replies.at(-1).status, 'done');
    cleaned(run);
  });

  it('Gemini CLI: solo puede abrir archivos de la carpeta de la captura', async () => {
    install('gemini', 'agy');
    const { runs, replies } = await ask({ provider: 'gemini' });
    assert.deepEqual(runs.map(run => run.name), ['gemini']);
    const [run] = runs;
    assert.equal(run.file, pixels.toString('base64'));
    assert.deepEqual(run.gemini.tools, { core: ['read_file'], allowed: [] });
    assert.equal(run.trust, 'true');
    assert.ok(run.stdin.includes(path.join(run.cwd, 'captura.jpg')) || run.stdin.includes('captura.jpg'));
    assert.match(run.stdin, /ábrelo con tu herramienta/);
    assert.equal(replies.at(-1).text, 'Lo veo');
    cleaned(run);
  });

  it('Antigravity: si Gemini CLI falla recibe la misma captura, sin comandos, red ni escritura', async () => {
    install('gemini', 'agy'); fs.writeFileSync(path.join(dir, 'falla-gemini'), '');
    const { runs } = await ask({ provider: 'gemini' });
    assert.deepEqual(runs.map(run => run.name), ['gemini', 'agy']);
    const run = runs[1];
    assert.equal(run.file, pixels.toString('base64'));
    assert.equal(run.agy.permissions.allow.length, 1);
    assert.match(run.agy.permissions.allow[0], /^read_file\(.*captura-/);
    for (const rule of ['write_file(*)', 'command(*)', 'read_url(*)', 'execute_url(*)', 'mcp(*)']) assert.ok(run.agy.permissions.deny.includes(rule), rule);
    assert.ok(!run.agy.permissions.deny.some(rule => run.agy.permissions.allow.includes(rule)));
    assert.match(run.args.at(-1), /^-p=[^]*captura\.jpg[^]*¿Qué ves aquí\?$/);
    cleaned(run);
  });

  it('en automático elige a quien pueda verla, con un modelo que sepa leer una pantalla', async () => {
    assert.deepEqual(quickBackendOrder('fast', { chatProvider: 'claude', image: true }), ['claude', 'gemini', 'codex', 'agy']);
    assert.equal(quickBackendOrder('fast', { chatProvider: 'chatgpt', image: true })[0], 'codex');
    assert.equal(quickBackendOrder('fast', { chatProvider: 'gemini', geminiCli: 'agy', image: true })[0], 'agy');
    assert.equal(quickBackendOrder('fast', { chatProvider: 'gemini' })[0], 'gemini', 'sin captura, como siempre');
    install('claude'); chat.state.settings.chatProvider = 'claude';
    const { runs: [run] } = await ask({ provider: 'auto' });
    assert.equal(JSON.parse(run.stdin).message.content[0].type, 'image');
    assert.match(run.args[run.args.indexOf('--model') + 1], /sonnet/);
  });

  it('sin captura nada cambia', async () => {
    install('claude');
    const { runs: [run] } = await ask({ provider: 'claude', image: undefined });
    assert.equal(run.stdin, '¿Qué ves aquí?');
    assert.ok(!run.args.includes('--input-format'));
  });

  it('una captura que no se puede mandar se dice, nunca se descarta en silencio', async () => {
    install('claude');
    for (const bad of ['data:image/jpeg;base64,', 'data:text/html;base64,AAAA', 'https://x/y.jpg', { a: 1 }, `data:image/jpeg;base64,${'A'.repeat(13 * 1024 * 1024)}`]) {
      assert.match((await ask({ provider: 'claude', image: bad })).result.error, /Pulsa «Pantalla» otra vez/);
    }
    assert.match((await ask({ provider: 'local' })).result.error, /¿Qué es esto\?/);
    chat.state.settings.chatProvider = 'local';
    assert.match((await ask({ provider: 'auto' })).result.error, /¿Qué es esto\?/, 'con la IA del equipo elegida, la captura no sale a internet');
    assert.equal(fs.existsSync(seen), false);
  });

  it('«Usar mi PC» no se queda con la pregunta sobre la captura, salvo que pidas una acción', () => {
    const quick = read('renderer/modules/ai-quick.js');
    const asks = new Function(`${quick.match(/function asksToUseComputer[^]*?\n}\n/)[0]}; return asksToUseComputer;`)();
    for (const text of ['¿Qué hay en mi pantalla?', 'explica mi escritorio', '¿qué es esto en el navegador?']) {
      assert.equal(asks(text, true), false, text); assert.equal(asks(text), true, `sin captura: ${text}`);
    }
    for (const text of ['abre el bloc de notas', 'Por favor haz clic en Aceptar']) assert.equal(asks(text, true), true, text);
    assert.match(quick, /\(quickProvider !== 'auto' && !attached\) \|\| asksToUseComputer\(rawText, Boolean\(attached\)\)/, 'también con un proveedor elegido');
  });

  it('la isla manda la captura de la miniatura y captura el monitor sin taparlo', () => {
    const quick = read('renderer/modules/ai-quick.js');
    assert.match(quick, /const image = useComputer \? null : attached;/);
    assert.match(quick, /\.\.\.\(image \? \{ image \} : \{\}\)/);
    assert.match(read('main/ai-quick.js'), /captureForExplain\(\{ maxWidth: 1568, maxHeight: 1568 \}\)/);
    assert.deepEqual(fitSize(2560, 1440, { maxWidth: 1568, maxHeight: 1568 }), { width: 1568, height: 882 });
    assert.deepEqual(fitSize(1920, 1080), { width: 1280, height: 720 }, 'la IA del equipo sigue con su tamaño');
  });
});
