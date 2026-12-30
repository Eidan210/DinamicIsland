// =============================================================================
//  main/ai-logic.js — Qué significa cada evento de Claude Code (lógica pura)
// -----------------------------------------------------------------------------
//  Claude Code nos manda un JSON por cada cosa que pasa (sus "hooks"): empieza
//  una sesión, le escribes algo, va a usar una herramienta, pide permiso,
//  termina... Aquí traducimos esos JSON a lo que enseña la isla y preparamos
//  las respuestas (permitir, denegar, responder una pregunta, aprobar un plan).
//  También sirve para Antigravity (agy), cuyos eventos traduce ai-sessions.js.
//
//  No usa Electron: así se puede probar con Node sin abrir la app.
//  Los nombres de los campos son los de la documentación oficial:
//  https://code.claude.com/docs/en/hooks
// =============================================================================

'use strict';

// Herramientas de Claude Code según lo que hacen (pasos Leer → Editar → Probar → Hecho)
const READ_TOOLS = new Set(['Read', 'Grep', 'Glob', 'LS', 'NotebookRead', 'WebFetch', 'WebSearch', 'ToolSearch']);
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const SHELL_TOOLS = new Set(['Bash', 'PowerShell']);

// Comandos que cuentan como "probar": tests...
const TEST_RE =
  /\b(test|tests|jest|vitest|pytest|mocha|playwright|rspec|phpunit|ctest|unittest)\b|\bgo test\b|\bcargo test\b|\bdotnet test\b/i;
// ...y compilaciones o comprobaciones (si fallan, enseñamos sus errores)
const BUILD_RE =
  /\b(build|tsc|typecheck|compile|lint|eslint|make|cmake|msbuild|gradle|gradlew|mvn|webpack|rollup|esbuild)\b|\bcargo (build|check)\b/i;

const MAX_FILES = 12; // archivos cambiados que guardamos por sesión
const MAX_ERROR_LINES = 3;
const MAX_DIFF_LINES = 120;
const PERMISSION_LIMIT = 20000; // lo que se aprueba se enseña entero; si ni así cabe, no se aprueba desde la isla
const MAX_DIFF_LINE_LEN = 160;
const MAX_EVENTS = 30;
const TEXT_LIMIT = 300; // recortamos los textos largos (resúmenes, comandos...)
let nextEventSeq = 1;

/** El nombre de la carpeta del proyecto ("C:\\Users\\yo\\Notch" → "Notch"), sea Windows o no. */
function projectName(cwd, fallback = 'Claude Code') {
  const parts = String(cwd || '').split(/[\\/]+/).filter(Boolean);
  return parts.at(-1) || fallback;
}

/** Una ruta relativa al proyecto si está dentro de él ("C:\\p\\src\\a.js" → "src/a.js"). */
function relativePath(filePath, cwd) {
  const file = String(filePath || '').replace(/\\/g, '/');
  const base = String(cwd || '').replace(/\\/g, '/').replace(/\/+$/, '');
  if (base && file.toLowerCase().startsWith(`${base.toLowerCase()}/`)) return file.slice(base.length + 1);
  return file;
}

/** Corta un texto a `max` caracteres (con "…") y lo deja en una sola línea si oneLine. */
function clip(text, max = TEXT_LIMIT, { oneLine = false } = {}) {
  let value = String(text ?? '');
  if (oneLine) value = value.replace(/\s+/g, ' ').trim();
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

/** ¿En qué paso está con esta herramienta? 'read' | 'edit' | 'test' | null */
function stepOf(toolName, input = {}) {
  if (READ_TOOLS.has(toolName)) return 'read';
  if (EDIT_TOOLS.has(toolName)) return 'edit';
  if (SHELL_TOOLS.has(toolName)) {
    const command = String(input.command || '');
    if (TEST_RE.test(command) || BUILD_RE.test(command)) return 'test';
  }
  return null;
}

/**
 * Qué está haciendo, para la isla: un verbo ("Editando"), sobre qué ("app.js")
 * y el detalle completo (el comando exacto, la ruta...).
 */
function describeTool(toolName, input = {}, cwd = '') {
  const name = String(toolName || '');
  if (SHELL_TOOLS.has(name)) {
    const command = String(input.command || '');
    const verb = TEST_RE.test(command) ? 'Probando' : BUILD_RE.test(command) ? 'Compilando' : 'Ejecutando';
    return { verb, target: clip(command, 80, { oneLine: true }), detail: clip(command, 2000) };
  }
  if (EDIT_TOOLS.has(name) || name === 'Read' || name === 'NotebookRead') {
    const file = relativePath(input.file_path || input.notebook_path || input.path || '', cwd);
    const verb = name === 'Write' ? 'Creando' : EDIT_TOOLS.has(name) ? 'Editando' : 'Leyendo';
    return { verb, target: clip(file.split('/').at(-1), 60), detail: clip(file, 500) };
  }
  if (name === 'Grep' || name === 'Glob') {
    return { verb: 'Buscando', target: clip(input.pattern, 60, { oneLine: true }), detail: clip(input.pattern, 500) };
  }
  if (name === 'WebFetch') {
    let host = String(input.url || '');
    try {
      host = new URL(host).host;
    } catch {
      // si no es una URL válida, enseñamos el texto tal cual
    }
    return { verb: 'Leyendo web', target: clip(host, 60), detail: clip(input.url, 500) };
  }
  if (name === 'WebSearch') return { verb: 'Buscando', target: clip(input.query, 60, { oneLine: true }), detail: clip(input.query, 500) };
  if (name === 'Task' || name === 'Agent') {
    return { verb: 'Delegando', target: clip(input.description, 60, { oneLine: true }), detail: clip(input.prompt || input.description, 500) };
  }
  if (name === 'AskUserQuestion') return { verb: 'Pregunta', target: '', detail: '' };
  if (name === 'ExitPlanMode') return { verb: 'Plan listo', target: '', detail: '' };
  if (name.startsWith('mcp__')) {
    const [, server = '', tool = ''] = name.split('__');
    return { verb: 'Usando', target: clip(`${server} · ${tool}`, 60), detail: clip(JSON.stringify(input), 500) };
  }
  return { verb: 'Usando', target: clip(name, 60), detail: clip(JSON.stringify(input), 500) };
}

/** Lo que vas a aprobar, entero: el comando, la ruta o los datos (nunca resumido como en la isla). */
function permissionText(toolName, input = {}, cwd = '') {
  const name = String(toolName || '');
  if (SHELL_TOOLS.has(name)) return String(input.command || '');
  if (EDIT_TOOLS.has(name) || name === 'Read' || name === 'NotebookRead') return relativePath(input.file_path || input.notebook_path || input.path || '', cwd);
  if (name === 'WebFetch') return String(input.url || '');
  if (name === 'WebSearch') return String(input.query || '');
  if (name === 'Grep' || name === 'Glob') return String(input.pattern || '');
  if (name === 'Task' || name === 'Agent') return String(input.prompt || input.description || '');
  return Object.keys(input).length ? JSON.stringify(input, null, 1) : '';
}

/** Extrae un diff compacto y acotado desde herramientas de edición/escritura. */
function diffPair(oldText, newText) {
  const before = String(oldText ?? '').replace(/\r\n/g, '\n').split('\n');
  const after = String(newText ?? '').replace(/\r\n/g, '\n').split('\n');
  if (before.length === 1 && before[0] === '') before.length = 0;
  if (after.length === 1 && after[0] === '') after.length = 0;
  let head = 0;
  while (head < before.length && head < after.length && before[head] === after[head]) head++;
  let tail = 0;
  while (
    tail < before.length - head &&
    tail < after.length - head &&
    before[before.length - 1 - tail] === after[after.length - 1 - tail]
  ) {
    tail++;
  }
  const delLines = before.slice(head, before.length - tail);
  const addLines = after.slice(head, after.length - tail);
  const ctx = head > 0 ? before[head - 1] : null;
  return { ctx, delLines, addLines };
}

function extractDiff(toolName, input = {}, cwd = '') {
  const name = String(toolName || '');
  if (!EDIT_TOOLS.has(name)) return null;
  const relPath = relativePath(input.file_path || input.notebook_path || input.path || '', cwd);
  if (!relPath) return null;
  const file = relPath.split('/').at(-1) || relPath;
  const rawExt = file.includes('.') ? file.split('.').at(-1) : 'TXT';
  const ext = (rawExt || 'TXT').toUpperCase().slice(0, 5);

  const pairs = [];
  if (name === 'Write') {
    const content = input.content ?? input.Content ?? input.CodeContent ?? input.Text ?? input.text ?? '';
    if (content) pairs.push(['', content]);
  } else if (name === 'MultiEdit') {
    const list = Array.isArray(input.edits)
      ? input.edits
      : Array.isArray(input.ReplacementChunks)
        ? input.ReplacementChunks
        : Array.isArray(input.chunks)
          ? input.chunks
          : Array.isArray(input.Edits)
            ? input.Edits
            : [];
    for (const chunk of list) {
      if (!chunk || typeof chunk !== 'object') continue;
      const o = chunk.old_string ?? chunk.TargetContent ?? chunk.Target ?? chunk.oldString ?? chunk.OldString ?? '';
      const n = chunk.new_string ?? chunk.ReplacementContent ?? chunk.Replacement ?? chunk.newString ?? chunk.NewString ?? '';
      if (o || n) pairs.push([o, n]);
    }
  } else {
    const o = input.old_string ?? input.Target ?? input.TargetContent ?? input.oldString ?? input.OldString ?? '';
    const n = input.new_string ?? input.Replacement ?? input.ReplacementContent ?? input.newString ?? input.NewString ?? '';
    if (o || n) pairs.push([o, n]);
  }

  if (!pairs.length) return null;
  let added = 0;
  let removed = 0;
  const lines = [];
  for (let i = 0; i < pairs.length; i++) {
    const { ctx, delLines, addLines } = diffPair(pairs[i][0], pairs[i][1]);
    removed += delLines.length;
    added += addLines.length;
    if (lines.length >= MAX_DIFF_LINES) continue;
    if (i === 0 && ctx !== null && ctx.trim() && lines.length + 1 < MAX_DIFF_LINES) {
      lines.push({ kind: 'ctx', text: clip(ctx, MAX_DIFF_LINE_LEN) });
    }
    const remaining = MAX_DIFF_LINES - lines.length;
    if (remaining <= 0) continue;
    let delTake = delLines.length;
    let addTake = addLines.length;
    if (delTake + addTake > remaining) {
      delTake = delTake === 0 ? 0 : Math.min(delTake, Math.max(1, Math.floor(remaining / 2)));
      addTake = Math.min(addTake, remaining - delTake);
      if (delTake + addTake < remaining && delTake < delLines.length) {
        delTake = Math.min(delLines.length, remaining - addTake);
      }
    }
    for (const text of delLines.slice(0, delTake)) {
      lines.push({ kind: 'del', text: clip(text, MAX_DIFF_LINE_LEN) });
    }
    for (const text of addLines.slice(0, addTake)) {
      lines.push({ kind: 'add', text: clip(text, MAX_DIFF_LINE_LEN) });
    }
  }
  if (!lines.length && !added && !removed) return null;
  return {
    file: clip(file, 48),
    path: clip(relPath, 160),
    ext,
    added,
    removed,
    // cambios que no caben en la tarjeta: se dice cuántos, para no aprobar creyendo que era todo
    hidden: Math.max(0, added + removed - lines.filter((line) => line.kind !== 'ctx').length),
    lines,
  };
}

/**
 * El número de línea de cada renglón del cambio, si la herramienta lo cuenta al terminar (Claude Code manda
 * `structuredPatch` con dónde empieza cada trozo). Si no viene, el cambio se queda sin números.
 */
function numberLines(diff, patch) {
  if (!diff || !Array.isArray(patch)) return diff;
  const rows = [];
  for (const hunk of patch) {
    let before = Number(hunk?.oldStart), after = Number(hunk?.newStart);
    if (!Number.isFinite(before) || !Number.isFinite(after) || !Array.isArray(hunk.lines)) continue;
    for (const raw of hunk.lines) {
      const line = String(raw), kind = line[0] === '+' ? 'add' : line[0] === '-' ? 'del' : line[0] === ' ' ? 'ctx' : '';
      if (!kind) continue; // «\\ No newline at end of file»
      rows.push({ kind, text: clip(line.slice(1).replace(/\r$/, ''), MAX_DIFF_LINE_LEN), n: kind === 'del' ? before : after });
      if (kind !== 'add') before += 1;
      if (kind !== 'del') after += 1;
    }
  }
  let at = 0;
  for (const line of diff.lines) {
    const found = rows.findIndex((row, i) => i >= at && row.kind === line.kind && row.text === line.text);
    if (found < 0) continue;
    line.n = rows[found].n;
    at = found + 1;
  }
  return diff;
}

/** Las líneas de error interesantes de una compilación que falló (máximo 3). */
function errorLines(text) {
  return String(text || '')
    .split(/\r?\n/)
    .slice(1) // la primera es "Exit code N"
    .map((line) => line.trim())
    .filter((line) => /error|failed|fail\b|cannot|not found|✗|ERR!/i.test(line))
    .slice(0, MAX_ERROR_LINES)
    .map((line) => clip(line, 160));
}

/** Una sesión nueva (o reiniciada) con todo vacío. */
function createSession(payload, source = 'claude') {
  return {
    id: String(payload.session_id || ''),
    source,
    cwd: String(payload.cwd || ''),
    project: projectName(payload.cwd, source === 'agy' ? 'Antigravity' : 'Claude Code'),
    model: typeof payload.model === 'string' ? payload.model : '',
    mode: typeof payload.permission_mode === 'string' ? payload.permission_mode : '',
    status: 'idle', // 'idle' | 'working' | 'waiting' | 'done' | 'error'
    task: '', // lo que le pediste (la primera línea)
    startedAt: 0, // cuándo empezó el turno actual (para el cronómetro)
    endedAt: 0,
    tool: null, // { name, verb, target, detail } lo que hace ahora mismo
    diff: null, // { file, path, ext, added, removed, lines } última edición
    diffs: [], // historial de diffs por archivo en el turno actual
    events: [], // cronología de acciones en vivo del turno actual
    step: null, // 'read' | 'edit' | 'test' | 'done'
    steps: { read: false, edit: false, test: false },
    files: [], // archivos que cambió en este turno (relativos al proyecto)
    fileCount: 0,
    tests: null, // null | 'passed' | 'failed'
    build: null, // null | 'passed' | 'failed'
    errors: [], // líneas de error de la compilación que falló
    summary: '', // su último mensaje al terminar
    error: null, // { type, text } si se paró por un error de la API
    updatedAt: Date.now(),
  };
}

/** Empieza un turno: todo lo del turno anterior se borra. */
function startTurn(session, prompt, now) {
  Object.assign(session, {
    status: 'working',
    task: clip(String(prompt || '').split(/\r?\n/).find((line) => line.trim()) || '', 120, { oneLine: true }),
    startedAt: now,
    endedAt: 0,
    tool: null,
    diff: null,
    diffs: [],
    events: [],
    step: null,
    steps: { read: false, edit: false, test: false },
    files: [],
    fileCount: 0,
    tests: null,
    build: null,
    errors: [],
    summary: '',
    error: null,
  });
}

function upsertDiff(session, diff) {
  if (!diff) return;
  session.diff = diff;
  if (!Array.isArray(session.diffs)) session.diffs = [];
  const key = String(diff.path || diff.file || '').toLowerCase();
  session.diffs = session.diffs.filter((item) => String(item.path || item.file || '').toLowerCase() !== key);
  session.diffs.unshift(diff);
  if (session.diffs.length > MAX_FILES) session.diffs.length = MAX_FILES;
}

function eventKindOf(toolName, input = {}) {
  if (EDIT_TOOLS.has(toolName)) return 'edit';
  if (SHELL_TOOLS.has(toolName)) return stepOf(toolName, input) === 'test' ? 'test' : 'cmd';
  if (READ_TOOLS.has(toolName)) return 'read';
  if (toolName === 'Task' || toolName === 'Agent') return 'agent';
  if (toolName === 'AskUserQuestion') return 'question';
  if (toolName === 'ExitPlanMode') return 'plan';
  return 'tool';
}

function pushEvent(session, entry) {
  if (!Array.isArray(session.events)) session.events = [];
  const event = { id: `e${nextEventSeq++}`, ...entry };
  session.events.push(event);
  if (session.events.length > MAX_EVENTS) {
    session.events.splice(0, session.events.length - MAX_EVENTS);
  }
  return event;
}

function findLastActiveEvent(session, toolName) {
  if (!Array.isArray(session.events)) return null;
  for (let i = session.events.length - 1; i >= 0; i--) {
    const item = session.events[i];
    if (item.status !== 'running' && item.status !== 'waiting') continue;
    if (!toolName || item.tool === toolName) return item;
  }
  return null;
}

/** Mensajes de StopFailure (error de la API) en español. */
const STOP_ERRORS = {
  rate_limit: 'Límite de uso alcanzado',
  overloaded: 'Los servidores de Claude están saturados',
  authentication_failed: 'Hay que volver a iniciar sesión',
  oauth_org_not_allowed: 'Tu organización no permite este acceso',
  account_on_hold: 'Tu cuenta está en pausa',
  billing_error: 'Problema con la facturación',
  invalid_request: 'Petición no válida',
  model_not_found: 'Ese modelo no existe',
  server_error: 'Error del servidor de Claude',
  max_output_tokens: 'La respuesta era demasiado larga',
  cloud_credential_error: 'Error con las credenciales de la nube',
};

/**
 * Aplica un evento a la sesión (la cambia) y dice qué hacer después.
 * @returns {{ hold?: 'permission'|'question'|'plan', notice?: object }}
 *   hold: este evento espera tu respuesta (la isla enseña la tarjeta)
 *   notice: un aviso para el centro de avisos
 */
function applyEvent(session, payload, now = Date.now()) {
  const event = String(payload.hook_event_name || '');
  const toolName = String(payload.tool_name || '');
  const input = payload.tool_input && typeof payload.tool_input === 'object' ? payload.tool_input : {};
  const agentName = session.source === 'agy' ? 'Antigravity' : 'Claude';
  session.updatedAt = now;
  if (typeof payload.permission_mode === 'string') session.mode = payload.permission_mode;
  if (typeof payload.model === 'string' && payload.model) session.model = payload.model;
  if (payload.cwd) {
    session.cwd = String(payload.cwd);
    session.project = projectName(payload.cwd, session.source === 'agy' ? 'Antigravity' : 'Claude Code');
  }

  switch (event) {
    case 'SessionStart':
      if (typeof payload.model === 'string') session.model = payload.model;
      if (session.status !== 'working') session.status = 'idle';
      return {};

    case 'UserPromptSubmit':
      startTurn(session, payload.prompt, now);
      return {};

    case 'PreToolUse': {
      // Si no vimos el principio del turno (Notch arrancó después), lo empezamos aquí.
      if (session.status !== 'working' && session.status !== 'waiting') startTurn(session, '', now);
      session.status = 'working';
      const toolInfo = describeTool(toolName, input, session.cwd);
      session.tool = { name: toolName, ...toolInfo };
      let diff = null;
      if (EDIT_TOOLS.has(toolName)) {
        diff = extractDiff(toolName, input, session.cwd);
        if (diff) upsertDiff(session, diff);
      }
      const step = stepOf(toolName, input);
      if (step) {
        session.step = step;
        session.steps[step] = true;
      }
      const targetText = clip(toolInfo.target || toolName, 100, { oneLine: true });
      const detailText = clip(toolInfo.detail || '', 200, { oneLine: true });
      const last = Array.isArray(session.events) ? session.events.at(-1) : null;
      if (last && (last.status === 'running' || last.status === 'waiting') && last.tool === toolName && last.target === targetText) {
        Object.assign(last, {
          at: now,
          kind: eventKindOf(toolName, input),
          verb: toolInfo.verb,
          detail: detailText,
          status: 'running',
          ...(diff ? { file: diff.file, added: diff.added, removed: diff.removed } : {}),
        });
      } else {
        pushEvent(session, {
          at: now,
          kind: eventKindOf(toolName, input),
          tool: toolName,
          verb: toolInfo.verb,
          target: targetText,
          detail: detailText,
          status: 'running',
          ...(diff ? { file: diff.file, added: diff.added, removed: diff.removed } : {}),
        });
      }
      if (toolName === 'AskUserQuestion' && Array.isArray(input.questions) && input.questions.length) {
        session.status = 'waiting';
        const lastEv = findLastActiveEvent(session, toolName);
        if (lastEv) lastEv.status = 'waiting';
        return { hold: 'question' };
      }
      if (toolName === 'ExitPlanMode') {
        session.status = 'waiting';
        const lastEv = findLastActiveEvent(session, toolName);
        if (lastEv) lastEv.status = 'waiting';
        return { hold: 'plan' };
      }
      return {};
    }

    case 'PermissionRequest': {
      if (session.status !== 'working' && session.status !== 'waiting') startTurn(session, '', now);
      session.status = 'waiting';
      const toolInfo = describeTool(toolName, input, session.cwd);
      session.tool = { name: toolName, ...toolInfo };
      let diff = null;
      if (EDIT_TOOLS.has(toolName)) {
        diff = extractDiff(toolName, input, session.cwd);
        if (diff) upsertDiff(session, diff);
      }
      const step = stepOf(toolName, input);
      if (step) {
        session.step = step;
        session.steps[step] = true;
      }
      const targetText = clip(toolInfo.target || toolName, 100, { oneLine: true });
      const detailText = clip(toolInfo.detail || '', 200, { oneLine: true });
      const activeEv = findLastActiveEvent(session, toolName);
      if (activeEv) {
        Object.assign(activeEv, {
          at: now,
          status: 'waiting',
          verb: toolInfo.verb,
          target: targetText,
          detail: detailText,
          ...(diff ? { file: diff.file, added: diff.added, removed: diff.removed } : {}),
        });
      } else {
        pushEvent(session, {
          at: now,
          kind: eventKindOf(toolName, input),
          tool: toolName,
          verb: toolInfo.verb,
          target: targetText,
          detail: detailText,
          status: 'waiting',
          ...(diff ? { file: diff.file, added: diff.added, removed: diff.removed } : {}),
        });
      }
      return { hold: 'permission' };
    }

    case 'PostToolUse': {
      if (session.status === 'waiting') session.status = 'working';
      let diff = null;
      if (EDIT_TOOLS.has(toolName)) {
        addFile(session, input.file_path || input.notebook_path || input.path, session.cwd);
        diff = numberLines(extractDiff(toolName, input, session.cwd), payload.tool_response?.structuredPatch);
        if (diff) upsertDiff(session, diff);
      }
      if (SHELL_TOOLS.has(toolName)) {
        const command = String(input.command || '');
        if (TEST_RE.test(command)) session.tests = 'passed';
        else if (BUILD_RE.test(command)) {
          session.build = 'passed';
          session.errors = [];
        }
      }
      const activeEv = findLastActiveEvent(session, toolName);
      if (activeEv) {
        activeEv.status = 'ok';
        activeEv.at = now;
        if (diff) {
          activeEv.file = diff.file;
          activeEv.added = diff.added;
          activeEv.removed = diff.removed;
        }
      } else if (toolName) {
        const toolInfo = describeTool(toolName, input, session.cwd);
        pushEvent(session, {
          at: now,
          kind: eventKindOf(toolName, input),
          tool: toolName,
          verb: toolInfo.verb,
          target: clip(toolInfo.target || toolName, 100, { oneLine: true }),
          detail: clip(toolInfo.detail || '', 200, { oneLine: true }),
          status: 'ok',
          ...(diff ? { file: diff.file, added: diff.added, removed: diff.removed } : {}),
        });
      }
      return {};
    }

    case 'PostToolUseFailure': {
      if (session.status === 'waiting') session.status = 'working';
      if (SHELL_TOOLS.has(toolName) && !payload.is_interrupt) {
        const command = String(input.command || '');
        if (TEST_RE.test(command)) session.tests = 'failed';
        else if (BUILD_RE.test(command)) {
          session.build = 'failed';
          session.errors = errorLines(payload.error);
        }
      }
      const errText = clip(payload.error || '', 160, { oneLine: true });
      const activeEv = findLastActiveEvent(session, toolName);
      if (activeEv) {
        activeEv.status = 'error';
        activeEv.at = now;
        if (errText) activeEv.error = errText;
      } else if (toolName) {
        const toolInfo = describeTool(toolName, input, session.cwd);
        pushEvent(session, {
          at: now,
          kind: eventKindOf(toolName, input),
          tool: toolName,
          verb: toolInfo.verb,
          target: clip(toolInfo.target || toolName, 100, { oneLine: true }),
          detail: clip(toolInfo.detail || '', 200, { oneLine: true }),
          status: 'error',
          ...(errText ? { error: errText } : {}),
        });
      }
      return {};
    }

    case 'Notification': {
      const type = String(payload.notification_type || '');
      if (type === 'permission_prompt' || type === 'agent_needs_input' || type.startsWith('elicitation')) {
        // La terminal te está preguntando algo (no pasó por Notch o ya se agotó el tiempo).
        if (session.status === 'working') session.status = 'waiting';
      }
      if (type.startsWith('quota_')) {
        return {
          notice: {
            key: `ai:quota:${session.id}`,
            kind: 'ai',
            tone: 'warning',
            title: `${agentName}: límite de uso`,
            text: clip(payload.message || 'Se alcanzó el límite de uso.', 140, { oneLine: true }),
          },
        };
      }
      return {};
    }

    case 'Stop': {
      const duration = session.startedAt ? now - session.startedAt : 0;
      const summary = clip(payload.last_assistant_message || '', TEXT_LIMIT, { oneLine: true });
      Object.assign(session, {
        status: 'done',
        step: 'done',
        endedAt: now,
        tool: null,
        summary,
      });
      if (Array.isArray(session.events)) {
        for (const item of session.events) {
          if (item.status === 'running' || item.status === 'waiting') item.status = 'ok';
        }
      }
      pushEvent(session, {
        at: now,
        kind: 'done',
        tool: '',
        verb: 'Completado',
        target: clip(summary || 'Turno completado', 140, { oneLine: true }),
        detail: summary,
        status: 'ok',
      });
      // Avisamos solo de los turnos largos (o con fallos): los cortos los ves en la isla.
      const failed = session.tests === 'failed' || session.build === 'failed';
      if (duration < 20 * 1000 && !failed) return {};
      return {
        notice: {
          key: `ai:done:${session.id}`,
          kind: 'ai',
          tone: failed ? 'danger' : 'success',
          title: `${agentName} terminó · ${session.project}`,
          text: failed
            ? session.tests === 'failed'
              ? 'Los tests fallan'
              : 'La compilación tiene errores'
            : clip(session.summary || 'Listo', 140, { oneLine: true }),
        },
      };
    }

    case 'StopFailure': {
      const type = String(payload.error || 'unknown');
      const text =
        STOP_ERRORS[type] ||
        (session.source === 'agy' && type !== 'unknown' ? clip(type, 140, { oneLine: true }) : 'Error de la API');
      Object.assign(session, { status: 'error', endedAt: now, tool: null, error: { type, text } });
      if (Array.isArray(session.events)) {
        for (const item of session.events) {
          if (item.status === 'running') item.status = 'error';
        }
      }
      pushEvent(session, {
        at: now,
        kind: 'error',
        tool: '',
        verb: 'Error',
        target: text,
        detail: text,
        status: 'error',
      });
      return {
        notice: {
          key: `ai:error:${session.id}`,
          kind: 'ai',
          tone: 'danger',
          title: `${agentName} se detuvo · ${session.project}`,
          text,
          alert: true,
        },
      };
    }

    default:
      return {};
  }
}

function addFile(session, filePath, cwd) {
  if (!filePath) return;
  const file = relativePath(filePath, cwd);
  if (session.files.includes(file)) return;
  session.files.unshift(file);
  session.fileCount += 1;
  if (session.files.length > MAX_FILES) session.files.length = MAX_FILES;
}

// -----------------------------------------------------------------------------
// Decisiones (permisos, preguntas y planes)
// -----------------------------------------------------------------------------

/** "Permitir siempre": la regla que propone Claude Code, en corto ("npm test"). */
function alwaysLabel(suggestions) {
  if (!Array.isArray(suggestions)) return '';
  for (const suggestion of suggestions) {
    if (suggestion?.type === 'addRules' && suggestion.behavior === 'allow' && Array.isArray(suggestion.rules)) {
      const rule = suggestion.rules[0];
      // "domain:lrclib.net" (reglas de WebFetch) → "lrclib.net"
      if (rule) return clip(String(rule.ruleContent || rule.toolName || '').replace(/^domain:/, ''), 60, { oneLine: true });
    }
    if (suggestion?.type === 'setMode' && suggestion.mode === 'acceptEdits') return 'aceptar ediciones';
    if (suggestion?.type === 'addDirectories') return 'esta carpeta';
  }
  return '';
}

/** Lo que enseña la tarjeta de la isla para una decisión pendiente. */
function describeDecision(kind, payload, session) {
  const toolName = String(payload.tool_name || '');
  const input = payload.tool_input && typeof payload.tool_input === 'object' ? payload.tool_input : {};
  const base = {
    kind,
    sessionId: session.id,
    source: session.source,
    project: session.project,
    tool: toolName,
  };
  if (kind === 'permission') {
    const info = describeTool(toolName, input, session.cwd);
    const label = alwaysLabel(payload.permission_suggestions);
    const diff = EDIT_TOOLS.has(toolName) ? extractDiff(toolName, input, session.cwd) : null;
    const full = permissionText(toolName, input, session.cwd);
    return {
      ...base,
      verb: info.verb,
      detail: clip(full, PERMISSION_LIMIT) || toolName,
      cut: full.length > PERMISSION_LIMIT, // demasiado largo hasta para leerlo aquí: se responde en la terminal
      description: clip(input.description || '', 160, { oneLine: true }),
      diff,
      canAlways: Boolean(label),
      alwaysLabel: label,
    };
  }
  if (kind === 'question') {
    const questions = (Array.isArray(input.questions) ? input.questions : []).slice(0, 4).map((question) => ({
      question: clip(question?.question, 300),
      header: clip(question?.header, 24, { oneLine: true }),
      multiSelect: question?.multiSelect === true,
      options: (Array.isArray(question?.options) ? question.options : []).slice(0, 6).map((option) => ({
        label: clip(option?.label, 80, { oneLine: true }),
        description: clip(option?.description, 160, { oneLine: true }),
      })),
    }));
    return { ...base, questions };
  }
  // plan
  return { ...base, plan: clip(input.plan || '', 6000) };
}

function preToolUse(output) {
  return { hookSpecificOutput: { hookEventName: 'PreToolUse', ...output } };
}

/**
 * La respuesta HTTP para Claude Code. null = sin decisión: Claude Code sigue
 * como siempre y te pregunta en la terminal.
 * @param {'permission'|'question'|'plan'} kind
 * @param {object} payload  el JSON que mandó Claude Code
 * @param {string} decision 'allow' | 'always' | 'deny' | 'answer' | 'approve' | 'reject' | 'terminal'
 * @param {object} [data]   en las preguntas: { answers: { "pregunta": "respuesta" } }
 */
function buildResponse(kind, payload, decision, data = {}) {
  if (decision === 'terminal') return null;
  if (kind === 'permission') {
    if (decision === 'allow') {
      return {
        hookSpecificOutput: {
          hookEventName: 'PermissionRequest',
          permissionDecision: 'allow',
          decision: { behavior: 'allow' },
        },
      };
    }
    if (decision === 'always') {
      const suggestions = Array.isArray(payload.permission_suggestions) ? payload.permission_suggestions : [];
      return {
        hookSpecificOutput: {
          hookEventName: 'PermissionRequest',
          permissionDecision: 'allow',
          decision: { behavior: 'allow', updatedPermissions: suggestions },
        },
      };
    }
    if (decision === 'deny') {
      return {
        hookSpecificOutput: {
          hookEventName: 'PermissionRequest',
          permissionDecision: 'deny',
          permissionDecisionReason: 'El usuario lo denegó desde Michi.',
          decision: { behavior: 'deny', message: 'El usuario lo denegó desde Michi.' },
        },
      };
    }
    return null;
  }
  if (kind === 'question') {
    const answers = cleanAnswers(payload, data.answers);
    if (decision !== 'answer' || !answers) return null;
    // AskUserQuestion debe ejecutarse con las respuestas ya rellenadas.
    // Denegarlo para inyectar texto convierte una respuesta válida en un error
    // PreToolUse y puede hacer que Claude repita la pregunta indefinidamente.
    // Esto solo responde a la pregunta: los permisos de Bash siguen su flujo.
    return preToolUse({
      permissionDecision: 'allow',
      updatedInput: { ...payload.tool_input, answers },
    });
  }
  if (kind === 'plan') {
    if (decision === 'approve') return preToolUse({ permissionDecision: 'allow', updatedInput: { ...payload.tool_input } });
    if (decision === 'reject') {
      return preToolUse({
        permissionDecision: 'deny',
        permissionDecisionReason: 'El usuario rechazó el plan desde Michi. Sigue en modo plan y pregúntale qué cambiar.',
      });
    }
  }
  return null;
}

/**
 * Revisa las respuestas que manda la página: solo preguntas que existen y
 * textos razonables. Devuelve { "pregunta": "respuesta" } o null si falta alguna.
 * Soporta coincidencia exacta, recortada a 300 caracteres (clip), por índice o posicional.
 */
function cleanAnswers(payload, answers) {
  if (!answers || typeof answers !== 'object') return null;
  const questions = Array.isArray(payload.tool_input?.questions) ? payload.tool_input.questions : [];
  if (questions.length === 0) return null;
  const answerEntries = Object.entries(answers);
  const result = {};

  for (let i = 0; i < questions.length; i++) {
    const question = questions[i];
    const text = String(question?.question || '');
    const clipped = clip(text, 300);

    let answer =
      answers[text] ??
      answers[clipped] ??
      answers[text.trim()] ??
      answers[clipped.trim()] ??
      answers[i] ??
      answers[String(i)];

    if (answer === undefined && answerEntries[i]) {
      answer = answerEntries[i][1];
    }

    if (typeof answer !== 'string' || !answer.trim()) return null;
    result[text] = answer.trim().slice(0, 2000);
  }
  return Object.keys(result).length ? result : null;
}

/** ¿Esta herramienta de Antigravity debe pedir permiso en la isla? */
function needsAgyPermission(toolName) {
  return SHELL_TOOLS.has(toolName) || EDIT_TOOLS.has(toolName);
}

/**
 * La respuesta JSON para el hook PreToolUse de Antigravity (stdout).
 * 'allow' ejecuta sin preguntar; 'deny' bloquea; 'ask' delega a la terminal.
 */
function buildAgyResponse(kind, payload, decision) {
  if (kind !== 'permission') return {};
  if (decision === 'allow') return { decision: 'allow' };
  if (decision === 'deny') return { decision: 'deny', reason: 'El usuario lo denegó desde Michi.' };
  if (decision === 'terminal') return { decision: 'ask' };
  return null;
}

module.exports = {
  projectName,
  relativePath,
  stepOf,
  describeTool,
  extractDiff,
  numberLines,
  errorLines,
  createSession,
  applyEvent,
  describeDecision,
  cleanAnswers,
  buildResponse,
  buildAgyResponse,
  needsAgyPermission,
  alwaysLabel,
};
