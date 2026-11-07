// =============================================================================
//  test/musica-barra-luz.test.js — Barra de progreso gruesa y luz de la música
//  glide.js: una sola animación lineal; solo se recoloca si la posición real
//  se aparta de lo previsto. Comprobado con un elemento falso.
// =============================================================================

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

function fakeElement() {
  const el = {
    style: {},
    runs: [], // animaciones lanzadas
    animate(frames, options) {
      const run = { frames, options, cancelled: false, cancel() { run.cancelled = true; } };
      el.runs.push(run);
      return run;
    },
  };
  return el;
}

describe('glide.js — barra que avanza sola', () => {
  let createGlide;
  let el;
  let glide;
  const media = (over = {}) => ({ title: 'T', artist: 'A', duration: 200, position: 50, rate: 1, timestamp: Date.now(), ...over });

  beforeEach(async () => {
    globalThis.document = { documentElement: { dataset: {} } };
    ({ createGlide } = await import('../renderer/modules/glide.js'));
    el = fakeElement();
    glide = createGlide(el);
  });

  it('sonando: una animación lineal de la posición actual hasta el final de la canción', () => {
    glide.sync(media({ position: 50 }));
    assert.equal(el.runs.length, 1);
    const [run] = el.runs;
    assert.equal(run.options.easing, 'linear');
    assert.equal(run.frames[0].translate, '-75% 0'); // 50/200 = 25 % → falta el 75 %
    assert.equal(run.frames[1].translate, '0% 0');
    assert.ok(Math.abs(run.options.duration - 150000) < 50, 'dura lo que falta (150 s)');
  });

  it('la velocidad de reproducción acorta la animación', () => {
    glide.sync(media({ position: 100, rate: 2 }));
    assert.ok(Math.abs(el.runs[0].options.duration - 50000) < 50);
  });

  it('un aviso coherente no reinicia la animación; un salto, sí', () => {
    glide.sync(media({ position: 50, timestamp: Date.now() }));
    glide.sync(media({ position: 50.5, timestamp: Date.now() })); // medio segundo de deriva: tolerable
    assert.equal(el.runs.length, 1);
    glide.sync(media({ position: 120, timestamp: Date.now() })); // salto
    assert.equal(el.runs.length, 2);
    assert.equal(el.runs[0].cancelled, true, 'la anterior se cancela');
  });

  it('otra canción recoloca aunque la posición coincida', () => {
    glide.sync(media());
    glide.sync(media({ title: 'Otra' }));
    assert.equal(el.runs.length, 2);
  });

  it('pausa: sin animación, la barra queda quieta en su sitio', () => {
    glide.sync(media({ position: 100 }));
    glide.sync(media({ position: 100 }), { playing: false });
    assert.equal(el.runs[0].cancelled, true);
    assert.equal(el.runs.length, 1, 'no lanza otra');
    assert.equal(el.style.translate, '-50% 0');
  });

  it('sin duración (directo): vacía, sin animación', () => {
    glide.sync(media({ duration: 0 }));
    assert.equal(el.runs.length, 0);
    assert.equal(el.style.translate, '-100% 0');
  });

  it('con las animaciones apagadas: se coloca pero no se anima', () => {
    document.documentElement.dataset.reduceMotion = 'true';
    glide.sync(media({ position: 100 }));
    assert.equal(el.runs.length, 0);
    assert.equal(el.style.translate, '-50% 0');
  });

  it('un elemento sin animate() (o ausente) no rompe nada', async () => {
    createGlide(null).sync(media());
    createGlide({ style: {} }).sync(media());
  });
});

describe('Barra gruesa y luz de la música: marcado y estilos', () => {
  it('index.html: barra con pista y relleno (sin canvas ni tirador de la ola) y línea de luz', () => {
    const html = read('renderer/index.html');
    assert.ok(html.includes('class="bar-track"') && html.includes('id="player-fill"'));
    assert.ok(!html.includes('id="player-wave"') && !html.includes('id="player-knob"'));
    assert.ok(html.includes('class="light-progress"'));
  });

  it('wave.js ya no existe y nadie lo importa', () => {
    assert.ok(!fs.existsSync(path.join(__dirname, '../renderer/modules/wave.js')));
    for (const file of fs.readdirSync(path.join(__dirname, '../renderer/modules'))) {
      assert.ok(!read(`renderer/modules/${file}`).includes("from './wave.js'"), file);
    }
  });

  it('light.js: el evento music usa el efecto "music" y exporta syncMusicLight', async () => {
    const { LIGHT_EVENTS, syncMusicLight } = await import('../renderer/modules/light.js');
    assert.equal(LIGHT_EVENTS.music.effect, 'music');
    assert.equal(typeof syncMusicLight, 'function');
  });

  it('music.js sincroniza la barra y la luz con cada aviso', () => {
    const music = read('renderer/modules/music.js');
    assert.match(music, /syncMusicLight\(\{ trackChanged: key !== previousKey \}\)/);
    assert.match(music, /barGlide\.sync\(state\.media, \{ playing: isPlaying\(\) \}\)/);
  });

  it('styles.css: anillo con los colores de la carátula, línea de progreso y barra que engorda', () => {
    const css = read('renderer/styles.css');
    assert.match(css, /\.island-light\[data-effect="music"\] \.light-edge \{[^}]*var\(--art-1/);
    assert.match(css, /\.light-progress \{[^}]*translate: -100% 0/);
    assert.match(css, /\.island\[data-shape="expanded"\] \.light-progress \{\s*display: none/);
    assert.match(css, /\.player\[data-can-seek="true"\] \.bar:hover \.bar-track \{\s*height: 12px/);
  });
});
