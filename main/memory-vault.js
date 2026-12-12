'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');

const MAX_NOTE_CHARS = 100_000;
const MAX_TITLE = 100;
const decoder = new TextDecoder('utf-8', { fatal: true });
const RESERVED_NAME = /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i;
const INVALID_NAME = /[<>:"/\\|?*\p{Cc}]/u;
const STOP = new Set('al algo ante como con cual cuales cuando cuanto de del desde dime donde el ella ellas ellos en entre es esta estas este esto estos habla hasta has hay la las lo los mas me menos mi para pero por puedes que quien quienes quiero respecto se sin sobre son su sus te tengo tu un una unas uno unos what when where which with who about from have that the this tell'.split(' '));

function fold(text) {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
}

function keywords(text) {
  return [...new Set((fold(text).match(/[\p{L}\p{N}]+/gu) || []).filter(word => word.length > 1 && !STOP.has(word)))];
}

function linksIn(text) {
  const prose = text.replace(/^ {0,3}(`{3,}|~{3,}).*?\n[\s\S]*?^ {0,3}\1[^\n]*(?:\n|$)/gm, '').replace(/`[^`\n]+`/g, '');
  return [...new Set([...prose.matchAll(/(?<!\\)\[\[([^\]#|\n]+)(?:#[^\]|\n]*)?(?:\|[^\]\n]*)?\]\]/g)]
    .map(match => match[1].trim()).filter(Boolean))];
}

function safeFilename(id) {
  return typeof id === 'string' && id.length <= 240 && /^[^.].*\.md$/i.test(id)
    && !INVALID_NAME.test(id) && !RESERVED_NAME.test(id);
}

function cleanTitle(value) {
  if (typeof value !== 'string') return '';
  const title = value.trim().normalize('NFC');
  if (!title || title.length > MAX_TITLE || /[\[\]#]|\.$/.test(title) || !safeFilename(`${title}.md`)) return '';
  return title;
}

function excerpt(text, terms, limit = 1) {
  // Prefer a complete paragraph near the query, even in longer notes.
  const blocks = text.match(/[^\n]+(?:\n(?!\n)[^\n]+)*/g) || [];
  const passages = [];
  for (const block of blocks) {
    for (let offset = 0; offset < block.length; offset += 950) {
      const part = block.slice(offset, offset + 1120).trim();
      if (!part) continue;
      const words = new Set(keywords(part));
      const score = terms.reduce((total, term) => total + Number(words.has(term)), 0);
      passages.push({ index: passages.length, score, text: part });
    }
  }
  const top = passages.sort((a, b) => b.score - a.score).slice(0, limit);
  return { score: top[0]?.score || 0, text: top.sort((a, b) => a.index - b.index).map(part => part.text).join('\n\n') };
}

function createMemoryVault(directory) {
  const cached = new Map();
  let writes = null;

  function enqueue(operation) {
    const result = (writes || Promise.resolve()).then(operation).catch(error => ({ ok: false, error: error.code === 'EEXIST' ? 'exists' : 'write' }));
    writes = result;
    void result.then(() => { if (writes === result) writes = null; });
    return result;
  }

  async function inspect(id, fresh = false) {
    if (!safeFilename(id)) return null;
    try {
      const file = path.join(directory, id);
      const stat = await fs.lstat(file);
      if (!stat.isFile()) return null;
      const key = `${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`;
      const previous = cached.get(id);
      if (!fresh && previous?.key === key) return previous.note;
      const note = { id, title: id.slice(0, -3), modified: stat.mtimeMs, links: [], text: '' };
      if (stat.size > MAX_NOTE_CHARS * 4 + 3) note.error = 'too-long';
      else {
        const bytes = await fs.readFile(file);
        try {
          note.text = decoder.decode(bytes);
          if (note.text.includes('\0')) throw new Error('Invalid Markdown');
          if (note.text.length > MAX_NOTE_CHARS) note.error = 'too-long';
          else {
            note.revision = createHash('sha256').update(bytes).digest('hex');
            note.links = linksIn(note.text);
          }
        } catch { note.error = 'encoding'; }
      }
      if (note.error) note.text = '';
      cached.set(id, { key, note });
      return note;
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      return { id, title: id.slice(0, -3), modified: 0, links: [], text: '', error: 'read' };
    }
  }

  async function scan() {
    let files;
    try { files = await fs.readdir(directory, { withFileTypes: true }); }
    catch (error) { if (error.code === 'ENOENT') return []; throw error; }
    const ids = files.filter(file => file.isFile() && safeFilename(file.name)).map(file => file.name);
    const alive = new Set(ids);
    for (const id of cached.keys()) if (!alive.has(id)) cached.delete(id);
    const notes = [];
    for (let i = 0; i < ids.length; i += 16) notes.push(...await Promise.all(ids.slice(i, i + 16).map(id => inspect(id))));
    return notes.filter(Boolean);
  }

  async function list(query) {
    const terms = fold(typeof query === 'string' ? query.trim().slice(0, 160) : '').split(/\s+/).filter(Boolean);
    try {
      const matches = (await scan()).flatMap(({ text, revision, ...note }) => {
        const title = fold(note.title);
        const content = terms.length ? `${title}\n${fold(text)}` : '';
        if (terms.some(term => !content.includes(term))) return [];
        return [{ ...note, titleMatch: terms.length > 0 && terms.every(term => title.includes(term)) }];
      });
      matches.sort((a, b) => Number(b.titleMatch) - Number(a.titleMatch) || b.modified - a.modified || a.title.localeCompare(b.title, 'es'));
      return { ok: true, notes: matches };
    } catch { return { ok: false, error: 'read', notes: [] }; }
  }

  function create(value, text = '') {
    const title = cleanTitle(value);
    if (!title) return Promise.resolve({ ok: false, error: 'title' });
    if (typeof text !== 'string' || text.includes('\0') || text.length > MAX_NOTE_CHARS) {
      return Promise.resolve({ ok: false, error: 'invalid' });
    }
    const id = `${title}.md`;
    return enqueue(async () => {
      await fs.mkdir(directory, { recursive: true });
      const destination = path.join(directory, id);
      if (text.length) {
        const temporary = path.join(directory, `.${randomUUID()}.tmp`);
        try {
          await fs.writeFile(temporary, text, { flag: 'wx', mode: 0o600 });
          // Publish a complete note without replacing an existing title.
          await fs.link(temporary, destination);
        } finally { await fs.rm(temporary, { force: true }).catch(() => {}); }
      } else {
        await fs.writeFile(destination, '', { flag: 'wx', mode: 0o600 });
      }
      return { ok: true, note: await inspect(id, true) };
    });
  }

  function save(id, text, revision) {
    if (!safeFilename(id) || typeof text !== 'string' || text.includes('\0')) return Promise.resolve({ ok: false, error: 'invalid' });
    if (text.length > MAX_NOTE_CHARS) return Promise.resolve({ ok: false, error: 'too-long' });
    return enqueue(async () => {
      const current = await inspect(id, true);
      if (!current?.revision || current.revision !== revision) return { ok: false, error: 'conflict' };
      const destination = path.join(directory, id);
      const temporary = path.join(directory, `.${randomUUID()}.tmp`);
      try {
        await fs.writeFile(temporary, text, { flag: 'wx', mode: 0o600 });
        // Catch edits made in another editor during the write to the temporary file.
        if ((await inspect(id, true))?.revision !== revision) return { ok: false, error: 'conflict' };
        await fs.rename(temporary, destination);
      } finally { await fs.rm(temporary, { force: true }).catch(() => {}); }
      return { ok: true, note: await inspect(id, true) };
    });
  }

  function archive(id, revision) {
    if (!safeFilename(id)) return Promise.resolve({ ok: false, error: 'invalid' });
    return enqueue(async () => {
      if (!revision || (await inspect(id, true))?.revision !== revision) return { ok: false, error: 'conflict' };
      const trash = path.join(directory, '.papelera');
      await fs.mkdir(trash, { recursive: true });
      const name = `${randomUUID().slice(0, 8)}-${id}`;
      await fs.rename(path.join(directory, id), path.join(trash, name));
      cached.delete(id);
      return { ok: true };
    });
  }

  async function context(question, currentId, all = false) {
    await writes;
    const notes = all ? await scan() : [await inspect(currentId)];
    const terms = keywords(question).slice(0, 30);
    const questionText = fold(question);
    const ranked = notes.flatMap(note => {
      if (!note?.text.trim() || note.error) return [];
      const part = !all && note.text.length <= 4200 ? { score: 0, text: note.text.trim() } : excerpt(note.text, terms, all ? 1 : 3);
      const title = fold(note.title);
      const exact = title.length >= 3 && questionText.includes(title);
      const titleWords = keywords(title);
      const score = part.score + (exact ? 5 : 0) + terms.filter(term => titleWords.includes(term)).length * 3;
      return all && score <= 0 ? [] : [{ id: note.id, title: note.title, text: part.text, score }];
    });
    return ranked.sort((a, b) => b.score - a.score).slice(0, 4).map(({ score, ...source }) => source);
  }

  /** Todas las notas legibles con su texto (búsqueda en tu memoria, Premium). */
  async function entries() {
    await writes;
    return (await scan()).filter(note => !note.error)
      .map(({ id, title, text, modified }) => ({ id, title, text, modified }));
  }

  return { directory, list, read: inspect, create, save, archive, context, entries, flush: () => writes,
    ensure: () => fs.mkdir(directory, { recursive: true }) };
}

let vault;
function getNotchVault() {
  if (!vault) {
    const { app } = require('electron');
    vault = createMemoryVault(path.join(app.getPath('userData'), 'memoria'));
  }
  return vault;
}

module.exports = { createMemoryVault, getNotchVault, flushVault: () => vault?.flush() };
