// =============================================================================
//  main/ai-translate.js — Traductor paralelo usando los CLI locales integrados
// -----------------------------------------------------------------------------
//  Reutiliza Gemini, Antigravity (agy) o Claude instalados localmente sin tocar
//  el historial del chat principal. Soporta detección automática, 28 idiomas,
//  límite de 800 caracteres y cancelación inmediata al escribir o cerrar.
// =============================================================================

'use strict';

const { spawn, execFileSync } = require('node:child_process');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { state } = require('./state');
const { parseClaudeLine, parseGeminiLine, parseAgyLine } = require('./ai-chat-parse');

const MAX_TRANSLATE_CHARS = 800;
const TRANSLATE_TIMEOUT_MS = 30_000;

const TRANSLATE_LANGUAGES = Object.freeze([
  { code: 'en', name: 'English', label: 'Inglés' },
  { code: 'es', name: 'Spanish', label: 'Español' },
  { code: 'id', name: 'Indonesian', label: 'Indonesio' },
  { code: 'ja', name: 'Japanese', label: 'Japonés' },
  { code: 'ko', name: 'Korean', label: 'Coreano' },
  { code: 'zh', name: 'Chinese (Simplified)', label: 'Chino (simpl.)' },
  { code: 'zh-TW', name: 'Chinese (Traditional)', label: 'Chino (trad.)' },
  { code: 'fr', name: 'French', label: 'Francés' },
  { code: 'de', name: 'German', label: 'Alemán' },
  { code: 'pt', name: 'Portuguese', label: 'Portugués' },
  { code: 'it', name: 'Italian', label: 'Italiano' },
  { code: 'ru', name: 'Russian', label: 'Ruso' },
  { code: 'ar', name: 'Arabic', label: 'Árabe' },
  { code: 'hi', name: 'Hindi', label: 'Hindi' },
  { code: 'nl', name: 'Dutch', label: 'Neerlandés' },
  { code: 'tr', name: 'Turkish', label: 'Turco' },
  { code: 'pl', name: 'Polish', label: 'Polaco' },
  { code: 'vi', name: 'Vietnamese', label: 'Vietnamita' },
  { code: 'th', name: 'Thai', label: 'Tailandés' },
  { code: 'ms', name: 'Malay', label: 'Malayo' },
  { code: 'tl', name: 'Filipino', label: 'Filipino' },
  { code: 'sv', name: 'Swedish', label: 'Sueco' },
  { code: 'no', name: 'Norwegian', label: 'Noruego' },
  { code: 'da', name: 'Danish', label: 'Danés' },
  { code: 'fi', name: 'Finnish', label: 'Finés' },
  { code: 'el', name: 'Greek', label: 'Griego' },
  { code: 'cs', name: 'Czech', label: 'Checo' },
  { code: 'uk', name: 'Ukrainian', label: 'Ucraniano' },
]);

const LANGUAGE_BY_CODE = new Map(TRANSLATE_LANGUAGES.map((l) => [l.code.toLowerCase(), l]));

let activeProcess = null;
let requestSeq = 0;

function firstExisting(paths) {
  for (const p of paths) {
    if (!p) continue;
    try {
      if (fs.existsSync(p)) return p;
    } catch { /* ignorar */ }
  }
  return null;
}

function findWhere(name) {
  try {
    const out = execFileSync('where.exe', [name], { encoding: 'utf8', windowsHide: true, timeout: 1500 });
    return out.split(/\r?\n/).map((line) => line.trim()).find(Boolean) || null;
  } catch {
    return null;
  }
}

function findNodeExecutable() {
  if (process.env.NOTCH_NODE_CMD) return process.env.NOTCH_NODE_CMD;
  const programFiles = process.env.ProgramFiles || '';
  const localAppData = process.env.LOCALAPPDATA || '';
  return (
    findWhere('node.exe') ||
    findWhere('node') ||
    firstExisting([
      programFiles && path.join(programFiles, 'nodejs', 'node.exe'),
      localAppData && path.join(localAppData, 'Programs', 'nodejs', 'node.exe'),
    ])
  );
}

function getTranslateCwd() {
  let base = path.join(os.tmpdir(), 'notch-dev');
  if (process.versions?.electron) {
    try {
      const electronMod = require('electron');
      if (electronMod && typeof electronMod === 'object' && electronMod.app && typeof electronMod.app.getPath === 'function') {
        base = electronMod.app.getPath('userData');
      }
    } catch { /* fallback a carpeta temporal en pruebas */ }
  }
  const dir = path.join(base, 'chat');
  try {
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  } catch {
    return os.tmpdir();
  }
}

function quoteForCmd(arg) {
  const text = String(arg);
  if (/^[A-Za-z0-9_\-.:\\/=]+$/.test(text)) return text;
  return `"${text.replace(/"/g, '""')}"`;
}

function findCliExecutable(kind) {
  const envMap = {
    claude: process.env.NOTCH_CLAUDE_CMD,
    agy: process.env.NOTCH_AGY_CMD,
    gemini: process.env.NOTCH_GEMINI_CMD,
  };
  if (envMap[kind]) return envMap[kind];

  const home = process.env.USERPROFILE || '';
  const localAppData = process.env.LOCALAPPDATA || '';
  const appData = process.env.APPDATA || '';

  if (kind === 'claude') {
    return firstExisting([
      path.join(home, '.local', 'bin', 'claude.exe'),
      path.join(localAppData, 'Programs', 'claude', 'claude.exe'),
      path.join(appData, 'npm', 'claude.cmd'),
    ]) || findWhere('claude.exe') || findWhere('claude');
  }

  if (kind === 'agy') {
    const agyExe = firstExisting([
      path.join(localAppData, 'agy', 'bin', 'agy.exe'),
      path.join(localAppData, 'Programs', 'antigravity', 'bin', 'agy.exe'),
      path.join(home, '.local', 'bin', 'agy.exe'),
    ]) || findWhere('agy.exe') || findWhere('agy');
    // Igual que ai-chat.js: no pasar prompts arbitrarios a agy vía cmd/bat.
    if (agyExe && /\.(cmd|bat)$/i.test(agyExe)) return null;
    return agyExe;
  }

  // Gemini CLI: preferir su entrada JS solo si tenemos node ejecutable disponible.
  const npmGeminiEntry = firstExisting([
    path.join(appData, 'npm', 'node_modules', '@google', 'gemini-cli', 'dist', 'index.js'),
  ]);
  if (npmGeminiEntry && findNodeExecutable()) return npmGeminiEntry;

  return firstExisting([
    path.join(appData, 'npm', 'gemini.cmd'),
    path.join(home, '.local', 'bin', 'gemini.exe'),
  ]) || findWhere('gemini.cmd') || findWhere('gemini');
}

function resolveProviderOrder(requestedProvider) {
  const settings = state?.settings || {};
  const preferred = requestedProvider || settings.chatProvider || 'gemini';
  const geminiCli = process.env.NOTCH_GEMINI_CMD ? 'gemini' : (settings.geminiCli || 'agy');
  if (preferred === 'claude') return ['claude', geminiCli === 'gemini' ? 'gemini' : 'agy', geminiCli === 'gemini' ? 'agy' : 'gemini'];
  if (preferred === 'agy') return ['agy', 'gemini', 'claude'];
  if (geminiCli === 'gemini') return ['gemini', 'agy', 'claude'];
  return ['agy', 'gemini', 'claude'];
}

function providerDisplayName(kind) {
  if (kind === 'agy') return 'Antigravity';
  if (kind === 'claude') return 'Claude';
  return 'Gemini';
}

function killTree(child) {
  if (!child || !child.pid) return;
  try {
    if (process.platform === 'win32') {
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    } else {
      child.kill('SIGTERM');
    }
  } catch { /* el proceso ya terminó */ }
}

function cancelTranslation() {
  requestSeq++;
  if (activeProcess) {
    killTree(activeProcess);
    activeProcess = null;
  }
}

function findLanguage(code) {
  if (!code) return null;
  return LANGUAGE_BY_CODE.get(String(code).trim().toLowerCase()) || null;
}

function buildTranslationPrompt(text, from, to) {
  const target = findLanguage(to) || findLanguage('en');
  const source = from && from !== 'auto' ? findLanguage(from) : null;
  const sourceClause = source
    ? `Source language: ${source.name} (${source.code}).`
    : 'Detect the source language automatically and report its ISO code.';

  return [
    `Translate the text between <<<TEXT>>> and <<<END>>> into ${target.name} (${target.code}).`,
    sourceClause,
    'Respond ONLY in this exact format, with no explanations, quotes, or markdown code blocks:',
    'LANG:<iso_code>',
    'TRANSLATION:',
    '<translated text preserving original line breaks>',
    '',
    '<<<TEXT>>>',
    text,
    '<<<END>>>',
  ].join('\n');
}

function parseTranslationOutput(rawOutput, requestedFrom) {
  let cleaned = String(rawOutput || '').replace(/\r\n/g, '\n').trim();
  // Quitar posibles bloques ``` si algún modelo los añade.
  cleaned = cleaned.replace(/^```(?:\w+)?\n?/, '').replace(/\n?```$/, '').trim();

  let detectedLanguage = requestedFrom && requestedFrom !== 'auto' ? requestedFrom : null;
  let translated = cleaned;

  const structured = cleaned.match(/^LANG:\s*([A-Za-z-]{2,10})\s*\nTRANSLATION:\s*\n?([\s\S]*)$/i);
  if (structured) {
    const rawCode = structured[1].trim();
    const matched = findLanguage(rawCode);
    detectedLanguage = matched ? matched.code : rawCode.toLowerCase();
    translated = structured[2].trim();
  } else {
    const langOnly = cleaned.match(/^LANG:\s*([A-Za-z-]{2,10})\s*\n([\s\S]*)$/i);
    if (langOnly) {
      const matched = findLanguage(langOnly[1].trim());
      detectedLanguage = matched ? matched.code : langOnly[1].trim().toLowerCase();
      translated = langOnly[2].trim();
    }
  }

  return {
    text: translated,
    detectedLanguage,
    detectedLabel: detectedLanguage ? (findLanguage(detectedLanguage)?.label || detectedLanguage.toUpperCase()) : null,
  };
}

function buildCliLaunchSpec(kind, exePath, prompt) {
  const ext = path.extname(exePath).toLowerCase();
  const isScript = ext === '.js' || ext === '.mjs' || ext === '.cjs';
  const isCmd = ext === '.cmd' || ext === '.bat';

  let args = [];
  let stdinText = prompt;

  if (kind === 'claude') {
    args = [
      '-p',
      '--tools',
      '',
      '--output-format',
      'stream-json',
      '--verbose',
      '--no-session-persistence',
      '--strict-mcp-config',
      '--disable-slash-commands',
    ];
  } else if (kind === 'agy') {
    if (isCmd) {
      throw new Error('Antigravity (.cmd) no admite ejecución segura sin .exe directo.');
    }
    // agy.exe recibe el prompt en `-p=<texto>` (igual que main/ai-chat.js), sin `--print`.
    args = ['--output-format', 'stream-json', '--disable-slash-commands', `-p=${prompt}`];
    stdinText = null;
  } else {
    args = ['--output-format', 'stream-json'];
  }

  let command = exePath;
  let windowsVerbatimArguments = false;
  if (isScript) {
    command = findNodeExecutable() || 'node';
    args = [exePath, ...args];
  } else if (isCmd) {
    command = process.env.ComSpec || process.env.COMSPEC || 'cmd.exe';
    const line = [exePath, ...args].map(quoteForCmd).join(' ');
    args = ['/d', '/s', '/c', `"${line}"`];
    windowsVerbatimArguments = true;
  }

  return {
    command,
    args,
    stdinText,
    cwd: getTranslateCwd(),
    windowsVerbatimArguments,
  };
}

function spawnCliForTranslate(kind, exePath, prompt) {
  const spec = buildCliLaunchSpec(kind, exePath, prompt);
  const child = spawn(spec.command, spec.args, {
    cwd: spec.cwd,
    windowsHide: true,
    windowsVerbatimArguments: spec.windowsVerbatimArguments,
    stdio: [spec.stdinText !== null ? 'pipe' : 'ignore', 'pipe', 'pipe'],
    env: { ...process.env },
  });
  if (spec.stdinText !== null && child.stdin) {
    child.stdin.on('error', () => {});
    child.stdin.end(spec.stdinText, 'utf8');
  }
  return child;
}

function runCliOnce(kind, exePath, prompt, reqId) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawnCliForTranslate(kind, exePath, prompt);
    } catch (err) {
      reject(err);
      return;
    }

    activeProcess = child;
    let settled = false;
    let stdoutBuf = '';
    let stderrBuf = '';
    const collectedParts = [];
    const plainLines = [];
    let seenFinal = '';

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      killTree(child);
      if (activeProcess === child) activeProcess = null;
      reject(new Error('Tiempo agotado al traducir'));
    }, TRANSLATE_TIMEOUT_MS);

    const handleLine = (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      let parsed = null;
      if (kind === 'claude') parsed = parseClaudeLine(line);
      else if (kind === 'agy') parsed = parseAgyLine(line);
      else parsed = parseGeminiLine(line);

      if (parsed) {
        if (parsed.delta) collectedParts.push(parsed.delta);
        if (typeof parsed.full === 'string' && parsed.full.length > 0) seenFinal = parsed.full;
        if (parsed.error) stderrBuf += `\n${parsed.error}`;
        return;
      }

      // Si el JSON no produjo eventos, evitar tratar objetos NDJSON crudos como texto traducido.
      if (trimmed.startsWith('{') && trimmed.endsWith('}')) return;
      plainLines.push(line);
    };

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdoutBuf += chunk;
      let idx;
      while ((idx = stdoutBuf.indexOf('\n')) !== -1) {
        const line = stdoutBuf.slice(0, idx).replace(/\r$/, '');
        stdoutBuf = stdoutBuf.slice(idx + 1);
        handleLine(line);
      }
    });

    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => {
      stderrBuf += chunk;
    });

    child.on('error', (err) => {
      clearTimeout(timer);
      if (activeProcess === child) activeProcess = null;
      if (!settled) {
        settled = true;
        reject(err);
      }
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      if (activeProcess === child) activeProcess = null;
      if (settled) return;
      settled = true;

      if (stdoutBuf.trim()) handleLine(stdoutBuf.replace(/\r$/, ''));
      if (reqId !== requestSeq) {
        resolve({ cancelled: true });
        return;
      }

      const rawText = seenFinal
        ? seenFinal
        : collectedParts.length > 0
          ? collectedParts.join('')
          : plainLines.join('\n').trim();

      if (rawText.trim()) {
        resolve({ rawText, code });
      } else {
        reject(new Error(stderrBuf.trim() || `CLI ${kind} salió con código ${code}`));
      }
    });
  });
}

async function translateText(payload = {}, hooks = {}) {
  const rawText = String(payload.text || '').slice(0, MAX_TRANSLATE_CHARS);
  const trimmed = rawText.trim();
  const from = payload.from || 'auto';
  const to = findLanguage(payload.to)?.code || 'es';

  if (!trimmed) {
    cancelTranslation();
    return {
      ok: true,
      text: '',
      detectedLanguage: null,
      detectedLabel: null,
      provider: '',
      providerLabel: '',
    };
  }

  cancelTranslation();
  const mySeq = requestSeq;

  const findExe = hooks.findCliExecutable || findCliExecutable;
  const runOnce = hooks.runCliOnce || runCliOnce;
  const candidates = resolveProviderOrder(payload.provider);

  const availableCandidates = [];
  for (const kind of candidates) {
    const exe = findExe(kind);
    if (exe) availableCandidates.push({ kind, exe });
  }

  if (availableCandidates.length === 0) {
    return {
      ok: false,
      error: 'No se encontró ningún CLI local (Gemini, Antigravity o Claude) para traducir.',
    };
  }

  if (from !== 'auto' && from === to) {
    const parsed = {
      text: trimmed,
      detectedLanguage: from,
      detectedLabel: findLanguage(from)?.label || from.toUpperCase(),
    };
    return {
      ok: true,
      ...parsed,
      provider: availableCandidates[0].kind,
      providerLabel: providerDisplayName(availableCandidates[0].kind),
    };
  }

  const prompt = buildTranslationPrompt(rawText.trim(), from, to);

  let lastError = null;
  let lastCandidate = availableCandidates[0];
  for (const candidate of availableCandidates) {
    lastCandidate = candidate;
    try {
      const res = await runOnce(candidate.kind, candidate.exe, prompt, mySeq);
      if (res?.cancelled || mySeq !== requestSeq) {
        return { ok: false, cancelled: true };
      }
      const parsed = parseTranslationOutput(res.rawText, from);
      return {
        ok: true,
        text: parsed.text,
        detectedLanguage: parsed.detectedLanguage,
        detectedLabel: parsed.detectedLabel,
        provider: candidate.kind,
        providerLabel: providerDisplayName(candidate.kind),
      };
    } catch (err) {
      if (mySeq !== requestSeq) return { ok: false, cancelled: true };
      lastError = err;
    }
  }

  return {
    ok: false,
    error: lastError?.message || 'No se pudo traducir el texto.',
    provider: lastCandidate.kind,
    providerLabel: providerDisplayName(lastCandidate.kind),
  };
}

module.exports = {
  MAX_TRANSLATE_CHARS,
  TRANSLATE_LANGUAGES,
  findLanguage,
  buildTranslationPrompt,
  parseTranslationOutput,
  buildCliLaunchSpec,
  translateText,
  cancelTranslation,
  findCliExecutable,
  resolveProviderOrder,
  providerDisplayName,
};
