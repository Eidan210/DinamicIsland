'use strict';

/**
 * Requirement-Driven E2E & Contract Verification Suite
 * DinamicIsland ("Notch") — Cou Cou & Apple Production Refactor
 *
 * Covers all 16 Feature Inventory areas across 4 Tiers:
 *   Tier 1: Feature & Inventory Coverage
 *   Tier 2: Boundary, A11y & Resource Cases
 *   Tier 3: Cross-Feature & Cascade Integrity
 *   Tier 4: Full Render/State Smoke & Environment Scenarios
 *
 * Zero external npm dependencies (Node v24 built-ins only).
 */

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');
const os = require('node:os');
const { EventEmitter } = require('node:events');

const ROOT = path.resolve(__dirname, '..', '..');

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8').replace(/\r\n/g, '\n');
}

function fileExists(relPath) {
  return fs.existsSync(path.join(ROOT, relPath));
}

// =============================================================================
// 1. REUSABLE SELF-CONTAINED PRIMITIVES
// =============================================================================

// -----------------------------------------------------------------------------
// 1A. Brace-Balanced, Comment-Stripped CSS Cascade Parser
// -----------------------------------------------------------------------------

function stripCssCommentsKeepLines(css) {
  let out = '';
  let quote = '';
  for (let i = 0; i < css.length; i++) {
    const ch = css[i];
    if (quote) {
      out += ch;
      if (ch === '\\' && i + 1 < css.length) {
        out += css[++i];
      } else if (ch === quote) {
        quote = '';
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      out += ch;
      continue;
    }
    if (ch === '/' && css[i + 1] === '*') {
      out += '  ';
      i += 2;
      while (i < css.length && !(css[i] === '*' && css[i + 1] === '/')) {
        out += css[i] === '\n' ? '\n' : ' ';
        i++;
      }
      if (i < css.length) {
        out += '  ';
        i++;
      }
      continue;
    }
    out += ch;
  }
  return out;
}

function splitCssTopLevel(text, delimiter = ',') {
  const parts = [];
  let current = '';
  let parenDepth = 0;
  let bracketDepth = 0;
  let quote = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      current += ch;
      if (ch === '\\' && i + 1 < text.length) {
        current += text[++i];
      } else if (ch === quote) {
        quote = '';
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '(') parenDepth++;
    else if (ch === ')') parenDepth = Math.max(0, parenDepth - 1);
    else if (ch === '[') bracketDepth++;
    else if (ch === ']') bracketDepth = Math.max(0, bracketDepth - 1);

    if (ch === delimiter && parenDepth === 0 && bracketDepth === 0) {
      if (current.trim()) parts.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function parseCssDeclarations(body, baseLine) {
  const decls = [];
  let current = '';
  let parenDepth = 0;
  let quote = '';
  let declStartOffset = 0;
  const lineAt = (offset) => baseLine + (body.slice(0, offset).match(/\n/g) || []).length;

  const flush = (endOffset) => {
    const trimmed = current.trim();
    if (!trimmed) return;
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx <= 0) return;
    const prop = trimmed.slice(0, colonIdx).trim();
    let val = trimmed.slice(colonIdx + 1).trim();
    const important = /!important\s*$/i.test(val);
    if (important) val = val.replace(/!important\s*$/i, '').trim();
    decls.push({ prop, value: val, important, line: lineAt(declStartOffset), endLine: lineAt(endOffset) });
  };

  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (quote) {
      current += ch;
      if (ch === '\\' && i + 1 < body.length) current += body[++i];
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '(') parenDepth++;
    else if (ch === ')') parenDepth = Math.max(0, parenDepth - 1);

    if (ch === ';' && parenDepth === 0) {
      flush(i);
      current = '';
      declStartOffset = i + 1;
      continue;
    }
    if (!current.trim()) declStartOffset = i;
    current += ch;
  }
  flush(body.length);
  return decls;
}

function parseCssRules(rawCss, file, sheetIndex = 0) {
  const css = stripCssCommentsKeepLines(rawCss);
  const rules = [];
  let ruleIndex = 0;
  let line = 1;
  const atStack = [];

  let i = 0;
  let buf = '';
  let bufStartLine = 1;
  let parenDepth = 0;
  let quote = '';

  const skipString = (startChar) => {
    let out = startChar;
    i++;
    while (i < css.length) {
      const ch = css[i];
      if (ch === '\n') line++;
      out += ch;
      if (ch === '\\' && i + 1 < css.length) {
        i++;
        if (css[i] === '\n') line++;
        out += css[i];
      } else if (ch === startChar) {
        break;
      }
      i++;
    }
    return out;
  };

  const readBalancedBody = () => {
    // Assumes css[i] === '{'
    const startLine = line;
    let depth = 1;
    let body = '';
    i++;
    while (i < css.length && depth > 0) {
      const ch = css[i];
      if (ch === '\n') line++;
      if (ch === '"' || ch === "'") {
        body += skipString(ch);
        i++;
        continue;
      }
      if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) break;
      }
      body += ch;
      i++;
    }
    return { body, startLine };
  };

  function hasUnquotedBrace(text) {
    let q = '';
    for (let k = 0; k < text.length; k++) {
      const c = text[k];
      if (q) {
        if (c === '\\' && k + 1 < text.length) k++;
        else if (c === q) q = '';
        continue;
      }
      if (c === '"' || c === "'") q = c;
      else if (c === '{') return true;
    }
    return false;
  }

  function extractTopLevelDeclsText(body) {
    let out = '';
    let seg = '';
    let q = '';
    let pDepth = 0;
    let bDepth = 0;
    for (let k = 0; k < body.length; k++) {
      const c = body[k];
      if (q) {
        seg += c;
        if (c === '\\' && k + 1 < body.length) seg += body[++k];
        else if (c === q) q = '';
        continue;
      }
      if (c === '"' || c === "'") {
        q = c;
        seg += c;
        continue;
      }
      if (bDepth === 0) {
        if (c === '(') pDepth++;
        else if (c === ')') pDepth = Math.max(0, pDepth - 1);
        if (c === '{' && pDepth === 0) {
          out += seg.replace(/[^\n]/g, ' ') + ' ';
          seg = '';
          bDepth = 1;
          continue;
        }
        if (c === ';' && pDepth === 0) {
          out += seg + ';';
          seg = '';
          continue;
        }
        seg += c;
      } else {
        out += c === '\n' ? '\n' : ' ';
        if (c === '{') bDepth++;
        else if (c === '}') bDepth--;
      }
    }
    out += seg;
    return out;
  }

  function combineNestedSelectors(parents, children) {
    if (!parents || parents.length === 0) return children;
    const out = [];
    for (const p of parents) {
      for (const c of children) {
        if (c.includes('&')) out.push(c.replace(/&/g, p));
        else out.push(`${p} ${c}`);
      }
    }
    return out;
  }

  function walkBlock(segment, startLine, parentAtRules, parentSelectors = []) {
    let sLine = startLine;
    let sBuf = '';
    let sBufLine = startLine;
    let pDepth = 0;

    const readNested = (idxObj) => {
      const bStartLine = sLine;
      let d = 1;
      let inner = '';
      idxObj.idx++;
      while (idxObj.idx < segment.length && d > 0) {
        const c = segment[idxObj.idx];
        if (c === '\n') sLine++;
        if (c === '"' || c === "'") {
          const q = c;
          inner += c;
          idxObj.idx++;
          while (idxObj.idx < segment.length) {
            const sc = segment[idxObj.idx];
            if (sc === '\n') sLine++;
            inner += sc;
            if (sc === '\\' && idxObj.idx + 1 < segment.length) {
              idxObj.idx++;
              if (segment[idxObj.idx] === '\n') sLine++;
              inner += segment[idxObj.idx];
            } else if (sc === q) {
              break;
            }
            idxObj.idx++;
          }
          idxObj.idx++;
          continue;
        }
        if (c === '{') d++;
        else if (c === '}') {
          d--;
          if (d === 0) break;
        }
        inner += c;
        idxObj.idx++;
      }
      return { inner, bStartLine };
    };

    const idxObj = { idx: 0 };
    for (; idxObj.idx < segment.length; idxObj.idx++) {
      const ch = segment[idxObj.idx];
      if (ch === '\n') sLine++;
      if (ch === '"' || ch === "'") {
        const q = ch;
        if (!sBuf.trim()) sBufLine = sLine;
        sBuf += ch;
        idxObj.idx++;
        while (idxObj.idx < segment.length) {
          const sc = segment[idxObj.idx];
          if (sc === '\n') sLine++;
          sBuf += sc;
          if (sc === '\\' && idxObj.idx + 1 < segment.length) {
            idxObj.idx++;
            if (segment[idxObj.idx] === '\n') sLine++;
            sBuf += segment[idxObj.idx];
          } else if (sc === q) {
            break;
          }
          idxObj.idx++;
        }
        continue;
      }
      if (ch === '(') pDepth++;
      else if (ch === ')') pDepth = Math.max(0, pDepth - 1);

      if (ch === ';' && pDepth === 0) {
        sBuf = '';
        sBufLine = sLine;
        continue;
      }

      if (ch === '{' && pDepth === 0) {
        const header = sBuf.replace(/\s+/g, ' ').trim();
        const headerLine = sBufLine;
        sBuf = '';
        const { inner, bStartLine } = readNested(idxObj);

        if (header.startsWith('@')) {
          const isKeyframes = /^@(?:-webkit-)?keyframes\b/i.test(header);
          const isContainerAt = /^@(?:media|supports|layer|container|starting-style|document|scope)\b/i.test(header);
          if (isContainerAt && !isKeyframes) {
            if (hasUnquotedBrace(inner)) {
              const directText = extractTopLevelDeclsText(inner);
              if (parentSelectors.length > 0) {
                const directDecls = parseCssDeclarations(directText, bStartLine);
                if (directDecls.length > 0) {
                  rules.push({
                    file,
                    sheetIndex,
                    ruleIndex: ruleIndex++,
                    line: headerLine,
                    atRules: [...parentAtRules, header],
                    isKeyframes: false,
                    selector: parentSelectors.join(', '),
                    selectors: [...parentSelectors],
                    rawBody: directText,
                    declarations: directDecls,
                  });
                }
              }
              walkBlock(inner, bStartLine, [...parentAtRules, header], parentSelectors);
            } else {
              const effectiveSels = parentSelectors.length > 0 ? [...parentSelectors] : [header];
              rules.push({
                file,
                sheetIndex,
                ruleIndex: ruleIndex++,
                line: headerLine,
                atRules: [...parentAtRules, header],
                isKeyframes: false,
                selector: effectiveSels.join(', '),
                selectors: effectiveSels,
                rawBody: inner,
                declarations: parseCssDeclarations(inner, bStartLine),
              });
            }
          } else {
            rules.push({
              file,
              sheetIndex,
              ruleIndex: ruleIndex++,
              line: headerLine,
              atRules: [...parentAtRules, header],
              isKeyframes,
              selector: header,
              selectors: [header],
              rawBody: inner,
              declarations: isKeyframes ? [] : parseCssDeclarations(inner, bStartLine),
            });
          }
        } else if (header) {
          const resolvedSelectors = combineNestedSelectors(parentSelectors, splitCssTopLevel(header, ','));
          const combinedHeader = resolvedSelectors.join(', ');
          if (hasUnquotedBrace(inner)) {
            const directText = extractTopLevelDeclsText(inner);
            const directDecls = parseCssDeclarations(directText, bStartLine);
            if (directDecls.length > 0) {
              rules.push({
                file,
                sheetIndex,
                ruleIndex: ruleIndex++,
                line: headerLine,
                atRules: parentAtRules,
                isKeyframes: false,
                selector: combinedHeader,
                selectors: resolvedSelectors,
                rawBody: directText,
                declarations: directDecls,
              });
            }
            walkBlock(inner, bStartLine, parentAtRules, resolvedSelectors);
          } else {
            rules.push({
              file,
              sheetIndex,
              ruleIndex: ruleIndex++,
              line: headerLine,
              atRules: parentAtRules,
              isKeyframes: false,
              selector: combinedHeader,
              selectors: resolvedSelectors,
              rawBody: inner,
              declarations: parseCssDeclarations(inner, bStartLine),
            });
          }
        }
        sBufLine = sLine;
        continue;
      }

      if (!sBuf.trim() && ch.trim()) sBufLine = sLine;
      sBuf += ch;
    }
  }

  walkBlock(css, 1, atStack);
  void quote;
  void parenDepth;
  void buf;
  void bufStartLine;
  void readBalancedBody;
  return rules;
}

function getLinkedStylesheets(htmlRelPath) {
  const html = readText(htmlRelPath);
  const baseDir = path.posix.dirname(htmlRelPath);
  const links = [];
  for (const m of html.matchAll(/<link\b([^>]+)>/gi)) {
    const attrs = m[1];
    if (!/\brel=["']stylesheet["']/i.test(attrs)) continue;
    const hrefMatch = /\bhref=["']([^"']+)["']/i.exec(attrs);
    if (hrefMatch) {
      links.push(path.posix.normalize(path.posix.join(baseDir, hrefMatch[1])));
    }
  }
  return links;
}

function loadCascade(htmlRelPath) {
  const files = getLinkedStylesheets(htmlRelPath);
  const allRules = [];
  const fileContents = new Map();
  files.forEach((file, sheetIndex) => {
    const content = readText(file);
    fileContents.set(file, content);
    allRules.push(...parseCssRules(content, file, sheetIndex));
  });
  return { files, fileContents, rules: allRules };
}

function extractCssTokens(rules, selectorMatcher) {
  const tokens = new Map();
  for (const rule of rules) {
    if (rule.isKeyframes || rule.atRules.length > 0) continue;
    if (!rule.selectors.some((sel) => selectorMatcher(sel))) continue;
    for (const decl of rule.declarations) {
      if (decl.prop.startsWith('--')) {
        tokens.set(decl.prop, decl.value);
      }
    }
  }
  return tokens;
}

function resolveCssVar(value, tokenMap, depth = 0) {
  if (value === null || value === undefined || depth > 10) return value;
  const str = String(value);
  let out = '';
  let i = 0;
  while (i < str.length) {
    if (str.slice(i, i + 4).toLowerCase() === 'var(' && (i === 0 || !/[a-zA-Z0-9_-]/.test(str[i - 1]))) {
      let pDepth = 1;
      let j = i + 4;
      let q = '';
      while (j < str.length && pDepth > 0) {
        const ch = str[j];
        if (q) {
          if (ch === '\\' && j + 1 < str.length) j++;
          else if (ch === q) q = '';
        } else if (ch === '"' || ch === "'") {
          q = ch;
        } else if (ch === '(') {
          pDepth++;
        } else if (ch === ')') {
          pDepth--;
          if (pDepth === 0) break;
        }
        j++;
      }
      if (pDepth === 0) {
        const inner = str.slice(i + 4, j);
        // Split on first top-level comma
        let commaIdx = -1;
        let innerP = 0;
        let innerQ = '';
        for (let k = 0; k < inner.length; k++) {
          const ch = inner[k];
          if (innerQ) {
            if (ch === '\\' && k + 1 < inner.length) k++;
            else if (ch === innerQ) innerQ = '';
          } else if (ch === '"' || ch === "'") {
            innerQ = ch;
          } else if (ch === '(') innerP++;
          else if (ch === ')') innerP = Math.max(0, innerP - 1);
          else if (ch === ',' && innerP === 0) {
            commaIdx = k;
            break;
          }
        }
        const name = (commaIdx >= 0 ? inner.slice(0, commaIdx) : inner).trim();
        const fallback = commaIdx >= 0 ? inner.slice(commaIdx + 1).trim() : undefined;
        if (tokenMap.has(name)) {
          out += resolveCssVar(tokenMap.get(name), tokenMap, depth + 1);
        } else if (fallback !== undefined) {
          out += resolveCssVar(fallback, tokenMap, depth + 1);
        }
        i = j + 1;
        continue;
      }
    }
    out += str[i];
    i++;
  }
  return out;
}

function evalSimpleCalcExpr(expr) {
  let pos = 0;
  const s = expr.replace(/px\b/gi, '');
  const skipWs = () => { while (pos < s.length && /\s/.test(s[pos])) pos++; };
  const parseExpr = () => {
    let val = parseTerm();
    if (!Number.isFinite(val)) return NaN;
    while (true) {
      skipWs();
      const op = s[pos];
      if (op !== '+' && op !== '-') break;
      pos++;
      const rhs = parseTerm();
      if (!Number.isFinite(rhs)) return NaN;
      val = op === '+' ? val + rhs : val - rhs;
    }
    return val;
  };
  const parseTerm = () => {
    let val = parseFactor();
    if (!Number.isFinite(val)) return NaN;
    while (true) {
      skipWs();
      const op = s[pos];
      if (op !== '*' && op !== '/') break;
      pos++;
      const rhs = parseFactor();
      if (!Number.isFinite(rhs) || (op === '/' && rhs === 0)) return NaN;
      val = op === '*' ? val * rhs : val / rhs;
    }
    return val;
  };
  const parseFactor = () => {
    skipWs();
    if (s[pos] === '+') { pos++; return parseFactor(); }
    if (s[pos] === '-') { pos++; return -parseFactor(); }
    if (s[pos] === '(') {
      pos++;
      const val = parseExpr();
      skipWs();
      if (s[pos] !== ')') return NaN;
      pos++;
      return val;
    }
    const m = /^[0-9]+(?:\.[0-9]+)?|^\.[0-9]+/.exec(s.slice(pos));
    if (!m) return NaN;
    pos += m[0].length;
    return Number(m[0]);
  };
  const result = parseExpr();
  skipWs();
  return pos === s.length ? result : NaN;
}

function resolveCalcInValue(resolved) {
  let str = String(resolved);
  let searchFrom = str.length;
  while (searchFrom >= 0) {
    const idx = str.toLowerCase().lastIndexOf('calc(', searchFrom);
    if (idx < 0) break;
    let pDepth = 1;
    let j = idx + 5;
    while (j < str.length && pDepth > 0) {
      if (str[j] === '(') pDepth++;
      else if (str[j] === ')') {
        pDepth--;
        if (pDepth === 0) break;
      }
      j++;
    }
    if (pDepth !== 0) {
      searchFrom = idx - 1;
      continue;
    }
    const inner = str.slice(idx + 5, j);
    const val = evalSimpleCalcExpr(inner);
    if (!Number.isFinite(val)) {
      searchFrom = idx - 1;
      continue;
    }
    str = str.slice(0, idx) + `${val}px` + str.slice(j + 1);
    searchFrom = str.length;
  }
  return str;
}

function extractMaxPx(rawValue, tokenMap = new Map()) {
  if (!rawValue) return null;
  const resolved = resolveCalcInValue(resolveCssVar(rawValue, tokenMap).trim());
  const nums = [];
  for (const part of resolved.split(/[\s/]+/)) {
    if (!part) continue;
    const pxMatch = /^(-?[0-9]+(?:\.[0-9]+)?)px$/i.exec(part);
    if (pxMatch) {
      nums.push(Number(pxMatch[1]));
    } else if (/^0(?:\.0+)?$/.test(part)) {
      nums.push(0);
    }
  }
  return nums.length > 0 ? Math.max(...nums) : null;
}

function hasCssStateQualifier(sel) {
  return /\[[^\]]+\]|(?<!:):(?!:?(?:before|after)\b|(?:root|is|where)\b)[a-z-]+|\.is-[a-z0-9_-]+/i.test(sel);
}

function compareSpecificity(a, b) {
  if (a[0] !== b[0]) return a[0] - b[0];
  if (a[1] !== b[1]) return a[1] - b[1];
  return a[2] - b[2];
}

function canCascadeOverride(newSpec, newImportant, oldSpec, oldImportant) {
  if (newImportant && !oldImportant) return true;
  if (!newImportant && oldImportant) return false;
  return compareSpecificity(newSpec, oldSpec) >= 0;
}

function computeCssSpecificity(sel) {
  let a = 0;
  let b = 0;
  let c = 0;
  const addSpec = (tuple) => {
    a += tuple[0];
    b += tuple[1];
    c += tuple[2];
  };
  const maxSpec = (tuples) => {
    let best = [0, 0, 0];
    for (const t of tuples) {
      if (compareSpecificity(t, best) > 0) best = t;
    }
    return best;
  };

  let rest = String(sel || '');
  const fnRe = /:(where|is|not|has)\(/i;
  let m;
  while ((m = fnRe.exec(rest)) !== null) {
    const fnName = m[1].toLowerCase();
    const openIdx = m.index + m[0].length - 1;
    let pDepth = 1;
    let j = openIdx + 1;
    let q = '';
    while (j < rest.length && pDepth > 0) {
      const ch = rest[j];
      if (q) {
        if (ch === '\\' && j + 1 < rest.length) j++;
        else if (ch === q) q = '';
      } else if (ch === '"' || ch === "'") {
        q = ch;
      } else if (ch === '(') {
        pDepth++;
      } else if (ch === ')') {
        pDepth--;
        if (pDepth === 0) break;
      }
      j++;
    }
    if (pDepth !== 0) break;
    const inner = rest.slice(openIdx + 1, j);
    rest = rest.slice(0, m.index) + ' ' + rest.slice(j + 1);
    if (fnName !== 'where') {
      const argSpecs = splitCssTopLevel(inner, ',').map((arg) => computeCssSpecificity(arg));
      addSpec(maxSpec(argSpecs));
    }
  }

  rest = rest.replace(/\[[^\]]*\]/g, () => { b++; return ' '; });
  rest = rest.replace(/::[a-zA-Z_-]+|(?<!:):(?:before|after|first-line|first-letter)\b/gi, () => { c++; return ' '; });
  rest = rest.replace(/#[a-zA-Z0-9_-]+/g, () => { a++; return ' '; });
  rest = rest.replace(/\.[a-zA-Z0-9_-]+/g, () => { b++; return ' '; });
  rest = rest.replace(/:[a-zA-Z0-9_-]+(?:\([^)]*\))?/g, () => { b++; return ' '; });
  for (const tok of rest.split(/[\s>+~]+/)) {
    if (tok && tok !== '*' && /^[a-zA-Z][a-zA-Z0-9_-]*$/.test(tok)) c++;
  }
  return [a, b, c];
}

function parseSingleFixedPx(expr) {
  const s = String(expr || '').trim();
  if (!s) return null;
  if (/(?:vw|vh|vmin|vmax|vi|vb|svw|svh|dvw|dvh|lvw|lvh|cqw|cqh|em|rem|ch|ex|%)\b/i.test(s)) {
    return null;
  }
  const m = /^([0-9]+(?:\.[0-9]+)?)px$/i.exec(s);
  if (m) return Number(m[1]);
  if (/^0(?:\.0+)?$/.test(s)) return 0;
  return null;
}

function extractFontSizePxChecks(resolved) {
  const s = String(resolved || '').trim();
  const fnMatch = /^(clamp|min|max)\s*\(/i.exec(s);
  if (fnMatch) {
    const fn = fnMatch[1].toLowerCase();
    const openIdx = s.indexOf('(');
    let pDepth = 1;
    let j = openIdx + 1;
    while (j < s.length && pDepth > 0) {
      if (s[j] === '(') pDepth++;
      else if (s[j] === ')') {
        pDepth--;
        if (pDepth === 0) break;
      }
      j++;
    }
    if (pDepth === 0 && j === s.length - 1) {
      const args = splitCssTopLevel(s.slice(openIdx + 1, j), ',');
      if (fn === 'clamp') {
        const bounds = [];
        if (args.length >= 1) bounds.push(...extractFontSizePxChecks(args[0]));
        if (args.length >= 3) bounds.push(...extractFontSizePxChecks(args[2]));
        return bounds;
      }
      if (fn === 'max') {
        const pxVals = [];
        for (const arg of args) {
          const single = parseSingleFixedPx(arg);
          if (single !== null) pxVals.push(single);
          else if (/^(?:clamp|min|max)\s*\(/i.test(arg.trim())) {
            pxVals.push(...extractFontSizePxChecks(arg));
          }
        }
        if (pxVals.some((v) => v >= 10)) return [];
        return pxVals.length > 0 ? [Math.max(...pxVals)] : [];
      }
      if (fn === 'min') {
        const out = [];
        for (const arg of args) {
          const single = parseSingleFixedPx(arg);
          if (single !== null) out.push(single);
          else if (/^(?:clamp|min|max)\s*\(/i.test(arg.trim())) {
            out.push(...extractFontSizePxChecks(arg));
          }
        }
        return out;
      }
    }
  }
  const single = parseSingleFixedPx(s);
  return single !== null ? [single] : [];
}

// -----------------------------------------------------------------------------
// 1B. Pure-JS WCAG Relative-Luminance Contrast Helper
// -----------------------------------------------------------------------------

function hslToRgb(hDeg, sPct, lPct) {
  const h = (((hDeg % 360) + 360) % 360) / 360;
  const s = Math.max(0, Math.min(1, sPct / 100));
  const l = Math.max(0, Math.min(1, lPct / 100));
  if (s === 0) {
    const v = l * 255;
    return { r: v, g: v, b: v };
  }
  const hue2rgb = (p, q, t) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return {
    r: hue2rgb(p, q, h + 1 / 3) * 255,
    g: hue2rgb(p, q, h) * 255,
    b: hue2rgb(p, q, h - 1 / 3) * 255,
  };
}

function parseAlphaToken(tok) {
  if (tok === undefined || tok === null || tok === '') return 1;
  const s = String(tok).trim();
  if (s.endsWith('%')) return Math.max(0, Math.min(1, Number(s.slice(0, -1)) / 100));
  return Math.max(0, Math.min(1, Number(s)));
}

function parseCssColor(raw, theme = 'dark') {
  if (!raw) return null;
  const s = raw.trim().toLowerCase();
  if (s === 'black') return { r: 0, g: 0, b: 0, a: 1 };
  if (s === 'white') return { r: 255, g: 255, b: 255, a: 1 };
  if (s === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };

  if (s.startsWith('light-dark(') && s.endsWith(')')) {
    const branches = splitCssTopLevel(s.slice(11, -1), ',');
    if (branches.length === 2) {
      return parseCssColor(theme === 'light' ? branches[0] : branches[1], theme);
    }
  }

  const hex3 = /^#([0-9a-f]{3})$/i.exec(s);
  if (hex3) {
    const [r, g, b] = hex3[1].split('').map((c) => parseInt(c + c, 16));
    return { r, g, b, a: 1 };
  }
  const hex4 = /^#([0-9a-f]{4})$/i.exec(s);
  if (hex4) {
    const [r, g, b, a] = hex4[1].split('').map((c) => parseInt(c + c, 16));
    return { r, g, b, a: a / 255 };
  }
  const hex6 = /^#([0-9a-f]{6})$/i.exec(s);
  if (hex6) {
    return {
      r: parseInt(hex6[1].slice(0, 2), 16),
      g: parseInt(hex6[1].slice(2, 4), 16),
      b: parseInt(hex6[1].slice(4, 6), 16),
      a: 1,
    };
  }
  const hex8 = /^#([0-9a-f]{8})$/i.exec(s);
  if (hex8) {
    return {
      r: parseInt(hex8[1].slice(0, 2), 16),
      g: parseInt(hex8[1].slice(2, 4), 16),
      b: parseInt(hex8[1].slice(4, 6), 16),
      a: parseInt(hex8[1].slice(6, 8), 16) / 255,
    };
  }
  const rgbaComma = /^rgba?\(\s*([\d.]+%?)\s*,\s*([\d.]+%?)\s*,\s*([\d.]+%?)(?:\s*,\s*([\d.]+%?))?\s*\)$/i.exec(s);
  if (rgbaComma) {
    const ch = (v) => (v.endsWith('%') ? (Number(v.slice(0, -1)) / 100) * 255 : Number(v));
    return {
      r: ch(rgbaComma[1]),
      g: ch(rgbaComma[2]),
      b: ch(rgbaComma[3]),
      a: parseAlphaToken(rgbaComma[4]),
    };
  }
  const rgbaSpace = /^rgba?\(\s*([\d.]+%?)\s+([\d.]+%?)\s+([\d.]+%?)(?:\s*\/\s*([\d.]+%?))?\s*\)$/i.exec(s);
  if (rgbaSpace) {
    const ch = (v) => (v.endsWith('%') ? (Number(v.slice(0, -1)) / 100) * 255 : Number(v));
    return {
      r: ch(rgbaSpace[1]),
      g: ch(rgbaSpace[2]),
      b: ch(rgbaSpace[3]),
      a: parseAlphaToken(rgbaSpace[4]),
    };
  }
  const hslaComma = /^hsla?\(\s*(-?[\d.]+)(?:deg)?\s*,\s*([\d.]+)%\s*,\s*([\d.]+)%(?:\s*,\s*([\d.]+%?))?\s*\)$/i.exec(s);
  if (hslaComma) {
    const { r, g, b } = hslToRgb(Number(hslaComma[1]), Number(hslaComma[2]), Number(hslaComma[3]));
    return { r, g, b, a: parseAlphaToken(hslaComma[4]) };
  }
  const hslaSpace = /^hsla?\(\s*(-?[\d.]+)(?:deg)?\s+([\d.]+)%\s+([\d.]+)%(?:\s*\/\s*([\d.]+%?))?\s*\)$/i.exec(s);
  if (hslaSpace) {
    const { r, g, b } = hslToRgb(Number(hslaSpace[1]), Number(hslaSpace[2]), Number(hslaSpace[3]));
    return { r, g, b, a: parseAlphaToken(hslaSpace[4]) };
  }
  return null;
}

function compositeColor(fg, bg) {
  const a = fg.a ?? 1;
  if (a >= 1) return fg;
  return {
    r: fg.r * a + bg.r * (1 - a),
    g: fg.g * a + bg.g * (1 - a),
    b: fg.b * a + bg.b * (1 - a),
    a: 1,
  };
}

function relativeLuminance(rgb) {
  const lin = (c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(rgb.r) + 0.7152 * lin(rgb.g) + 0.0722 * lin(rgb.b);
}

function contrastRatio(fgRaw, bgRaw, tokenMap = new Map(), theme = 'dark') {
  const fg = parseCssColor(resolveCssVar(fgRaw, tokenMap), theme);
  const bg = parseCssColor(resolveCssVar(bgRaw, tokenMap), theme);
  assert.ok(fg, `Unparseable foreground color: ${fgRaw}`);
  assert.ok(bg, `Unparseable background color: ${bgRaw}`);
  const themeBase = theme === 'light' ? { r: 255, g: 255, b: 255, a: 1 } : { r: 0, g: 0, b: 0, a: 1 };
  const solidBg = compositeColor(bg, themeBase);
  const solidFg = compositeColor(fg, solidBg);
  const l1 = relativeLuminance(solidFg);
  const l2 = relativeLuminance(solidBg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

// -----------------------------------------------------------------------------
// 1C. HTML / #sprite / SVG / Unicode Inspector
// -----------------------------------------------------------------------------

function extractSpriteBlock(rawHtml) {
  const html = rawHtml.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));
  const openMatch = /<svg\b[^>]*\bclass=["'][^"']*\bsprite\b[^"']*["'][^>]*>/i.exec(html);
  assert.ok(openMatch, 'Missing <svg class="sprite"> in renderer/index.html');
  const start = openMatch.index;
  const end = html.indexOf('</svg>', start);
  assert.ok(end > start, 'Unclosed <svg class="sprite">');
  return html.slice(start, end + 6);
}

function parseSpriteSymbols(rawSpriteHtml) {
  const spriteHtml = rawSpriteHtml.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));
  const symbols = [];
  for (const m of spriteHtml.matchAll(/<symbol\b([^>]*)>([\s\S]*?)<\/symbol>/gi)) {
    const attrs = m[1];
    const idMatch = /\bid=["']([^"']+)["']/i.exec(attrs);
    const vbMatch = /\bviewBox=["']([^"']+)["']/i.exec(attrs);
    symbols.push({
      id: idMatch ? idMatch[1] : '',
      viewBox: vbMatch ? vbMatch[1].trim() : null,
      attrs,
      body: m[2],
    });
  }
  return symbols;
}

function extractBalancedSvgs(rawHtml, fileLabel) {
  const html = rawHtml.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));
  const svgs = [];
  const openRe = /<svg\b([^>]*)>/gi;
  let m;
  while ((m = openRe.exec(html)) !== null) {
    const openAttrs = m[1];
    if (/\bclass=["'][^"']*\bsprite\b/.test(openAttrs)) {
      const spriteEnd = html.indexOf('</svg>', m.index);
      if (spriteEnd > m.index) openRe.lastIndex = spriteEnd + 6;
      continue;
    }
    const line = (html.slice(0, m.index).match(/\n/g) || []).length + 1;
    let depth = 1;
    let pos = openRe.lastIndex;
    const tagRe = /<\/?svg\b[^>]*>/gi;
    tagRe.lastIndex = pos;
    let innerEnd = html.length;
    let tm;
    while ((tm = tagRe.exec(html)) !== null) {
      if (tm[0].startsWith('</')) depth--;
      else if (!tm[0].endsWith('/>')) depth++;
      if (depth === 0) {
        innerEnd = tm.index;
        break;
      }
    }
    const inner = html.slice(pos, innerEnd);
    const idMatch = /\bid=["']([^"']+)["']/i.exec(openAttrs);
    const classMatch = /\bclass=["']([^"']+)["']/i.exec(openAttrs);
    const vbMatch = /\bviewBox=["']([^"']+)["']/i.exec(openAttrs);
    svgs.push({
      file: fileLabel,
      line,
      id: idMatch ? idMatch[1] : '',
      className: classMatch ? classMatch[1] : '',
      viewBox: vbMatch ? vbMatch[1].trim() : null,
      attrs: openAttrs,
      inner,
    });
  }
  return svgs;
}

function isProtectedNonUiSvg(svg) {
  const cls = svg.className || '';
  const id = svg.id || '';
  const vb = svg.viewBox || '';

  // Mascots (Clawd & Gatito)
  if (vb === '0 0 18 10' || /\bclawd-svg\b/.test(cls)) return true;
  if (vb === '0 0 30 20' || vb === '6 -1 23 21' || /\bkitten-art\b/.test(cls)) return true;
  // Seasonal decor
  if (vb === '0 0 8 11' || /\bfestive-star\b/.test(cls)) return true;
  // Battery custom illustrations (protected by test/bateria-icono.test.js)
  if (vb === '0 0 29 14' || vb === '0 0 64 36') return true;
  if (/\b(?:battery-svg|charging-battery-svg|battery-device)\b/.test(cls)) return true;
  // Clock face
  if (vb === '0 0 48 48' && /\bclock-face\b/.test(cls)) return true;
  // Progress rings
  if ((vb === '0 0 20 20' && /\b(?:activity-ring|bubble-ring)\b/.test(cls))
      || (vb === '0 0 48 48' && /\bmini-ring\b/.test(cls))
      || (vb === '0 0 120 120' && /\bbig-ring\b/.test(cls))) return true;
  // Waveforms, sparklines, reactive outlines, clipPath containers
  if (vb === '0 0' || /\b(?:light-outline|voice-wave-svg|widget-wave-defs|event-arc-svg|bar-wave-defs|gaming-sparkline)\b/.test(cls)
      || id === 'gaming-gpu-sparkline' || id === 'voice-wave-svg') return true;
  return false;
}

function isJsRegexStart(out) {
  const trimmed = out.trimEnd();
  if (!trimmed) return true;
  const last = trimmed[trimmed.length - 1];
  if (trimmed.endsWith('++') || trimmed.endsWith('--')) return false;
  if ('([{,;:=!&|?~^+-*%<>'.includes(last)) return true;
  const wordMatch = /([a-zA-Z_$][a-zA-Z0-9_$]*)$/.exec(trimmed);
  if (wordMatch) {
    return /^(?:return|throw|case|in|instanceof|typeof|void|delete|new|else|do|yield|await|of)$/.test(wordMatch[1]);
  }
  return false;
}

function stripCodeComments(text, ext) {
  if (ext === '.html') {
    return text.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));
  }
  if (ext === '.css') {
    return stripCssCommentsKeepLines(text);
  }
  // JS: strip // and /* */ outside strings, template literals, and regex literals
  let out = '';
  let i = 0;
  let quote = '';
  while (i < text.length) {
    const ch = text[i];
    if (quote) {
      out += ch;
      if (ch === '\\' && i + 1 < text.length) {
        out += text[++i];
      } else if (ch === quote) {
        quote = '';
      }
      i++;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      out += ch;
      i++;
      continue;
    }
    if (ch === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') {
        out += ' ';
        i++;
      }
      continue;
    }
    if (ch === '/' && text[i + 1] === '*') {
      out += '  ';
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) {
        out += text[i] === '\n' ? '\n' : ' ';
        i++;
      }
      if (i < text.length) {
        out += '  ';
        i += 2;
      }
      continue;
    }
    if (ch === '/' && text[i + 1] !== '/' && text[i + 1] !== '*' && isJsRegexStart(out)) {
      out += ch;
      i++;
      let inClass = false;
      while (i < text.length && text[i] !== '\n') {
        const rc = text[i];
        out += rc;
        if (rc === '\\' && i + 1 < text.length) {
          out += text[++i];
        } else if (rc === '[') {
          inClass = true;
        } else if (rc === ']' && inClass) {
          inClass = false;
        } else if (rc === '/' && !inClass) {
          i++;
          while (i < text.length && /[a-zA-Z]/.test(text[i])) {
            out += text[i++];
          }
          break;
        }
        i++;
      }
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

// Scans for forbidden UI icon Unicode/emoji glyphs with strict false-positive exclusions
function findForbiddenUiGlyphs(relPath) {
  const ext = path.extname(relPath);
  const raw = readText(relPath);
  let text = stripCodeComments(raw, ext);

  if (ext === '.html') {
    // Exclude <kbd>...</kbd> keycap indicators (e.g. <kbd>↵</kbd>, <kbd>⇧ ↵</kbd>)
    text = text.replace(/<kbd\b[^>]*>[\s\S]*?<\/kbd>/gi, (m) => m.replace(/[^\n]/g, ' '));
    // Exclude <script>/<style> and HTML comments already stripped
    text = text.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));
    // Exclude math/range prose like "−2 s"
    text = text.replace(/−\d+/g, '  ');
  }

  const hits = [];
  const lines = text.split('\n');
  const glyphRe = /(×|✕|↗|⇄|↕|‹|›|−|✎|✓|⚠️|⚠|≡|☑|♪|Ⅱ|💧)/g;

  for (let idx = 0; idx < lines.length; idx++) {
    const lineText = lines[idx];
    // Skip math/dimension multipliers like 2×1, 1×1, 4×2, 2×, 1.5×, etc.
    let scrubbed = lineText
      .replace(/\b\d+(?:\.\d+)?\s*×(?:\s*\d+(?:\.\d+)?)?/g, '   ')
      .replace(/\d\s*−\s*\d/g, '   ')
      .replace(/['"`]\s*[×−]\s*['"`]/g, (m) => (relPath.endsWith('quick-eval.js') ? '   ' : m))
      .replace(/−\d+/g, '  ');

    // In ai.js, diff signs ('−', '+') and math in quick-eval.js are domain semantics, not UI icons
    if (relPath.endsWith('modules/ai.js')) {
      scrubbed = scrubbed.replace(/:\s*['"]−['"]/g, ': ""').replace(/kind === 'del' \? '−'/g, "kind === 'del' ? ''");
    }
    if (relPath.endsWith('modules/quick-eval.js')) {
      scrubbed = scrubbed.replace(/×|−/g, ' ');
    }

    for (const m of scrubbed.matchAll(glyphRe)) {
      const glyph = m[1];
      // Check CSS content: "..." vs non-icon strings
      if (ext === '.css' && !/content\s*:/.test(lineText)) continue;
      hits.push({ file: relPath, line: idx + 1, glyph, snippet: lineText.trim().slice(0, 120) });
    }
  }
  return hits;
}

// -----------------------------------------------------------------------------
// 1D. Minimal HTML Tree Parser + Fake DOM + Virtual Clock + ESM VM Sandbox
// -----------------------------------------------------------------------------

const VOID_HTML_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

function kebabToCamel(str) {
  return str.replace(/-([a-z0-9])/g, (_m, c) => c.toUpperCase());
}

function camelToKebab(str) {
  return str.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
}

class FakeStyle {
  constructor() {
    this._props = new Map();
  }
  setProperty(name, value) {
    if (value === null || value === undefined || value === '') this._props.delete(name);
    else this._props.set(name, String(value));
  }
  getPropertyValue(name) {
    return this._props.get(name) || '';
  }
  removeProperty(name) {
    const prev = this._props.get(name) || '';
    this._props.delete(name);
    return prev;
  }
}

function attachStyleProps(styleObj) {
  return new Proxy(styleObj, {
    get(target, prop) {
      if (prop in target) return typeof target[prop] === 'function' ? target[prop].bind(target) : target[prop];
      return target._props.get(camelToKebab(String(prop))) || '';
    },
    set(target, prop, value) {
      if (prop === '_props') { target._props = value; return true; }
      target.setProperty(camelToKebab(String(prop)), value);
      return true;
    },
  });
}

class FakeClassList {
  constructor(el) {
    this._el = el;
    this._set = new Set();
  }
  _syncFromAttr(val) {
    this._set = new Set(String(val || '').trim().split(/\s+/).filter(Boolean));
  }
  _syncToAttr() {
    if (this._set.size) this._el._attrs.set('class', [...this._set].join(' '));
    else this._el._attrs.delete('class');
  }
  add(...tokens) {
    tokens.forEach((t) => t && this._set.add(t));
    this._syncToAttr();
  }
  remove(...tokens) {
    tokens.forEach((t) => this._set.delete(t));
    this._syncToAttr();
  }
  toggle(token, force) {
    const next = force === undefined ? !this._set.has(token) : Boolean(force);
    if (next) this._set.add(token);
    else this._set.delete(token);
    this._syncToAttr();
    return next;
  }
  contains(token) {
    return this._set.has(token);
  }
  toString() {
    return [...this._set].join(' ');
  }
}

class FakeElement {
  constructor(tagName, ownerDocument, namespaceURI = 'http://www.w3.org/1999/xhtml') {
    this.tagName = tagName.toUpperCase();
    this.nodeName = this.tagName;
    this.nodeType = 1;
    this.ownerDocument = ownerDocument;
    this.namespaceURI = namespaceURI;
    this._attrs = new Map();
    this.classList = new FakeClassList(this);
    this.style = attachStyleProps(new FakeStyle());
    this.children = [];
    this.childNodes = [];
    this.parentNode = null;
    this.parentElement = null;
    this._listeners = new Map();
    this._text = null;
    this._hovered = false;
    this.tabIndex = 0;
    this.scrollTop = 0;
    this.scrollLeft = 0;
    this.offsetLeft = 0;
    this.offsetWidth = 48;
    this.clientWidth = 360;
    this._value = '';
    this.checked = false;
    this.disabled = false;
    this.hidden = false;
    this.inert = false;

    this.dataset = new Proxy({}, {
      get: (_t, prop) => {
        const attr = `data-${camelToKebab(String(prop))}`;
        return this._attrs.has(attr) ? this._attrs.get(attr) : undefined;
      },
      set: (_t, prop, val) => {
        const attr = `data-${camelToKebab(String(prop))}`;
        this._attrs.set(attr, String(val));
        return true;
      },
      deleteProperty: (_t, prop) => {
        const attr = `data-${camelToKebab(String(prop))}`;
        this._attrs.delete(attr);
        return true;
      },
      has: (_t, prop) => this._attrs.has(`data-${camelToKebab(String(prop))}`),
      ownKeys: () => [...this._attrs.keys()]
        .filter((k) => k.startsWith('data-'))
        .map((k) => kebabToCamel(k.slice(5))),
      getOwnPropertyDescriptor: (_t, prop) => {
        const attr = `data-${camelToKebab(String(prop))}`;
        if (!this._attrs.has(attr)) return undefined;
        return { enumerable: true, configurable: true, value: this._attrs.get(attr) };
      },
    });
  }

  get id() { return this._attrs.get('id') || ''; }
  set id(v) { this.setAttribute('id', v); }
  get className() { return this._attrs.get('class') || ''; }
  set className(v) { this.setAttribute('class', v); }
  get value() { return this._value; }
  set value(v) { this._value = String(v ?? ''); }
  get type() { return this._attrs.get('type') || 'text'; }
  set type(v) { this.setAttribute('type', v); }
  get labels() { return []; }
  get firstElementChild() { return this.children[0] || null; }
  get lastElementChild() { return this.children.at(-1) || null; }
  get nextElementSibling() {
    if (!this.parentNode) return null;
    const idx = this.parentNode.children.indexOf(this);
    return idx >= 0 ? this.parentNode.children[idx + 1] || null : null;
  }
  get textContent() {
    if (this.children.length === 0) return this._text || '';
    return this.childNodes.map((c) => c.textContent || '').join('');
  }
  set textContent(val) {
    this.children = [];
    this.childNodes = [];
    this._text = val === null || val === undefined ? '' : String(val);
    if (this._text) {
      this.childNodes.push({ nodeType: 3, textContent: this._text, parentNode: this });
    }
  }

  getAttribute(name) {
    const key = String(name).toLowerCase();
    if (key === 'hidden') return this.hidden ? '' : null;
    return this._attrs.has(key) ? this._attrs.get(key) : null;
  }
  setAttribute(name, value) {
    const key = String(name).toLowerCase();
    const str = String(value);
    this._attrs.set(key, str);
    if (key === 'class') this.classList._syncFromAttr(str);
    if (key === 'hidden') this.hidden = true;
    if (key === 'inert') this.inert = true;
    if (key === 'tabindex') this.tabIndex = Number(str);
    if (key === 'id' && this.ownerDocument) this.ownerDocument._byId.set(str, this);
  }
  removeAttribute(name) {
    const key = String(name).toLowerCase();
    this._attrs.delete(key);
    if (key === 'class') this.classList._syncFromAttr('');
    if (key === 'hidden') this.hidden = false;
    if (key === 'inert') this.inert = false;
  }
  hasAttribute(name) {
    const key = String(name).toLowerCase();
    if (key === 'hidden') return this.hidden;
    return this._attrs.has(key);
  }

  _detach() {
    if (!this.parentNode) return;
    this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
    this.parentNode.childNodes = this.parentNode.childNodes.filter((c) => c !== this);
    this.parentNode = null;
    this.parentElement = null;
  }
  appendChild(node) {
    if (typeof node === 'string') node = { nodeType: 3, textContent: node, parentNode: this };
    if (node.nodeType === 1) {
      node._detach();
      node.parentNode = this;
      node.parentElement = this;
      this.children.push(node);
      this.ownerDocument?._registerTree(node);
    }
    this.childNodes.push(node);
    this._text = null;
    return node;
  }
  append(...nodes) {
    nodes.forEach((n) => this.appendChild(n));
  }
  prepend(...nodes) {
    for (let i = nodes.length - 1; i >= 0; i--) {
      let node = nodes[i];
      if (typeof node === 'string') node = { nodeType: 3, textContent: node, parentNode: this };
      if (node.nodeType === 1) {
        node._detach();
        node.parentNode = this;
        node.parentElement = this;
        this.children.unshift(node);
        this.ownerDocument?._registerTree(node);
      }
      this.childNodes.unshift(node);
    }
    this._text = null;
  }
  before(...nodes) {
    if (!this.parentNode) return;
    for (const node of nodes) {
      if (node.nodeType === 1) {
        node._detach();
        node.parentNode = this.parentNode;
        node.parentElement = this.parentNode;
        const idx = this.parentNode.children.indexOf(this);
        this.parentNode.children.splice(idx, 0, node);
        const nIdx = this.parentNode.childNodes.indexOf(this);
        this.parentNode.childNodes.splice(nIdx, 0, node);
        this.ownerDocument?._registerTree(node);
      }
    }
  }
  moveBefore(item, referenceNode) {
    if (!item) return;
    item._detach();
    item.parentNode = this;
    item.parentElement = this;
    if (!referenceNode) {
      this.children.push(item);
      this.childNodes.push(item);
    } else {
      const idx = this.children.indexOf(referenceNode);
      if (idx >= 0) this.children.splice(idx, 0, item);
      else this.children.push(item);
      const nIdx = this.childNodes.indexOf(referenceNode);
      if (nIdx >= 0) this.childNodes.splice(nIdx, 0, item);
      else this.childNodes.push(item);
    }
  }
  replaceChildren(...nodes) {
    this.children.forEach((c) => { c.parentNode = null; c.parentElement = null; });
    this.children = [];
    this.childNodes = [];
    this._text = null;
    this.append(...nodes);
  }
  remove() { this._detach(); }
  cloneNode(deep = false) {
    const copy = new FakeElement(this.tagName, this.ownerDocument, this.namespaceURI);
    for (const [k, v] of this._attrs) copy.setAttribute(k, v);
    copy.hidden = this.hidden;
    copy.inert = this.inert;
    if (deep) {
      for (const c of this.childNodes) {
        if (c.nodeType === 1) copy.appendChild(c.cloneNode(true));
        else copy.childNodes.push({ nodeType: 3, textContent: c.textContent, parentNode: copy });
      }
    }
    return copy;
  }
  contains(other) {
    let cur = other;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentNode;
    }
    return false;
  }
  matches(selector) {
    return matchSelectorList(this, selector);
  }
  closest(selector) {
    let cur = this;
    while (cur && cur.nodeType === 1) {
      if (matchSelectorList(cur, selector)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }
  querySelectorAll(selector) {
    const results = [];
    const walk = (node) => {
      for (const child of node.children) {
        if (matchSelectorList(child, selector)) results.push(child);
        walk(child);
      }
    };
    walk(this);
    return results;
  }
  addEventListener(type, fn) {
    if (!this._listeners.has(type)) this._listeners.set(type, []);
    this._listeners.get(type).push(fn);
  }
  removeEventListener(type, fn) {
    const list = this._listeners.get(type);
    if (!list) return;
    this._listeners.set(type, list.filter((f) => f !== fn));
  }
  dispatchEvent(event) {
    if (!event.target) event.target = this;
    let cur = this;
    while (cur) {
      event.currentTarget = cur;
      const list = cur._listeners?.get(event.type) || [];
      for (const fn of [...list]) fn.call(cur, event);
      if (event.cancelBubble) break;
      cur = cur.parentNode || (cur === this.ownerDocument?.documentElement ? this.ownerDocument : null);
    }
    return !event.defaultPrevented;
  }
  click() {
    this.dispatchEvent({ type: 'click', defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.cancelBubble = true; } });
  }
  focus() {
    if (this.ownerDocument) this.ownerDocument.activeElement = this;
  }
  blur() {
    if (this.ownerDocument && this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = null;
  }
  select() {}
  checkValidity() { return true; }
  reportValidity() { return true; }
  checkVisibility() { return !this.hidden; }
  scrollIntoView() {}
  hidePopover() { this._popoverOpen = false; }
  showPopover() { this._popoverOpen = true; }
  getBoundingClientRect() {
    return { left: this.offsetLeft, top: 0, right: this.offsetLeft + this.offsetWidth, bottom: 30, width: this.offsetWidth, height: 30 };
  }
  animate(keyframes, options) {
    const effect = {
      element: this,
      keyframes: Array.from(keyframes || [], (k) => ({ ...k })),
      options,
      playState: 'running',
      pending: false,
      onfinish: null,
      oncancel: null,
      _listeners: new Map(),
      addEventListener(type, fn) {
        if (!this._listeners.has(type)) this._listeners.set(type, []);
        this._listeners.get(type).push(fn);
      },
      cancel() {
        this.playState = 'idle';
        this.oncancel?.();
        (this._listeners.get('cancel') || []).forEach((fn) => fn());
      },
      finish() {
        this.playState = 'finished';
        this.onfinish?.();
        (this._listeners.get('finish') || []).forEach((fn) => fn());
      },
    };
    this.ownerDocument?._animations?.push(effect);
    return effect;
  }
}

function matchCompound(el, compound) {
  if (!compound) return false;
  let rest = compound.trim();
  if (rest === ':hover') return Boolean(el._hovered);
  if (rest.includes(':hover')) {
    if (!el._hovered) return false;
    rest = rest.replace(/:hover/g, '');
  }
  if (rest.includes(':last-child')) {
    const siblings = el.parentElement?.children || [];
    if (siblings.at(-1) !== el) return false;
    rest = rest.replace(/:last-child/g, '');
  }
  if (rest.includes(':first-child')) {
    const siblings = el.parentElement?.children || [];
    if (siblings[0] !== el) return false;
    rest = rest.replace(/:first-child/g, '');
  }
  // Tag name at start
  const tagMatch = /^[a-zA-Z0-9_-]+/.exec(rest);
  if (tagMatch) {
    if (el.tagName !== tagMatch[0].toUpperCase()) return false;
    rest = rest.slice(tagMatch[0].length);
  }
  // Remaining tokens: #id, .class, [attr], [attr="val"]
  while (rest.length > 0) {
    if (rest[0] === '#') {
      const m = /^#([a-zA-Z0-9_-]+)/.exec(rest);
      if (!m || el.id !== m[1]) return false;
      rest = rest.slice(m[0].length);
    } else if (rest[0] === '.') {
      const m = /^\.([a-zA-Z0-9_-]+)/.exec(rest);
      if (!m || !el.classList.contains(m[1])) return false;
      rest = rest.slice(m[0].length);
    } else if (rest[0] === '[') {
      const end = rest.indexOf(']');
      if (end < 0) return false;
      const expr = rest.slice(1, end).trim();
      rest = rest.slice(end + 1);
      const eq = expr.indexOf('=');
      if (eq < 0) {
        if (!el.hasAttribute(expr)) return false;
      } else {
        const attrName = expr.slice(0, eq).replace(/[\^$*~|]$/, '').trim();
        const op = expr[eq - 1];
        const attrVal = expr.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
        const actual = el.getAttribute(attrName);
        if (actual === null) return false;
        if (op === '^') { if (!actual.startsWith(attrVal)) return false; }
        else if (actual !== attrVal) return false;
      }
    } else {
      return false;
    }
  }
  return true;
}

function matchSingleSelector(el, selector) {
  // Split into combinator tokens (descendant ' ' and child '>')
  const tokens = selector.trim().replace(/\s*>\s*/g, ' > ').split(/\s+/);
  let idx = tokens.length - 1;
  if (!matchCompound(el, tokens[idx])) return false;
  idx--;
  let cur = el;
  while (idx >= 0) {
    if (tokens[idx] === '>') {
      idx--;
      cur = cur.parentElement;
      if (!cur || !matchCompound(cur, tokens[idx])) return false;
      idx--;
    } else {
      cur = cur.parentElement;
      while (cur && !matchCompound(cur, tokens[idx])) cur = cur.parentElement;
      if (!cur) return false;
      idx--;
    }
  }
  return true;
}

function matchSelectorList(el, selectorList) {
  return splitCssTopLevel(selectorList, ',').some((sel) => matchSingleSelector(el, sel));
}

function createFakeDocumentFromHtml(html) {
  const doc = {
    _byId: new Map(),
    _listeners: new Map(),
    _animations: [],
    hidden: false,
    activeElement: null,
    fonts: { ready: Promise.resolve() },
    documentElement: null,
    body: null,
    _registerTree(node) {
      if (node.id) this._byId.set(node.id, node);
      for (const c of node.children) this._registerTree(c);
    },
    createElement(tag) {
      return new FakeElement(tag, this);
    },
    createElementNS(ns, tag) {
      return new FakeElement(tag, this, ns);
    },
    getElementById(id) {
      return this._byId.get(id) || null;
    },
    querySelector(sel) {
      return this.documentElement.querySelector(sel);
    },
    querySelectorAll(sel) {
      return this.documentElement.querySelectorAll(sel);
    },
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, []);
      this._listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = this._listeners.get(type);
      if (list) this._listeners.set(type, list.filter((f) => f !== fn));
    },
    dispatchEvent(event) {
      event.target = event.target || this;
      event.currentTarget = this;
      for (const fn of [...(this._listeners.get(event.type) || [])]) fn.call(this, event);
      return !event.defaultPrevented;
    },
  };

  const rootEl = new FakeElement('html', doc);
  doc.documentElement = rootEl;

  // Tokenize HTML into elements & text
  const cleanHtml = html
    .replace(/<!DOCTYPE[^>]*>/i, '')
    .replace(/<!--[\s\S]*?-->/g, '');
  const stack = [rootEl];
  const tokenRe = /<\/?([a-zA-Z][a-zA-Z0-9-]*)(\s+[^<>]*?)?\s*\/?>|([^<]+)/g;
  let m;
  while ((m = tokenRe.exec(cleanHtml)) !== null) {
    if (m[3] !== undefined) {
      const parent = stack.at(-1);
      if (parent && parent.tagName !== 'HTML') {
        parent.childNodes.push({ nodeType: 3, textContent: m[3], parentNode: parent });
      }
      continue;
    }
    const rawTag = m[0];
    const tag = m[1].toLowerCase();
    const isClosing = rawTag.startsWith('</');
    const isSelfClosing = rawTag.endsWith('/>') || VOID_HTML_TAGS.has(tag);

    if (isClosing) {
      for (let s = stack.length - 1; s >= 1; s--) {
        if (stack[s].tagName === tag.toUpperCase()) {
          stack.length = s;
          break;
        }
      }
      continue;
    }

    if (tag === 'html') {
      parseTagAttributes(m[2] || '', rootEl);
      continue;
    }

    const el = new FakeElement(tag, doc);
    parseTagAttributes(m[2] || '', el);
    stack.at(-1).appendChild(el);
    if (tag === 'body') doc.body = el;

    if (tag === 'script' || tag === 'style') {
      const closeIdx = cleanHtml.toLowerCase().indexOf(`</${tag}>`, tokenRe.lastIndex);
      if (closeIdx >= 0) {
        tokenRe.lastIndex = closeIdx + tag.length + 3;
      }
      continue;
    }

    if (!isSelfClosing) {
      stack.push(el);
    }
  }
  return doc;
}

function parseTagAttributes(attrStr, el) {
  const attrRe = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = attrRe.exec(attrStr)) !== null) {
    const name = m[1].toLowerCase();
    const val = m[2] ?? m[3] ?? m[4] ?? '';
    el.setAttribute(name, val);
  }
}

function createVirtualClock(initialMs = 1_700_000_000_000) {
  let nowMs = initialMs;
  let nextId = 1;
  const timers = new Map();

  const VirtualDate = class extends Date {
    constructor(...args) {
      if (args.length === 0) super(nowMs);
      else super(...args);
    }
    static now() { return nowMs; }
  };

  function setTimeoutFn(fn, delay = 0, ...args) {
    const id = nextId++;
    const ms = Math.max(0, Number(delay) || 0);
    timers.set(id, { id, fn, args, due: nowMs + ms, interval: null });
    return id;
  }
  function clearTimeoutFn(id) {
    timers.delete(id);
  }
  function setIntervalFn(fn, delay = 0, ...args) {
    const id = nextId++;
    const ms = Math.max(1, Number(delay) || 1);
    timers.set(id, { id, fn, args, due: nowMs + ms, interval: ms });
    return id;
  }
  function clearIntervalFn(id) {
    timers.delete(id);
  }
  function rafFn(fn) {
    return setTimeoutFn(() => fn(nowMs - initialMs), 16);
  }
  function cancelRafFn(id) {
    timers.delete(id);
  }

  function advance(ms) {
    const target = nowMs + ms;
    let guard = 0;
    while (guard++ < 5000) {
      let earliest = null;
      for (const t of timers.values()) {
        if (t.due <= target && (!earliest || t.due < earliest.due)) earliest = t;
      }
      if (!earliest) break;
      nowMs = earliest.due;
      if (earliest.interval !== null) {
        earliest.due += earliest.interval;
      } else {
        timers.delete(earliest.id);
      }
      earliest.fn(...earliest.args);
    }
    nowMs = target;
  }

  return {
    get now() { return nowMs; },
    get activeTimerCount() { return timers.size; },
    get timers() { return timers; },
    Date: VirtualDate,
    performance: { now: () => nowMs - initialMs },
    setTimeout: setTimeoutFn,
    clearTimeout: clearTimeoutFn,
    setInterval: setIntervalFn,
    clearInterval: clearIntervalFn,
    requestAnimationFrame: rafFn,
    cancelAnimationFrame: cancelRafFn,
    advance,
  };
}

function stripEsmForVm(source) {
  return source
    // Strip multiline and single-line static import declarations
    .replace(/^\s*import\s+(?:[\s\S]*?\s+from\s+)?['"][^'"]+['"]\s*;?\r?\n?/gm, '')
    // Convert dynamic import('...') to __dynamicImport('...')
    .replace(/\bimport\s*\(/g, '__dynamicImport(')
    // Convert exported const/let to var so top-level exports attach to vm.Context globalThis
    .replace(/^\s*export\s+(?:const|let)\s+/gm, 'var ')
    // Strip remaining export keywords
    .replace(/^\s*export\s+default\s+/gm, '')
    .replace(/^\s*export\s+(?=(?:async\s+)?function\b|var\b|class\b)/gm, '')
    .replace(/^\s*export\s*\{[^}]*\}\s*;?\r?\n?/gm, '');
}

function runEsmInVm(relPath, sandboxGlobals) {
  const code = stripEsmForVm(readText(relPath));
  const context = vm.createContext({
    console,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Map,
    Set,
    WeakMap,
    Promise,
    Intl,
    Error,
    RegExp,
    JSON,
    Infinity,
    NaN,
    isNaN,
    parseFloat,
    parseInt,
    ...sandboxGlobals,
  });
  vm.runInContext(code, context, { filename: relPath });
  return context;
}

// =============================================================================
// 2. PRE-COMPUTED CASCADE & HTML ARTIFACTS (READ-ONLY)
// =============================================================================

const ISLAND_CASCADE = loadCascade('renderer/index.html');
const CASA_CASCADE = loadCascade('renderer/casa-clawd.html');
const INDEX_HTML = readText('renderer/index.html');
const CASA_HTML = readText('renderer/casa-clawd.html');

// =============================================================================
// TIER 1: FEATURE & INVENTORY COVERAGE (R1, R4, R5)
// =============================================================================

describe('Tier 1: Feature & Inventory Coverage', () => {
  it('T1-01: All 16 [data-shape] states exist in island.js SHAPE_ORDER, DOM hooks, and CSS rules', () => {
    const expectedShapes = [
      'bar', 'mini', 'pill', 'activity', 'volume', 'charging', 'keys',
      'banner', 'game-prompt', 'alert', 'drop', 'decision', 'call',
      'ai-input', 'voice', 'expanded',
    ];
    const islandJs = readText('renderer/modules/island.js');
    const shapeMatch = /const\s+SHAPE_ORDER\s*=\s*\[([^\]]+)\]/.exec(islandJs);
    assert.ok(shapeMatch, 'SHAPE_ORDER must exist in renderer/modules/island.js');
    const parsedShapes = [...shapeMatch[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
    assert.deepEqual(parsedShapes, expectedShapes, 'SHAPE_ORDER must contain all 16 shapes in priority order');

    // Verify CSS coverage for every [data-shape="..."] in the 15-sheet cascade
    const allSelectors = ISLAND_CASCADE.rules.map((r) => r.selector).join('\n');
    for (const shape of expectedShapes) {
      assert.ok(
        allSelectors.includes(`[data-shape="${shape}"]`),
        `Missing CSS rule for [data-shape="${shape}"]`
      );
    }

    // Verify DOM hooks for compact, transient/OSD, and spotlight shapes
    for (const id of [
      'stage', 'island', 'island-bottom-spill', 'face', 'island-greeting',
      'status-dot', 'status-battery', 'coucou-mini-dots', 'island-clock',
      'island-song-progress', 'activity', 'volume', 'banner',
      'gaming-invitation', 'call-card', 'alert', 'charging-alert',
      'key-alert', 'drop', 'decision', 'ai-input-view', 'voice-banner',
    ]) {
      assert.match(INDEX_HTML, new RegExp(`\\bid="${id}"`), `Missing DOM hook #${id} in renderer/index.html`);
    }
  });

  it('T1-02: All 8 expanded views, #coucou-home + 6 pills, 16 Home Bento widgets & edit/empty states exist', () => {
    const doc = createFakeDocumentFromHtml(INDEX_HTML);
    const expectedTabs = ['home', 'music', 'ai', 'focus', 'agenda', 'clipboard', 'note', 'gaming'];

    for (const tab of expectedTabs) {
      // Static HTML must be queried via .tab[data-tab] & .view[data-view] (tabs.js assigns #view-* at runtime)
      assert.ok(doc.querySelector(`.tab[data-tab="${tab}"]`), `Missing .tab[data-tab="${tab}"]`);
      assert.ok(doc.querySelector(`.view[data-view="${tab}"]`), `Missing .view[data-view="${tab}"]`);
    }

    // Hero Home & 6 Coucou quick pills
    assert.ok(doc.getElementById('coucou-home'), 'Missing #coucou-home');
    assert.ok(doc.getElementById('home-clawd-btn'), 'Missing #home-clawd-btn');
    assert.ok(doc.getElementById('home-clawd-stage'), 'Missing #home-clawd-stage');
    const pills = doc.querySelectorAll('[data-coucou-pill]').map((el) => el.dataset.coucouPill);
    assert.deepEqual(pills, ['music', 'focus', 'ai', 'agenda', 'clipboard', 'more']);

    // All 16 Home Bento widgets
    const expectedWidgets = [
      'clock', 'music', 'focus', 'ai', 'links', 'battery', 'clipboard', 'note',
      'week', 'next-event', 'focus-today', 'water', 'tasks', 'world-clock',
      'countdown', 'weather',
    ];
    for (const w of expectedWidgets) {
      assert.ok(doc.querySelector(`.widget[data-widget="${w}"]`), `Missing .widget[data-widget="${w}"]`);
    }
    assert.ok(doc.getElementById('home-links-widget'), 'Missing #home-links-widget');

    // Edit bar, catalog, layouts, empty state
    for (const id of ['editbar', 'catalog', 'layouts', 'home-empty', 'home-customize']) {
      assert.ok(doc.getElementById(id), `Missing Home customization/empty element #${id}`);
    }
  });

  it('T1-03: All 3 popovers, overflow menu, live-activities, drop-overlay, #computer-status, #bubbles & view sub-panes exist', () => {
    const doc = createFakeDocumentFromHtml(INDEX_HTML);

    // 3 Popovers & empty states
    assert.ok(doc.getElementById('notices'), 'Missing #notices popover');
    assert.ok(doc.getElementById('notices-empty'), 'Missing #notices-empty');
    assert.ok(doc.getElementById('airpods-panel'), 'Missing #airpods-panel popover');
    assert.ok(doc.getElementById('airpods-connection'), 'Missing #airpods-connection');
    assert.ok(doc.getElementById('outputs'), 'Missing #outputs popover');
    assert.ok(doc.getElementById('outputs-list'), 'Missing #outputs-list');

    // Shell controls & sibling overlays
    for (const id of [
      'coucou-more-btn', 'coucou-more-menu', 'live-activities', 'drop-overlay',
      'computer-status', 'bubbles', 'bubble-music', 'bubble-ai', 'bubble-pomodoro',
    ]) {
      assert.ok(doc.getElementById(id), `Missing shell/overlay element #${id}`);
    }

    // View sub-panes & empty states across Music, AI, Focus, Agenda, Clipboard, Note, Gaming
    for (const id of [
      'player', 'lyrics', 'ai', 'ai-pane-sessions', 'ai-pane-chat', 'chat-model-menu',
      'pomodoro', 'links-grid', 'links-empty', 'link-editor',
      'agenda-board', 'agenda-left', 'agenda-task-drawer', 'agenda-ical-drawer', 'agenda-center', 'agenda-right', 'agenda-empty',
      'clip-page', 'clip-pane-clips', 'clip-pane-files', 'clip-detail', 'file-tools', 'clips-empty', 'files-empty',
      'note-page', 'note-pane-note', 'note-pane-tasks', 'tasks-composer', 'tasks-list', 'tasks-empty',
      'gaming', 'gaming-columns', 'gaming-details',
    ]) {
      assert.ok(doc.getElementById(id), `Missing view sub-pane/state #${id}`);
    }
  });

  it('T1-04: Casa de Clawd sections, navigation, Ctrl+K search & page reorderer exist', () => {
    const doc = createFakeDocumentFromHtml(CASA_HTML);
    const expectedSections = [
      'sec-general', 'sec-pantalla', 'sec-apariencia', 'sec-pildoras', 'sec-atajos', 'sec-musica', 'sec-widgets',
      'sec-horario', 'sec-tareas', 'sec-focus', 'sec-agua', 'sec-bandeja',
      'sec-avisos', 'sec-claude-code', 'sec-ia', 'sec-voz-acerca',
      // Michi Premium: funciones nuevas, licencia y actualizaciones, y tienda de temas y accesorios.
      'sec-plus', 'sec-premium', 'sec-tienda',
    ];
    for (const sec of expectedSections) {
      assert.ok(doc.getElementById(sec), `Missing Casa de Clawd section #${sec}`);
      assert.ok(doc.querySelector(`.nav-item[data-section="${sec}"]`), `Missing nav item for ${sec}`);
    }
    assert.equal(doc.querySelectorAll('.casa-section').length, expectedSections.length);
    assert.equal(doc.querySelectorAll('.nav-item').length, expectedSections.length);
    for (const id of ['settings-search', 'settings-results', 'settings-results-list', 'nav-empty', 'casa-pages-list', 'btn-reset-pages']) {
      assert.ok(doc.getElementById(id), `Missing Casa control #${id}`);
    }
  });

  it('T1-05: SF Symbols #sprite has >= 75 unique 24x24 symbols, zero hardcoded stroke-width/fill, and evenodd cutouts', () => {
    const sprite = extractSpriteBlock(INDEX_HTML);
    const symbols = parseSpriteSymbols(sprite);
    assert.ok(symbols.length >= 75, `Expected >= 75 symbols in #sprite, found ${symbols.length}`);

    const seen = new Set();
    const volumeJs = readText('renderer/modules/volume.js');

    for (const sym of symbols) {
      assert.ok(sym.id, 'Every <symbol> must have an id');
      assert.equal(seen.has(sym.id), false, `Duplicate symbol id: #${sym.id}`);
      seen.add(sym.id);

      // No inline stroke= or fill="(?!none)" inside #sprite (aligns with test/estilo-apple-movimiento.test.js)
      assert.doesNotMatch(sym.body, /\bstroke="/, `#${sym.id} must not hardcode inline stroke=`);
      assert.doesNotMatch(sym.body, /\bfill="(?!none)/, `#${sym.id} must not hardcode inline fill=`);

      // Zero hardcoded stroke-width on vector primitives inside #sprite
      assert.doesNotMatch(
        sym.body,
        /<(?:path|circle|rect|line|polyline|polygon)\b[^>]*\bstroke-width=/i,
        `#${sym.id} must not hardcode stroke-width (optical tiers come from CSS)`
      );

      // ViewBox alignment: all vector symbols (including #i-antigravity) must use 0 0 24 24
      if (sym.id === 'i-airpods-pro-2') {
        // #i-airpods-pro-2 wraps a raster PNG: either normalized to 0 0 24 24 or strictly aligned with volume.js
        const vb = sym.viewBox;
        assert.ok(vb, '#i-airpods-pro-2 must declare viewBox');
        if (vb !== '0 0 24 24') {
          assert.ok(
            volumeJs.includes(`'${vb}'`) || volumeJs.includes(`"${vb}"`),
            `volume.js viewBox must match #i-airpods-pro-2 viewBox="${vb}"`
          );
        }
      } else {
        assert.equal(sym.viewBox, '0 0 24 24', `#${sym.id} must use viewBox="0 0 24 24" (got ${sym.viewBox})`);
      }
    }

    // True fill-rule="evenodd" cutouts (no opaque .icon-cut strokes)
    for (const cutId of ['i-warning', 'i-check', 'i-info']) {
      const sym = symbols.find((s) => s.id === cutId);
      assert.ok(sym, `Missing #${cutId}`);
      assert.match(sym.attrs + ' ' + sym.body, /class="[^"]*\bicon-solid\b/, `#${cutId} must use class="icon-solid"`);
      assert.match(sym.body, /\bfill-rule="evenodd"/, `#${cutId} must use fill-rule="evenodd" cutout`);
      assert.doesNotMatch(sym.body, /icon-cut/, `#${cutId} must not use opaque .icon-cut stroke`);
    }
  });

  it('T1-06: Inline UI SVGs use 24x24 viewBox, round caps/joins, and zero hardcoded icon colors', () => {
    const islandSvgs = extractBalancedSvgs(INDEX_HTML, 'renderer/index.html');
    const casaSvgs = extractBalancedSvgs(CASA_HTML, 'renderer/casa-clawd.html');

    for (const svg of [...islandSvgs, ...casaSvgs]) {
      if (isProtectedNonUiSvg(svg)) continue;
      assert.equal(
        svg.viewBox,
        '0 0 24 24',
        `${svg.file}:${svg.line} UI SVG (id="${svg.id}" class="${svg.className}") must use viewBox="0 0 24 24"`
      );
      assert.doesNotMatch(
        svg.inner + svg.attrs,
        /\b(?:fill|stroke)=["'](?:#fff|#ffffff|#22c55e|#3dff8f|#32234b|#000|#000000)["']/i,
        `${svg.file}:${svg.line} UI SVG must not hardcode icon hex color`
      );
      // If non-"none" inline stroke= is specified on an inline SVG, it must also use round caps and joins
      const strokeCheckSrc = (svg.inner + ' ' + svg.attrs).replace(/\bstroke=["']none["']/gi, '');
      if (/\bstroke=/i.test(strokeCheckSrc)) {
        assert.match(
          svg.inner + svg.attrs,
          /stroke-linecap=["']round["']/,
          `${svg.file}:${svg.line} inline stroked SVG missing stroke-linecap="round"`
        );
        assert.match(
          svg.inner + svg.attrs,
          /stroke-linejoin=["']round["']/,
          `${svg.file}:${svg.line} inline stroked SVG missing stroke-linejoin="round"`
        );
      }
    }

    // Check JS-generated SVG icons & CSS data-URI icons
    const casaJs = stripCodeComments(readText('renderer/casa-clawd.js'), '.js');
    assert.doesNotMatch(casaJs, /setAttribute\(\s*['"]viewBox['"]\s*,\s*['"]0 0 20 20['"]\s*\)/, 'casa-clawd.js must not use 20x20 viewBox');

    const tasksJs = stripCodeComments(readText('renderer/modules/tasks.js'), '.js');
    assert.doesNotMatch(tasksJs, /setAttribute\(\s*['"]stroke['"]\s*,\s*['"]#fff['"]\s*\)/i, 'tasks.js must not hardcode stroke="#fff"');

    const nextEventJs = stripCodeComments(readText('renderer/widgets/next-event.js'), '.js');
    assert.doesNotMatch(nextEventJs, /['"]#fff['"]|rgba\(\s*255\s*,\s*255\s*,\s*255\s*,\s*0\.3\s*\)/i, 'widgets/next-event.js must not hardcode white stroke/fill');

    const casaCss = stripCssCommentsKeepLines(readText('renderer/casa-clawd.css'));
    assert.doesNotMatch(casaCss, /%239ca3af/i, 'casa-clawd.css select chevron must not hardcode %239ca3af');
  });

  it('T1-07: Zero forbidden Unicode/emoji UI glyphs in Island, Casa de Clawd, and main/water.js', () => {
    const filesToScan = [
      'renderer/index.html',
      'renderer/casa-clawd.html',
      'renderer/casa-clawd.js',
      ...new Set([...ISLAND_CASCADE.files, ...CASA_CASCADE.files]),
      'main/water.js',
      ...fs.readdirSync(path.join(ROOT, 'renderer/modules'))
        .filter((f) => f.endsWith('.js'))
        .map((f) => `renderer/modules/${f}`),
      ...fs.readdirSync(path.join(ROOT, 'renderer/widgets'))
        .filter((f) => f.endsWith('.js'))
        .map((f) => `renderer/widgets/${f}`),
    ];

    const allHits = [];
    for (const rel of filesToScan) {
      allHits.push(...findForbiddenUiGlyphs(rel));
    }
    assert.deepEqual(
      allHits,
      [],
      `Found Unicode/emoji UI glyphs that should be SF Symbols / clean text:\n${allHits.map((h) => `${h.file}:${h.line} [${h.glyph}] ${h.snippet}`).join('\n')}`
    );

    // #gaming-info must contain an <svg> icon instead of bare text "i"
    const doc = createFakeDocumentFromHtml(INDEX_HTML);
    const gamingInfo = doc.getElementById('gaming-info');
    assert.ok(gamingInfo, 'Missing #gaming-info');
    assert.ok(gamingInfo.querySelector('svg'), '#gaming-info must render an SF Symbol <svg> instead of plain text "i"');
  });

  it('T1-08: Mascot (Clawd 18x10, Gatito 30x20), seasonal SVGs, brand marks, and Notch Spanish branding are preserved', () => {
    // Clawd 18x10 + 7 stages
    const doc = createFakeDocumentFromHtml(INDEX_HTML);
    const clawdEl = doc.getElementById('clawd');
    assert.ok(clawdEl && clawdEl.classList.contains('clawd'), 'Missing #clawd.clawd');
    assert.equal(clawdEl.querySelector('svg.clawd-svg')?.getAttribute('viewBox'), '0 0 18 10');
    for (const stageId of ['clawd', 'panel-clawd-stage', 'home-clawd-stage', 'gaming-clawd-stage', 'decision-clawd-stage', 'call-clawd-stage']) {
      assert.ok(doc.getElementById(stageId), `Missing Clawd stage #${stageId}`);
    }
    assert.match(CASA_HTML, /<div class="casa-clawd-icon">\s*<svg viewBox="0 0 18 10">/);
    assert.match(CASA_HTML, /id="welcome-clawd"/);
    assert.match(CASA_HTML, /data-mascot-preview="clawd"/);

    const stylesCss = readText('renderer/styles.css');
    const casaCss = readText('renderer/casa-clawd.css');
    assert.match(stylesCss, /shape-rendering:\s*crispEdges/);
    assert.match(casaCss, /shape-rendering:\s*crispEdges/);

    // Gatito 30x20 + 24Hz beat.js clock
    const kittenData = readText('renderer/mascots/kitten-data.js');
    assert.match(kittenData, /KITTEN_PALETTE/);
    assert.match(kittenData, /KITTEN_POSES/);
    const kittenJs = readText('renderer/modules/kitten.js');
    assert.match(kittenJs, /viewBox['"]?\s*[:=,]\s*['"]6 -1 23 21['"]/);
    assert.match(kittenJs, /shape-rendering['"]?\s*[:=,]\s*['"]crispEdges['"]/);
    const beatJs = readText('renderer/modules/beat.js');
    assert.match(beatJs, /STEP_MS\s*=\s*125/);
    assert.match(beatJs, /FRAME_MS\s*=\s*STEP_MS\s*\/\s*3/);

    // Seasonal SVGs, app icon, AirPods PNG, Simple Icons & Notch branding
    for (const asset of [
      'assets/icon.png',
      'assets/airpods-pro-2.png',
      'assets/seasonal/christmas-wreath.svg',
      'assets/seasonal/pine-sprig.svg',
      'assets/seasonal/fairy-wire.svg',
    ]) {
      assert.ok(fileExists(asset), `Missing preserved asset: ${asset}`);
    }
    assert.match(INDEX_HTML, /class="festive-star" viewBox="0 0 8 11"/);
    assert.match(INDEX_HTML, /<title>Notch<\/title>/);
    assert.match(CASA_HTML, /<title>Casa de Clawd — Ajustes de Notch<\/title>/);
    assert.match(CASA_HTML, /Notch Dynamic Island para Windows/);
    assert.ok(fileExists('main/link-logos.js'));
  });
});

// =============================================================================
// TIER 2: BOUNDARY, A11Y & RESOURCE CASES (R2, R5)
// =============================================================================

describe('Tier 2: Boundary, Accessibility & Resource Cases', () => {
  it('T2-01: Strict >= 10px font-size floor across ALL 15 Island CSS files and casa-clawd.css (no :is() masking)', () => {
    const islandTokens = extractCssTokens(ISLAND_CASCADE.rules, (sel) => sel === ':root' || sel === 'html');
    const casaTokens = extractCssTokens(CASA_CASCADE.rules, (sel) => sel === ':root' || sel === 'html');
    const allCascades = [
      ...ISLAND_CASCADE.rules.map((r) => ({ ...r, _tokens: islandTokens })),
      ...CASA_CASCADE.rules.map((r) => ({ ...r, _tokens: casaTokens })),
    ];

    const violations = [];
    for (const rule of allCascades) {
      if (rule.isKeyframes) continue;
      for (const decl of rule.declarations) {
        if (decl.prop !== 'font-size' && decl.prop !== 'font') continue;
        const resolved = resolveCalcInValue(resolveCssVar(decl.value, rule._tokens).trim());
        let sizes = [];
        if (decl.prop === 'font-size') {
          sizes = extractFontSizePxChecks(resolved);
        } else {
          const m = /(?:^|\s)([0-9]+(?:\.[0-9]+)?)px(?:\s*\/|\s)/i.exec(resolved);
          if (m) sizes = [Number(m[1])];
        }
        for (const sizePx of sizes) {
          if (sizePx < 10) {
            if (sizePx === 0 && /\.sr-only\b/.test(rule.selector)) continue;
            violations.push(`${rule.file}:${decl.line} ${rule.selector} { ${decl.prop}: ${decl.value} }`);
            break;
          }
        }
      }
    }

    assert.deepEqual(
      violations,
      [],
      `Found ${violations.length} active font-size < 10px declarations:\n${violations.slice(0, 25).join('\n')}`
    );

    // Explicit guard against fragile :is()-masked 9px rule in redesign-sections.css
    const sectionsCss = stripCssCommentsKeepLines(readText('renderer/redesign-sections.css'));
    assert.doesNotMatch(
      sectionsCss,
      /\.panel\s+\.gaming-metric-label\s*>\s*span\s*\{\s*font-size:\s*9px/i,
      'redesign-sections.css must not contain fragile 9px .gaming-metric-label > span rule'
    );
  });

  it('T2-02: Complete @media (forced-colors: active) coverage across Island cascade and casa-clawd.css', () => {
    const islandForcedRules = ISLAND_CASCADE.rules.filter((r) =>
      r.atRules.some((a) => /forced-colors\s*:\s*active/i.test(a))
    );
    assert.ok(islandForcedRules.length > 0, 'Island cascade must define @media (forced-colors: active)');

    const islandForcedSelectors = islandForcedRules.map((r) => r.selector).join('\n');
    for (const pattern of [
      /\.island\[data-shape="expanded"\]/,
      /\.popover/,
      /\.tab\.is-active/,
      /\.decision\b/,
      /#call-card|\.call-card/,
      /#gaming-invitation|\.gaming-invitation/,
      /#voice-banner|\.voice-banner/,
      /#ai-input-view|\.ai-input-view/,
      /#computer-status|\.computer-status/,
    ]) {
      assert.match(
        islandForcedSelectors,
        pattern,
        `Island @media (forced-colors: active) must cover ${pattern}`
      );
    }

    const casaForcedRules = CASA_CASCADE.rules.filter((r) =>
      r.atRules.some((a) => /forced-colors\s*:\s*active/i.test(a))
    );
    assert.ok(casaForcedRules.length > 0, 'casa-clawd.css must define @media (forced-colors: active)');
    const casaForcedSelectors = casaForcedRules.map((r) => r.selector).join('\n');
    for (const pattern of [
      /\.nav-item\.is-active/,
      /\.toggle-cb/,
      /\.mascot-option/,
      /\.island-choice/,
      /\.casa-page-card/,
    ]) {
      assert.match(
        casaForcedSelectors,
        pattern,
        `casa-clawd.css @media (forced-colors: active) must cover ${pattern}`
      );
    }
  });

  it('T2-03: Universal :focus-visible ring coverage (no bare outline:none without :focus-within, covers #note-preview & compact cards)', () => {
    const allRules = [...ISLAND_CASCADE.rules, ...CASA_CASCADE.rules];
    const islandDoc = createFakeDocumentFromHtml(INDEX_HTML);
    const casaDoc = createFakeDocumentFromHtml(CASA_HTML);

    const expandIsWhere = (sel) => {
      const m = /:(?:is|where)\(/i.exec(sel);
      if (!m) return [sel];
      const start = m.index;
      const openIdx = start + m[0].length - 1;
      let pDepth = 1;
      let j = openIdx + 1;
      while (j < sel.length && pDepth > 0) {
        if (sel[j] === '(') pDepth++;
        else if (sel[j] === ')') {
          pDepth--;
          if (pDepth === 0) break;
        }
        j++;
      }
      if (pDepth !== 0) return [sel];
      const prefix = sel.slice(0, start);
      const inner = sel.slice(openIdx + 1, j);
      const suffix = sel.slice(j + 1);
      const out = [];
      for (const opt of splitCssTopLevel(inner, ',')) {
        out.push(...expandIsWhere(`${prefix}${opt}${suffix}`));
      }
      return out;
    };

    // Explicitly verify #note-preview does not suppress outline without a visible focus indicator
    for (const rule of allRules) {
      if (rule.isKeyframes) continue;
      if (rule.selector.includes('#note-preview:focus-visible')) {
        const suppresses = rule.declarations.some((d) => d.prop === 'outline' && /^(?:none|0)$/i.test(d.value));
        assert.equal(suppresses, false, `${rule.file}:${rule.line} #note-preview:focus-visible must not strip outline`);
      }
    }

    // Collect all :focus-within and :has(...:focus-visible...) containers per group
    const extractHasFocusVisible = (sel) => {
      const idx = sel.toLowerCase().indexOf(':has(');
      if (idx < 0) return null;
      if (/:\s*not\(\s*$/i.test(sel.slice(0, idx))) return null;
      const openIdx = idx + 4;
      let pDepth = 1;
      let j = openIdx + 1;
      let q = '';
      while (j < sel.length && pDepth > 0) {
        const ch = sel[j];
        if (q) {
          if (ch === '\\' && j + 1 < sel.length) j++;
          else if (ch === q) q = '';
        } else if (ch === '"' || ch === "'") {
          q = ch;
        } else if (ch === '(') pDepth++;
        else if (ch === ')') {
          pDepth--;
          if (pDepth === 0) break;
        }
        j++;
      }
      if (pDepth !== 0) return null;
      const inner = sel.slice(openIdx + 1, j).trim();
      if (!/:focus-visible\b/i.test(inner)) return null;
      return {
        containerSel: sel.slice(0, idx).replace(/\s+/g, ' ').trim(),
        innerHas: inner,
      };
    };

    const focusContainers = {
      island: { within: [], has: [] },
      casa: { within: [], has: [] },
    };
    for (const rule of allRules) {
      if (rule.isKeyframes) continue;
      const group = rule.file === 'renderer/casa-clawd.css' ? 'casa' : 'island';
      const hasVisibleFocusRing = rule.declarations.some((d) => (
        (d.prop === 'outline' && !/^(?:none|0+(?:\.0+)?(?:px|em|rem|%)?)$/i.test(d.value))
        || (d.prop === 'box-shadow' && !/^none$/i.test(d.value))
        || (d.prop === 'border-color' && !/^(?:transparent|none)$/i.test(d.value))
        || (d.prop === 'border' && !/^(?:none|0+(?:\.0+)?(?:px|em|rem|%)?(?:\s+.*)?)$/i.test(d.value) && !/\btransparent\s*$/i.test(d.value))
      ));
      if (!hasVisibleFocusRing) continue;
      for (const rawSel of rule.selectors) {
        for (const sub of expandIsWhere(rawSel)) {
          let fwSearchPos = 0;
          while (fwSearchPos < sub.length) {
            const fwIdx = sub.indexOf(':focus-within', fwSearchPos);
            if (fwIdx < 0) break;
            fwSearchPos = fwIdx + ':focus-within'.length;
            if (/[a-zA-Z0-9_-]/.test(sub[fwSearchPos] || '')) continue;
            const beforeFw = sub.slice(0, fwIdx);
            if (/:\s*not\(\s*$/i.test(beforeFw)) continue;
            const containerSel = beforeFw.replace(/\s+/g, ' ').trim();
            if (containerSel) {
              focusContainers[group].within.push({ file: rule.file, line: rule.line, containerSel, hasVisibleFocusRing });
            }
            break;
          }
          const hasInfo = extractHasFocusVisible(sub);
          if (hasInfo && hasInfo.containerSel) {
            focusContainers[group].has.push({ file: rule.file, containerSel: hasInfo.containerSel, innerHas: hasInfo.innerHas, hasVisibleFocusRing });
          }
        }
      }
    }

    const containerByControl = new Map([
      ['#ai-quick-input', '.ai-quick-compose'],
      ['#ai-translate-source', '.ai-translate-box'],
      ['#ai-translate-target', '.ai-translate-box'],
      ['#ai-ocr-ask-input', '.ai-ocr-bar'],
      ['#chat-input', '.composer'],
      ['#note-text', '.note'],
      ['#tasks-input', '.tasks-composer'],
      ['#links-search', '.workspace-search'],
      ['#clip-search', '.clip-search'],
      ['.catalog-search input', '.catalog-search'],
    ]);

    const queryDomSafe = (doc, sel) => {
      try {
        const cleaned = sel.replace(/::?[a-zA-Z-]+(?:\([^)]*\))?/g, '').trim();
        if (!cleaned) return [];
        const direct = doc.querySelectorAll(cleaned);
        if (direct.length > 0) return direct;
        // Try trailing specific selector if outer wrapper differed (never strip to a bare tag like "input")
        const parts = cleaned.replace(/\s*([>+~])\s*/g, ' $1 ').split(/\s+/).filter(Boolean);
        const tail = parts.at(-1);
        if (parts.length > 1 && tail && /^[#.]/.test(tail)) return doc.querySelectorAll(tail);
        if (parts.length > 2) {
          const tail2 = parts.slice(-2);
          if (!/^[>+~]$/.test(tail2[0])) return doc.querySelectorAll(tail2.join(' '));
          if (tail2[0] === '>' && parts.length > 3 && !/^[>+~]$/.test(parts.at(-3))) {
            return doc.querySelectorAll(parts.slice(-3).join(' '));
          }
        }
        return [];
      } catch {
        return [];
      }
    };

    const matchesContainerCoverage = (ctrlBase, ruleFile, ruleLine, group, doc) => {
      const { within, has } = focusContainers[group];
      const tokens = ctrlBase.replace(/\s*>\s*/g, ' ').split(/\s+/).filter(Boolean);
      const leafToken = tokens.at(-1) || ctrlBase;

      const ctrlStem = leafToken.replace(/^[#.]/, '').split('-').slice(0, 2).join('-');
      const matchesAncestry = (el, containerSel) => {
        const cleaned = containerSel
          .replace(/::?[a-zA-Z-]+(?:\([^)]*\))?/g, '')
          .replace(/\[(?:data-(?:editing|active|open|busy|state|hovered|focused|expanded|collapsed|selected|playing|paused|empty|loading|dirty|disabled)|aria-[a-z-]+)(?:[^\]]*)\]/gi, '')
          .replace(/\s+/g, ' ')
          .replace(/^\s*[>+~]\s*|\s*[>+~]\s*$/g, '')
          .trim();
        if (!cleaned) return false;
        let anc = el.parentElement;
        while (anc && anc.tagName !== 'HTML' && anc.tagName !== 'BODY') {
          try {
            if (anc.matches(cleaned)) return true;
          } catch {}
          anc = anc.parentElement;
        }
        return false;
      };

      const domMatches = queryDomSafe(doc, ctrlBase);

      // 1. Static DOM ancestry check for controls present in HTML:
      //    every matched element must have a strict DOM ancestor matching either a
      //    :focus-within container or a :has(...:focus-visible...) container whose inner
      //    selector also matches the control element (both gated on hasVisibleFocusRing).
      if (domMatches.length > 0) {
        return domMatches.every((el) => {
          for (const h of has) {
            if (!h.hasVisibleFocusRing) continue;
            const innerSel = h.innerHas.replace(/:focus-visible/gi, '').replace(/^[>+~\s]+/, '').trim();
            let innerMatches = innerSel === '' || innerSel === '*';
            if (!innerMatches) {
              try { innerMatches = el.matches(innerSel); } catch { innerMatches = false; }
            }
            if (innerMatches && matchesAncestry(el, h.containerSel)) return true;
          }
          for (const w of within) {
            if (!w.hasVisibleFocusRing) continue;
            if (matchesAncestry(el, w.containerSel)) return true;
          }
          return false;
        });
      }

      // 2. Fallback for dynamically created / non-HTML controls:
      //    - explicit containerByControl pairing, OR
      //    - scoped :has(...:focus-visible...) where ctrlBase includes container leaf or same-file
      //      :has() inner selector explicitly names a non-generic class/id leafToken, OR
      //    - :focus-within container where ctrlBase includes container leaf, shares a 2-token stem
      //      in the same file, or pairs a co-located (<= 60 lines) dynamic (non-static-HTML) same-file
      //      container wrapper (box/shell/bar/compose/etc.) with an input/field control (e.g. .search-shell + #omnibox-field).
      for (const [ctrl, container] of containerByControl) {
        if (ctrlBase.includes(ctrl) && within.some((w) => w.hasVisibleFocusRing && w.containerSel.includes(container))) return true;
      }
      for (const h of has) {
        if (!h.hasVisibleFocusRing) continue;
        const hCleaned = h.containerSel.replace(/::?[a-zA-Z-]+(?:\([^)]*\))?/g, '').trim();
        const hLeaf = hCleaned.replace(/\s*>\s*/g, ' ').split(/\s+/).at(-1);
        const innerSel = h.innerHas.replace(/:focus-visible/gi, '').replace(/^[>+~\s]+/, '').trim();
        const innerMatchesCtrl = innerSel === '' || innerSel === '*' || innerSel === leafToken || tokens.includes(innerSel);
        if (!innerMatchesCtrl) continue;
        if (hLeaf && tokens.includes(hLeaf)) return true;
        if (h.file === ruleFile) {
          if (ctrlStem && h.containerSel.includes(ctrlStem)) return true;
          if (/^[#.]/.test(innerSel) && innerSel === leafToken) return true;
        }
      }
      const isFieldControl = /(?:^|[\s>#.])(?:input|textarea|select)\b|(?:input|textarea|select|field|search|query|omnibox|prompt|editor|entry)\b/i.test(ctrlBase);
      for (const w of within) {
        if (!w.hasVisibleFocusRing) continue;
        const wLeaf = w.containerSel.replace(/\s*>\s*/g, ' ').split(/\s+/).at(-1);
        if (wLeaf && tokens.includes(wLeaf)) return true;
        if (w.file === ruleFile) {
          if (ctrlStem && w.containerSel.includes(ctrlStem)) return true;
          const isContainerWrapper = /(?:box|shell|bar|wrap|wrapper|compose|composer|field|search|input|pill|row|group|frame|container)\b/i.test(w.containerSel);
          const isProximate = Math.abs(w.line - ruleLine) <= 60;
          if (isProximate && isFieldControl && isContainerWrapper && queryDomSafe(doc, w.containerSel).length === 0) {
            return true;
          }
        }
      }
      return false;
    };

    // Scan ALL sheets for :focus-visible { outline: none | 0 }
    for (const rule of allRules) {
      if (rule.isKeyframes) continue;
      if (!rule.selector.includes(':focus-visible')) continue;
      const setsOutlineNone = rule.declarations.some((d) => d.prop === 'outline' && /^(?:none|0)$/i.test(d.value));
      if (!setsOutlineNone) continue;

      const group = rule.file === 'renderer/casa-clawd.css' ? 'casa' : 'island';
      const doc = group === 'casa' ? casaDoc : islandDoc;
      for (const rawSel of rule.selectors) {
        for (const subSel of expandIsWhere(rawSel)) {
          if (!subSel.includes(':focus-visible')) continue;
          const ctrlBase = subSel.replace(/:focus-visible/g, '').replace(/:hover/g, '').replace(/\s+/g, ' ').trim();
          assert.ok(
            matchesContainerCoverage(ctrlBase, rule.file, rule.line, group, doc),
            `${rule.file}:${rule.line} ${subSel} sets :focus-visible outline:none without matching :focus-within or :has(:focus-visible) container`
          );
        }
      }
    }

    // Verify :focus-visible coverage on compact/sibling cards & var(--focus-ring) usage in redesign-shell.css
    const islandFocusSelectors = ISLAND_CASCADE.rules
      .filter((r) => r.selector.includes(':focus-visible'))
      .map((r) => r.selector)
      .join('\n');
    for (const pat of [/\[tabindex="0"\]/, /#computer-status|\.computer-status/, /#call-card|\.call-card/, /#decision|\.decision/, /#gaming-invitation|\.gaming-invitation/]) {
      assert.match(islandFocusSelectors, pat, `Missing :focus-visible coverage for ${pat}`);
    }

    const shellFocusRules = ISLAND_CASCADE.rules.filter(
      (r) =>
        r.file === 'renderer/redesign-shell.css'
        && r.atRules.length === 0
        && !r.isKeyframes
        && r.selectors.some((s) => /^(?:\*:focus-visible|:focus-visible)$/.test(s.trim()))
        && r.declarations.some((d) => d.prop === 'outline' && !/^(?:none|0)$/i.test(d.value))
    );
    const shellFocusRule = shellFocusRules.at(-1);
    assert.ok(shellFocusRule, 'redesign-shell.css must define unified general :focus-visible outline rule');
    const outlineDecl = shellFocusRule.declarations.filter((d) => d.prop === 'outline').at(-1);
    assert.match(outlineDecl.value, /var\(--focus-ring\)/, 'redesign-shell.css :focus-visible must use var(--focus-ring)');
  });

  it('T2-04: Dark & Light theme token parity, >= 4.5:1 contrast, closed notch #000 preservation & Casa color-scheme', () => {
    const shellRules = ISLAND_CASCADE.rules.filter((r) => r.file === 'renderer/redesign-shell.css');
    const darkTokens = extractCssTokens(shellRules, (sel) => sel === ':root');
    const lightTokens = extractCssTokens(shellRules, (sel) => sel === ':root[data-theme="light"]' || sel === ':root[data-theme="light"] .panel');

    const requiredTokens = [
      '--glass', '--surface-1', '--surface-2', '--surface-3',
      '--text-strong', '--text', '--text-dim', '--text-faint',
      '--stroke', '--accent', '--focus-ring', '--code-well-bg',
      '--diff-add-fg', '--diff-del-fg',
    ];
    for (const tok of requiredTokens) {
      assert.ok(darkTokens.has(tok), `Dark theme missing token ${tok}`);
      assert.ok(lightTokens.has(tok), `Light theme missing token ${tok}`);
    }

    // Contrast >= 4.5:1 across Dark & Light themes on both --glass and --surface-1
    for (const [themeName, tokens] of [['dark', darkTokens], ['light', lightTokens]]) {
      for (const fgTok of ['--text-strong', '--text', '--text-dim', '--text-faint']) {
        for (const bgTok of ['--glass', '--surface-1']) {
          const ratio = contrastRatio(tokens.get(fgTok), tokens.get(bgTok), tokens, themeName);
          assert.ok(
            ratio >= 4.5,
            `Island ${themeName} contrast ${fgTok} on ${bgTok} = ${ratio.toFixed(2)} (< 4.5:1)`
          );
        }
      }
    }

    // Closed hardware pitch-black #000 preserved in light theme
    const shellCss = stripCssCommentsKeepLines(readText('renderer/redesign-shell.css'));
    assert.match(shellCss, /:root\[data-theme="light"\]\s+\.island:not\(\[data-shape="expanded"\]/);
    assert.match(shellCss, /--notch-shoulder-fill:\s*#000\b/);

    // Casa de Clawd dark/light parity & color-scheme
    const casaRules = CASA_CASCADE.rules.filter((r) => r.file === 'renderer/casa-clawd.css');
    const casaDark = extractCssTokens(casaRules, (sel) => sel === ':root');
    const casaLight = extractCssTokens(casaRules, (sel) => sel === ':root[data-theme="light"]');
    for (const tok of ['--bg-main', '--bg-card', '--text-primary', '--text-secondary', '--text-muted', '--accent', '--border-focus']) {
      assert.ok(casaDark.has(tok), `Casa dark theme missing ${tok}`);
      assert.ok(casaLight.has(tok), `Casa light theme missing ${tok}`);
    }
    for (const [themeName, tokens] of [['dark', casaDark], ['light', casaLight]]) {
      for (const fgTok of ['--text-primary', '--text-secondary', '--text-muted']) {
        const ratio = contrastRatio(tokens.get(fgTok), tokens.get('--bg-card'), tokens, themeName);
        assert.ok(
          ratio >= 4.5,
          `Casa ${themeName} contrast ${fgTok} on --bg-card = ${ratio.toFixed(2)} (< 4.5:1)`
        );
      }
    }
    const casaRootScheme = casaRules.some((r) => r.selector === ':root' && r.declarations.some((d) => d.prop === 'color-scheme' && d.value === 'dark'));
    const casaLightScheme = casaRules.some((r) => r.selector === ':root[data-theme="light"]' && r.declarations.some((d) => d.prop === 'color-scheme' && d.value === 'light'));
    assert.ok(casaRootScheme && casaLightScheme, 'casa-clawd.css must set color-scheme: dark on :root and color-scheme: light on :root[data-theme="light"]');
  });

  it('T2-05: Zero un-neutralized blur() in active CSS across all 15 Island sheets + casa-clawd.css', () => {
    const allRules = [...ISLAND_CASCADE.rules, ...CASA_CASCADE.rules];
    const canonBlurSel = (s) => s.replace(/#island\b/g, '.island').replace(/\s*>\s*/g, ' > ').replace(/\s+/g, ' ').trim();
    const canNeutralizeBlurSelector = (overrideSel, existingSel, overrideSpec, overrideImp, existingSpec, existingImp) => {
      if (!canCascadeOverride(overrideSpec, overrideImp, existingSpec, existingImp)) return false;
      const o = canonBlurSel(overrideSel);
      const e = canonBlurSel(existingSel);
      if (o === e) return true;
      const eNoExpanded = e.replace(/^\.island\[data-shape="expanded"\]\s+/, '');
      if (o === eNoExpanded) return true;
      // Allow unconditional structural wrapper prefixes (.panel, .island, .island .panel)
      // over the exact target tail (or expanded-stripped target tail) even with matching state qualifiers
      for (const prefix of ['.panel ', '.island ', '.island .panel ']) {
        if (o === `${prefix}${e}` || o === `${prefix}${eNoExpanded}`) return true;
      }
      return false;
    };

    const activeBlurProps = new Map(); // `${group}::${normSel}::${prop}` -> leak
    const conditionalBlurProps = new Map(); // `${group}::${atKey}::${normSel}::${prop}` -> leak

    for (const rule of allRules) {
      if (rule.isKeyframes) continue;
      const group = rule.file === 'renderer/casa-clawd.css' ? 'casa' : 'island';
      const isUnconditional = rule.atRules.length === 0;
      const atKey = rule.atRules.join(' && ');

      for (const decl of rule.declarations) {
        if (decl.prop === 'display' && decl.value === 'none') {
          if (!isUnconditional) continue;
          for (const sel of rule.selectors) {
            const normSel = sel.replace(/\s*>\s*/g, ' > ').replace(/\s+/g, ' ').trim();
            const normSpec = computeCssSpecificity(normSel);
            for (const [k, existing] of activeBlurProps) {
              if (
                k.startsWith(`${group}::`)
                && canNeutralizeBlurSelector(normSel, existing.selector, normSpec, decl.important, existing.spec, existing.important)
              ) {
                activeBlurProps.delete(k);
              }
            }
          }
          continue;
        }
        if (decl.prop !== 'filter' && decl.prop !== 'backdrop-filter') continue;
        for (const sel of rule.selectors) {
          const normSel = sel.replace(/\s*>\s*/g, ' > ').replace(/\s+/g, ' ').trim();
          const normSpec = computeCssSpecificity(normSel);
          const hasBlur = /blur\s*\(/i.test(decl.value);
          if (isUnconditional) {
            const key = `${group}::${normSel}::${decl.prop}`;
            if (hasBlur) {
              activeBlurProps.set(key, {
                file: rule.file,
                line: decl.line,
                selector: normSel,
                prop: decl.prop,
                value: decl.value,
                spec: normSpec,
                important: decl.important,
              });
            } else {
              for (const [k, existing] of activeBlurProps) {
                if (
                  k.startsWith(`${group}::`)
                  && k.endsWith(`::${decl.prop}`)
                  && canNeutralizeBlurSelector(normSel, existing.selector, normSpec, decl.important, existing.spec, existing.important)
                ) {
                  activeBlurProps.delete(k);
                }
              }
            }
          } else {
            const cKey = `${group}::${atKey}::${normSel}::${decl.prop}`;
            if (hasBlur) {
              conditionalBlurProps.set(cKey, {
                file: rule.file,
                line: decl.line,
                selector: `${atKey} ${normSel}`,
                prop: decl.prop,
                value: decl.value,
                important: decl.important,
              });
            } else {
              const prevCond = conditionalBlurProps.get(cKey);
              if (!prevCond || decl.important || !prevCond.important) {
                conditionalBlurProps.delete(cKey);
              }
            }
          }
        }
      }
    }

    const leaks = [...activeBlurProps.values(), ...conditionalBlurProps.values()]
      .map((b) => `${b.file}:${b.line} ${b.selector} { ${b.prop}: ${b.value} }`);
    assert.deepEqual(leaks, [], `Found un-neutralized active blur() rules:\n${leaks.join('\n')}`);
  });

  it('T2-06: Zero unstepped infinite animations across ALL 15 Island sheets + casa-clawd.css', () => {
    const activeInfinite = new Map(); // `${group}::${normSel}` -> Set/Array of diagnostics
    const importantStepped = new Set(); // `${group}::${normSel}`

    for (const rule of [...ISLAND_CASCADE.rules, ...CASA_CASCADE.rules]) {
      if (rule.isKeyframes) continue;
      const group = rule.file === 'renderer/casa-clawd.css' ? 'casa' : 'island';
      const isUnconditional = rule.atRules.length === 0;
      const normSels = rule.selectors.map((s) => s.replace(/\s*>\s*/g, ' > ').replace(/\s+/g, ' ').trim());

      const ruleTimingSteps = rule.declarations.find((d) => d.prop === 'animation-timing-function' && /steps\(/i.test(d.value));
      const ruleAnimDecl = rule.declarations.find((d) => d.prop === 'animation');
      const ruleIterDecl = rule.declarations.find((d) => d.prop === 'animation-iteration-count');

      if (isUnconditional) {
        if (ruleTimingSteps) {
          for (const ns of normSels) {
            activeInfinite.delete(`${group}::${ns}`);
            if (ruleTimingSteps.important) importantStepped.add(`${group}::${ns}`);
          }
        }
        if (ruleAnimDecl && !/\binfinite\b/i.test(ruleAnimDecl.value)) {
          for (const ns of normSels) activeInfinite.delete(`${group}::${ns}`);
        }
        if (ruleIterDecl && !/\binfinite\b/i.test(ruleIterDecl.value)) {
          for (const ns of normSels) activeInfinite.delete(`${group}::${ns}`);
        }
      }

      for (const decl of rule.declarations) {
        if (decl.prop !== 'animation' && decl.prop !== 'animation-iteration-count') continue;
        if (!/\binfinite\b/i.test(decl.value)) continue;

        if (decl.prop === 'animation') {
          for (const part of splitCssTopLevel(decl.value, ',')) {
            if (!/\binfinite\b/i.test(part) || /steps\(/i.test(part)) continue;
            for (const ns of normSels) {
              const key = `${group}::${ns}`;
              if (ruleTimingSteps || importantStepped.has(key)) continue;
              if (!activeInfinite.has(key)) activeInfinite.set(key, []);
              activeInfinite.get(key).push(`${rule.file}:${decl.line} ${rule.selector} -> ${part}`);
            }
          }
        } else if (decl.prop === 'animation-iteration-count') {
          for (const ns of normSels) {
            const key = `${group}::${ns}`;
            if (ruleTimingSteps || importantStepped.has(key)) continue;
            if (!activeInfinite.has(key)) activeInfinite.set(key, []);
            activeInfinite.get(key).push(`${rule.file}:${decl.line} ${rule.selector} -> animation-iteration-count: ${decl.value}`);
          }
        }
      }
    }

    const smooth = [...activeInfinite.values()].flat();
    assert.deepEqual(smooth, [], `Unstepped infinite animations:\n${smooth.join('\n')}`);
  });

  it('T2-07: Zero width/padding-right layout transitions on progress tracks and hover cards', () => {
    const protectedTracks = [
      '.volume-fill',
      '.topbar-volume-bar i',
      '.focus-goal-track i',
      '.battery-device-fill',
      '.agenda-progress-track > i',
      '.charging-battery-svg .battery-level',
      '.link-btn',
      '.clip-top',
    ];

    const unconditionalTransitions = new Map(); // `${normSel}::${target}` -> { file, line, sel, value, spec, important }
    const conditionalTransitions = new Map(); // `${atKey}::${normSel}::${target}` -> { file, line, sel, value, important }
    const canTransitionOverride = (newSel, newSpec, newImp, existing) => {
      if (!canCascadeOverride(newSpec, newImp, existing.spec, existing.important)) return false;
      if (newSel === existing.sel) return true;
      for (const prefix of ['.panel ', '.island ', '.island .panel ']) {
        if (newSel === `${prefix}${existing.sel}`) return true;
      }
      return false;
    };

    for (const rule of ISLAND_CASCADE.rules) {
      if (rule.isKeyframes) continue;
      const isUnconditional = rule.atRules.length === 0;
      const atKey = rule.atRules.join(' && ');
      for (const sel of rule.selectors) {
        const normSel = sel.replace(/\s*>\s*/g, ' > ').replace(/\s+/g, ' ').trim();
        const isStateQualified = hasCssStateQualifier(normSel);
        const spec = computeCssSpecificity(normSel);
        for (const target of protectedTracks) {
          if (normSel === target || normSel.endsWith(` ${target}`) || normSel.endsWith(` > ${target}`)) {
            for (const decl of rule.declarations) {
              if (decl.prop === 'transition' || decl.prop === 'transition-property') {
                if (isUnconditional && !isStateQualified) {
                  const uKey = `${normSel}::${target}`;
                  for (const [k, existing] of unconditionalTransitions) {
                    if (k.endsWith(`::${target}`) && canTransitionOverride(normSel, spec, decl.important, existing)) {
                      unconditionalTransitions.delete(k);
                    }
                  }
                  const prev = unconditionalTransitions.get(uKey);
                  if (!prev || canCascadeOverride(spec, decl.important, prev.spec, prev.important)) {
                    unconditionalTransitions.set(uKey, {
                      file: rule.file,
                      line: decl.line,
                      sel: normSel,
                      value: decl.value,
                      spec,
                      important: decl.important,
                    });
                  }
                } else {
                  const cKey = `${atKey}::${normSel}::${target}`;
                  const prevCond = conditionalTransitions.get(cKey);
                  if (!prevCond || decl.important || !prevCond.important) {
                    conditionalTransitions.set(cKey, {
                      file: rule.file,
                      line: decl.line,
                      sel: atKey ? `${atKey} ${normSel}` : normSel,
                      value: decl.value,
                      important: decl.important,
                    });
                  }
                }
              }
            }
          }
        }
      }
    }

    const badTransitions = [];
    for (const entry of [...unconditionalTransitions.values(), ...conditionalTransitions.values()]) {
      if (/\b(?:width|padding-right)\b/i.test(entry.value)) {
        badTransitions.push(`${entry.file}:${entry.line} ${entry.sel} { transition: ${entry.value} }`);
      }
    }
    assert.deepEqual(badTransitions, [], `Layout-thrashing track/hover transitions found:\n${badTransitions.join('\n')}`);

    // Also check hover rules on .link-btn and .clip-top do not animate padding-right
    for (const rule of ISLAND_CASCADE.rules) {
      if (/:hover\b/.test(rule.selector) && /(?:\.link-btn|\.clip-top)\b/.test(rule.selector)) {
        const pr = rule.declarations.find((d) => d.prop === 'padding-right');
        assert.equal(pr, undefined, `${rule.file}:${rule.line} ${rule.selector} must not shift padding-right on :hover`);
      }
    }
  });

  it('T2-08: JS resource & reflow contracts (lyrics, notices, music, ai-quick, config watcher, dev metrics, preload Blink guard, voice scaleY)', () => {
    // 1. lyrics.js: zero forced synchronous reflow in startLineFill
    const lyricsJs = stripCodeComments(readText('renderer/modules/lyrics.js'), '.js');
    const startIdx = lyricsJs.indexOf('function startLineFill');
    const endIdx = lyricsJs.indexOf('function ', startIdx + 20);
    const startLineFillBody = lyricsJs.slice(startIdx, endIdx > startIdx ? endIdx : startIdx + 1200);
    assert.doesNotMatch(
      startLineFillBody,
      /\.(?:offsetWidth|offsetHeight|getBoundingClientRect)\b/,
      'lyrics.js startLineFill must not force synchronous layout reflow'
    );

    // 2. notices.js: initNotices must not run minute timer unconditionally when popover is closed
    const noticesJs = stripCodeComments(readText('renderer/modules/notices.js'), '.js');
    const initNoticesBody = noticesJs.slice(noticesJs.indexOf('export function initNotices'));
    assert.doesNotMatch(
      initNoticesBody,
      /\bscheduleMinuteUpdate\s*\(\s*\)/,
      'notices.js initNotices() must not start 60s minute timer while popover is closed'
    );
    const closeListBody = noticesJs.slice(noticesJs.indexOf('function closeList'), noticesJs.indexOf('export function initNotices'));
    const clearsDirectly = /clearTimeout\(\s*minuteScheduleTimer\s*\)/.test(closeListBody);
    const clearsViaHelper = /stopMinuteUpdate\s*\(\s*\)/.test(closeListBody) &&
      /function\s+stopMinuteUpdate[\s\S]*?clearTimeout\(\s*minuteScheduleTimer\s*\)/.test(noticesJs);
    assert.ok(clearsDirectly || clearsViaHelper, 'notices.js closeList() must clear minuteScheduleTimer');

    // 3. music.js: batch getComputedStyle banner font reads before DOM writes & throttle SVG wave updates
    const musicJs = stripCodeComments(readText('renderer/modules/music.js'), '.js');
    assert.match(musicJs, /function\s+readBannerFonts/, 'music.js must batch getComputedStyle reads in readBannerFonts()');
    const renderMediaIdx = musicJs.indexOf('export function renderMedia');
    const renderMediaHead = musicJs.slice(renderMediaIdx, renderMediaIdx + 900);
    assert.match(renderMediaHead, /readBannerFonts\s*\(/, 'music.js renderMedia must read banner fonts before DOM writes');
    assert.match(musicJs, /lastWaveFrameAt/, 'music.js must throttle SVG wave frame updates');
    assert.match(musicJs, /lastRenderedWavePath/, 'music.js must deduplicate SVG wave path writes');

    // 4. ai-quick.js: batch offsetHeight reads before --ai-quick-h write & cache scrollHeight reads
    const aiQuickJs = stripCodeComments(readText('renderer/modules/ai-quick.js'), '.js');
    const applyHeightIdx = aiQuickJs.indexOf('function applyAskContainerHeight');
    const applyHeightEnd = aiQuickJs.indexOf('function syncAskContainerHeight', applyHeightIdx);
    const applyHeightBody = aiQuickJs.slice(applyHeightIdx, applyHeightEnd);
    const lastOffsetRead = applyHeightBody.lastIndexOf('offsetHeight');
    const firstQuickWrite = applyHeightBody.indexOf("setProperty('--ai-quick-h'");
    assert.ok(lastOffsetRead > 0 && firstQuickWrite > lastOffsetRead, 'ai-quick.js applyAskContainerHeight must batch offsetHeight reads before writing --ai-quick-h');
    assert.match(aiQuickJs, /lastQuickInputVal/, 'ai-quick.js must cache input value before reading scrollHeight');

    // 5. main/config.js & main.js: FSWatcher cleanup wired to shutdown
    const configJs = readText('main/config.js');
    const watchSection = configJs.slice(configJs.indexOf('stopConfigWatcher') >= 0 ? configJs.indexOf('stopConfigWatcher') : configJs.indexOf('function watchConfigFolder'), configJs.indexOf('module.exports'));
    assert.match(watchSection, /\.close\s*\(/, 'main/config.js must close its fs.watch FSWatcher');
    assert.match(configJs, /stopConfigWatcher/, 'main/config.js must expose stopConfigWatcher');
    const mainJs = readText('main.js');
    assert.match(mainJs, /stopDevMetricsLogger/, 'main.js must clean up stopDevMetricsLogger on shutdown/quit');
    assert.match(mainJs, /watchConfigFolder/, 'main.js must invoke watchConfigFolder');
    assert.match(mainJs, /(?:stopConfigWatcher|stopConfigWatch|closeConfigWatch|watcher\?\.close)/, 'main.js must close config watcher on quit/shutdown');

    // 6. main/window.js: exports stopDevMetricsLogger
    const windowJs = readText('main/window.js');
    assert.match(windowJs, /stopDevMetricsLogger/, 'main/window.js must export stopDevMetricsLogger');

    // 7. preload.js: 30s Blink guard must be idle-gated (beyond just document.hidden)
    const preloadJs = stripCodeComments(readText('preload.js'), '.js');
    const memIdx = preloadJs.indexOf('stopMemoryGuard') >= 0 ? preloadJs.indexOf('stopMemoryGuard') : preloadJs.indexOf('BLINK_LIMIT_KB');
    const memSection = preloadJs.slice(Math.max(0, memIdx));
    assert.match(
      memSection,
      /visibilitychange[\s\S]*(?:clearInterval|paused|idle|suspended|startMemoryGuard|stopMemoryGuard)/,
      'preload.js 30s Blink memory guard must pause/gate when hidden/idle/suspended'
    );

    // 8. voice.js: bars animate GPU scaleY transform, never height
    const voiceJs = stripCodeComments(readText('renderer/modules/voice.js'), '.js');
    assert.match(voiceJs, /scaleY\(/, 'voice.js bars must animate GPU scaleY()');
    assert.match(voiceJs, /bar\.style\.transform\s*=/, 'voice.js bars must update GPU bar.style.transform');
    assert.doesNotMatch(voiceJs, /bar\.style\.height\s*=/, 'voice.js bars must not animate layout height');
  });

  it('T2-09: @media (prefers-reduced-motion: reduce) coverage across Island & Casa CSS and --motion-press scale(0.96)', () => {
    const islandReducedMotion = ISLAND_CASCADE.rules.some(
      (r) =>
        (r.file === 'renderer/motion.css' || r.file === 'renderer/motion-tokens.css')
        && r.atRules.some((a) => /prefers-reduced-motion\s*:\s*reduce/i.test(a))
    );
    assert.ok(islandReducedMotion, 'Island motion.css/motion-tokens.css must define @media (prefers-reduced-motion: reduce)');

    const casaReducedMotion = CASA_CASCADE.rules.some(
      (r) => r.atRules.some((a) => /prefers-reduced-motion\s*:\s*reduce/i.test(a))
    );
    assert.ok(casaReducedMotion, 'casa-clawd.css must define @media (prefers-reduced-motion: reduce)');

    // --motion-press paired with scale(0.96) / .96 press micro-interaction
    const hasPressScale096 = ISLAND_CASCADE.rules.some(
      (r) =>
        !r.isKeyframes
        && r.selector.includes(':active')
        && r.declarations.some((d) => d.prop === 'scale' && /^(?:0?\.96|scale\(0?\.96\))$/i.test(d.value))
        && r.declarations.some((d) => /--motion-press/.test(d.value))
    );
    assert.ok(hasPressScale096, 'Island CSS must apply --motion-press with scale: 0.96 on :active controls');
  });
});

// =============================================================================
// TIER 3: CROSS-FEATURE & CASCADE INTEGRITY (R3, R4, R5)
// =============================================================================

describe('Tier 3: Cross-Feature & Cascade Integrity', () => {
  it('T3-01: motion-tokens.css defines authoritative Apple/Cou Cou springs and 0%-overshoot close curve', () => {
    const tokensCss = readText('renderer/motion-tokens.css');
    const tokenRules = parseCssRules(tokensCss, 'renderer/motion-tokens.css', 0);
    const rootTokens = extractCssTokens(tokenRules, (sel) => sel === ':root');

    for (const name of ['--spring-island-open', '--ease-island-close', '--spring-view', '--spring-snappy', '--motion-press', '--motion-exit']) {
      assert.ok(rootTokens.has(name), `motion-tokens.css missing required token ${name}`);
    }

    assert.match(rootTokens.get('--spring-island-open'), /^linear\(/, '--spring-island-open must use spring linear()');
    assert.match(rootTokens.get('--spring-view'), /^linear\(/, '--spring-view must use spring linear()');
    assert.match(rootTokens.get('--spring-snappy'), /^linear\(/, '--spring-snappy must use spring linear()');
    assert.match(rootTokens.get('--motion-press'), /\b80ms\b/, '--motion-press must be 80ms');
    assert.match(rootTokens.get('--motion-exit'), /\b140ms\b/, '--motion-exit must be 140ms');

    // --ease-island-close must have 0% overshoot (cubic-bezier Y control points strictly within [0, 1])
    const closeCurve = rootTokens.get('--ease-island-close');
    const cbMatch = /cubic-bezier\(\s*([^,]+)\s*,\s*([^,]+)\s*,\s*([^,]+)\s*,\s*([^)]+)\s*\)/i.exec(closeCurve);
    assert.ok(cbMatch, `--ease-island-close must be a cubic-bezier(...) curve, got ${closeCurve}`);
    const [, x1, y1, x2, y2] = cbMatch.map(Number);
    assert.ok(x1 >= 0 && x1 <= 1 && x2 >= 0 && x2 <= 1, 'cubic-bezier X points must be in [0, 1]');
    assert.ok(y1 >= 0 && y1 <= 1 && y2 >= 0 && y2 <= 1, `--ease-island-close must have 0% overshoot (y1=${y1}, y2=${y2} in [0,1])`);

    // 340ms close duration present
    assert.match(tokensCss, /\b340ms\b/, 'motion-tokens.css must define 340ms close timing');
  });

  it('T3-02: Zero conflicting --spring-* or --ease-* overrides in studio.css, liquid-glass.css, companion.css, gaming.css', () => {
    const guardedSheets = new Set([
      'renderer/studio.css',
      'renderer/liquid-glass.css',
      'renderer/companion.css',
      'renderer/gaming.css',
    ]);
    const protectedMotionVars = new Set([
      '--spring-island-open',
      '--ease-island-close',
      '--spring-view',
      '--spring-snappy',
      '--spring-smooth',
      '--ease-spring',
      '--spring-bouncy',
    ]);

    const conflicts = [];
    for (const rule of ISLAND_CASCADE.rules) {
      if (!guardedSheets.has(rule.file)) continue;
      for (const decl of rule.declarations) {
        if (protectedMotionVars.has(decl.prop)) {
          conflicts.push(`${rule.file}:${decl.line} ${rule.selector} overrides ${decl.prop}: ${decl.value}`);
        }
      }
    }
    assert.deepEqual(conflicts, [], `Conflicting motion token overrides found:\n${conflicts.join('\n')}`);
  });

  it('T3-03: Concentric corner radius alignment across panel, cards, nested controls, drop-overlay, focus & game-prompt', () => {
    const tokens = extractCssTokens(ISLAND_CASCADE.rules, (sel) => sel === ':root' || sel === 'html');
    const px = (name) => extractMaxPx(tokens.get(name), tokens);
    const lastDecl = (rule, prop) => {
      const list = rule.declarations.filter((x) => x.prop === prop);
      const imp = list.filter((x) => x.important);
      return imp.length > 0 ? imp.at(-1) : list.at(-1);
    };

    const panelR = px('--panel-radius');
    const cardR = px('--r-card');
    const nestedR = px('--r-nested');
    const ctrlR = px('--r-control');
    assert.ok(panelR >= cardR && cardR >= nestedR && nestedR >= ctrlR,
      `Radius hierarchy broken: panel(${panelR}) >= card(${cardR}) >= nested(${nestedR}) >= control(${ctrlR})`);

    // Final cascade radius for .panel .drop-overlay <= --panel-radius (and <= 16px)
    let dropRadius = null;
    for (const rule of ISLAND_CASCADE.rules) {
      if (rule.isKeyframes) continue;
      if (rule.selectors.some((s) => /(?:^|[\s>])\.drop-overlay(?=$|[:.\s\[])/.test(s.replace(/\s*>\s*/g, ' > ')))) {
        const d = lastDecl(rule, 'border-radius');
        if (d) {
          const v = extractMaxPx(d.value, tokens);
          if (v !== null) dropRadius = v;
        }
      }
    }
    assert.ok(dropRadius !== null && dropRadius <= panelR && dropRadius <= 16,
      `.drop-overlay border-radius (${dropRadius}px) must be concentric <= ${Math.min(panelR, 16)}px`);

    // .focus .pomodoro and .focus .links must share consistent concentric card radius
    const getLastRadius = (needle) => {
      const normNeedle = needle.replace(/\s*>\s*/g, ' > ').replace(/\s+/g, ' ').trim();
      let val = null;
      for (const rule of ISLAND_CASCADE.rules) {
        if (rule.isKeyframes) continue;
        if (rule.selectors.some((s) => {
          const ns = s.replace(/\s*>\s*/g, ' > ').replace(/\s+/g, ' ').trim();
          return ns === normNeedle || ns.endsWith(` ${normNeedle}`);
        })) {
          const d = lastDecl(rule, 'border-radius');
          if (d) {
            const v = extractMaxPx(d.value, tokens);
            if (v !== null) val = v;
          }
        }
      }
      return val;
    };
    const pomoR = getLastRadius('.panel .focus .pomodoro') ?? getLastRadius('.focus .pomodoro');
    const linksR = getLastRadius('.panel .focus .links') ?? getLastRadius('.focus .links');
    assert.equal(pomoR, linksR, `.focus .pomodoro (${pomoR}px) and .focus .links (${linksR}px) must match concentric card radius`);

    // #island[data-shape="game-prompt"] icon radius <= outerRadius - padding
    let outerR = 27;
    let outerPad = 17;
    let iconR = null;
    for (const rule of ISLAND_CASCADE.rules) {
      if (rule.isKeyframes) continue;
      if (rule.selectors.some((s) => s.replace(/\s+/g, ' ').trim() === '#island[data-shape="game-prompt"]')) {
        const d = lastDecl(rule, '--island-radius') ?? lastDecl(rule, 'border-radius');
        if (d) {
          const v = extractMaxPx(d.value, tokens);
          if (v !== null && Number.isFinite(v)) outerR = v;
        }
      }
      if (rule.selectors.some((s) => /(?:^|[\s>])\.gaming-invitation(?=$|[:.\s\[])/.test(s.replace(/\s*>\s*/g, ' > ')))) {
        const d = lastDecl(rule, 'padding');
        if (d) {
          const v = extractMaxPx(d.value, tokens);
          if (v !== null && Number.isFinite(v)) outerPad = v;
        }
      }
      if (rule.selectors.some((s) => /(?:^|[\s>])\.gaming-invitation-icon(?=$|[:.\s\[])/.test(s.replace(/\s*>\s*/g, ' > ')))) {
        const d = lastDecl(rule, 'border-radius');
        if (d) {
          const v = extractMaxPx(d.value, tokens);
          if (v !== null && Number.isFinite(v)) iconR = v;
        }
      }
    }
    assert.ok(iconR !== null && iconR <= Math.max(8, outerR - outerPad),
      `game-prompt .gaming-invitation-icon radius (${iconR}px) must be <= outer(${outerR}) - padding(${outerPad})`);
  });

  it('T3-04: SF Symbols CSS hierarchy/optical stroke tiers, #sprite cross-refs & unified media transport', () => {
    const sprite = extractSpriteBlock(INDEX_HTML);
    const symbolIds = new Set(parseSpriteSymbols(sprite).map((s) => s.id));

    const referenced = new Set();
    for (const html of [INDEX_HTML, CASA_HTML]) {
      for (const m of html.matchAll(/<use\b[^>]*href=["']#(i-[a-z0-9-]+)["']/gi)) {
        referenced.add(m[1]);
      }
    }
    const jsDirs = ['renderer/modules', 'renderer/widgets'];
    const jsFiles = ['renderer/casa-clawd.js'];
    for (const dir of jsDirs) {
      for (const f of fs.readdirSync(path.join(ROOT, dir)).filter((x) => x.endsWith('.js'))) {
        jsFiles.push(`${dir}/${f}`);
      }
    }
    for (const rel of jsFiles) {
      const code = stripCodeComments(readText(rel), '.js');
      for (const m of code.matchAll(/['"`]#?(i-[a-z0-9-]+)['"`]/g)) {
        referenced.add(m[1]);
      }
    }

    const missing = [...referenced].filter((id) => !symbolIds.has(id));
    assert.deepEqual(missing, [], `Missing #sprite <symbol> definitions: ${missing.join(', ')}`);

    // SF Symbols CSS hierarchy classes & optical stroke-width tiers (Contract #2 / TEST_INFRA #4 Tier 3)
    const hasIconClass = (cls) =>
      ISLAND_CASCADE.rules.some((r) => !r.isKeyframes && r.selectors.some((s) => new RegExp(`\\.${cls}(?=$|[:.\\s\\[])`).test(s)));
    for (const cls of ['icon-primary', 'icon-secondary', 'icon-accent', 'icon-solid']) {
      assert.ok(hasIconClass(cls), `Island CSS cascade must define .${cls} SF Symbol hierarchy class`);
    }
    const islandTokens = extractCssTokens(ISLAND_CASCADE.rules, (sel) => sel === ':root' || sel === 'html');
    const iconStrokeValues = new Set();
    for (const rule of ISLAND_CASCADE.rules) {
      if (rule.isKeyframes) continue;
      if (!rule.selectors.some((s) => /\.(?:icon-|tab\b|ctrl\b|bell\b|topbar|widget-icon|live-activity)/.test(s) || /\bsvg\b/.test(s))) continue;
      for (const decl of rule.declarations) {
        if (decl.prop === 'stroke-width') {
          const resolvedStroke = resolveCalcInValue(resolveCssVar(decl.value, islandTokens).trim());
          const v = Number.parseFloat(resolvedStroke);
          if (Number.isFinite(v)) {
            if (rule.selectors.some((s) => /\.icon-(?:primary|secondary|accent|micro|standard|feature|ui|sm|md|lg)\b/.test(s))) {
              assert.ok(v <= 2.2, `${rule.file}:${decl.line} ${rule.selector} optical stroke-width ${v} exceeds 2.2`);
            }
            iconStrokeValues.add(v);
          }
        }
      }
    }
    for (const tier of [1.9, 1.75, 1.6]) {
      assert.ok(iconStrokeValues.has(tier), `Island CSS cascade must define optical icon stroke-width tier ${tier}`);
    }

    // Unified media transport across Home Music (#home-music) and Music View (#player)
    for (const id of ['i-play', 'i-pause', 'i-prev', 'i-next']) {
      assert.ok(symbolIds.has(id), `Missing unified media transport symbol #${id}`);
    }
    const doc = createFakeDocumentFromHtml(INDEX_HTML);
    for (const btnId of ['media-prev', 'media-toggle', 'media-next', 'home-music-prev', 'home-music-play', 'home-music-next']) {
      const btn = doc.getElementById(btnId);
      assert.ok(btn, `Missing media transport button #${btnId}`);
      const uses = btn.querySelectorAll('use').map((u) => u.getAttribute('href'));
      assert.ok(uses.length > 0, `#${btnId} must use unified #sprite <use href="#i-..."> icons`);
    }
  });
});

// =============================================================================
// TIER 4: FULL RENDER/STATE SMOKE & ENVIRONMENT SCENARIOS (R1–R6)
// =============================================================================

describe('Tier 4: Headless VM Smoke & Environment Scenarios', () => {
  function runCjsInVm(relPath, mocks = {}, extraGlobals = {}) {
    const absPath = path.join(ROOT, relPath);
    const code = `(function(exports, require, module, __filename, __dirname) {\n${readText(relPath)}\n})`;
    const moduleObj = { exports: {} };
    const localRequire = (spec) => {
      if (Object.hasOwn(mocks, spec)) return mocks[spec];
      return require(spec);
    };
    const sandbox = {
      console,
      Buffer,
      process,
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
      Date,
      Math,
      Number,
      String,
      Boolean,
      Array,
      Object,
      Map,
      Set,
      Promise,
      Error,
      TypeError,
      RegExp,
      JSON,
      ...extraGlobals,
    };
    const fn = vm.runInNewContext(code, sandbox, { filename: relPath });
    fn(moduleObj.exports, localRequire, moduleObj, absPath, path.dirname(absPath));
    return moduleObj.exports;
  }

  function loadIslandStack() {
    const clock = createVirtualClock();
    const doc = createFakeDocumentFromHtml(INDEX_HTML);
    const ipc = {
      interactiveCalls: [],
      expandedCalls: [],
      tabCalls: [],
      contextMenuCalls: 0,
      savedHomeLayouts: [],
      onExpandedCb: null,
      onShowTabCb: null,
    };
    const windowObj = {
      _listeners: new Map(),
      addEventListener(type, fn) {
        if (!this._listeners.has(type)) this._listeners.set(type, []);
        this._listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const list = this._listeners.get(type);
        if (list) this._listeners.set(type, list.filter((f) => f !== fn));
      },
      getSelection: () => ({ toString: () => '' }),
      notch: {
        setMouseInteractive: (v) => ipc.interactiveCalls.push(v),
        expand: () => ipc.expandedCalls.push(true),
        collapse: () => ipc.expandedCalls.push(false),
        setCurrentTab: (t) => ipc.tabCalls.push(t),
        onShowTab: (cb) => { ipc.onShowTabCb = cb; },
        onExpandedChange: (cb) => { ipc.onExpandedCb = cb; },
        onFullscreenChange() {},
        onPausedChange() {},
        showContextMenu: () => { ipc.contextMenuCalls++; },
        notices: { clear() {}, onAdd() {}, onRemove() {} },
        home: {
          save: async (widgets) => {
            ipc.savedHomeLayouts.push(widgets);
            return { ok: true };
          },
        },
      },
    };
    const baseGlobals = {
      document: doc,
      window: windowObj,
      Element: FakeElement,
      HTMLElement: FakeElement,
      Date: clock.Date,
      performance: clock.performance,
      setTimeout: clock.setTimeout,
      clearTimeout: clock.clearTimeout,
      setInterval: clock.setInterval,
      clearInterval: clock.clearInterval,
      requestAnimationFrame: clock.requestAnimationFrame,
      cancelAnimationFrame: clock.cancelAnimationFrame,
      ResizeObserver: class { observe() {} disconnect() {} },
      MutationObserver: class { observe() {} disconnect() {} },
      CSS: { supports: () => false },
      getComputedStyle: (el) => ({
        opacity: '1',
        translate: '0 0',
        scale: '1',
        columnGap: '4px',
        rowGap: '4px',
        getPropertyValue: (n) => el?.style?.getPropertyValue?.(n) || (n === '--motion-scale' ? '1' : 'ease-out'),
      }),
    };

    const utilsCtx = runEsmInVm('renderer/modules/utils.js', baseGlobals);
    const stateCtx = runEsmInVm('renderer/modules/state.js', baseGlobals);
    const spring = runEsmInVm('renderer/modules/spring.js', baseGlobals);
    const islandMotion = runEsmInVm('renderer/modules/island-motion.js', { ...baseGlobals, settledSpring: spring.settledSpring });
    const panelMotion = runEsmInVm('renderer/modules/panel-motion.js', { ...baseGlobals, sampleSpring: spring.sampleSpring });
    const eyesMock = { wakeEyes() {}, lookAt() {}, resetLook() {}, updateMood() {}, popEyes() {} };

    const islandCtx = runEsmInVm('renderer/modules/island.js', {
      ...baseGlobals,
      $: utilsCtx.$,
      getMotionScale: utilsCtx.getMotionScale,
      isMotionReduced: utilsCtx.isMotionReduced,
      initIslandMorph: islandMotion.initIslandMorph,
      state: stateCtx.state,
      ...eyesMock,
    });

    const tabsCtx = runEsmInVm('renderer/modules/tabs.js', {
      ...baseGlobals,
      $: utilsCtx.$,
      animate: utilsCtx.animate,
      cssEasing: utilsCtx.cssEasing,
      prettyAccelerator: utilsCtx.prettyAccelerator,
      getMotionScale: utilsCtx.getMotionScale,
      isMotionReduced: utilsCtx.isMotionReduced,
      planPanelHandoff: panelMotion.planPanelHandoff,
      planTabMarker: panelMotion.planTabMarker,
      state: stateCtx.state,
    });

    const panelCtx = runEsmInVm('renderer/modules/panel.js', {
      ...baseGlobals,
      $: utilsCtx.$,
      state: stateCtx.state,
      getActivity: islandCtx.getActivity,
      handlePanelToggle: islandCtx.handlePanelToggle,
      updateShape: islandCtx.updateShape,
      showTab: tabsCtx.showTab,
      showTabByOffset: tabsCtx.showTabByOffset,
      paintTabIndicator: tabsCtx.paintTabIndicator,
      popEyes: eyesMock.popEyes,
    });

    const noticesCtx = runEsmInVm('renderer/modules/notices.js', {
      ...baseGlobals,
      $: utilsCtx.$,
      animate: utilsCtx.animate,
      cssEasing: utilsCtx.cssEasing,
      setText: utilsCtx.setText,
      getMotionScale: utilsCtx.getMotionScale,
      state: stateCtx.state,
      showAlert: islandCtx.showAlert,
      updateShape: islandCtx.updateShape,
      claimPanelPopover: panelCtx.claimPanelPopover,
      releasePanelPopover: panelCtx.releasePanelPopover,
      onPanelChange: panelCtx.onPanelChange,
      onTabChange: tabsCtx.onTabChange,
    });

    return {
      clock,
      doc,
      ipc,
      baseGlobals,
      utils: utilsCtx,
      state: stateCtx.state,
      island: islandCtx,
      tabs: tabsCtx,
      panel: panelCtx,
      notices: noticesCtx,
    };
  }

  it('T4-01: Headless VM smoke — island.js shape priority, showKeys/showBanner, #alert hover-freeze, transitionDirector & bubbles', () => {
    const env = loadIslandStack();
    const { clock, doc, state, island } = env;
    const islandEl = doc.getElementById('island');
    const stageEl = doc.getElementById('stage');
    const spillEl = doc.getElementById('island-bottom-spill');
    island.initIsland();

    // Default resting -> mini
    island.updateShape();
    assert.equal(islandEl.dataset.shape, 'mini');
    assert.equal(stageEl.dataset.shape, 'mini');

    // Multiple live activities -> primary in island ('activity'), secondary in #bubbles
    state.ai.sessions = [{ id: 's1', status: 'working' }];
    state.pomodoro.status = 'running';
    island.updateShape();
    assert.equal(islandEl.dataset.shape, 'activity');
    assert.equal(islandEl.dataset.motion, 'grow');
    assert.equal(doc.getElementById('bubble-pomodoro').classList.contains('is-visible'), true);

    // Transient priority: keys -> banner -> volume -> charging -> alert -> ai-input -> voice -> expanded
    assert.equal(island.showKeys(1000), true);
    assert.equal(islandEl.dataset.shape, 'keys');

    island.showBanner(1200);
    island.updateShape();
    assert.equal(islandEl.dataset.shape, 'banner');

    island.showVolume(1500);
    island.updateShape();
    assert.equal(islandEl.dataset.shape, 'volume');

    island.showCharging(2000);
    assert.equal(islandEl.dataset.shape, 'charging');

    clock.advance(2100);
    island.showAlert(1000);
    island.updateShape();
    assert.equal(islandEl.dataset.shape, 'alert');
    assert.equal(island.isAlertFrozen(), false);

    // #alert hover-freeze: mouseenter freezes alert past alertUntil; mouseleave resumes and dismisses
    islandEl._hovered = true;
    islandEl.dispatchEvent({ type: 'mouseenter', defaultPrevented: false, preventDefault() {}, stopPropagation() {} });
    assert.equal(island.isAlertFrozen(), true, '#alert must freeze when pointer hovers island');
    clock.advance(5000);
    island.updateShape();
    assert.equal(islandEl.dataset.shape, 'alert', 'Hovered #alert must remain active past original alertUntil');
    islandEl._hovered = false;
    islandEl.dispatchEvent({ type: 'mouseleave', defaultPrevented: false, preventDefault() {}, stopPropagation() {} });
    assert.equal(island.isAlertFrozen(), false, '#alert must unfreeze on mouseleave');
    clock.advance(1200);
    assert.notEqual(islandEl.dataset.shape, 'alert', '#alert must dismiss after mouseleave and remaining time expires');

    state.aiQuickOpen = true;
    island.updateShape();
    assert.equal(islandEl.dataset.shape, 'ai-input');
    assert.equal(spillEl.style.getPropertyValue('--spill-active'), '1');

    state.voice.status = 'recording';
    island.updateShape();
    assert.equal(islandEl.dataset.shape, 'voice');
    assert.equal(spillEl.style.getPropertyValue('--spill-active'), '1');

    state.isExpanded = true;
    island.updateShape();
    assert.equal(islandEl.dataset.shape, 'expanded');
    assert.equal(islandEl.dataset.panelTransition, 'opening');
    assert.equal(spillEl.style.getPropertyValue('--spill-active'), '0');
    assert.equal(doc.getElementById('bubble-pomodoro').classList.contains('is-visible'), false);

    // transitionDirector clears panelTransition after safety timeout
    clock.advance(800);
    assert.equal(islandEl.dataset.panelTransition, undefined);

    // Collapse back
    state.isExpanded = false;
    state.voice.status = 'idle';
    state.aiQuickOpen = false;
    island.updateShape();
    assert.equal(islandEl.dataset.motion, 'shrink');
  });

  it('T4-02: Headless VM smoke — tabs.js switches all 8 views, updates data-tall & inert, and respects reduced motion', async () => {
    const env = loadIslandStack();
    const { doc, state, tabs } = env;
    tabs.initTabs();

    // Assign distinct tab button geometry so measureTabPositions() & moveTabIndicator() exercise real WAAPI stretch
    let tabX = 0;
    for (const btn of doc.querySelectorAll('.tab')) {
      btn.offsetLeft = tabX;
      btn.offsetWidth = 52;
      tabX += 60;
    }
    tabs.applyTabConfig();
    await doc.fonts.ready;

    state.isExpanded = true;
    const islandEl = doc.getElementById('island');
    assert.equal(islandEl.dataset.tall, 'false');

    tabs.showTab('music');
    assert.equal(tabs.getCurrentTab(), 'music');
    assert.equal(islandEl.dataset.tall, 'false');
    assert.equal(islandEl.dataset.viewTab, 'music');
    assert.equal(doc.querySelector('.view[data-view="music"]').inert, false);
    assert.equal(doc.querySelector('.view[data-view="home"]').inert, true);

    // Check indicator animation actually ran and never animates layout width
    const indicatorAnims = doc._animations.filter((a) => a.element === doc.getElementById('tab-indicator'));
    assert.ok(indicatorAnims.length > 0, 'Expected tab-indicator WAAPI animation to run');
    for (const anim of indicatorAnims) {
      assert.ok(anim.keyframes.every((kf) => !Object.hasOwn(kf, 'width')), 'tab-indicator must never animate width');
    }

    tabs.showTab('gaming');
    assert.equal(tabs.getCurrentTab(), 'gaming');
    assert.equal(islandEl.dataset.tall, 'true');
    assert.equal(islandEl.dataset.viewTab, 'gaming');

    // Reduced motion disables replacement animations
    doc.documentElement.dataset.reduceMotion = 'true';
    const beforeCount = doc._animations.length;
    tabs.showTab('agenda');
    assert.equal(doc._animations.length, beforeCount, 'Reduced motion must not start new WAAPI animations');
    assert.equal(tabs.getCurrentTab(), 'agenda');
  });

  it('T4-03: Headless VM smoke — panel.js popover mutual exclusion & notices.js idle-gated minute timer', () => {
    const env = loadIslandStack();
    const { clock, doc, panel, notices } = env;

    // 1. Popover mutual exclusion
    let closedA = 0;
    let closedB = 0;
    let closedC = 0;
    const closeA = () => { closedA++; };
    const closeB = () => { closedB++; };
    const closeC = () => { closedC++; };

    panel.claimPanelPopover(closeA);
    panel.claimPanelPopover(closeB);
    assert.equal(closedA, 1, 'Claiming AirPods/popover B must close Notices/popover A');
    panel.claimPanelPopover(closeC);
    assert.equal(closedB, 1, 'Claiming Outputs/popover C must close popover B');
    panel.releasePanelPopover(closeC);
    assert.equal(closedC, 0);

    // 2. Notices minute timer must NOT run while #notices is closed
    const beforeTimers = clock.activeTimerCount;
    notices.initNotices();
    assert.equal(
      clock.activeTimerCount,
      beforeTimers,
      'notices.initNotices() must not leave an active 60s minute timer when #notices is closed'
    );

    // Open #notices via bell button click -> starts minute timer; close -> clears it
    const bell = doc.getElementById('notices-button');
    bell.click();
    assert.equal(doc.getElementById('notices').classList.contains('is-open'), true);
    bell.click();
    assert.equal(doc.getElementById('notices').classList.contains('is-open'), false);
    assert.equal(
      clock.activeTimerCount,
      beforeTimers,
      'Closing #notices must clear minuteScheduleTimer (zero idle timers)'
    );
  });

  it('T4-04: Headless VM smoke — Casa navigation, settings search and page shortcuts', async () => {
    const clock = createVirtualClock();
    const { applyIslandPlacement, createClosedDateFormatter } = require('../../renderer/modules/island-appearance.js');
    const doc = createFakeDocumentFromHtml(CASA_HTML);
    const savedCalls = [];
    const windowObj = {
      matchMedia: (q) => ({ matches: false, media: q, addEventListener() {} }),
      notch: {
        getVersion: async () => '0.18.0',
        getSettings: async () => ({
          theme: 'dark',
          animations: 'always',
          pageOrder: ['home', 'music', 'ai', 'focus', 'agenda', 'clipboard', 'note', 'gaming'],
          hiddenPages: [],
        }),
        saveSetting: async (key, value) => {
          savedCalls.push({ key, value });
          return { ok: true };
        },
        ai: { getState: async () => ({ server: { listening: true, port: 47823 } }), copySetup: async () => {} },
        voice: { getStatus: async () => ({ modelAvailable: true, micAllowed: true, helperReady: true }) },
        lyrics: { clearCache: async () => {} },
        openDataFolder() {},
        openFileTray() {},
        onSettingsChange() {},
      },
    };

    const utilsCtx = runEsmInVm('renderer/modules/utils.js', {
      document: doc,
      window: windowObj,
      getComputedStyle: () => ({ getPropertyValue: () => '1' }),
    });

    runEsmInVm('renderer/casa-clawd.js', {
      document: doc,
      window: windowObj,
      applyIslandPlacement,
      createClosedDateFormatter,
      navigator: { clipboard: { writeText: async () => {} } },
      Event: class { constructor(type) { this.type = type; } },
      Date: clock.Date,
      performance: clock.performance,
      setTimeout: clock.setTimeout,
      clearTimeout: clock.clearTimeout,
      setInterval: clock.setInterval,
      clearInterval: clock.clearInterval,
      requestAnimationFrame: clock.requestAnimationFrame,
      cancelAnimationFrame: clock.cancelAnimationFrame,
      ResizeObserver: class { observe() {} disconnect() {} },
      __dynamicImport: async () => ({
        createKittenPreview: (d) => d.createElementNS('http://www.w3.org/2000/svg', 'svg'),
      }),
      createMotionGroup: utilsCtx.createMotionGroup,
      cssEasing: utilsCtx.cssEasing,
      getMotionScale: utilsCtx.getMotionScale,
    });

    doc.dispatchEvent({ type: 'DOMContentLoaded', defaultPrevented: false, preventDefault() {} });
    // Flush async initialValues & dynamic import microtasks
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));

    // Verify the nav items initialize and section switching works.
    const focusNav = doc.querySelector('.nav-item[data-section="sec-focus"]');
    assert.ok(focusNav, 'Missing nav item for sec-focus');
    focusNav.click();
    assert.equal(doc.getElementById('sec-focus').classList.contains('is-active'), true);
    assert.equal(doc.getElementById('sec-general').classList.contains('is-active'), false);

    // Ctrl+K focuses search & filtering populates #settings-results
    const searchEl = doc.getElementById('settings-search');
    doc.dispatchEvent({
      type: 'keydown',
      ctrlKey: true,
      metaKey: false,
      key: 'k',
      defaultPrevented: false,
      preventDefault() { this.defaultPrevented = true; },
    });
    assert.equal(doc.activeElement, searchEl, 'Ctrl+K must focus #settings-search');

    searchEl.value = 'Pomodoro';
    searchEl.dispatchEvent({ type: 'input' });
    assert.equal(doc.getElementById('settings-results').hidden, false);
    assert.ok(doc.getElementById('settings-results-list').children.length >= 1, 'Search for "Pomodoro" must yield results');

    // Page reorderer renders all 8 page cards
    const pageCards = doc.getElementById('casa-pages-list').querySelectorAll('.casa-page-card');
    assert.equal(pageCards.length, 8, 'Page reorderer must render 8 .casa-page-card items');

    searchEl.value = 'Atajo de Focus';
    searchEl.dispatchEvent({ type: 'input' });
    const result = doc.getElementById('settings-results-list').querySelector('.setting-result');
    assert.equal(result.querySelector('strong').textContent, 'Atajo de Focus');
    result.click();
    assert.equal(doc.getElementById('sec-atajos').classList.contains('is-active'), true);
    const focusShortcut = doc.querySelector('#page-shortcut-focus');
    assert.equal(focusShortcut.value, 'Ctrl+Alt+4');
    focusShortcut.value = '';
    focusShortcut.dispatchEvent({ type: 'change' });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(savedCalls.at(-1)?.key, 'pageShortcuts');
    assert.deepEqual({ ...savedCalls.at(-1)?.value }, { focus: '' });
    const focusPageCard = pageCards.find(card => card.dataset.pageId === 'focus');
    assert.equal(focusPageCard.querySelector('.casa-page-shortcut').hidden, true);

    doc.querySelector('.nav-item[data-section="sec-apariencia"]').click();
    const floating = doc.querySelector('[data-island-choice="floating"]');
    floating.click();
    assert.equal(floating.getAttribute('aria-pressed'), 'true');
    assert.equal(doc.documentElement.dataset.islandStyle, 'floating');
    assert.equal(doc.querySelector('.preview-mini').dataset.shape, 'mini');
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(savedCalls.at(-1), { key: 'islandStyle', value: 'floating' });
  });

  it('T4-05: node --check syntax validation across all main, preload, renderer module & widget JS files', () => {
    const cjsTargets = ['main.js', 'preload.js'];
    for (const f of fs.readdirSync(path.join(ROOT, 'main')).filter((x) => x.endsWith('.js'))) {
      cjsTargets.push(`main/${f}`);
    }
    for (const rel of cjsTargets) {
      const res = spawnSync(process.execPath, ['--check', path.join(ROOT, rel)], { encoding: 'utf8' });
      assert.equal(res.status, 0, `CJS syntax check failed for ${rel}:\n${res.stderr}`);
    }

    const esmTargets = ['renderer/casa-clawd.js'];
    for (const dir of ['renderer/modules', 'renderer/widgets']) {
      for (const f of fs.readdirSync(path.join(ROOT, dir)).filter((x) => x.endsWith('.js'))) {
        esmTargets.push(`${dir}/${f}`);
      }
    }
    for (const rel of esmTargets) {
      const absPath = path.join(ROOT, rel);
      const res = spawnSync(
        process.execPath,
        ['--input-type=module', '--check'],
        { input: fs.readFileSync(absPath, 'utf8'), encoding: 'utf8' }
      );
      assert.equal(res.status, 0, `ESM syntax check failed for ${rel}:\n${res.stderr}`);
    }
  });

  it('T4-06: R6 Git, dependency & user-environment safety invariants (read-only)', () => {
    // 1. package.json stays clean (no test/DOM dependencies added)
    const pkg = JSON.parse(readText('package.json'));
    const depNames = Object.keys(pkg.dependencies || {});
    assert.deepEqual(depNames.sort(), ['qrcode-generator', 'simple-icons']);
    for (const forbidden of ['jsdom', 'playwright', 'puppeteer', 'jest', 'mocha', 'postcss']) {
      assert.equal(forbidden in (pkg.dependencies || {}), false, `Forbidden dependency ${forbidden}`);
      assert.equal(forbidden in (pkg.devDependencies || {}), false, `Forbidden devDependency ${forbidden}`);
    }

    // 2. .gitignore ignores out/
    const gitignore = readText('.gitignore');
    assert.match(gitignore, /^out\/?$/m, '.gitignore must ignore out/');

    // 3. Git repository checks (skip gracefully if .git directory is absent)
    if (fs.existsSync(path.join(ROOT, '.git'))) {
      const branch = spawnSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: ROOT, encoding: 'utf8' });
      assert.equal(branch.status, 0);
      // La rama de trabajo se renombró de feat/coucou-notch a michi-notch.
      assert.ok(
        ['michi-notch', 'feat/coucou-notch'].includes(branch.stdout.trim()),
        'Must remain on the michi-notch working branch'
      );

      const tracked = spawnSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).stdout.split(/\r?\n/);
      const staged = spawnSync('git', ['diff', '--cached', '--name-only'], { cwd: ROOT, encoding: 'utf8' }).stdout.split(/\r?\n/);
      for (const fileList of [tracked, staged]) {
        assert.equal(
          fileList.some((f) => /^codex-session-.*\.md$/i.test(f) || /^out\//i.test(f)),
          false,
          'codex-session-*.md and out/ must never be tracked or staged'
        );
      }
    }

    // 4. Read-only check of ~/.claude/settings.json and ~/.gemini/config/hooks.json (skip gracefully if missing)
    for (const cfgPath of [
      path.join(os.homedir(), '.claude', 'settings.json'),
      path.join(os.homedir(), '.gemini', 'config', 'hooks.json'),
    ]) {
      if (fs.existsSync(cfgPath)) {
        assert.doesNotThrow(() => JSON.parse(fs.readFileSync(cfgPath, 'utf8')), `${cfgPath} must remain valid JSON`);
      }
    }
  });

  it('T4-07: Headless CJS VM lifecycle smoke — config watcher, dev metrics logger & idle-gated preload Blink guard', () => {
    const clock = createVirtualClock();

    // 1. main/config.js: watchConfigFolder / stopConfigWatcher
    let watchCb = null;
    let watcherClosed = false;
    let watchCount = 0;
    const fakeWatcher = Object.assign(new EventEmitter(), {
      close() { watcherClosed = true; },
    });
    const fakeFs = {
      ...fs,
      mkdirSync() {},
      watch(_dir, cb) {
        watchCount++;
        watcherClosed = false;
        watchCb = cb;
        return fakeWatcher;
      },
    };
    const configMod = runCjsInVm(
      'main/config.js',
      {
        electron: { app: { isPackaged: false, commandLine: { hasSwitch: () => false }, getPath: () => os.tmpdir() } },
        'node:fs': fakeFs,
        'node:path': path,
        './state': { ROOT_DIR: ROOT, PAGES: ['home', 'music', 'ai', 'focus', 'agenda', 'clipboard', 'note', 'gaming'] },
        './notices': { addNotice() {}, clearNotice() {} },
      },
      {
        Date: clock.Date,
        setTimeout: clock.setTimeout,
        clearTimeout: clock.clearTimeout,
        setInterval: clock.setInterval,
        clearInterval: clock.clearInterval,
      }
    );

    const changedSets = [];
    configMod.watchConfigFolder((files) => changedSets.push([...files]));
    assert.equal(watchCount, 1, 'watchConfigFolder must open one fs.watch handle');
    assert.equal(watcherClosed, false);
    watchCb('change', 'settings.json');
    assert.equal(clock.activeTimerCount, 1, 'watchConfigFolder must schedule debounce timer');
    clock.advance(500);
    assert.deepEqual(changedSets, [['settings.json']]);
    assert.equal(clock.activeTimerCount, 0);

    watchCb('change', 'links.json');
    assert.equal(clock.activeTimerCount, 1);
    configMod.stopConfigWatcher();
    assert.equal(watcherClosed, true, 'stopConfigWatcher must close fs.watch FSWatcher');
    assert.equal(clock.activeTimerCount, 0, 'stopConfigWatcher must clear pending debounce timer');
    clock.advance(600);
    assert.equal(changedSets.length, 1, 'No config change callbacks may fire after stopConfigWatcher()');

    // 2. main/window.js: startDevMetricsLogger / stopDevMetricsLogger
    const logged = [];
    const windowMod = runCjsInVm(
      'main/window.js',
      {
        electron: {
          app: {
            isPackaged: false,
            commandLine: { hasSwitch: () => false },
            getAppMetrics: () => [{ cpu: { percentCPUUsage: 1.2 } }],
          },
          BrowserWindow: class {},
          Menu: {},
          screen: {},
        },
        'node:path': path,
        './state': { IS_DEV: true, ROOT_DIR: ROOT, state: {} },
        './bridge': { sendToRenderer() {} },
        './window-security': { islandPage: () => 'renderer/index.html', protectNavigation() {} },
        './pomodoro': {},
        './music': {},
      },
      {
        console: { ...console, log: (...args) => logged.push(args.join(' ')) },
        Date: clock.Date,
        setTimeout: clock.setTimeout,
        clearTimeout: clock.clearTimeout,
        setInterval: clock.setInterval,
        clearInterval: clock.clearInterval,
      }
    );
    windowMod.startDevMetricsLogger();
    assert.equal(clock.activeTimerCount, 1, 'startDevMetricsLogger must start interval in dev mode');
    clock.advance(5000);
    assert.equal(logged.length, 1);
    windowMod.stopDevMetricsLogger();
    assert.equal(clock.activeTimerCount, 0, 'stopDevMetricsLogger must clear metrics interval');

    // 3. preload.js: idle-gated 30s Blink memory guard
    let exposedApi = null;
    let cacheCleared = 0;
    const ipcBus = new EventEmitter();
    const docListeners = new Map();
    const winListeners = new Map();
    const fakeDoc = {
      hidden: false,
      addEventListener(type, fn) {
        if (!docListeners.has(type)) docListeners.set(type, []);
        docListeners.get(type).push(fn);
      },
    };
    const fakeWin = {
      addEventListener(type, fn) {
        if (!winListeners.has(type)) winListeners.set(type, []);
        winListeners.get(type).push(fn);
      },
    };
    runCjsInVm(
      'preload.js',
      {
        electron: {
          contextBridge: { exposeInMainWorld: (_name, api) => { exposedApi = api; } },
          ipcRenderer: {
            on: (ch, fn) => ipcBus.on(ch, fn),
            removeListener: (ch, fn) => ipcBus.removeListener(ch, fn),
            send() {},
            invoke: async () => ({}),
          },
          webUtils: { getPathForFile: () => '' },
          webFrame: { clearCache: () => { cacheCleared++; } },
        },
      },
      {
        document: fakeDoc,
        window: fakeWin,
        // preload.js solo expone window.notch en el marco principal (no en iframes).
        process: { ...process, isMainFrame: true, getBlinkMemoryInfo: () => ({ allocated: 80 * 1024 }) },
        Date: clock.Date,
        setTimeout: clock.setTimeout,
        clearTimeout: clock.clearTimeout,
        setInterval: clock.setInterval,
        clearInterval: clock.clearInterval,
      }
    );

    assert.ok(exposedApi, 'preload.js must expose window.notch');
    assert.equal(clock.activeTimerCount, 1, 'Blink memory guard starts when active & visible');
    clock.advance(30000);
    assert.equal(cacheCleared, 1, 'Blink memory guard clears cache when allocated > 64 MB');

    const offExp = exposedApi.onExpandedChange(() => {});
    const offSleep = exposedApi.clawd.onSleepChange(() => {});
    ipcBus.emit('notch:expanded', {}, false);
    ipcBus.emit('clawd:sleep', {}, true);
    assert.equal(clock.activeTimerCount, 0, 'Blink memory guard must pause when collapsed and idle/sleeping');

    ipcBus.emit('notch:expanded', {}, true);
    assert.equal(clock.activeTimerCount, 1, 'Blink memory guard resumes on panel expansion');

    fakeDoc.hidden = true;
    for (const fn of docListeners.get('visibilitychange') || []) fn();
    assert.equal(clock.activeTimerCount, 0, 'Blink memory guard pauses on document.hidden');

    for (const fn of winListeners.get('beforeunload') || []) fn();
    offExp();
    offSleep();
    assert.equal(clock.activeTimerCount, 0, 'All virtual timers cleaned up');
  });

  it('T4-08: Headless VM smoke — home.js edit mode (#home[data-editing], #editbar), widget state, resize, remove, undo & save', async () => {
    const env = loadIslandStack();
    const { clock, doc, ipc, baseGlobals, utils, state, island, tabs, panel } = env;
    tabs.initTabs();
    state.isExpanded = true;

    const homeGridCtx = runEsmInVm('renderer/modules/home-grid.js', baseGlobals);

    const widgetSpecs = [
      { type: 'clock', name: 'Reloj', description: 'Hora', icon: 'i-w-clock', accent: '#60a5fa', sizes: ['1x1', '2x1'], goto: null },
      { type: 'music', name: 'Música', description: 'Reproductor', icon: 'i-w-music', accent: '#fb7185', sizes: ['1x1', '2x1'], goto: 'music' },
      { type: 'focus', name: 'Focus', description: 'Pomodoro', icon: 'i-w-focus', accent: '#34d399', sizes: ['1x1', '2x1'], goto: 'focus' },
      { type: 'ai', name: 'IA', description: 'Sesiones', icon: 'i-w-ai', accent: '#a78bfa', sizes: ['1x1', '2x1'], goto: 'ai' },
      { type: 'links', name: 'Enlaces', description: 'Accesos', icon: 'i-w-links', accent: '#38bdf8', sizes: ['1x1', '2x1'], goto: 'focus' },
      { type: 'battery', name: 'Batería', description: 'Nivel', icon: 'i-w-battery', accent: '#4ade80', sizes: ['1x1'], goto: null },
      { type: 'note', name: 'Nota', description: 'Apuntes', icon: 'i-w-note', accent: '#fbbf24', sizes: ['1x1', '2x1'], goto: 'note' },
      { type: 'clipboard', name: 'Portapapeles', description: 'Historial', icon: 'i-w-clipboard', accent: '#22d3ee', sizes: ['1x1', '2x1'], goto: 'clipboard' },
      { type: 'week', name: 'Semana', description: 'Agenda', icon: 'i-w-week', accent: '#818cf8', sizes: ['1x1', '2x1'], goto: 'agenda' },
      { type: 'next-event', name: 'Próximo evento', description: 'Calendario', icon: 'i-w-next-event', accent: '#60a5fa', sizes: ['2x1'], goto: 'agenda' },
      { type: 'focus-today', name: 'Focus hoy', description: 'Meta', icon: 'i-w-focus-today', accent: '#34d399', sizes: ['1x1'], goto: 'focus' },
      { type: 'water', name: 'Agua', description: 'Hidratación', icon: 'i-w-water', accent: '#38bdf8', sizes: ['1x1'], goto: null },
      { type: 'tasks', name: 'Tareas', description: 'Pendientes', icon: 'i-w-tasks', accent: '#f472b6', sizes: ['1x1', '2x1'], goto: 'note' },
      { type: 'world-clock', name: 'Reloj mundial', description: 'Zonas', icon: 'i-w-world', accent: '#94a3b8', sizes: ['1x1', '2x1'], goto: null },
      { type: 'countdown', name: 'Cuenta atrás', description: 'Días', icon: 'i-w-countdown', accent: '#f59e0b', sizes: ['1x1'], goto: null },
      { type: 'weather', name: 'Clima', description: 'Tiempo', icon: 'i-w-weather', accent: '#38bdf8', sizes: ['1x1'], goto: null },
    ];
    let renderCalls = 0;
    const newsMap = new Map();
    const WIDGETS = widgetSpecs.map((spec) => ({
      ...spec,
      init() {},
      render() { renderCalls++; },
      news() { return newsMap.get(spec.type) || []; },
    }));
    const DEFAULT_LAYOUT = [
      { type: 'music', size: '2x1' },
      { type: 'focus', size: '1x1' },
      { type: 'ai', size: '1x1' },
      { type: 'links', size: '2x1' },
      { type: 'note', size: '2x1' },
    ];
    const LAYOUT_PRESETS = [{ name: 'Clásico', description: 'Base', widgets: DEFAULT_LAYOUT }];

    const homeCtx = runEsmInVm('renderer/modules/home.js', {
      ...baseGlobals,
      $: utils.$,
      animate: utils.animate,
      createMotionGroup: utils.createMotionGroup,
      cssEasing: utils.cssEasing,
      getMotionScale: utils.getMotionScale,
      isMotionReduced: utils.isMotionReduced,
      setText: utils.setText,
      state,
      onShapeChange: island.onShapeChange,
      onPanelChange: panel.onPanelChange,
      onClockTick() {},
      getCurrentTab: tabs.getCurrentTab,
      onTabChange: tabs.onTabChange,
      showTab: tabs.showTab,
      syncTallState: tabs.syncTallState,
      syncClawdMount() {},
      addLocalNotice() {},
      CELLS: homeGridCtx.CELLS,
      COLUMNS: homeGridCtx.COLUMNS,
      ROWS: homeGridCtx.ROWS,
      dropIndex: homeGridCtx.dropIndex,
      fits: homeGridCtx.fits,
      freeCells: homeGridCtx.freeCells,
      placeWidgets: homeGridCtx.placeWidgets,
      usedCells: homeGridCtx.usedCells,
      DEFAULT_LAYOUT,
      LAYOUT_PRESETS,
      WIDGETS,
      WIDGET_BY_TYPE: new Map(WIDGETS.map((w) => [w.type, w])),
    });

    const homeEl = doc.getElementById('home');
    const panelEl = doc.querySelector('.panel');
    const islandEl = doc.getElementById('island');
    const customizeBtn = doc.getElementById('home-customize');

    homeCtx.initHome();
    homeCtx.startHome();
    assert.equal(homeEl.dataset.editing, 'false');
    assert.equal(panelEl.dataset.editing, 'false');
    assert.ok(renderCalls >= 16, 'initHome must render widgets');
    assert.equal(doc.querySelector('.widget[data-widget="music"]').hidden, false);
    assert.equal(doc.querySelector('.widget[data-widget="clock"]').hidden, true);

    // Widget news state lights up on island shape update and clears on pointerenter
    newsMap.set('music', ['new-track']);
    island.updateShape();
    assert.equal(doc.querySelector('.widget[data-widget="music"]').dataset.news, 'true');
    doc.querySelector('.widget[data-widget="music"]').dispatchEvent({ type: 'pointerenter' });
    assert.equal(doc.querySelector('.widget[data-widget="music"]').dataset.news, '');

    // Enter edit mode via #home-customize
    customizeBtn.click();
    assert.equal(homeEl.dataset.editing, 'true');
    assert.equal(panelEl.dataset.editing, 'true');
    assert.equal(islandEl.dataset.tall, 'true');
    assert.equal(customizeBtn.getAttribute('aria-pressed'), 'true');

    // Resize music widget 2x1 -> 1x1, freeing a cell slot
    const musicWidgetEl = doc.querySelector('.widget[data-widget="music"]');
    musicWidgetEl.querySelector('.widget-resize').click();
    assert.equal(musicWidgetEl.dataset.size, '1x1');
    const visibleSlots = doc.querySelectorAll('#widgets .widget-slot').filter((s) => !s.hidden);
    assert.equal(visibleSlots.length, 1, 'Resizing 2x1 -> 1x1 must reveal 1 free .widget-slot');

    // Remove focus widget, complete leaving WAAPI animation, verify undo restores it
    const focusWidgetEl = doc.querySelector('.widget[data-widget="focus"]');
    focusWidgetEl.querySelector('.widget-remove').click();
    for (const anim of doc._animations) {
      if (anim.element === focusWidgetEl && anim.playState === 'running') anim.finish();
    }
    assert.equal(focusWidgetEl.hidden, true);
    doc.getElementById('home-undo').click();
    assert.equal(focusWidgetEl.hidden, false, 'Undo must restore removed widget');

    // Save debounces via SAVE_DELAY (400ms) and exits cleanly via #home-done
    clock.advance(500);
    await new Promise((r) => setImmediate(r));
    assert.ok(ipc.savedHomeLayouts.length >= 1, 'home.js must persist updated widget layout via window.notch.home.save');

    doc.getElementById('home-done').click();
    assert.equal(homeEl.dataset.editing, 'false');
    assert.equal(panelEl.dataset.editing, 'false');
  });
});
