'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');

describe('Landing Page de Michi: Gatito, Navidad, IA en PC y Pago Beta', () => {
  const html = read('landing/index.html');
  const css = read('landing/styles.css');
  const js = read('landing/app.js');

  it('usa branding Michi sin marcas Liquid Glass ni referencias a Clawd o Notch en la página', () => {
    assert.doesNotMatch(html, /clawd/i, 'landing/index.html no debe contener referencias antiguas a Clawd');
    assert.doesNotMatch(css, /clawd/i, 'landing/styles.css no debe contener selectores antiguos de Clawd');
    assert.doesNotMatch(js, /clawd/i, 'landing/app.js no debe contener handlers antiguos de Clawd');

    assert.doesNotMatch(html, /liquid[\s-]*glass/i, 'landing/index.html no debe usar Liquid Glass');
    assert.doesNotMatch(css, /liquid[\s-]*glass/i, 'landing/styles.css no debe usar Liquid Glass');
    assert.doesNotMatch(js, /liquid[\s-]*glass/i, 'landing/app.js no debe usar Liquid Glass');

    const htmlWithoutAssetFilenames = html.replace(/assets\/[a-z0-9_.-]+/gi, '');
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
    assert.match(js, /HTMLElement\.prototype,\s*['"]popover['"]/);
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

    assert.match(css, /@media \(prefers-reduced-motion: no-preference\)[\s\S]*hero-snowfall/);
    assert.match(css, /html\[data-motion="paused"\][\s\S]*\.flake[\s\S]*animation-play-state:\s*paused/);
    assert.match(css, /html\[data-festive="off"\][\s\S]*\.hero-garland/);
    assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.snow-layer[\s\S]*display:\s*none/);
  });

  it('incluye sección de Pago Beta (#pago-beta) en euros (10 € Pro / 25 € Equipos) con subgrid y <dialog closedby="any">', () => {
    assert.ok(html.includes('id="pago-beta"'), 'falta sección #pago-beta');
    assert.equal((html.match(/<article class="pricing-card/g) || []).length, 3, 'debe tener 3 planes Beta');
    assert.match(html, /<h3>Michi Beta Pro<\/h3>[\s\S]*?10 €/);
    assert.match(html, /<h3>Michi Equipos<\/h3>[\s\S]*?25 €/);
    assert.doesNotMatch(html, /\bUSD\b/, 'no debe mostrar precios en USD');
    assert.match(js, /oncePrice:\s*'10 €'/);
    assert.match(js, /oncePrice:\s*'25 €'/);
    assert.match(html, /name="billingCycle"[^>]*value="once"/);
    assert.match(html, /name="billingCycle"[^>]*value="monthly"/);

    assert.match(css, /@supports \(grid-template-rows:\s*subgrid\)/);
    assert.match(css, /\.price-row\[hidden\][\s\S]*display:\s*none;/);
    assert.match(css, /dialog:modal\s*\{[\s\S]*?overscroll-behavior:\s*contain;/);
    assert.match(css, /dialog::backdrop\s*\{[\s\S]*?overflow:\s*hidden;[\s\S]*?overscroll-behavior:\s*contain;/);

    const dialogTagMatch = html.match(/<dialog[^>]*id="beta-checkout-dialog"[^>]*>/);
    assert.ok(dialogTagMatch, 'falta <dialog id="beta-checkout-dialog">');
    assert.match(dialogTagMatch[0], /closedby="any"/);
    assert.match(dialogTagMatch[0], /aria-labelledby="checkout-title"/);
    assert.doesNotMatch(dialogTagMatch[0], /role="dialog"|aria-modal/, 'un <dialog> nativo no debe duplicar role="dialog" ni aria-modal');

    assert.match(html, /id="checkout-name"[^>]*autocomplete="name"/);
    assert.match(html, /id="checkout-email"[^>]*autocomplete="email"/);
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
