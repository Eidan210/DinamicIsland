'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');

describe('Landing de Michi', () => {
  const html = read('landing/index.html');
  const css = read('landing/styles.css');
  const js = read('landing/app.js');
  const commerce = read('landing/commerce.js');

  it('usa branding Michi sin marcas Liquid Glass ni referencias a Clawd o Notch en la página', () => {
    assert.doesNotMatch(html, /clawd/i, 'landing/index.html no debe contener referencias antiguas a Clawd');
    assert.doesNotMatch(css, /clawd/i, 'landing/styles.css no debe contener selectores antiguos de Clawd');
    assert.doesNotMatch(js, /clawd/i, 'landing/app.js no debe contener handlers antiguos de Clawd');

    assert.doesNotMatch(html, /liquid[\s-]*glass/i, 'landing/index.html no debe usar Liquid Glass');
    assert.doesNotMatch(css, /liquid[\s-]*glass/i, 'landing/styles.css no debe usar Liquid Glass');
    assert.doesNotMatch(js, /liquid[\s-]*glass/i, 'landing/app.js no debe usar Liquid Glass');

    // Los nombres de archivo (assets locales y el .exe del Release) conservan el nombre del artefacto.
    const htmlWithoutAssetFilenames = html.replace(/(?:assets|releases\/download\/v[a-z0-9_.-]+)\/[a-z0-9_.-]+/gi, '');
    assert.doesNotMatch(htmlWithoutAssetFilenames, /\bnotch\b/i, 'landing/index.html debe renombrar Notch a Michi');
    assert.doesNotMatch(js, /\bnotch\b/i, 'landing/app.js debe renombrar Notch a Michi');
    assert.ok(html.includes('Cristal Vivo'), 'debe usar el nombre Cristal Vivo');
    assert.ok(html.includes('id="i-michi-mark"'), 'debe incluir emblema SVG #i-michi-mark');

    for (const sym of [
      'i-kitten-sentado',
      'i-kitten-sentado-happy',
      'i-kitten-saludando',
      'i-kitten-acostado',
      'i-kitten-durmiendo',
      'i-kitten-santa-hat',
      'i-kitten-headphones',
      'i-kitten-dj-booth',
      'i-kitten-dj-neon',
      'i-kitten-dj-radio',
      'i-kitten-music-notes',
    ]) {
      assert.ok(html.includes(`id="${sym}"`), `falta símbolo SVG #${sym}`);
    }

    assert.ok(html.includes('id="mascota"'), 'falta sección #mascota');
    assert.equal((html.match(/class="mascot-state-card/g) || []).length, 4, 'debe mostrar las 4 poses del gatito');
    assert.ok(html.includes('data-costume-choice="christmas"'), 'falta selector de gorro navideño');
    assert.ok(html.includes('data-costume-choice="headphones"'), 'falta selector de auriculares DJ');
  });

  it('mantiene header adaptativo de una sola línea con menú popover nativo y sin saltos', () => {
    assert.ok(html.includes('id="site-menu"'), 'falta menú #site-menu');
    assert.match(html, /id="menu-button"[^>]*popovertarget="site-menu"/);
    assert.match(html, /id="site-menu"[^>]*popover="auto"/);
    assert.match(css, /\.nav-shell\s*>\s*\*\s*\{[\s\S]*flex-shrink:\s*0;[\s\S]*white-space:\s*nowrap;/);
    assert.match(css, /\.site-header\.is-wide\s+\.menu-button\s*\{[\s\S]*display:\s*none;/);
    assert.match(css, /\.site-menu\[popover\]:is\(:popover-open,\s*\.\\:popover-open\)/);
    assert.match(js, /ResizeObserver/);
    assert.match(js, /typeof menu\.showPopover !== 'function'/);
    assert.match(js, /menu\.classList\.add\('local-popover'\)/);
    assert.doesNotMatch(js, /unpkg\.com/);
  });

  it('muestra la función de IA rápida controlando tu PC en tiempo real', () => {
    assert.match(html, /Usar mi PC/);
    assert.match(html, /Gemini está viendo tu pantalla/);
    assert.match(html, /Ctrl\s*\+\s*Alt\s*\+\s*Esc|Ctrl\+Alt\+Esc/);
    assert.ok(html.includes('assets/ai-quick-pc-live.png'), 'debe referenciar ai-quick-pc-live.png');
    assert.ok(html.includes('assets/ai-quick-both-expanded-glass.png'), 'debe referenciar ai-quick-both-expanded-glass.png');
    assert.equal((html.match(/class="pc-sub-btn/g) || []).length, 3, 'Stage 04 debe tener 3 sub-vistas de PC/voz');
  });

  it('incluye decoración navideña accesible y pausable respetando prefers-reduced-motion', () => {
    assert.ok(html.includes('data-festive="on"'));
    assert.ok(html.includes('id="festive-toggle"'));
    assert.ok(html.includes('id="i-pine-sprig"'));
    assert.ok(html.includes('id="i-christmas-wreath"'));
    assert.ok(html.includes('class="hero-garland"'));
    assert.ok(html.includes('class="snow-layer"'));

    assert.match(js, /matchMedia\('\(prefers-reduced-motion: reduce\)'\)/);
    assert.match(css, /html:is\(\[data-motion-active\], \[data-motion="paused"\]\) \.flake\s*\{[^}]*animation:\s*hero-snowfall/);
    assert.match(css, /\[data-ambient-paused\][^}]*--ambient-play:\s*paused/);
    assert.match(css, /animation-play-state:\s*var\(--ambient-play, running\)/);
    assert.match(css, /html\[data-festive="off"\][\s\S]*\.hero-garland/);
    assert.match(css, /:not\(\[data-motion-active\], \[data-motion="paused"\]\) \.snow-layer\s*\{\s*display:\s*none/);
  });

  it('dispone una cinta hacia la izquierda con pausa y una copia visual de sus funciones', () => {
    assert.match(html, /id="marquee-toggle"[^>]*aria-controls="feature-ticker"/);
    assert.match(html, /id="feature-ticker"[^>]*>[\s\S]*?IA Usa tu PC en vivo/);
    assert.match(css, /@keyframes marquee-slide\s*\{[\s\S]*?to \{ transform:\s*translate3d\(-50%, 0, 0\)/);
    assert.match(css, /\.marquee-track\s*\{[^}]*animation:\s*marquee-slide\s+\d+s linear infinite/);
    assert.match(js, /copy\.setAttribute\('aria-hidden', 'true'\)/);
    assert.match(js, /marqueeSection\.toggleAttribute\('data-marquee-paused'\)/);
  });

  it('ofrece la beta gratuita y muestra Premium de pago único mientras se prepara la venta', () => {
    assert.ok(html.includes('id="pago-beta"'), 'falta sección #pago-beta');
    assert.equal((html.match(/<article class="pricing-card/g) || []).length, 2);
    assert.match(html, /<h3>Michi gratis<\/h3>[\s\S]*?Gratis/);
    assert.match(html, /id="premium-name">Michi Premium<\/h3>[\s\S]*?Precio de lanzamiento[\s\S]*?id="premium-price" class="price-amount">10 €<[\s\S]*?20 €<\/s>/);
    assert.match(html, /id="premium-buy"[^>]*hidden/);
    assert.doesNotMatch(html, /name="billingCycle"|Michi Equipos|Compra exitosa/);
    assert.match(commerce, /api\('\/api\/store'\)/);
    assert.match(commerce, /api\('\/api\/orders'/);

    assert.match(css, /@supports \(grid-template-rows:\s*subgrid\)/);
    assert.match(css, /dialog:modal\s*\{[\s\S]*?overscroll-behavior:\s*contain;/);
    assert.match(css, /dialog::backdrop\s*\{[\s\S]*?overflow:\s*hidden;[\s\S]*?overscroll-behavior:\s*contain;/);

    const dialogTagMatch = html.match(/<dialog[^>]*id="premium-checkout"[^>]*>/);
    assert.ok(dialogTagMatch, 'falta el resumen de compra');
    assert.match(dialogTagMatch[0], /closedby="any"/);
    assert.match(dialogTagMatch[0], /aria-labelledby="checkout-title"/);
    assert.doesNotMatch(dialogTagMatch[0], /role="dialog"|aria-modal/, 'un <dialog> nativo no debe duplicar role="dialog" ni aria-modal');

    assert.match(html, /id="checkout-email"[^>]*autocomplete="email"/);
    assert.match(html, /<input name="terms" type="checkbox" required>/);
    assert.match(html, /<input name="privacy" type="checkbox" required>/);
    assert.match(html, /id="checkout-export"/);
    assert.match(html, /href="legal\.html#atencion"/);
  });

  it('cumple reglas de semántica HTML, controles de movimiento e imágenes locales válidas', () => {
    const motionBtnTag = html.match(/<button[^>]*id="motion-toggle"[^>]*>/s);
    const marqueeBtnTag = html.match(/<button[^>]*id="marquee-toggle"[^>]*>/s);
    assert.ok(motionBtnTag && !motionBtnTag[0].includes('aria-pressed'), '#motion-toggle cambia su texto y no debe llevar aria-pressed');
    assert.ok(marqueeBtnTag && !marqueeBtnTag[0].includes('aria-pressed'), '#marquee-toggle cambia su texto y no debe llevar aria-pressed');

    const heroIslandMatch = html.match(/<button[^>]*id="hero-mini-island"[^>]*>/s);
    assert.ok(heroIslandMatch, '.hero-mini-island debe ser un <button> nativo y no un <div tabindex="0">');
    assert.match(html, /class="hero-peek-img"[\s\S]*?fetchpriority="high"/);

    const refs = new Set();
    for (const m of html.matchAll(/(?:src|href)="(assets\/[^"]+)"/g)) {
      refs.add(m[1]);
    }
    assert.ok(refs.size >= 8, 'debe referenciar las capturas reales de Notch');
    for (const rel of refs) {
      assert.ok(fs.existsSync(path.join(ROOT, 'landing', rel)), `falta recurso referenciado: landing/${rel}`);
    }
  });

  it('presenta las funciones Premium con imágenes locales y paneles enlazados a sus pestañas', () => {
    assert.match(html, /href="#premium">Premium/);
    for (const [key, image] of [['local', 'ia-local'], ['memory', 'memoria'], ['voice', 'voz'], ['draft', 'borrador'], ['palette', 'paleta']]) {
      assert.match(html, new RegExp(`id="premium-${key}-tab"[^>]*role="tab"[^>]*aria-controls="premium-${key}-panel"`));
      assert.match(html, new RegExp(`id="premium-${key}-panel"[^>]*aria-labelledby="premium-${key}-tab"`));
      assert.ok(fs.existsSync(path.join(ROOT, `landing/assets/premium-${image}.png`)));
    }
    const features = html.match(/<ul id="premium-features"[\s\S]*?<\/ul>/)?.[0] || '';
    assert.match(features, /Qwen3/);
    assert.match(features, /Memoria Markdown/);
    assert.match(features, /Borradores Markdown del chat/);
    assert.match(features, /Paleta Ctrl\+K/);
    assert.match(features, /Dictado local/);
    assert.match(js, /wireTablist\('\.premium-tabs'/);
    assert.match(commerce, /list\.replaceChildren\(\.\.\.offer\.features\.map/);
  });

  it('mantiene fidelidad visual del gorro navideño, escenas DJ y adornos reales de la isla en #mascota', () => {
    const hatSym = html.match(/<symbol id="i-kitten-santa-hat"[\s\S]*?<\/symbol>/)?.[0] || '';
    const hpSym = html.match(/<symbol id="i-kitten-headphones"[\s\S]*?<\/symbol>/)?.[0] || '';
    const djSym = html.match(/<symbol id="i-kitten-dj-booth"[\s\S]*?<\/symbol>/)?.[0] || '';
    const wreathSym = html.match(/<symbol id="i-christmas-wreath"[\s\S]*?<\/symbol>/)?.[0] || '';
    const sprigSym = html.match(/<symbol id="i-pine-sprig"[\s\S]*?<\/symbol>/)?.[0] || '';
    assert.match(hatSym, /shape-rendering="geometricPrecision"/);
    assert.match(hatSym, /stroke="#9b3542"/);
    assert.match(hatSym, /stroke="#b7a18d"/);
    assert.match(hpSym, /shape-rendering="geometricPrecision"/);
    assert.match(hpSym, /stroke="#91a6bd"/);
    assert.match(hpSym, /fill="#a5bacb"/);
    assert.match(hpSym, /fill="#a6d6bc"/);
    assert.match(djSym, /transform="translate\(5\.5 9\)"/);
    assert.match(wreathSym, /viewBox="0 0 180 180"/);
    assert.match(sprigSym, /fill="#b46c64"/);

    const cardsSection = html.match(/<div class="mascot-cards"[\s\S]*?<p class="mascot-live-status"/)?.[0] || '';
    assert.match(cardsSection, /<use class="mascot-prop-christmas" href="#i-kitten-santa-hat" x="11\.5" y="3\.4"/);
    assert.match(cardsSection, /<use class="mascot-prop-christmas" href="#i-kitten-santa-hat" x="13" y="5\.4"/);
    assert.match(css, /\.mascot-cards\[data-costume="headphones"\]\s+\.mascot-pose-layer\s*\{\s*display:\s*none;/);
  });
});

it('la landing compara Michi gratis y Michi Premium en una tabla accesible', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'landing', 'index.html'), 'utf8');
  const table = html.slice(html.indexOf('<section class="compare"'), html.indexOf('</section>', html.indexOf('<section class="compare"')));
  assert.match(table, /<table class="compare-table">/);
  assert.match(table, /<caption class="sr-only">/);
  assert.match(table, /<th scope="col"><span class="compare-name">Michi gratis<\/span>/);
  assert.match(table, /<span class="compare-name">Michi Premium<\/span><a class="compare-cta" href="\/canjear">/);
  const rows = table.match(/<tr><th scope="row">/g) || [];
  assert.ok(rows.length >= 20);
  for (const row of table.match(/<tr><th scope="row">.*?<\/tr>/g)) assert.equal((row.match(/<td/g) || []).length, 2, row);
  const priceRows = table.match(/<tr><th scope="row">[^<]*<\/th>.*?<\/tr>/g).filter(row => /€/.test(row));
  assert.equal(priceRows.length, 1, 'el precio solo aparece en su fila');
  assert.match(priceRows[0], /<th scope="row">Precio<\/th>.*Gratis.*10 €.*<s class="price-was">.*20 €<\/s>.*Precio de lanzamiento/);
  assert.doesNotMatch(table, /prueba gratis|hasta el \d/i, 'sin prueba gratis ni fecha de fin');
});
