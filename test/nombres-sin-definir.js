'use strict';

// Lo usa nombres-sin-definir.test.js, en un proceso aparte con --expose-internals: así se lee cada archivo con el
// mismo analizador que trae Node, sin instalar nada. Escribe en JSON los nombres que se usan y nadie declaró.
const fs = require('node:fs');
const acorn = require('internal/deps/acorn/acorn/dist/acorn');

const KNOWN = new Set([...Object.getOwnPropertyNames(globalThis),
  'arguments', 'undefined', 'require', 'module', 'exports', '__dirname', '__filename',
  ...(`window document self parent top location history navigator screen devicePixelRatio innerWidth innerHeight getComputedStyle matchMedia
    requestAnimationFrame cancelAnimationFrame requestIdleCallback cancelIdleCallback localStorage sessionStorage indexedDB alert confirm
    Element HTMLElement HTMLInputElement HTMLTextAreaElement HTMLSelectElement HTMLButtonElement HTMLCanvasElement HTMLImageElement
    HTMLDialogElement HTMLVideoElement HTMLMediaElement SVGElement Node NodeFilter NodeList Range Selection Text DocumentFragment ShadowRoot
    Image Audio Option FileReader DOMParser XMLSerializer XMLHttpRequest MutationObserver ResizeObserver IntersectionObserver
    KeyboardEvent MouseEvent PointerEvent WheelEvent InputEvent FocusEvent DragEvent ClipboardEvent TransitionEvent AnimationEvent
    DataTransfer ClipboardItem Path2D OffscreenCanvas ImageData ImageBitmap createImageBitmap DOMMatrix DOMRect DOMPoint
    Animation KeyframeEffect AnimationEffect CSS CSSStyleSheet FontFace AudioContext AudioWorkletNode AudioWorkletProcessor registerProcessor
    sampleRate currentTime currentFrame MediaRecorder MediaStream Worker SharedWorker Notification SpeechSynthesisUtterance speechSynthesis
    getSelection scrollTo open close focus blur addEventListener removeEventListener dispatchEvent importScripts postMessage
    CanvasRenderingContext2D WebGLRenderingContext EyeDropper VideoFrame ImageCapture`).split(/\s+/)]);

function check(file) {
  const code = fs.readFileSync(file, 'utf8').replace(/^#!.*/, '');
  const parse = sourceType => acorn.parse(code, { ecmaVersion: 'latest', sourceType, locations: true, allowReturnOutsideFunction: true, allowAwaitOutsideFunction: true });
  let tree;
  try { tree = parse('module'); } catch { tree = parse('script'); }
  const missing = [];
  const names = (pattern, out = []) => {
    if (!pattern) return out;
    if (pattern.type === 'Identifier') out.push(pattern.name);
    else if (pattern.type === 'ObjectPattern') pattern.properties.forEach(p => names(p.value || p.argument, out));
    else if (pattern.type === 'ArrayPattern') pattern.elements.forEach(p => names(p, out));
    else if (pattern.type === 'AssignmentPattern') names(pattern.left, out);
    else if (pattern.type === 'RestElement') names(pattern.argument, out);
    return out;
  };
  const isFn = node => /Function/.test(node.type);
  const children = node => Object.entries(node).flatMap(([key, value]) => (key === 'loc' ? [] : [value].flat())).filter(v => v && typeof v.type === 'string');
  // «var» sube hasta su función; let, const, clases y funciones se quedan en su bloque
  const hoist = (node, scope) => {
    for (const child of children(node)) {
      if (child.type === 'VariableDeclaration' && child.kind === 'var') child.declarations.forEach(d => names(d.id).forEach(n => scope.add(n)));
      if (child.type === 'FunctionDeclaration') scope.add(child.id?.name);
      if (!isFn(child)) hoist(child, scope);
    }
  };
  const block = (body, scope) => {
    for (const raw of body) {
      const node = raw.declaration && /^Export/.test(raw.type) ? raw.declaration : raw;
      if (node.type === 'VariableDeclaration') node.declarations.forEach(d => names(d.id).forEach(n => scope.add(n)));
      else if (node.type === 'ClassDeclaration' || node.type === 'FunctionDeclaration') scope.add(node.id?.name);
      else if (node.type === 'ImportDeclaration') node.specifiers.forEach(s => scope.add(s.local.name));
    }
  };
  const walk = (node, scopes) => {
    if (!node) return;
    if (node.type === 'Identifier') {
      if (!KNOWN.has(node.name) && !scopes.some(s => s.has(node.name))) missing.push(`${node.loc.start.line}: ${node.name}`);
      return;
    }
    if (/^(Import|ExportAll)/.test(node.type) && node.type !== 'ImportExpression') return;
    if (node.type === 'ExportNamedDeclaration') { if (node.declaration) walk(node.declaration, scopes); else if (!node.source) node.specifiers.forEach(s => walk(s.local, scopes)); return; }
    if (['LabeledStatement', 'BreakStatement', 'ContinueStatement', 'MetaProperty'].includes(node.type)) { walk(node.body, scopes); return; }
    if (node.type === 'MemberExpression') { walk(node.object, scopes); if (node.computed) walk(node.property, scopes); return; }
    if (['Property', 'MethodDefinition', 'PropertyDefinition'].includes(node.type)) { if (node.computed) walk(node.key, scopes); walk(node.value, scopes); return; }
    if (node.type === 'UnaryExpression' && node.operator === 'typeof' && node.argument.type === 'Identifier') return;
    let inner = scopes;
    if (isFn(node)) {
      const own = new Set(['arguments', node.type === 'FunctionExpression' && node.id?.name].filter(Boolean));
      node.params.forEach(p => names(p).forEach(n => own.add(n)));
      hoist(node, own);
      inner = [own, ...scopes];
      node.params.forEach(p => walk(p, inner));
      walk(node.body, inner);
      return;
    }
    if (['BlockStatement', 'StaticBlock', 'Program'].includes(node.type)) { const own = new Set(); block(node.body, own); if (node.type === 'Program') hoist(node, own); inner = [own, ...scopes]; }
    else if (node.type === 'SwitchStatement') { const own = new Set(); node.cases.forEach(c => block(c.consequent, own)); inner = [own, ...scopes]; }
    else if (/^For/.test(node.type)) { const own = new Set(); const head = node.init || node.left; if (head?.type === 'VariableDeclaration') block([head], own); inner = [own, ...scopes]; }
    else if (node.type === 'CatchClause') inner = [new Set(names(node.param)), ...scopes];
    else if (/^Class/.test(node.type)) inner = [new Set([node.id?.name]), ...scopes];
    children(node).forEach(child => walk(child, inner));
  };
  walk(tree, []);
  return missing;
}

const found = {};
for (const file of process.argv.slice(2)) {
  const missing = check(file);
  if (missing.length) found[file] = missing;
}
process.stdout.write(JSON.stringify(found));
