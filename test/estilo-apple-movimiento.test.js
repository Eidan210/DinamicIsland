// Estilo Apple · Bloque 5: la apertura es un solo movimiento, el contenido entra mientras la isla crece,
// el play/pausa no gira y el sprite de iconos no tiene defectos (duplicados, atributos en línea, pesos sueltos).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8').replace(/\r\n/g, '\n');
const css = read('renderer/styles.css');
const html = read('renderer/index.html');

/** El cuerpo de la primera regla cuyo selector es exactamente `selector`. */
function ruleBody(selector) {
  const start = css.indexOf(`${selector} {`);
  assert.ok(start >= 0, `no existe la regla ${selector}`);
  return css.slice(css.indexOf('{', start) + 1, css.indexOf('}', start));
}

const ms = (text) => Number(/calc\((\d+)ms/.exec(text)[1]);

describe('movimiento: apertura de la isla', () => {
  const body = ruleBody('.island[data-motion="grow"][data-shape="expanded"]');
  const lines = body.split('\n').map((line) => line.trim());
  const prop = (name) => lines.find((line) => line.startsWith(name + ' '));

  it('ancho, alto y radio usan el mismo muelle y la misma duración', () => {
    const [w, h, r] = ['width', 'height', 'border-radius'].map(prop);
    assert.ok(w && h && r, 'faltan transiciones de tamaño');
    assert.equal(ms(w), ms(h));
    assert.equal(ms(w), ms(r));
    for (const line of [w, h, r]) assert.match(line, /var\(--ease-spring\)/);
  });

  it('el alto va como mucho 40 ms detrás del ancho (antes 90: el ancho acababa y luego caía el alto)', () => {
    const delay = Number(/var\(--ease-spring\) calc\((\d+)ms/.exec(prop('height'))[1]);
    assert.ok(delay <= 40, `retraso del alto: ${delay} ms`);
  });

  it('el contenido empieza a entrar antes de los 200 ms y en orden: barra superior, páginas, pestañas', () => {
    const delay = (part) => ms(ruleBody(`.island[data-shape="expanded"] .${part}`).replace('transition-delay:', ''));
    const [top, views, tabs] = ['topbar', 'views', 'tabbar'].map(delay);
    assert.ok(top < views && views < tabs, `${top} < ${views} < ${tabs}`);
    assert.ok(tabs <= 200, `la última pieza entra a los ${tabs} ms`);
  });
});

describe('movimiento: play/pausa', () => {
  it('el icono que aparece crece y se funde, sin girar', () => {
    const start = css.indexOf('@keyframes icon-swap');
    const block = css.slice(start, css.indexOf('\n}\n', start));
    assert.doesNotMatch(block, /rotate/);
    assert.match(block, /scale:\s*0\.6/);
  });

  it('la duración respeta --motion-scale', () => {
    const uses = css.match(/animation: icon-swap [^;]+;/g);
    assert.ok(uses.length >= 2, 'play/pausa del panel y del botón redondo, como mínimo');
    for (const use of uses) assert.match(use, /var\(--motion-scale\)/);
  });
});

describe('iconos: el sprite de index.html', () => {
  const sprite = html.slice(html.indexOf('<svg class="sprite"'), html.indexOf('</svg>', html.indexOf('<svg class="sprite"')) + 6);
  const symbols = [...sprite.matchAll(/<symbol\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/symbol>/g)];

  it('hay símbolos y ningún id repetido (con ids repetidos <use> elige el primero sin avisar)', () => {
    assert.ok(symbols.length >= 50);
    const ids = symbols.map((m) => m[1]);
    assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), []);
  });

  it('ningún símbolo trae stroke/fill en línea: el color y el trazo salen del botón que lo usa', () => {
    for (const [, id, body] of symbols) {
      assert.doesNotMatch(body, /\bstroke="/, `${id} fija stroke`);
      assert.doesNotMatch(body, /\bfill="(?!none)/, `${id} fija fill`);
    }
  });

  it('los pesos de trazo sueltos no pasan de 2,2 (el resto hereda 1,8): ya no hay "+" o "×" más gruesos que el set', () => {
    for (const [, id, body] of symbols) {
      for (const [, width] of body.matchAll(/stroke-width="([\d.]+)"/g)) {
        assert.ok(Number(width) <= 2.2, `${id} usa stroke-width ${width}`);
      }
    }
  });

  it('los símbolos que usa el código (widgets, módulos y HTML) existen', () => {
    const ids = new Set(symbols.map((m) => m[1]));
    const used = new Set();
    for (const file of ['renderer/widgets/next-event.js', 'renderer/widgets/tasks.js', 'renderer/modules/home.js', 'renderer/modules/outputs.js', 'renderer/modules/agenda.js', 'renderer/modules/links.js', 'renderer/modules/tasks.js', 'renderer/modules/note-format.js', 'renderer/modules/ai.js']) {
      for (const [, id] of read(file).matchAll(/['"`]#?(i-[a-z0-9-]+)['"`]/g)) used.add(id);
    }
    for (const [, id] of html.matchAll(/<use[^>]*href="#(i-[a-z0-9-]+)"/g)) used.add(id);
    for (const id of used) assert.ok(ids.has(id), `falta el símbolo ${id}`);
  });

  it('el sprite SF Symbols unifica viewBox 24x24, recortes evenodd, sin stroke-width fijo y jerarquía CSS', () => {
    for (const [full, id, body] of symbols) {
      const openTag = full.slice(0, full.indexOf('>') + 1);
      if (id !== 'i-airpods-pro-2') assert.match(openTag, /viewBox="0 0 24 24"/, `${id} debe usar viewBox 24x24`);
      assert.doesNotMatch(body, /\bstroke-width="/, `${id} no debe fijar stroke-width en el sprite`);
    }
    for (const id of ['i-warning', 'i-check', 'i-info']) {
      const match = symbols.find((m) => m[1] === id);
      assert.ok(match && /fill-rule="evenodd"/.test(match[2]), `${id} debe usar fill-rule="evenodd"`);
    }
    for (const cls of ['.icon-primary', '.icon-secondary', '.icon-accent', '.icon-solid']) {
      assert.ok(css.includes(cls), `falta la clase de jerarquía ${cls}`);
    }
    assert.match(css, /shape-rendering:\s*geometricPrecision/);
    assert.match(css, /\.clawd-svg,\s*\.kitten-preview\s*\{\s*shape-rendering:\s*crispEdges;/);
    assert.doesNotMatch(css, /\.icon-cut\b|--glyph-cut\b/);
  });

  it('note-format renderNotePreview genera icono SVG #i-check-mark sin innerHTML ni glifo Unicode ✓', async () => {
    const source = read('renderer/modules/note-format.js');
    const mod = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
    const createdTags = [];
    const makeNode = (tag) => {
      const node = {
        tagName: tag,
        className: '',
        textContent: '',
        dataset: {},
        attributes: {},
        children: [],
        setAttribute(k, v) { this.attributes[k] = v; },
        append(...items) { this.children.push(...items); },
        appendChild(item) { this.children.push(item); return item; },
      };
      return node;
    };
    const container = {
      children: [],
      replaceChildren(frag) { this.children = frag.children; },
      ownerDocument: {
        createDocumentFragment: () => makeNode('#fragment'),
        createElement: (tag) => { createdTags.push(tag); return makeNode(tag); },
        createElementNS: (_ns, tag) => { createdTags.push(tag); return makeNode(tag); },
        createTextNode: (text) => ({ nodeType: 3, textContent: text }),
      },
    };
    mod.renderNotePreview(container, '- [x] Hecho\n- [ ] Pendiente');
    assert.ok(createdTags.includes('svg') && createdTags.includes('use'));
    const ul = container.children[0];
    const doneMark = ul.children[0].children[0];
    const todoMark = ul.children[1].children[0];
    assert.equal(doneMark.dataset.checked, 'true');
    assert.equal(doneMark.textContent, '');
    assert.equal(doneMark.children[0].tagName, 'svg');
    assert.equal(doneMark.children[0].children[0].attributes.href, '#i-check-mark');
    assert.equal(todoMark.dataset.checked, 'false');
    assert.equal(todoMark.children.length, 0);
  });
});
