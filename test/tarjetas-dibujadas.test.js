'use strict';

// Portapapeles, Bandeja y Agenda en el panel dibujado. Copiabas una imagen y no aparecía: la entrada de
// las tarjetas se medía con el reloj de la página, que va por delante del reloj del dibujo.
// Aquí se dibuja cada sección con esos dos relojes separados y se mira qué se ve y qué hace cada clic.

const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const M = require('../renderer/vendor/michi-isla.js');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const PANEL = M.SHAPES.panelBandeja;
const PICTURE = 'data:image/jpeg;base64,AAAA';

/** Un módulo de la página sin sus imports: lo que necesita llega en `given`. */
function pageModule(file, given, out) {
  const source = read(file).replace(/^import [^;]*;\n/gm, '').replace(/^export \{[^}]*\};\n/gm, '').replace(/^export (?=async function|function|const)/gm, '');
  return new Function(...Object.keys(given), `${source}\nreturn { ${out.join(', ')} };`)(...Object.values(given));
}

/** Una función suelta de un archivo, con lo que usa por fuera. */
function pick(file, name, given = {}, extra = '') {
  const source = read(file);
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `falta ${name} en ${file}`);
  return new Function(...Object.keys(given), `${extra}\n${source.slice(start, source.indexOf('\n}\n', start) + 2)}\nreturn ${name};`)(...Object.values(given));
}

/** Un lienzo falso: apunta cada texto y cada foto con lo que se ve de ellos (su transparencia). */
function fakeCtx() {
  const st = { globalAlpha: 1, font: '10px x' };
  const seen = { texts: [], photos: [] };
  const stack = [];
  const ctx = new Proxy({}, {
    get: (_, k) => {
      if (k === 'getTransform') return undefined;
      if (k === 'measureText') return (s) => ({ width: String(s).length * (parseFloat(String(st.font).match(/([\d.]+)px/)?.[1]) || 12) * 0.55 });
      if (/^create(Linear|Radial|Conic)Gradient$/.test(String(k))) return () => ({ addColorStop() {} });
      if (k === 'save') return () => { stack.push({ ...st }); };
      if (k === 'restore') return () => { Object.assign(st, stack.pop()); };
      if (k === 'fillText') return (s) => { seen.texts.push({ s: String(s), alpha: st.globalAlpha, color: st.fillStyle }); };
      if (k === 'drawImage') return (img) => { if (img.name) seen.photos.push({ name: img.name, alpha: st.globalAlpha }); };
      return k in st ? st[k] : () => {};
    },
    set: (_, k, v) => { st[k] = v; return true; },
    has: () => true,
  });
  return { ctx, seen, words: () => seen.texts.filter((t) => t.alpha > 0.5).map((t) => t.s) };
}

const inside = (hit, box) => hit.x >= box.x - 0.01 && hit.y >= box.y - 0.01 && hit.x + hit.w <= box.x + box.w + 0.01 && hit.y + hit.h <= box.y + box.h + 0.01;
const overlap = (a, b) => a.x < b.x + b.w - 0.01 && b.x < a.x + a.w - 0.01 && a.y < b.y + b.h - 0.01 && b.y < a.y + a.h - 0.01;

let grids;
before(async () => { grids = await import('../renderer/modules/michi-rejilla.js'); });

describe('rejilla de tarjetas', () => {
  const list = (n) => Array.from({ length: n }, (_, i) => `n${i}`);

  it('las tarjetas entran una tras otra con el reloj del dibujo', () => {
    const grid = grids.createGrid({ cols: 3, step: 92, visible: 2 });
    grid.open();
    grid.place(list(6), 2, 1 / 60, { now: 900_000 });
    assert.equal(grid.entered('n0', 2), 0);
    assert.ok(grid.entered('n0', 2.2) > grid.entered('n3', 2.2));
    for (const id of list(6)) assert.equal(grid.entered(id, 3), 1, id);
    assert.equal(grid.entered('otra', 3), 0);
  });

  it('sin animaciones están en su sitio desde el primer cuadro', () => {
    const grid = grids.createGrid({ cols: 3, step: 92, visible: 2 });
    grid.place(list(6), 2, 1 / 60, { still: true, now: 0 });
    for (const id of list(6)) assert.equal(grid.entered(id, 2), 1);
  });

  it('al llegar una nueva, las demás se corren sin saltar', () => {
    const grid = grids.createGrid({ cols: 3, step: 92, visible: 2 });
    grid.place(['a', 'b'], 0, 1 / 60, { now: 0 });
    grid.place(['nueva', 'a', 'b'], 1, 1 / 60, { now: 0 });
    const first = grid.slots.get('a').x.x;
    assert.ok(first > 0 && first < 0.5, `empezó en ${first}`);
    for (let i = 0; i < 90; i++) grid.place(['nueva', 'a', 'b'], 1 + i / 60, 1 / 60, { now: 0 });
    assert.ok(Math.abs(grid.slots.get('a').x.x - 1) < 0.01);
    grid.place(['nueva'], 3, 1 / 60, { now: 0 });
    assert.equal(grid.slots.size, 1);
  });

  it('la rueda no se pasa de la lista y al soltarla queda en una fila entera', () => {
    const grid = grids.createGrid({ cols: 3, step: 92, visible: 2 });
    const step = (now) => { for (let i = 0; i < 60; i++) grid.place(list(12), 5, 1 / 60, { now }); };
    step(0);
    assert.equal(grid.scroll.max, 184);
    assert.equal(grid.wheel(40, 1000), true);
    step(1000);
    assert.ok(Math.abs(grid.scroll.y - 36.8) < 0.5, 'sigue al dedo');
    step(1000 + grids.SNAP_MS);
    assert.equal(grid.scroll.y, 92, 'un empujón pequeño también pasa de fila');
    grid.wheel(5000, 2000);
    step(3000);
    assert.equal(grid.scroll.y, 184);
    grid.reveal(0);
    step(3000);
    assert.equal(grid.scroll.y, 0);
    const short = grids.createGrid({ cols: 3, step: 92, visible: 2 });
    short.place(list(6), 0, 1 / 60, { now: 0 });
    assert.equal(short.wheel(100, 0), false, 'si todo cabe, la rueda no hace nada');
  });

  it('un cuadro muy lento no dispara el muelle', () => {
    const s = { x: 0, v: 0 };
    let most = 0;
    for (let i = 0; i < 20; i++) most = Math.max(most, grids.pull(s, 1, 0.25));
    assert.ok(most < 1.2, `llegó a ${most}`);
    assert.equal(s.x, 1);
    for (const [y, dir, want] of [[100, 1, 92], [120, 1, 184], [160, -1, 92], [140, 0, 184]]) assert.equal(grids.snapTo(y, 92, dir), want, `${y} hacia ${dir}`);
  });
});

/** El Portapapeles dibujado, con la página de mentira. now: el reloj de la página (va por delante). */
function clipboardPanel(items, { filter = 'all', paused = false, copyOk = true, files = 0, query = '' } = {}) {
  const calls = [];
  const clock = { page: 90_000 };
  const given = {
    window: { MichiIsla: M },
    document: { getElementById: (id) => (id === 'clip-search' ? { value: query, focus: () => calls.push(['focus']) } : { click: () => calls.push(['click', id]) }), activeElement: null, fonts: { status: 'loaded' }, querySelector: () => ({ textContent: ' Fijados ' }) },
    performance: { now: () => clock.page },
    CSS: { escape: String },
    copyClipAgain: async (id) => { calls.push(['copiar', id]); return copyOk; },
    emptyClipsText: () => ({ title: 'Nada coincide', text: 'Prueba otro filtro.' }),
    getClipFilter: () => filter,
    getClips: () => ({ items, paused, status: paused ? 'paused' : 'on' }),
    setClipFilter: (name) => calls.push(['filtro', name]),
    setClipSearch: (text) => calls.push(['buscar', text]),
    visibleClips: () => items,
    showSegment: (name) => calls.push(['parte', name]),
    getTray: () => ({ items: Array(files).fill({}) }),
    askRepaint() {},
    drawLineField: (ctx, el, t, o) => { ctx.fillStyle = '#fff'; ctx.fillText(el.value, o.x, o.cy); },
    ...grids,
    drawPicture: (ctx, img) => ctx.drawImage(img),
    picture: (key, src) => ({ img: { name: key, src, naturalWidth: 400, naturalHeight: 200 }, ready: true, failed: false, k: 1 }),
    setTimeout: () => 0,
    clearTimeout() {},
  };
  const mod = pageModule('renderer/modules/michi-portapapeles.js', given, ['clipboardData', 'clipboardHits', 'clipboardWheel', 'clipboardField', 'splitLines']);
  const d = { stateAt: 2 };
  const canvas = fakeCtx();
  return {
    mod, d, calls, clock,
    at: (t, still = false) => { d.still = still; mod.clipboardData(d, t, 1 / 60, canvas.ctx); return d.c; },
    draw: (t) => { canvas.seen.texts.length = canvas.seen.photos.length = 0; d.c.draw(canvas.ctx, { x: 0, y: 0, w: PANEL.w, h: PANEL.h }, t, d.c); return { words: canvas.words(), photos: canvas.seen.photos.filter((p) => p.alpha > 0.5).map((p) => p.name) }; },
    click: (key, event) => { const hit = mod.clipboardHits(d.c).find((h) => h.key === key); assert.ok(hit, `no hay botón ${key}`); return hit.fn(event); },
  };
}

const clip = (id, over = {}) => ({ id, kind: 'text', preview: `texto ${id}`, source: 'Bloc de notas', time: 1000 - Number(String(id).replace(/\D/g, '') || 0), ...over });
const shot = (id, over = {}) => clip(id, { kind: 'screenshot', preview: 'Captura', source: 'Recortes', thumb: PICTURE, width: 1920, height: 1080, picture: true, ...over });

describe('Portapapeles dibujado', () => {
  it('una imagen copiada se ve enseguida aunque el reloj de la página vaya muy por delante', () => {
    const panel = clipboardPanel([shot('1'), clip('2')]);
    panel.at(2); // el dibujo va por el segundo 2; la página lleva 90 s abierta
    assert.deepEqual(panel.draw(2).photos, []);
    panel.at(2.6);
    const { photos, words } = panel.draw(2.6);
    assert.deepEqual(photos, ['clip:1']);
    assert.ok(words.includes('texto 2'));
    assert.ok(panel.d.c.cards.every((card) => card.k === 1));
  });

  it('con «reducir movimiento» se ve en el primer cuadro', () => {
    const panel = clipboardPanel([shot('1')]);
    panel.at(2, true);
    assert.deepEqual(panel.draw(2).photos, ['clip:1']);
  });

  it('enseña la fila de arriba, seis tarjetas, y el resto con la rueda', () => {
    const items = Array.from({ length: 11 }, (_, i) => clip(String(i)));
    const panel = clipboardPanel(items, { files: 3 });
    for (let t = 2; t < 3; t += 1 / 60) panel.at(t);
    assert.equal(panel.d.c.cards.length, 6);
    const { words } = panel.draw(3);
    for (const want of ['Buscar en lo copiado', 'Todo', 'Imágenes', 'Bandeja', '3', 'texto 0', 'texto 5']) assert.ok(words.includes(want) || (want.startsWith('Buscar') && words.includes('Buscar')), `falta «${want}»`);
    assert.equal(panel.mod.clipboardWheel(100), true);
    for (let t = 3; t < 4; t += 1 / 60) panel.at(t);
    assert.ok(panel.draw(4).words.includes('texto 8'));
  });

  it('cada botón cae dentro del panel y las tarjetas no se pisan', () => {
    const panel = clipboardPanel(Array.from({ length: 9 }, (_, i) => clip(String(i))), { files: 12 });
    for (let t = 2; t < 3; t += 1 / 60) panel.at(t);
    const hits = panel.mod.clipboardHits(panel.d.c);
    for (const hit of hits) assert.ok(inside(hit, { x: 18, y: 66, w: 604, h: 216 }), `${hit.key} se sale`);
    hits.forEach((a, i) => hits.slice(i + 1).forEach((b) => assert.equal(overlap(a, b), false, `${a.key} pisa ${b.key}`)));
    const field = panel.mod.clipboardField();
    assert.ok(inside(field, hits.find((h) => h.key === 'clip:search')));
  });

  it('un clic la vuelve a copiar y se pone verde; si no se pudo, lo dice', async () => {
    const good = clipboardPanel([shot('1')]);
    good.at(3);
    good.at(4);
    await good.click('clip:1');
    good.at(4.1);
    assert.ok(good.draw(4.1).words.includes('¡Copiado!'));
    good.clock.page += 2000;
    good.at(6);
    assert.equal(good.draw(6).words.includes('¡Copiado!'), false);
    const bad = clipboardPanel([clip('1')], { copyOk: false });
    bad.at(3);
    bad.at(4);
    await bad.click('clip:1');
    bad.at(4.1);
    assert.ok(bad.draw(4.1).words.includes('No se pudo copiar'));
    const folder = clipboardPanel([clip('1', { kind: 'files', names: ['a.pdf'], count: 1, copies: false })]);
    folder.at(3);
    folder.at(4);
    await folder.click('clip:1');
    folder.at(4.1);
    assert.ok(folder.draw(4.1).words.includes('En su carpeta'));
  });

  it('filtros, Bandeja, pausa y vacío', () => {
    const panel = clipboardPanel([clip('1')], { paused: true });
    panel.at(3);
    panel.click('clip:f:image');
    panel.click('clip:tray');
    panel.click('clip:§pausa');
    assert.deepEqual(panel.calls, [['filtro', 'image'], ['parte', 'files'], ['click', 'clip-pause']]);
    const none = clipboardPanel([]);
    none.at(3);
    assert.ok(none.draw(3).words.includes('Aún no has copiado nada'));
    const stopped = clipboardPanel([], { paused: true });
    stopped.at(3);
    assert.ok(stopped.draw(3).words.includes('Reanudar'));
  });

  it('un texto largo se parte en dos renglones y termina en «…»', () => {
    const { mod } = clipboardPanel([]);
    const { ctx } = fakeCtx();
    ctx.font = '450 13px x';
    const lines = mod.splitLines(ctx, 'una frase bastante larga que no cabe de ninguna manera en una tarjeta tan pequeña', 160, 2);
    assert.equal(lines.length, 2);
    assert.match(lines[1], /…$/);
    for (const line of lines) assert.ok(ctx.measureText(line).width <= 160, line);
  });
});

describe('buscar en lo copiado', () => {
  let filterClips;
  before(() => {
    const source = read('renderer/modules/clipboard.js');
    const matches = source.slice(source.indexOf('const KIND_NAMES'), source.indexOf('\n}\n', source.indexOf('export function matchesClipFilter')) + 2).replace('export ', '');
    const normalize = source.slice(source.indexOf('function normalize('), source.indexOf('\n}\n', source.indexOf('function normalize(')) + 2);
    filterClips = pick('renderer/modules/clipboard.js', 'filterClips', {}, `${matches}\n${normalize}`);
  });
  const ids = (list) => list.map((item) => item.id);

  it('por texto, por programa, por nombre de archivo y por lo que es, sin importar tildes', () => {
    const items = [clip('1', { preview: 'La canción nueva', source: 'WhatsApp' }), shot('2'), clip('3', { kind: 'files', preview: 'a.png y 1 más', names: ['a.png', 'Perrito.jpg'], picture: true, source: 'Explorador' })];
    assert.deepEqual(ids(filterClips(items, 'all', 'cancion')), ['1']);
    assert.deepEqual(ids(filterClips(items, 'all', 'WHATS')), ['1']);
    assert.deepEqual(ids(filterClips(items, 'all', 'perrito')), ['3']);
    assert.deepEqual(ids(filterClips(items, 'all', 'captura')), ['2']);
    assert.deepEqual(ids(filterClips(items, 'all', 'imagen')), ['2', '3']);
    assert.deepEqual(ids(filterClips(items, 'all', 'nueva cancion')), ['1'], 'las palabras en cualquier orden');
    assert.deepEqual(ids(filterClips(items, 'all', 'cancion perrito')), []);
    assert.deepEqual(ids(filterClips(items, 'image', '')), ['2', '3']);
    assert.deepEqual(ids(filterClips(items, 'text', '')), ['1']);
  });

  it('los fijados van primero', () => {
    assert.deepEqual(ids(filterClips([clip('1'), clip('2', { pinned: true })], 'all', '')), ['2', '1']);
  });
});

const TOOLS = {
  mode: '', busy: false, status: '', error: false, statusAt: 0, canSend: true, canConvert: true, sharing: false, link: null, networks: 0, lossy: true,
  formats: ['PNG', 'JPG', 'WebP'].map((label, i) => ({ value: label.toLowerCase(), label, on: i === 0 })),
  qualities: ['Alta', 'Media', 'Baja'].map((label, i) => ({ value: label, label, on: i === 0 })),
  sizes: ['Original', '1920 px', '1280 px', '800 px'].map((label, i) => ({ value: String(i), label, on: i === 0 })),
};
const file = (id, over = {}) => ({ id, name: `foto ${id}.png`, folder: 'Descargas', ext: 'png', size: 420_000, isDir: false, missing: false, icon: PICTURE, thumbnail: true, ...over });

/** La Bandeja dibujada, con la página de mentira. */
function trayPanel(items, { chosen = items.slice(0, 1), tools = {}, max = 24, arrivals = new Map(), drop = '', hint = '', confirmClear = false } = {}) {
  const calls = [];
  const note = (name) => (...args) => calls.push([name, ...args]);
  const view = { items, max, chosen, arrivals, hint, confirmClear };
  const clock = { page: 90_000 };
  const island = { dataset: { drop } };
  const given = {
    window: { MichiIsla: M, notch: { tray: { remove: note('quitar'), open: note('abrir'), showInFolder: note('carpeta') } } },
    document: { getElementById: (id) => (id === 'island' ? island : id === 'drop' ? { dataset: { ext: 'png' } } : { click: note(id) }), fonts: { status: 'loaded' } },
    performance: { now: () => clock.page },
    chooseFile: note('elegir'),
    formatSize: (n) => `${Math.round(n / 1000)} KB`,
    getTray: () => view,
    getTrayView: () => view,
    getFileToolsView: () => ({ ...TOOLS, ...tools }),
    nextNetwork: note('red'),
    setFileOption: note('opción'),
    showSegment: note('parte'),
    askRepaint() {},
    ...grids,
    drawPicture: (ctx, img) => ctx.drawImage(img),
    picture: (key, src) => ({ img: { name: key, src, naturalWidth: 400, naturalHeight: 300 }, ready: true, failed: false, k: 1 }),
    getDragPoint: () => ({ x: 100, y: 40 }),
    setTimeout: () => 0,
    clearTimeout() {},
  };
  const mod = pageModule('renderer/modules/michi-bandeja.js', given, ['trayData', 'trayHits', 'trayWheel', 'drawDropOver', 'shortName', 'splitName']);
  const d = { stateAt: 2 };
  const canvas = fakeCtx();
  return {
    mod, d, calls, clock, view, island, canvas,
    at: (t, still = false) => { d.still = still; mod.trayData(d, t, 1 / 60, canvas.ctx); return d.tr; },
    open: (panel) => { for (let t = 2; t <= 3; t += 1 / 60) panel.at(t); return panel; },
    draw: (t = 3) => { canvas.seen.texts.length = canvas.seen.photos.length = 0; d.tr.draw(canvas.ctx, { x: 0, y: 0, w: PANEL.w, h: PANEL.h }, t, d.tr); return { words: canvas.words(), photos: canvas.seen.photos.filter((p) => p.alpha > 0.5).map((p) => p.name) }; },
    hits: () => mod.trayHits(d.tr),
    click: (key, event) => { const hit = mod.trayHits(d.tr).find((h) => h.key === key); assert.ok(hit, `no hay botón ${key}`); hit.fn(event); return calls.at(-1); },
  };
}
const openTray = (...args) => { const panel = trayPanel(...args); return panel.open(panel); };

describe('Bandeja dibujada', () => {
  it('lo que sueltas se ve aunque el reloj de la página vaya por delante', () => {
    const panel = trayPanel([file('1'), file('2', { name: 'tesis.pdf', ext: 'pdf', thumbnail: false, icon: '' })]);
    panel.at(2);
    panel.at(2.7);
    const { photos, words } = panel.draw(2.7);
    assert.ok(photos.includes('tray:1'));
    for (const want of ['Tu bandeja', '2 archivos', 'foto 1.png', 'tesis.pdf', 'Enviar al celular', '420 KB · Descargas']) assert.ok(words.includes(want), `falta «${want}»`);
    const still = trayPanel([file('1')]);
    still.at(2, true);
    assert.ok(still.draw(2).photos.includes('tray:1'), 'sin animaciones, en el primer cuadro');
  });

  it('en todos sus modos los botones caen dentro y no se pisan', () => {
    const many = Array.from({ length: 6 }, (_, i) => file(String(i)));
    const link = { name: 'Wi-Fi', url: 'http://x', qr: PICTURE };
    for (const [name, options] of Object.entries({
      normal: {}, varios: { chosen: many.slice(0, 3) }, convertir: { tools: { mode: 'convert' } }, celular: { tools: { mode: 'share', sharing: true, link, networks: 2 } }, 'no está': { chosen: [many[0]] },
    })) {
      const items = name === 'no está' ? [file('0', { missing: true, icon: '' }), ...many.slice(1)] : many;
      const panel = openTray(items, { ...options, ...(name === 'no está' ? { chosen: [items[0]] } : {}) });
      const hits = panel.hits();
      for (const hit of hits) assert.ok(inside(hit, { x: 18, y: 66, w: 604, h: 216 }), `${name}: ${hit.key} se sale`);
      const apart = hits.filter((h) => !/^tr:\d+(:|$)/.test(h.key));
      apart.forEach((a, i) => apart.slice(i + 1).forEach((b) => assert.equal(overlap(a, b), false, `${name}: ${a.key} pisa ${b.key}`)));
    }
  });

  it('cada clic hace lo suyo, y lo que no se puede no tiene botón', () => {
    const panel = openTray([file('1'), file('2')]);
    assert.deepEqual(panel.click('tr:2', { ctrlKey: true }), ['elegir', '2', { add: true, range: undefined }]);
    assert.deepEqual(panel.click('tr:2', { shiftKey: true, ctrlKey: false }), ['elegir', '2', { add: undefined, range: true }]);
    assert.deepEqual(panel.click('tr:2', { detail: 2 }), ['abrir', '2']);
    assert.deepEqual(panel.click('tr:1:x'), ['quitar', '1']);
    assert.deepEqual(panel.click('tr:1:dir'), ['carpeta', '1']);
    assert.equal(panel.click('tr:send')[0], 'file-tools-send');
    assert.equal(panel.click('tr:zip')[0], 'file-tools-zip');
    assert.equal(panel.click('tr:add')[0], 'tray-add');
    assert.equal(panel.click('tr:clear')[0], 'tray-clear');
    assert.deepEqual(panel.click('tr:clips'), ['parte', 'clips']);
    assert.deepEqual(panel.click('tr:preview'), ['abrir', '1']);
    assert.equal(panel.hits().find((h) => h.key === 'tr:2').drag, '2', 'se puede sacar arrastrándolo');
    const keys = (options) => openTray([file('1'), file('2')], options).hits().map((h) => h.key);
    assert.equal(keys({ tools: { canConvert: false } }).includes('tr:convert'), false);
    assert.equal(keys({ tools: { busy: true } }).includes('tr:send'), false);
    const convert = openTray([file('1')], { tools: { mode: 'convert' } });
    assert.deepEqual(convert.click('tr:format:webp'), ['opción', 'format', 'webp']);
    assert.equal(convert.click('tr:save')[0], 'file-tools-save');
    assert.equal(openTray([file('1')], { tools: { mode: 'convert', lossy: false } }).hits().some((h) => h.key.startsWith('tr:quality')), false, 'un PNG no tiene calidad');
  });

  it('un archivo que ya no está lo dice y solo se puede quitar', () => {
    const gone = file('1', { missing: true, icon: '' });
    const panel = openTray([gone]);
    const { words } = panel.draw();
    assert.ok(words.includes('No está') && words.includes('Se movió o se borró'));
    const keys = panel.hits().map((h) => h.key);
    for (const key of ['tr:send', 'tr:open', 'tr:1:dir']) assert.equal(keys.includes(key), false, key);
    assert.deepEqual(panel.click('tr:gone'), ['quitar', '1']);
    panel.click('tr:1', { detail: 2 });
    assert.equal(panel.calls.some(([name]) => name === 'abrir'), false);
  });

  it('vacía, llena, varios elegidos, avisos y borrar en dos pasos', () => {
    const empty = openTray([]);
    assert.ok(empty.draw().words.includes('Tu bandeja está vacía'));
    assert.deepEqual(empty.hits().map((h) => h.key), ['tr:clips', 'tr:add']);
    const items = Array.from({ length: 24 }, (_, i) => file(String(i)));
    const full = openTray(items, { chosen: items.slice(0, 2) });
    const { words } = full.draw();
    for (const want of ['Llena · 24 archivos', '2 archivos elegidos', '840 KB', '2 elegidos · arrástralos juntos afuera']) assert.ok(words.includes(want), `falta «${want}»`);
    assert.ok(openTray(items, { confirmClear: true }).draw().words.includes('¿Vaciar?'));
    assert.ok(openTray(items, { hint: 'La bandeja está llena' }).draw().words.includes('La bandeja está llena'));
  });

  it('la rueda mueve la fila, también de lado', () => {
    const panel = openTray(Array.from({ length: 8 }, (_, i) => file(String(i))));
    assert.equal(panel.mod.trayWheel({ deltaX: 0, deltaY: 300 }), true);
    for (let t = 3; t < 4; t += 1 / 60) panel.at(t);
    assert.ok(panel.draw(4).words.includes('foto 4.png'));
    assert.deepEqual(panel.hits().filter((h) => h.drag).map((h) => h.key), ['tr:3', 'tr:4', 'tr:5']);
    assert.equal(openTray([file('1')]).mod.trayWheel({ deltaX: 0, deltaY: 300 }), false);
  });

  it('los nombres largos se parten y siempre se ve la extensión', () => {
    const { mod } = trayPanel([]);
    const { ctx } = fakeCtx();
    ctx.font = '600 11.5px x';
    for (const name of ['informe trimestral con un nombre muy largo.pdf', 'IMG_20261221_213344_HDR_retocada_final.jpeg', 'sinespaciosnadaquecortarporningunladoaqui.png']) {
      const lines = mod.splitName(ctx, name, 94);
      assert.equal(lines.length, 2);
      for (const line of lines) assert.ok(ctx.measureText(line).width <= 94, line);
      assert.ok(lines[1].endsWith(name.slice(-4)), lines[1]);
    }
    assert.deepEqual(mod.splitName(ctx, 'corto.txt', 94), ['corto.txt']);
    assert.equal(mod.shortName(ctx, 'corto.txt', 94), 'corto.txt');
  });
});

describe('«Suelta aquí» encima del panel', () => {
  const over = (items, drop, t = 5) => {
    const panel = trayPanel(items, { drop });
    const isl = { t: 4, w: { x: 640 }, h: { x: 300 }, r: { x: 46 }, cx: 320, top: 0 };
    for (; isl.t <= t; isl.t += 1 / 60) { panel.canvas.seen.texts.length = 0; panel.mod.drawDropOver(panel.canvas.ctx, isl, 1 / 60, false); }
    return panel.canvas.words();
  };

  it('invita, dice que guarda y, si está llena, lo avisa antes de soltar', () => {
    assert.deepEqual(over([], ''), []);
    assert.deepEqual(over([], 'over'), ['Suelta aquí', 'Se guarda en tu bandeja']);
    assert.ok(over([], 'landed').includes('Guardando…'));
    assert.deepEqual(over(Array.from({ length: 24 }, (_, i) => file(String(i))), 'over'), ['Bandeja llena', 'Caben 24: saca o quita alguno']);
  });
});

describe('la isla cerrada cuenta lo que pasó de verdad al soltar', () => {
  const say = (data, t = 12) => {
    const isl = new M.Island(700, 6);
    isl.set('soltar');
    isl.snap(M.SHAPES.soltar.w, M.SHAPES.soltar.h, M.SHAPES.soltar.r);
    isl.prev = null; isl.t = t; isl.changedAt = 0;
    Object.assign(isl.data, { dropNear: 1, droppedAt: null, dropFrom: { x: 10, y: 10 }, trayCount: 2 }, data);
    const { ctx, words } = fakeCtx();
    isl.draw(ctx);
    return words();
  };

  it('guardando, guardado o sin sitio', () => {
    assert.ok(say({}).includes('Suelta aquí'));
    const drop = (title, sub, toldAt) => ({ droppedAt: 10, drop: { title, sub, toldAt, ext: 'png' } });
    assert.ok(say(drop('Guardando…', '1 archivo', null), 10.3).includes('Guardando…'));
    const saved = say(drop('¡Guardado!', '2 archivos en la bandeja', 10.6));
    assert.ok(saved.includes('¡Guardado!') && saved.includes('2'));
    const full = say({ ...drop('La bandeja está llena', 'Caben 24', 10.6), dropFull: true });
    assert.ok(full.includes('La bandeja está llena'));
    assert.equal(full.includes('¡Guardado!'), false);
  });

  it('lo que dice cuadra con el número de al lado, que es el total', () => {
    const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
    const savedText = pick('renderer/modules/tray.js', 'savedText', { plural });
    assert.equal(savedText(1, 1), '1 archivo en la bandeja');
    assert.equal(savedText(3, 3), '3 archivos en la bandeja');
    assert.equal(savedText(1, 4), '1 archivo más · ya son 4');
    assert.equal(savedText(2, 24, 1), '2 archivos más · 1 no cabía');
    assert.equal(savedText(24, 24, 6), '24 archivos en la bandeja · 6 no cabían');
  });
});

describe('elegir archivos de la bandeja', () => {
  const choose = (chosen, anchor, id, options) => {
    let got = null;
    const tray = { items: ['a', 'b', 'c', 'd'].map((one) => ({ id: one })) };
    const fn = pick('renderer/modules/tray.js', 'chooseFile', { tray, chosen: chosen.map((one) => ({ id: one })), selectFiles: (ids) => { got = ids; } }, `let anchorId = ${JSON.stringify(anchor)};`);
    fn(id, options);
    return got;
  };

  it('como en el Explorador: clic, Ctrl y Mayús', () => {
    assert.deepEqual(choose(['a'], 'a', 'c'), ['c']);
    assert.deepEqual(choose(['c'], 'c', 'a', { add: true }), ['a', 'c'], 'en el orden en que se ven');
    assert.deepEqual(choose(['a', 'c'], 'a', 'c', { add: true }), ['a']);
    assert.equal(choose(['a'], 'a', 'a', { add: true }), null, 'siempre queda uno elegido');
    assert.deepEqual(choose(['b'], 'b', 'd', { range: true }), ['b', 'c', 'd']);
    assert.deepEqual(choose(['d'], 'd', 'b', { range: true }), ['b', 'c', 'd']);
    assert.deepEqual(choose(['a'], '', 'c', { range: true }), ['a', 'b', 'c'], 'sin haber pulsado antes, desde el que está elegido');
  });
});

describe('Agenda dibujada', () => {
  it('los eventos se ven aunque el reloj de la página vaya por delante', () => {
    const view = () => ({ year: 2026, month: 11, days: 31, firstWeekday: 1, today: 21, selectedDay: 21, selectedIsToday: false, selected: new Date(2026, 11, 21), busy: [21], items: [{ kind: 'event', title: 'Dentista', time: '9:00', at: 540 }] });
    const data = pick('renderer/modules/michi-panel.js', 'agendaData', { getAgendaView: view, agendaList: () => null, performance: { now: () => 90_000 } }, 'let agendaSel = 0; let agendaSelAt = 0;');
    const shown = (d, t) => {
      data(d, t);
      const isl = new M.Island(700, 6);
      isl.set('panelAgenda');
      isl.snap(PANEL.w, PANEL.h, PANEL.r);
      isl.prev = null; isl.changedAt = 0;
      const { ctx, words } = fakeCtx();
      isl.t = t;
      Object.assign(isl.data, d);
      isl.draw(ctx);
      return words().includes('Dentista');
    };
    const d = { stateAt: 2 };
    assert.equal(shown(d, 2.01), false);
    assert.equal(shown(d, 2.7), true);
    assert.equal(shown({ stateAt: 5, still: true }, 5), true, 'sin animaciones, en el primer cuadro');
  });

  it('cada tarea sale con su nombre y su hora, y sin hora van primero las urgentes', () => {
    const { getAgendaView, setAgendaTasks, setAgendaCalendar } = pageModule('renderer/modules/agenda.js', {
      $: () => null, setText() {}, capitalize: String, createMotionGroup: () => ({}), cssEasing: () => '', getMotionScale: () => 0, state: {}, onClockTick() {}, syncNoteTasks() {}, reactClawd() {},
      getCurrentTab: () => '', onTabChange() {}, claimPanelPopover() {}, onPanelChange() {}, releasePanelPopover() {}, document: { activeElement: null, querySelectorAll: () => [], querySelector: () => null }, window: {},
    }, ['getAgendaView', 'setAgendaTasks', 'setAgendaCalendar']);
    const now = new Date();
    const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const task = (text, over) => ({ id: text, text, date, dueTime: null, priority: 'normal', completed: false, ...over });
    setAgendaTasks({ tasks: [task('Hecha', { completed: true }), task('Regar las plantas'), task('Llamar al médico', { priority: 'urgent' }), task('Comprar el regalo', { dueTime: '18:30' })] });
    setAgendaCalendar({ events: [{ title: 'Dentista', date, time: '09:00', endTime: '09:30', allDay: false }] });
    const { items } = getAgendaView();
    assert.deepEqual(items.map((item) => item.title), ['Dentista', 'Comprar el regalo', 'Llamar al médico', 'Regar las plantas', 'Hecha']);
    assert.deepEqual(items.map((item) => item.time), ['09:00 – 09:30', '18:30', '', '', '']);
  });
});

describe('la Bandeja en el panel', () => {
  it('tiene su sitio en «Más» y comparte página con el Portapapeles', () => {
    const calls = [];
    const open = pick('renderer/modules/michi-panel.js', 'openTab', { showSegment: (name) => calls.push(['parte', name]), goTab: (name) => calls.push(['pestaña', name]) });
    open('tray');
    open('clipboard');
    open('agenda');
    assert.deepEqual(calls, [['parte', 'files'], ['pestaña', 'clipboard'], ['parte', 'clips'], ['pestaña', 'clipboard'], ['pestaña', 'agenda']]);
    assert.match(read('renderer/modules/michi-panel.js'), /\['tray', 'Bandeja'\]/);
  });

  it('se dibuja en vez de esconderse', () => {
    let segment = 'files';
    const proto = (tab) => pick('renderer/modules/michi-panel.js', 'panelProto', {
      curTab: () => tab, notePart: () => 'note', menu: {}, models: {}, closeList() {}, state: { airpodsOpen: false }, document: { querySelectorAll: () => [] }, $: () => null, getSegment: () => segment, PANEL_OF: { clipboard: 'panelPortapapeles', music: 'panelMusica' },
    }, "let lastTab = ''; let fullView = '';")();
    assert.equal(proto('clipboard'), 'panelBandeja');
    segment = 'clips';
    assert.equal(proto('clipboard'), 'panelPortapapeles');
    assert.equal(proto('music'), 'panelMusica');
  });

  it('con «reducir movimiento», cada cosa que cambia pide su cuadro', () => {
    const lienzo = read('renderer/modules/michi-lienzo.js');
    for (const ask of [/onTrayChange\?\.\(\(\) => wake\(\)\)/, /onClipsChange\(\(\) => wake\(\)\)/, /onSegmentChange\(\(\) => \{ apply\(\); wake\(\); \}\)/, /setRepaint\(\(\) => wake\(\)\)/, /'data-drop'\]/]) assert.match(lienzo, ask);
  });

  it('las entradas nunca se miden con el reloj de la página', () => {
    for (const name of ['michi-portapapeles', 'michi-bandeja']) assert.match(read(`renderer/modules/${name}.js`), /grid\.entered\([\w.]+, t\)/, name);
    const rejilla = read('renderer/modules/michi-rejilla.js').replace(/\/\/.*|\/\*[\s\S]*?\*\//g, '');
    const uses = rejilla.match(/performance\.now\(\)/g) || [];
    assert.equal(uses.length, 2, 'solo para saber cuándo se soltó la rueda');
    assert.doesNotMatch(read('renderer/modules/michi-panel.js'), /panelSince/);
  });
});
