import { playClipboardMotion } from './clipboard-motion.js';

const INLINE = /`([^`\n]+)`|\*\*([^*\n]+)\*\*|__([^_\n]+)__|\*([^*\n]+)\*/g;

// Responses are provider-controlled. Build DOM nodes and insert their contents as text.
function appendInline(parent, text) {
  let last = 0;
  for (const match of text.matchAll(INLINE)) {
    if (match.index > last) parent.append(text.slice(last, match.index));
    const [, code, bold, boldAlt, emphasis] = match;
    const element = document.createElement(code ? 'code' : emphasis ? 'em' : 'strong');
    element.textContent = code || bold || boldAlt || emphasis;
    parent.append(element);
    last = match.index + match[0].length;
  }
  if (last < text.length) parent.append(text.slice(last));
}

function appendLines(parent, lines) {
  lines.forEach((line, index) => {
    if (index) parent.append(document.createElement('br'));
    appendInline(parent, line);
  });
}

function codeBlock(language, text) {
  const wrap = document.createElement('div');
  wrap.className = 'msg-code-block';
  const header = document.createElement('div');
  header.className = 'msg-code-head';
  const label = document.createElement('span');
  label.className = 'msg-code-lang';
  label.textContent = language ? language.toUpperCase() : 'Código';
  const copy = document.createElement('button');
  copy.type = 'button';
  copy.className = 'msg-code-copy';
  copy.textContent = 'Copiar';
  let reset;
  copy.addEventListener('click', async (event) => {
    event.stopPropagation();
    try {
      await navigator.clipboard.writeText(text);
      copy.textContent = 'Copiado';
      playClipboardMotion(copy);
      clearTimeout(reset);
      reset = setTimeout(() => { copy.textContent = 'Copiar'; }, 1300);
    } catch {
      copy.textContent = 'Reintentar';
    }
  });
  header.append(label, copy);
  const pre = document.createElement('pre');
  const code = document.createElement('code');
  code.textContent = text;
  pre.append(code);
  wrap.append(header, pre);
  return wrap;
}

const FENCE = /^\s*(`{3,}|~{3,})\s*([\w+.-]*).*$/;
const HEADING = /^\s*(#{1,6})\s+(.+?)\s*$/;
const LIST_ITEM = /^\s*(?:[-*+]|(\d{1,9})[.)])\s+(.+)$/;
const QUOTE = /^\s*>\s?(.*)$/;
const TABLE_DIVIDER = /^:?-{3,}:?$/;

function tableCells(line) {
  return line.trim().replace(/^\||(?<!\\)\|$/g, '').split(/(?<!\\)\|/)
    .map(cell => cell.trim().replaceAll('\\|', '|'));
}

function tableHeaders(line, divider) {
  if (!line.includes('|') || !divider?.includes('|')) return null;
  const fields = tableCells(line);
  const rules = tableCells(divider);
  return fields.length > 1 && fields.length === rules.length && rules.every(rule => TABLE_DIVIDER.test(rule)) ? fields : null;
}

function appendTableRow(parent, fields, columns, heading = false) {
  const row = document.createElement('tr');
  for (let offset = 0; offset < columns; offset++) {
    const cell = document.createElement(heading ? 'th' : 'td');
    if (heading) cell.scope = 'col';
    appendInline(cell, fields[offset] || '');
    row.append(cell);
  }
  parent.append(row);
}

function tableBlock(headings) {
  const region = document.createElement('div');
  region.className = 'msg-table-wrap';
  region.tabIndex = 0;
  region.setAttribute('role', 'region');
  region.setAttribute('aria-label', 'Tabla de la respuesta');
  const table = document.createElement('table');
  const head = document.createElement('thead');
  const body = document.createElement('tbody');
  appendTableRow(head, headings, headings.length, true);
  table.append(head, body);
  region.append(table);
  return { region, body };
}

export function renderMarkdown(text) {
  const fragment = document.createDocumentFragment();
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
  let index = 0;
  while (index < lines.length) {
    const line = lines[index++];
    if (!line.trim()) continue;

    const fence = FENCE.exec(line);
    if (fence) {
      const marker = fence[1];
      const end = new RegExp(`^\\s*${marker[0]}{${marker.length},}\\s*$`);
      const start = index;
      while (index < lines.length && !end.test(lines[index])) index++;
      fragment.append(codeBlock(fence[2], lines.slice(start, index).join('\n')));
      index++;
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      const node = document.createElement(`h${Math.min(heading[1].length + 2, 6)}`);
      appendInline(node, heading[2].replace(/\s+#+$/, ''));
      fragment.append(node);
      continue;
    }

    const listItem = LIST_ITEM.exec(line);
    if (listItem) {
      const ordered = listItem[1] !== undefined;
      const list = document.createElement(ordered ? 'ol' : 'ul');
      if (ordered && Number(listItem[1]) !== 1) list.start = Number(listItem[1]);
      let item = listItem;
      do {
        const node = document.createElement('li');
        appendInline(node, item[2]);
        list.append(node);
        item = LIST_ITEM.exec(lines[index] || '');
        if (!item || (item[1] !== undefined) !== ordered) break;
        index++;
      } while (item);
      fragment.append(list);
      continue;
    }

    const quote = QUOTE.exec(line);
    if (quote) {
      const node = document.createElement('blockquote');
      const content = [quote[1]];
      let next = QUOTE.exec(lines[index] || '');
      while (next) {
        content.push(next[1]);
        next = QUOTE.exec(lines[++index] || '');
      }
      appendLines(node, content);
      fragment.append(node);
      continue;
    }

    const columns = tableHeaders(line, lines[index]);
    if (columns) {
      const { region, body } = tableBlock(columns);
      index++;
      while (lines[index]?.includes('|') && ![FENCE, HEADING, LIST_ITEM, QUOTE].some(pattern => pattern.test(lines[index]))) {
        appendTableRow(body, tableCells(lines[index++]), columns.length);
      }
      fragment.append(region);
      continue;
    }

    const paragraph = document.createElement('p');
    const content = [line];
    while (lines[index]?.trim()
      && ![FENCE, HEADING, LIST_ITEM, QUOTE].some(pattern => pattern.test(lines[index]))
      && !tableHeaders(lines[index], lines[index + 1])) {
      content.push(lines[index++]);
    }
    appendLines(paragraph, content);
    fragment.append(paragraph);
  }
  return fragment;
}

// La conversación dibujada (michi-texto.js) lee las respuestas con estas mismas reglas.
export { INLINE, FENCE, HEADING, LIST_ITEM, QUOTE, tableCells, tableHeaders };
