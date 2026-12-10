/** Vista previa construida con nodos de texto: una nota nunca ejecuta HTML. */
export function renderNotePreview(container, text, { wikiLink } = {}) {
  text = String(text ?? '');
  const doc = container.ownerDocument;
  const fragment = doc.createDocumentFragment();
  const lines = String(text).split(/\r?\n/);
  let code = null, list = null;
  const inline = (parent, value) => {
    const pattern = wikiLink
      ? /\*\*([^*\n]+)\*\*|`([^`\n]+)`|(?<!\\)\[\[([^\]#|\n]+)(?:#[^\]|\n]*)?(?:\|([^\]\n]+))?\]\]/g
      : /\*\*([^*\n]+)\*\*|`([^`\n]+)`/g;
    let last = 0, match;
    while ((match = pattern.exec(value))) {
      parent.append(doc.createTextNode(value.slice(last, match.index)));
      if (match[3] !== undefined) {
        const target = match[3].trim();
        parent.append(wikiLink(target, match[4]?.trim() || target) || doc.createTextNode(match[0]));
      } else {
        const node = doc.createElement(match[1] !== undefined ? 'strong' : 'code');
        node.textContent = match[1] ?? match[2];
        parent.append(node);
      }
      last = pattern.lastIndex;
    }
    parent.append(doc.createTextNode(value.slice(last)));
  };
  if (!text.trim()) {
    const empty = doc.createElement('p'); empty.className = 'note-preview-empty'; empty.textContent = 'Tu próxima idea empieza en una línea.'; fragment.append(empty);
  }
  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      list = null;
      if (code) code = null;
      else {const pre=doc.createElement('pre');code=doc.createElement('code');pre.append(code);fragment.append(pre)}
      continue;
    }
    if (code) {code.append(doc.createTextNode(`${line}\n`));continue}
    if (!line.trim()) {list=null;continue}
    const heading = /^(#{1,3})\s+(.+)$/.exec(line);
    const item = /^\s*[-*]\s+(?:\[([ xX])\]\s+)?(.*)$/.exec(line);
    if (heading) {list=null;const node=doc.createElement(`h${heading[1].length}`);inline(node,heading[2]);fragment.append(node)}
    else if (item) {
      if (!list) {list=doc.createElement('ul');fragment.append(list)}
      const node=doc.createElement('li');
      if(item[1]!==undefined){node.className='note-preview-task';const mark=doc.createElement('span');const checked=item[1].toLowerCase()==='x';mark.className='note-preview-check';mark.dataset.checked=String(checked);mark.setAttribute('aria-label',checked?'Completada':'Pendiente');if(checked&&typeof doc.createElementNS==='function'){const svg=doc.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');const use=doc.createElementNS('http://www.w3.org/2000/svg','use');use.setAttribute('href','#i-check-mark');svg.appendChild(use);mark.appendChild(svg)}node.append(mark)}
      inline(node,item[2]);list.append(node);
    } else {list=null;const node=doc.createElement('p');inline(node,line);fragment.append(node)}
  }
  container.replaceChildren(fragment);
}

export function noteFormatEdit(text, start, end, kind) {
  const selected = text.slice(start,end);
  if (kind==='bold'||kind==='code') {
    const block=kind==='code'&&selected.includes('\n');
    const before=kind==='bold'?'**':block?'```\n':'`', after=block?'\n```':before;
    const content=selected||(kind==='bold'?'texto':'código');
    return {start,end,replacement:before+content+after,selectionStart:start+before.length,selectionEnd:start+before.length+content.length};
  }
  const prefixes={heading:'# ',list:'- ',check:'- [ ] '};
  const prefix=prefixes[kind];if(!prefix)return null;
  const lineStart=start===0?0:text.lastIndexOf('\n',start-1)+1;
  const next=text.indexOf('\n',end), lineEnd=next<0?text.length:next;
  const lines=text.slice(lineStart,lineEnd).split('\n');
  const remove=lines.every(line=>line.startsWith(prefix));
  const replacement=lines.map(line=>remove?line.slice(prefix.length):prefix+line).join('\n');
  const cursor=lineStart+(remove?0:prefix.length);
  return {start:lineStart,end:lineEnd,replacement,selectionStart:cursor,selectionEnd:selected?lineStart+replacement.length:cursor+Math.max(0,start-lineStart)};
}
