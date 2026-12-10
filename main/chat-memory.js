'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { CHAT_STEPS, MAX_CHAT_STEPS } = require('./ai-chat-parse');

const ID = /^\d{13}-[a-f0-9-]{36}$/;
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_MESSAGES = 60;
const MAX_TEXT = 12000;
const SAVED_STEPS = new Set(Object.values(CHAT_STEPS));

function cleanMessages(messages) {
  if (!Array.isArray(messages)) return [];
  return messages.filter(message => message && !message.quick && /^m\d{1,12}$/.test(message.id)
    && ['user', 'assistant'].includes(message.role) && typeof message.text === 'string'
    && message.status !== 'streaming').slice(-MAX_MESSAGES).map(message => {
    const clean = {
      id: message.id, role: message.role, text: message.text.slice(0, MAX_TEXT),
      status: ['done', 'cancelled', 'error'].includes(message.status) ? message.status : 'done',
    };
    for (const key of ['provider', 'cli', 'model', 'group', 'error', 'note']) {
      if (typeof message[key] === 'string') clean[key] = message[key].slice(0, 350);
    }
    if (Array.isArray(message.steps)) {
      const steps = message.steps.slice(-MAX_CHAT_STEPS).filter(step => SAVED_STEPS.has(step));
      if (steps.length) clean.steps = steps;
    }
    if (message.computer === true) clean.computer = true;
    return clean;
  });
}

function createChatMemory(directory) {
  const pointer = path.join(directory, 'active.json');
  const filename = id => path.join(directory, `${id}.jsonl`);
  let activeId = null;
  let pending = null;

  function enqueue(operation) {
    const write = (pending || Promise.resolve()).then(operation).catch(error => {
      console.warn('[chat] No se pudo guardar la memoria local:', error.code || error.name);
      return false;
    });
    pending = write;
    void write.then(() => { if (pending === write) pending = null; });
    return write;
  }

  async function replace(file, contents) {
    await fs.mkdir(directory, { recursive: true });
    const temporary = `${file}.${randomUUID()}.tmp`;
    try {
      await fs.writeFile(temporary, contents, { encoding: 'utf8', mode: 0o600 });
      await fs.rename(temporary, file);
    } finally {
      await fs.rm(temporary, { force: true }).catch(() => {});
    }
  }

  async function setActive(id) {
    if (id === activeId) return true;
    await replace(pointer, JSON.stringify(id));
    activeId = id;
    return true;
  }

  function save(id, title, messages) {
    if (!ID.test(id)) return Promise.resolve(false);
    const text = cleanMessages(messages);
    if (!text.some(message => message.role === 'user')) return Promise.resolve(false);
    const meta = { id, title: (title || 'Conversación').slice(0, 90), updatedAt: Date.now(), count: text.length };
    return enqueue(async () => {
      // Crop the oldest persisted turns if a conversation exceeds the byte budget.
      let contents = JSON.stringify(text);
      while (Buffer.byteLength(contents) > MAX_FILE_BYTES - 1024 && text.length > 1) {
        text.splice(0, Math.min(4, text.length - 1));
        contents = JSON.stringify(text);
      }
      meta.count = text.length;
      await replace(filename(id), `${JSON.stringify(meta)}\n${contents}`);
      return setActive(id);
    });
  }

  async function read(id, summaryOnly = false) {
    if (!ID.test(id)) return null;
    try {
      let contents;
      if (summaryOnly) {
        const head = Buffer.alloc(1024);
        const file = await fs.open(filename(id), 'r');
        try {
          const { bytesRead } = await file.read(head, 0, head.length, 0);
          contents = head.toString('utf8', 0, bytesRead);
        } finally { await file.close(); }
      } else {
        if ((await fs.stat(filename(id))).size > MAX_FILE_BYTES) return null;
        contents = await fs.readFile(filename(id), 'utf8');
      }
      const newline = contents.indexOf('\n');
      if (newline < 0) return null;
      const meta = JSON.parse(contents.slice(0, newline));
      if (meta?.id !== id || typeof meta.title !== 'string' || !Number.isFinite(meta.updatedAt)) return null;
      const record = { id, title: meta.title.slice(0, 90), updatedAt: meta.updatedAt, count: Math.min(MAX_MESSAGES, meta.count || 0) };
      if (!summaryOnly) record.messages = cleanMessages(JSON.parse(contents.slice(newline + 1)));
      return record;
    } catch { return null; }
  }

  return {
    save,
    activate: id => (id === null || ID.test(id)) ? enqueue(() => setActive(id)) : Promise.resolve(false),
    read,
    flush: () => pending,
    async loadActive() {
      try {
        const id = JSON.parse(await fs.readFile(pointer, 'utf8'));
        const record = id ? await read(id) : null;
        if (record) activeId = id;
        return record;
      } catch { return null; }
    },
    async list() {
      await pending;
      try {
        const ids = (await fs.readdir(directory)).filter(file => file.endsWith('.jsonl'))
          .map(file => file.slice(0, -6)).filter(id => ID.test(id)).sort().reverse().slice(0, 20);
        if (activeId && !ids.includes(activeId)) ids.push(activeId);
        const summaries = await Promise.all(ids.map(id => read(id, true)));
        return summaries.filter(Boolean).sort((a, b) => b.updatedAt - a.updatedAt)
          .map(record => ({ ...record, active: record.id === activeId }));
      } catch { return []; }
    },
    forget(id) {
      if (!ID.test(id)) return Promise.resolve(false);
      return enqueue(async () => {
        if (id === activeId) return false;
        await fs.rm(filename(id), { force: true });
        return true;
      });
    },
  };
}

module.exports = { createChatMemory, MAX_MESSAGES };
