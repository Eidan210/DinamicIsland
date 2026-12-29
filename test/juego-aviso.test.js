'use strict';

// El aviso «Juego detectado»: lo que pasa después del sí lo cuenta la isla (permiso de Windows, preparando,
// activo o no), Michi queda en el centro de su círculo y ningún nombre de juego se sale.

const { describe, it, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { createGamingController } = require('../main/gaming');
const { M, read, pageModule, fakeCtx, drawn } = require('./isla-ayuda.js');

const SCRIPT = `param([switch]$DryRun)
$script:Version = '11.3'
function Start-GameSession { }
function Restore-GameSession { }
function Invoke-GameMonitor { }
function Get-GpuTelemetry { }
function Read-Config { }
if ($MyInvocation.InvocationName -ne '.') { }
`;

/** Un juego recién abierto y la invitación aceptada. */
async function accepted(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'michi-juego-'));
  fs.writeFileSync(path.join(dir, 'MODO_BESTIA_PRO.bat'), '@echo off');
  fs.writeFileSync(path.join(dir, 'MODO_BESTIA_PRO.ps1'), SCRIPT);
  fs.writeFileSync(path.join(dir, 'games_config.json'), JSON.stringify({ esports: ['cs2'], aaa: [] }));
  const ticks = new Set(), delays = new Map();
  let child, args;
  const m = createGamingController({
    sourcePath: path.join(dir, 'MODO_BESTIA_PRO.bat'), dataDir: path.join(dir, 'control'), bridgePath: 'x', emit() {},
    probeGame: async () => [{ name: 'cs2', pid: 7, startedAt: 1 }],
    timers: { setInterval: (cb) => { ticks.add(cb); return cb; }, clearInterval: (cb) => ticks.delete(cb), setTimeout: (cb, ms) => { delays.set(cb, ms); return cb; }, clearTimeout: (cb) => delays.delete(cb) },
    spawn(_, a) { args = a; child = new EventEmitter(); child.stdout = new EventEmitter(); child.kill = () => {}; return child; },
  });
  t.after(() => { m.dispose(); fs.rmSync(dir, { recursive: true, force: true }); });
  await m.handleForeground({ rawName: 'cs2', title: 'Counter-Strike 2' });
  const offer = m.getState().prompt;
  m.acceptOffer(offer.id);
  let at = Date.now();
  const say = (phase, extra) => {
    const file = args[args.indexOf('-RequestPath') + 1];
    fs.writeFileSync(`${file}.status`, JSON.stringify({ token: JSON.parse(fs.readFileSync(file, 'utf8')).token, at: ++at, phase, events: [], ...extra }));
    [...ticks].forEach((cb) => cb());
  };
  return { m, offer, say, exit: (code) => child.emit('exit', code), delays };
}

test('después del sí: permiso, preparando y activo, y el aviso se va solo', async (t) => {
  const f = await accepted(t);
  const now = () => f.m.getState().follow;
  assert.equal(f.m.getState().prompt, null);
  assert.deepEqual([now().phase, now().name, now().id, now().until], ['permiso', 'Counter-Strike 2', f.offer.id, null]);
  f.say('starting', { message: 'Preparando tu sesión…' });
  assert.equal(now().phase, 'starting');
  f.say('active');
  assert.equal(now().phase, 'active');
  assert.ok(now().until > Date.now() + 2000);
  f.say('active');
  assert.deepEqual([...f.delays.values()], [3300], 'un solo reloj, aunque Bestia siga avisando');
  [...f.delays.keys()].forEach((cb) => cb());
  assert.equal(now(), null);
  assert.equal(f.m.getState().phase, 'active', 'solo se va el aviso: Bestia sigue');
});

test('sin el permiso de Windows lo dice, con el motivo', async (t) => {
  const f = await accepted(t);
  f.exit(1223);
  assert.deepEqual([f.m.getState().follow.phase, f.m.getState().follow.why], ['error', 'No se dio el permiso de Windows']);
});

test('si el script falla, el motivo es el suyo', async (t) => {
  const f = await accepted(t);
  f.say('error', { message: 'MODO BESTIA ya está abierto. Termina esa sesión primero.' });
  assert.deepEqual([f.m.getState().follow.phase, f.m.getState().follow.why], ['error', 'MODO BESTIA ya está abierto. Termina esa sesión primero.']);
});

test('cancelar el inicio desde Gaming recoge el aviso; activar desde Gaming no lo saca', async (t) => {
  const f = await accepted(t);
  f.m.stop();
  assert.equal(f.m.getState().follow, null);
  f.say('idle');
  f.exit(0);
  f.m.start();
  assert.equal(f.m.getState().phase, 'starting');
  assert.equal(f.m.getState().follow, null);
});

const scene = (o) => drawn('avisoJuego', { av: { avisoJuego: { name: 'Roblox', phase: 'offer', left: 0.8, ...o } } });

describe('la escena', () => {
  it('pregunta por el juego y tiene los dos botones', () => {
    const s = scene();
    assert.deepEqual(s.words, ['¿Modo Bestia para Roblox?', 'Más prioridad, menos cosas de fondo', 'Activar Bestia', 'Ahora no']);
    assert.deepEqual(s.hits.map((h) => h.id), ['game:yes', 'game:no']);
    assert.equal(s.hits[0].w, s.hits[1].w, 'los dos miden lo mismo de ancho');
  });
  it('cada fase dice lo suyo, sin botones', () => {
    const says = { permiso: 'Falta el permiso de Windows', starting: 'Preparando Bestia…', active: 'Modo Bestia activo', error: 'Bestia no se activó' };
    for (const [phase, title] of Object.entries(says)) {
      const s = scene({ phase, why: 'No se dio el permiso de Windows' });
      assert.equal(s.words[0], title);
      assert.equal(s.hits.length, 0);
    }
  });
  it('un nombre largo baja a dos líneas y la pregunta conserva su «?»', () => {
    for (const name of ['The Legend of Heroes: Trails through Daybreak II', 'x'.repeat(64), 'W W W W W W W W W W W W W W W W W W W W W']) {
      const s = scene({ name });
      assert.ok(s.w <= 530, `${s.w}`);
      assert.match(s.words.slice(0, 2).join(' '), /^¿Modo Bestia para .*\?$/);
    }
  });
  it('Michi queda en el centro del círculo, y el círculo en el de la punta de la isla', () => {
    for (const phase of ['offer', 'permiso', 'starting', 'active', 'error']) {
      const { ctx } = fakeCtx(), isl = new M.Island(700, 6);
      Object.assign(isl.data, { clock: '10:42', av: { avisoJuego: { name: 'Roblox', phase, left: 1 } } });
      const S = M.SHAPES.avisoJuego; S.w = M.H.fitWidth(ctx, 'avisoJuego', isl.data);
      isl.set('avisoJuego'); isl.snap(S.w, S.h, S.r); isl.prev = null;
      for (let i = 0; i < 90; i++) isl.step(1 / 30);
      isl.draw(ctx);
      assert.equal(isl.catLast.pose, 'jugando'); // de frente: con la cola a un lado pesaba más a la derecha
      assert.ok(Math.abs(isl.catLast.x - (isl.cx - S.w / 2 + S.h / 2)) < 0.01, phase);
      assert.ok(Math.abs(isl.catLast.y - (isl.top + S.h / 2)) < 0.01, phase);
    }
  });
});

describe('de la app al dibujo', () => {
  const state = { gaming: {} };
  const clicks = [];
  const page = pageModule('renderer/modules/michi-juego.js', { state, document: { activeElement: null, getElementById: (id) => ({ click: () => clicks.push(id) }) } }, ['feedGame', 'offerLeft', 'pressGame']);
  it('de la pregunta al sí cambia de fase sin cerrar el aviso', () => {
    const { ctx } = fakeCtx(), isl = new M.Island(700, 6);
    isl.set('avisoJuego');
    state.gaming = { prompt: { id: 'a', name: 'Roblox', expiresAt: 31000, lasts: 30000 } };
    assert.equal(page.feedGame(isl, ctx, 1000), null);
    page.feedGame(isl, ctx, 16000);
    assert.equal(isl.data.av.avisoJuego.left, 0.5);
    state.gaming = { prompt: null, follow: { id: 'a', name: 'Roblox', phase: 'permiso' } };
    page.feedGame(isl, ctx, 17000);
    assert.deepEqual([isl.data.av.avisoJuego.phase, isl.data.av.avisoJuego.from, isl.data.av.avisoJuego.name], ['permiso', 'offer', 'Roblox']);
    state.gaming = { prompt: null, follow: null };
    page.feedGame(isl, ctx, 18000);
    assert.equal(isl.data.av.avisoJuego.phase, 'permiso', 'al irse conserva lo suyo');
  });
  it('otro juego con la pregunta a la vista entra como nuevo', () => {
    const { ctx } = fakeCtx(), isl = new M.Island(700, 6);
    state.gaming = { prompt: { id: 'a', name: 'Roblox', expiresAt: 9e15 } }; page.feedGame(isl, ctx);
    state.gaming = { prompt: { id: 'b', name: 'Elden Ring', expiresAt: 9e15 } };
    assert.equal(page.feedGame(isl, ctx).name, 'Roblox');
    assert.equal(isl.data.av.avisoJuego.name, 'Elden Ring');
  });
  it('los botones dibujados pulsan los de siempre', () => {
    page.pressGame('game:yes'); page.pressGame('game:no');
    assert.deepEqual(clicks, ['gaming-invitation-accept', 'gaming-invitation-decline']);
    const html = read('renderer/index.html');
    for (const id of clicks) assert.match(html, new RegExp(`id="${id}"[^>]*data-michi-overlay="on"`), 'siguen al alcance del teclado');
  });
});
