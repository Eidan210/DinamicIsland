// =============================================================================
//  test/musica-barra-luz.test.js — Progreso de música y luz de la isla
//  glide.js: una sola animación a saltos (2 por segundo); solo se recoloca si
//  la posición real se aparta de lo previsto. Comprobado con un elemento falso.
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

  beforeEach(async (context) => {
    context.mock.method(Date, 'now', () => 1_700_000_000_000);
    globalThis.document = { documentElement: { dataset: {} } };
    ({ createGlide } = await import('../renderer/modules/glide.js'));
    el = fakeElement();
    glide = createGlide(el);
  });

  it('sonando: una animación a saltos de la posición actual hasta el final de la canción', () => {
    glide.sync(media({ position: 50 }));
    assert.equal(el.runs.length, 1);
    const [run] = el.runs;
    // 150 s a 2 saltos por segundo: lineal redibujaba la ventana en cada fotograma (240 Hz).
    assert.equal(run.options.easing, 'steps(300, end)');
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

describe('Progreso Studio y luz de la música: marcado y estilos', () => {
  it('index.html: progreso accesible con relleno HTML y línea de luz', () => {
    const html = read('renderer/index.html');
    assert.ok(html.includes('class="bar-progress-track"') && html.includes('id="player-fill"'));
    assert.ok(!html.includes('id="player-wave"') && !html.includes('id="player-knob"'));
    assert.match(html, /id="player-bar"[^>]*role="slider"/);
    assert.match(html, /id="island-song-progress"[^>]*role="progressbar"/);
  });

  it('light.js: el evento music usa el efecto "music" y exporta syncMusicLight', async () => {
    const { LIGHT_EVENTS, syncMusicLight } = await import('../renderer/modules/light.js');
    assert.equal(LIGHT_EVENTS.music.effect, 'music');
    assert.equal(typeof syncMusicLight, 'function');
  });

  it('music.js sincroniza la barra y la luz con cada aviso', () => {
    const music = read('renderer/modules/music.js');
    assert.match(music, /syncMusicLight\(\{ trackChanged: key !== previousKey \}\)/);
    assert.match(music, /barWave\.refresh\(\)/);
  });

  it('styles.css: colores de carátula, progreso compacto y relleno claro', () => {
    const css = read('renderer/styles.css');
    assert.match(css, /\.outline-start \{[^}]*var\(--art-1/);
    assert.match(css, /\.song-progress \{[^}]*overflow: hidden/);
    assert.match(css, /\.song-progress-fill \{[^}]*translate: -100% 0/);
    assert.match(css, /\.bar-fill \{[^}]*var\(--music-accent/);
    assert.match(css, /\.bar-fill \{[^}]*fill: color-mix\([^;]*var\(--text-strong\)/);
  });
});
