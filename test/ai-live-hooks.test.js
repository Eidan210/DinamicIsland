// =============================================================================
//  test/ai-live-hooks.test.js — Hooks en vivo (Claude, Antigravity y preview)
// =============================================================================

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const logic = require('../main/ai-logic');
const { prepareStudioProfile } = require('../scripts/studio-profile.cjs');

function loadSessionsHarness({ onBroadcast } = {}) {
  const events = [];
  const notices = [];
  const cleared = [];
  const sandbox = {
    module: { exports: {} },
    console,
    process,
    Buffer,
    URL,
    require(name) {
      if (name === './ai-logic') return logic;
      if (name === './bridge') {
        return {
          sendToRenderer(channel, payload) {
            events.push({ channel, payload });
            if (channel === 'ai:state') onBroadcast?.(payload);
          },
        };
      }
      if (name === './notices') {
        return {
          addNotice: (notice) => notices.push(notice),
          clearNotice: (key) => cleared.push(key),
        };
      }
      return require(name);
    },
    setTimeout(fn, ms) {
      const timer = setTimeout(fn, ms);
      timer.unref();
      return timer;
    },
    clearTimeout,
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('../main/ai-sessions'), 'utf8'), sandbox);
  return { sessions: sandbox.module.exports, events, notices, cleared };
}

function loadServerHarness({ userData, studioPreview = false, settings = {}, fakeHttp = null } = {}) {
  const harness = loadSessionsHarness();
  const state = {
    settings: {
      ai: true,
      aiPort: 0,
      ...settings,
    },
  };
  const sandbox = {
    module: { exports: {} },
    console: { log() {}, warn() {}, error() {} },
    process,
    Buffer,
    URL,
    AbortController,
    require(name) {
      if (name === 'electron') {
        return {
          app: {
            getPath: (key) => (key === 'userData' ? userData : os.tmpdir()),
            commandLine: { hasSwitch: (flag) => flag === 'studio-preview' && studioPreview },
          },
        };
      }
      if (name === './state') return { state };
      if (name === './notices') {
        return {
          addNotice: (notice) => harness.notices.push(notice),
          clearNotice: (key) => harness.cleared.push(key),
        };
      }
      if (name === './ai-sessions') return harness.sessions;
      if (name === 'node:http' && fakeHttp) return fakeHttp;
      return require(name);
    },
    setTimeout(fn, ms) {
      const timer = setTimeout(fn, ms);
      timer.unref();
      return timer;
    },
    clearTimeout,
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('../main/ai-server'), 'utf8'), sandbox);
  return { ...harness, aiServer: sandbox.module.exports, state };
}

function postJson(port, urlPath, body, token) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: urlPath,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(data),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try {
            json = raw ? JSON.parse(raw) : null;
          } catch {}
          resolve({ status: res.statusCode, raw, json });
        });
      }
    );
    req.on('error', reject);
    req.end(data);
  });
}

test('Antigravity PostToolUse + siguiente PreInvocation en el mismo turno conserva diff, files y steps', async () => {
  const { sessions } = loadSessionsHarness();
  const prompt = '<USER_REQUEST>\nArregla el borde en app.js\n</USER_REQUEST>';

  await sessions.handleAgyEvent('PostToolUse', {
    conversationId: 'conv-keep',
    workspacePaths: ['C:\\Repo\\DinamicIsland'],
    modelName: 'gemini-3-pro',
    lastUserInput: prompt,
    toolCall: {
      name: 'default_api:edit_file',
      args: {
        Path: 'C:\\Repo\\DinamicIsland\\renderer\\app.js',
        oldString: 'const border = 1;',
        newString: 'const border = 2;\nconst radius = 14;',
      },
    },
  });

  await sessions.handleAgyEvent('PreInvocation', {
    conversationId: 'conv-keep',
    workspacePaths: ['C:\\Repo\\DinamicIsland'],
    modelName: 'gemini-3-pro',
    lastUserInput: prompt,
  });

  const [session] = sessions.getAiState().sessions;
  assert.ok(session);
  assert.equal(session.source, 'agy');
  assert.equal(session.status, 'working');
  assert.equal(session.steps.edit, true);
  assert.equal(session.fileCount, 1);
  assert.deepEqual(session.files, ['renderer/app.js']);
  assert.ok(session.diff);
  assert.equal(session.diff.file, 'app.js');
  assert.equal(session.diff.removed, 1);
  assert.equal(session.diff.added, 2);
});

test('Antigravity PreToolUse en edit_file expone diff en la decisión pendiente y decide(allow) responde allow', async () => {
  const { sessions } = loadSessionsHarness();

  const wait = sessions.handleAgyEvent('PreToolUse', {
    conversationId: 'conv-perm',
    workspacePaths: ['C:\\Repo\\DinamicIsland'],
    modelName: 'gemini-3-pro',
    lastUserInput: 'Actualiza config.js',
    toolCall: {
      name: 'edit_file',
      args: {
        Path: 'C:\\Repo\\DinamicIsland\\main\\config.js',
        Target: 'const aiPort = 47824;',
        Replacement: 'const aiPort = 47823;',
      },
    },
  });

  const state = sessions.getAiState();
  assert.equal(state.pending.length, 1);
  const [decision] = state.pending;
  assert.equal(decision.kind, 'permission');
  assert.equal(decision.source, 'agy');
  assert.ok(decision.diff);
  assert.equal(decision.diff.file, 'config.js');
  assert.equal(decision.diff.added, 1);
  assert.equal(decision.diff.removed, 1);
  assert.equal(state.sessions[0].status, 'waiting');
  assert.equal(state.sessions[0].steps.edit, true);
  assert.ok(state.sessions[0].diff);

  assert.equal(sessions.decide(decision.id, 'allow'), true);
  assert.deepEqual(await wait, { decision: 'allow' });
  assert.equal(sessions.getAiState().sessions[0].status, 'working');
});

test('Claude PermissionRequest en Edit extrae session.diff, marca steps.edit e incluye diff en describeDecision', () => {
  const session = logic.createSession({ session_id: 'claude-perm-edit', cwd: 'C:\\Repo\\Notch' }, 'claude');
  const payload = {
    hook_event_name: 'PermissionRequest',
    tool_name: 'Edit',
    tool_input: {
      file_path: 'C:\\Repo\\Notch\\renderer\\styles.css',
      old_string: 'color: red;',
      new_string: 'color: #34d399;',
    },
  };

  const result = logic.applyEvent(session, payload);
  assert.equal(result.hold, 'permission');
  assert.equal(session.status, 'waiting');
  assert.equal(session.steps.edit, true);
  assert.ok(session.diff);
  assert.equal(session.diff.file, 'styles.css');
  assert.equal(session.diff.ext, 'CSS');
  assert.equal(session.diff.removed, 1);
  assert.equal(session.diff.added, 1);

  const decision = logic.describeDecision('permission', payload, session);
  assert.ok(decision.diff);
  assert.equal(decision.diff.path, 'renderer/styles.css');
});

test('ai-server HTTP endpoint autentica tokens, procesa /claude y /agy y resuelve permisos en vivo', async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'notch-ai-http-'));
  const { aiServer, sessions } = loadServerHarness({ userData });
  aiServer.startAiServer();

  // Esperar a que listen() asigne el puerto efímero
  await new Promise((resolve) => {
    const check = () => {
      if (sessions.getAiState().server.listening) return resolve();
      setTimeout(check, 10);
    };
    check();
  });

  try {
    const port = sessions.getAiState().server.port;
    assert.ok(port > 0);
    const token = aiServer.getToken();

    const rejected = await postJson(port, '/claude', { session_id: 's1', hook_event_name: 'SessionStart' }, 'f'.repeat(48));
    assert.equal(rejected.status, 401);

    const startRes = await postJson(port, '/claude', { session_id: 's1', cwd: 'C:\\Work\\Notch', hook_event_name: 'SessionStart' }, token);
    assert.equal(startRes.status, 200);

    const editInput = {
      file_path: 'C:\\Work\\Notch\\main\\app.js',
      old_string: 'let ok = false;',
      new_string: 'let ok = true;',
    };
    await postJson(port, '/claude', { session_id: 's1', cwd: 'C:\\Work\\Notch', hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: editInput }, token);

    const pendingPromise = postJson(
      port,
      '/claude',
      { session_id: 's1', cwd: 'C:\\Work\\Notch', hook_event_name: 'PermissionRequest', tool_name: 'Edit', tool_input: editInput },
      token
    );
    await new Promise((r) => setTimeout(r, 30));
    const midState = sessions.getAiState();
    assert.equal(midState.pending.length, 1);
    assert.ok(midState.pending[0].diff);
    assert.equal(sessions.decide(midState.pending[0].id, 'allow'), true);

    const permRes = await pendingPromise;
    assert.equal(permRes.status, 200);
    assert.equal(permRes.json.hookSpecificOutput.permissionDecision, 'allow');

    await postJson(port, '/claude', { session_id: 's1', cwd: 'C:\\Work\\Notch', hook_event_name: 'PostToolUse', tool_name: 'Edit', tool_input: editInput }, token);

    const agyRes = await postJson(
      port,
      '/agy/PostToolUse',
      {
        conversationId: 'agy-1',
        workspacePaths: ['C:\\Work\\Notch'],
        toolCall: {
          name: 'write_file',
          args: { Path: 'C:\\Work\\Notch\\README.md', Content: '# Hello' },
        },
      },
      token
    );
    assert.equal(agyRes.status, 200);
    assert.deepEqual(agyRes.json, {});

    const finalState = sessions.getAiState();
    assert.equal(finalState.sessions.length, 2);
    const claudeSess = finalState.sessions.find((s) => s.id === 's1');
    const agySess = finalState.sessions.find((s) => s.id === 'agy:agy-1');
    assert.ok(claudeSess?.diff);
    assert.equal(claudeSess.fileCount, 1);
    assert.ok(agySess?.diff);
    assert.equal(agySess.fileCount, 1);
  } finally {
    aiServer.stopAiServer();
    fs.rmSync(userData, { recursive: true, force: true });
  }
});

test('studio-preview ai-server hace fallback silencioso a 47824 cuando 47823 está ocupado', () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'notch-ai-fallback-'));
  const listenPorts = [];
  const fakeHttp = {
    createServer() {
      const handlers = {};
      return {
        on(ev, fn) { handlers[ev] = fn; },
        address: () => ({ port: listenPorts.at(-1) || 0 }),
        close() {},
        closeAllConnections() {},
        listen(port, _host, cb) {
          listenPorts.push(port);
          if (port === 47823) {
            handlers.error?.(Object.assign(new Error('in use'), { code: 'EADDRINUSE' }));
            return;
          }
          cb?.();
        },
      };
    },
  };

  try {
    const { aiServer, sessions, notices } = loadServerHarness({
      userData,
      studioPreview: true,
      settings: { ai: true, aiPort: 47823 },
      fakeHttp,
    });
    aiServer.startAiServer();

    assert.deepEqual(listenPorts, [47823, 47824]);
    assert.equal(notices.length, 0);
    assert.equal(sessions.getAiState().server.listening, true);
    assert.equal(sessions.getAiState().server.port, 47824);
    const agyCmd = fs.readFileSync(path.join(userData, 'agy-hook.cmd'), 'utf8');
    assert.ok(agyCmd.includes('http://127.0.0.1:47824/agy/%EVENT%'));
  } finally {
    fs.rmSync(userData, { recursive: true, force: true });
  }
});

test('preview-studio sincroniza token del perfil principal, usa 47823 por defecto y migra 47824 -> 47823', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'notch-studio-sync-'));
  try {
    const rootDir = path.join(__dirname, '..');
    const appData = path.join(tmp, 'AppData');
    const primaryDir = path.join(appData, 'notch');
    fs.mkdirSync(primaryDir, { recursive: true });
    const expectedToken = 'ab'.repeat(24);
    fs.writeFileSync(path.join(primaryDir, 'ai-token.txt'), `${expectedToken}\n`, 'utf8');

    const profile1 = path.join(tmp, 'profile-fresh');
    const res1 = prepareStudioProfile({ rootDir, profile: profile1, appData });
    assert.equal(res1.syncedToken, true);
    assert.equal(fs.readFileSync(path.join(profile1, 'ai-token.txt'), 'utf8').trim(), expectedToken);
    const createdSettings = JSON.parse(fs.readFileSync(path.join(profile1, 'config', 'settings.json'), 'utf8'));
    assert.equal(createdSettings.aiPort, 47823);

    const profile2 = path.join(tmp, 'profile-legacy');
    fs.mkdirSync(path.join(profile2, 'config'), { recursive: true });
    fs.writeFileSync(path.join(profile2, 'ai-token.txt'), 'cd'.repeat(24), 'utf8');
    fs.writeFileSync(
      path.join(profile2, 'config', 'settings.json'),
      JSON.stringify({ aiPort: 47824, theme: 'light', scale: 110 }, null, 2)
    );
    const res2 = prepareStudioProfile({ rootDir, profile: profile2, appData });
    assert.equal(res2.migratedPort, true);
    assert.equal(fs.readFileSync(path.join(profile2, 'ai-token.txt'), 'utf8').trim(), expectedToken);
    const migratedSettings = JSON.parse(fs.readFileSync(path.join(profile2, 'config', 'settings.json'), 'utf8'));
    assert.equal(migratedSettings.aiPort, 47823);
    assert.equal(migratedSettings.theme, 'light');
    assert.equal(migratedSettings.scale, 110);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('preview-studio arranca main.js de forma incondicional (sin require.main === module en Electron)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'preview-studio.cjs'), 'utf8');
  assert.doesNotMatch(src, /require\.main\s*===\s*module/);
  assert.match(src, /require\(['"]\.\.\/main\.js['"]\)/);
  assert.match(src, /require\(['"]\.\/studio-profile\.cjs['"]\)/);
});

test('ai-logic mantiene diffs por archivo balanceados (max 12) y cronología en vivo sin duplicar Pre+Post', () => {
  const session = logic.createSession({ session_id: 'live-timeline', cwd: 'C:\\Repo\\Notch' }, 'claude');
  logic.applyEvent(session, { hook_event_name: 'UserPromptSubmit', prompt: 'Edita dos archivos y prueba' }, 1000);

  logic.applyEvent(session, {
    hook_event_name: 'PreToolUse',
    tool_name: 'Read',
    tool_input: { file_path: 'C:\\Repo\\Notch\\README.md' },
  }, 1100);
  assert.equal(session.events.length, 1);
  assert.equal(session.events[0].status, 'running');

  logic.applyEvent(session, {
    hook_event_name: 'PostToolUse',
    tool_name: 'Read',
    tool_input: { file_path: 'C:\\Repo\\Notch\\README.md' },
  }, 1200);
  assert.equal(session.events.length, 1);
  assert.equal(session.events[0].status, 'ok');

  for (let i = 1; i <= 14; i++) {
    logic.applyEvent(session, {
      hook_event_name: 'PostToolUse',
      tool_name: 'Edit',
      tool_input: {
        file_path: `C:\\Repo\\Notch\\src\\file${i}.js`,
        old_string: `const v = ${i};`,
        new_string: `const v = ${i + 100};`,
      },
    }, 1300 + i);
  }
  assert.equal(session.diffs.length, 12);
  assert.equal(session.diffs[0].file, 'file14.js');

  logic.applyEvent(session, { hook_event_name: 'Stop', last_assistant_message: 'Todo listo' }, 2000);
  assert.equal(session.events.at(-1).kind, 'done');
  assert.equal(session.events.at(-1).target, 'Todo listo');

  logic.applyEvent(session, { hook_event_name: 'UserPromptSubmit', prompt: 'Siguiente turno' }, 2500);
  assert.deepEqual(session.diffs, []);
  assert.deepEqual(session.events, []);
});

test('CSS y HTML corrigen bordes superiores de luces, mascota en #decision y scroll/hover en sesiones', () => {
  const shellCss = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'redesign-shell.css'), 'utf8');
  const sectionsCss = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'redesign-sections.css'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'index.html'), 'utf8');

  assert.match(shellCss, /\[data-effect="agent"\]/);
  assert.match(shellCss, /\.light-agent\s*\{[^}]*padding:\s*0\s+1\.5px\s+1\.5px\s+1\.5px;[^}]*clip-path:\s*inset\(12px\s+0\s+0\s+0\);/);
  assert.match(shellCss, /\.light-edge\s*\{[^}]*clip-path:\s*inset\(12px\s+0\s+0\s+0\);/);
  assert.match(sectionsCss, /\.panel\s+\.session:hover\s*\{[^}]*transform:\s*none;/);
  assert.match(sectionsCss, /\.panel\s+\.session-stage-code\s*\{[^}]*overflow:\s*auto;/);
  assert.match(html, /id="decision-clawd-stage"/);
});

test('Antigravity PreToolUse waiting -> decide(allow) -> PostToolUse no duplica evento waiting en session.events', async () => {
  const { sessions } = loadSessionsHarness();
  const editPayload = {
    conversationId: 'conv-no-dup-waiting',
    workspacePaths: ['C:\\Repo\\DinamicIsland'],
    modelName: 'gemini-3-pro',
    lastUserInput: 'Actualiza config.js',
    toolCall: {
      name: 'edit_file',
      args: {
        Path: 'C:\\Repo\\DinamicIsland\\main\\config.js',
        Target: 'const aiPort = 47824;',
        Replacement: 'const aiPort = 47823;',
      },
    },
  };

  const wait = sessions.handleAgyEvent('PreToolUse', editPayload);
  const mid = sessions.getAiState();
  assert.equal(mid.pending.length, 1);
  assert.equal(mid.sessions[0].events.length, 1);
  assert.equal(mid.sessions[0].events[0].status, 'waiting');

  assert.equal(sessions.decide(mid.pending[0].id, 'allow'), true);
  assert.deepEqual(await wait, { decision: 'allow' });

  await sessions.handleAgyEvent('PostToolUse', editPayload);
  const after = sessions.getAiState();
  assert.equal(after.sessions[0].events.length, 1);
  assert.equal(after.sessions[0].events[0].status, 'ok');
  assert.equal(after.sessions[0].events.some((ev) => ev.status === 'waiting'), false);
});
