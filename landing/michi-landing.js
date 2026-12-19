// La isla en vivo de la landing: cada lienzo con data-scene reproduce una
// escena del motor de la isla (isla.js) y solo se anima mientras se ve.
// Con movimiento reducido, cada escena queda quieta en su mejor momento.
(() => {
  'use strict';

  const I = window.MichiIsla;
  if (!I) return;
  const H = I.H;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const DPR = Math.min(2, window.devicePixelRatio || 1);

  const MUSICA = [
    [0, i => i.set('reposo')], [0.8, i => i.set('musica')], [2.4, i => i.tap()], [2.5, i => i.set('musicaAbierta')],
    [6.4, i => i.set('musica')], [7.4, i => i.tap()], [7.5, i => { i.data.mkT = 1; i.set('panelMusica'); }], [12.6, i => i.set('musica')],
  ];
  const AGENTES = [
    [0, i => { i.data.agent = 'Claude'; i.data.qModel = 'Claude'; i.set('reposo'); }],
    [0.8, i => { i.data.claudeElapsed = 0; i.set('claude'); }], [5.2, i => i.set('permiso')],
    [7.2, i => { i.data.pressAt = i.t; }], [7.7, i => i.set('claude')],
    [10.2, i => { i.data.checkAt = i.t; i.set('hecho'); }], [12.0, i => i.set('reposo')],
  ];
  const events = list => (isl, a, b) => { for (const [at, fn] of list) if (at >= a && at < b) fn(isl); };
  const SCENES = {
    hero: { run: I.runScript, len: I.SCRIPT_LEN, w: 760, h: 420, still: 4 },
    musica: { run: events(MUSICA), len: 13.6, w: 760, h: 360, still: 9.5, common: true },
    agentes: { run: events(AGENTES), len: 13.2, w: 760, h: 300, still: 6.2, common: true },
    ia: { run: I.runIAScript, len: I.SCRIPT_IA_LEN, w: 760, h: 300, still: 7.5 },
    panel: { run: I.runPanelScript, len: I.SCRIPT_PANEL_LEN, w: 760, h: 360, still: 12 },
    aud: { run: I.runAudScript, len: I.SCRIPT_AUD_LEN, w: 760, h: 360, still: 9.6 },
    drop: { run: I.runDropScript, len: I.SCRIPT_DROP_LEN, w: 760, h: 360, still: 8.2 },
    avisos: { run: I.runAvisosScript, len: I.SCRIPT_AVISOS_LEN, w: 760, h: 240, still: 2 },
    saludo: { run: I.runSaludoScript, len: I.SCRIPT_SALUDO_LEN, w: 760, h: 220, still: 2.8 },
  };
  const reset = d => Object.assign(d, { pressAt: null, checkAt: null, focusRun: false, focusPressAt: null, mkT: 1, drag: null });

  function makeStage(canvas) {
    const scene = SCENES[canvas.dataset.scene];
    if (!scene) return null;
    canvas.width = Math.round(scene.w * DPR);
    canvas.height = Math.round(scene.h * DPR);
    const island = new I.Island({ cx: scene.w / 2, top: 14, stageW: scene.w, stageH: scene.h });
    island.data.userName = 'Sofía';
    return { canvas, scene, island, t: 0, visible: false };
  }

  function tick(stage, dt) {
    const { scene, island } = stage;
    const from = stage.t;
    stage.t += dt;
    if (stage.t >= scene.len) { stage.t = 0; reset(island.data); return tick(stage, dt); }
    const before = island.t;
    scene.run(island, from, stage.t);
    if (island.data.pressAt === before) island.tap();
    const d = island.data;
    if (scene.common) {
      d.songPos = 84 + island.t % 120;
      if (island.state === 'claude') d.claudeElapsed = (d.claudeElapsed || 0) + dt;
      d.checkK = d.checkAt != null ? Math.min(1, Math.max(0, (island.t - d.checkAt - 0.12) / 0.35)) : 1;
      d.pressK = d.pressAt != null ? Math.min(1, Math.max(0, (island.t - d.pressAt) / 0.22)) : 0;
    }
    const now = new Date();
    d.clock = `${now.getHours() % 12 || 12}:${String(now.getMinutes()).padStart(2, '0')}`;
    island.step(dt);
  }

  function paint(stage) {
    const ctx = stage.canvas.getContext('2d');
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, stage.scene.w, stage.scene.h);
    I.wallpaper(ctx, stage.scene.w, stage.scene.h, 'oscuro');
    stage.island.draw(ctx);
  }

  const stages = [...document.querySelectorAll('canvas[data-scene]')].map(makeStage).filter(Boolean);
  for (const stage of stages) { while (stage.t < stage.scene.still) tick(stage, 1 / 30); paint(stage); }

  // El logo de la barra: Michi sentado
  const logo = document.getElementById('logo-cat');
  if (logo) { const ctx = logo.getContext('2d'); ctx.scale(2, 2); H.kitten(ctx, 'sentado', 13, 14, 22, 0); }

  // Más funciones: capturas del panel, dibujadas una vez
  const TILES = [
    ['panelFocus', 'Focus', 'Bloques de 25, 50 o 15 minutos con un toque.'],
    ['panelAgenda', 'Agenda', 'Eventos, tareas y el mes en un solo vistazo.'],
    ['panelGaming', 'Modo juego', 'FPS, GPU, CPU y RAM mientras juegas.'],
    ['panelNotas', 'Notas', 'Apunta algo rápido sin abrir otra app.'],
    ['panelPortapapeles', 'Portapapeles', 'Lo último que copiaste, listo para pegar.'],
    ['panelAjustes', 'Ajustes', 'Tamaño, tema, atajos y el gatito, en un lugar.'],
  ];
  const grid = document.getElementById('tiles');
  if (grid) {
    for (const [state, name, text] of TILES) {
      const tile = document.createElement('article');
      tile.className = 'tile';
      const canvas = document.createElement('canvas');
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', 'Captura de ' + name);
      const W = 700, HH = 330;
      canvas.width = W * DPR; canvas.height = HH * DPR;
      const body = document.createElement('div');
      const h3 = document.createElement('h3'); h3.textContent = name;
      const p = document.createElement('p'); p.textContent = text;
      body.append(h3, p);
      tile.append(canvas, body);
      grid.append(tile);
      const island = new I.Island({ cx: W / 2, top: 14, stageW: W, stageH: HH });
      island.set('musica'); island.set(state);
      if (state === 'panelFocus') Object.assign(island.data, { focusRun: true, focusAt: 0, timerLeft: 18 * 60 + 42, timerFrac: 0.75 });
      for (let k = 0; k < 100; k++) island.step(1 / 60);
      const ctx = canvas.getContext('2d');
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      ctx.fillStyle = '#0b0b10'; ctx.fillRect(0, 0, W, HH);
      island.draw(ctx);
    }
  }

  // Michi en grande: camina, se sienta, saluda, se acuesta y se duerme
  const cat = document.getElementById('cat');
  const GW = 640, GH = 240, GLEN = 13;
  let gt = 5.2;
  function drawCat() {
    if (!cat) return;
    const ctx = cat.getContext('2d');
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0); ctx.clearRect(0, 0, GW, GH);
    const t = gt, cy = 150, h = 120;
    let x = GW / 2, pose = 'sentado', a = 1;
    const o = {};
    if (t < 3) { x = -60 + (GW / 2 + 60) * (1 - Math.pow(1 - t / 3, 2)); pose = 'caminando_' + (1 + Math.floor(t * 8) % 4); }
    else if (t < 4.4) o.blink = (t % 1.6) > 1.45;
    else if (t < 6.6) pose = (t % 1.1) < 0.75 ? 'saludando' : 'sentado';
    else if (t < 7.6) o.look = -1;
    else if (t < 9) pose = 'acostado';
    else pose = 'durmiendo';
    if (t > GLEN - 0.6) a = (GLEN - t) / 0.6;
    if (t < 0.4) a = t / 0.4;
    ctx.globalAlpha = Math.max(0, a);
    H.kitten(ctx, pose, x, cy, pose === 'acostado' || pose === 'durmiendo' ? h * 0.8 : h, 0, o);
    if (pose === 'durmiendo') {
      ctx.fillStyle = '#d2d2d7'; ctx.textAlign = 'left';
      for (let k = 0; k < 3; k++) {
        const q = ((t - 9) * 0.6 + k / 3) % 1;
        ctx.globalAlpha = Math.max(0, a) * Math.sin(q * Math.PI);
        ctx.font = `600 ${16 + k * 5}px Inter, sans-serif`;
        ctx.fillText('z', x + 46 + q * 30, cy - 24 - q * 50);
      }
    }
    ctx.globalAlpha = 1;
  }
  if (cat) { cat.width = GW * DPR; cat.height = GH * DPR; drawCat(); stages.push({ canvas: cat, cat: true, visible: false }); }

  if (reduce || !('IntersectionObserver' in window)) return;
  const seen = new IntersectionObserver(entries => {
    for (const entry of entries) { const stage = stages.find(s => s.canvas === entry.target); if (stage) stage.visible = entry.isIntersecting; }
  }, { rootMargin: '80px' });
  stages.forEach(stage => seen.observe(stage.canvas));
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(1 / 30, (now - last) / 1000); last = now;
    for (const stage of stages) {
      if (!stage.visible) continue;
      if (stage.cat) { gt = (gt + dt) % GLEN; drawCat(); continue; }
      tick(stage, dt); paint(stage);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
