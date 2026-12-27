// =============================================================================
//  main/ai-server.js — El servidor local que escucha a Claude Code y Antigravity
// -----------------------------------------------------------------------------
//  Claude Code puede mandar sus eventos ("hooks" de tipo http) a una URL, y
//  Antigravity (agy) los suyos con un hook de comando (curl.exe). Notch abre un
//  servidor pequeño SOLO en tu PC (127.0.0.1:47823) para recibirlos:
//    POST /claude        eventos de Claude Code (el JSON de cada hook)
//    POST /agy/<evento>  eventos de Antigravity (estado en vivo y permisos)
//    POST /activity      actividades en vivo («michi-actividad», Premium)
//    POST /notice        avisos de tus scripts y plugins («michi-aviso», Premium)
//    GET  /health        para comprobar que Notch está escuchando
//
//  Seguridad:
//    • Solo escucha en 127.0.0.1: nadie de fuera de tu PC puede conectarse.
//    • Cada petición debe traer "Authorization: Bearer <token>". El token se
//      crea al azar la primera vez y se guarda en tu carpeta de datos
//      (ai-token.txt). Sin él, todo se rechaza.
//    • Rechaza peticiones de navegadores (cabecera Origin) y con un Host que
//      no sea el nuestro (protege de páginas web maliciosas).
//    • Máximo 1 MB por petición.
//
//  Notch no se conecta a ningún sitio: solo recibe lo que Claude Code o agy mandan.
// =============================================================================

'use strict';

const { app } = require('electron');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { state } = require('./state');
const { addNotice, clearNotice } = require('./notices');
const sessions = require('./ai-sessions');

const MAX_BODY = 1024 * 1024; // 1 MB
const TOKEN_FILE = 'ai-token.txt';
const AGY_SCRIPT_FILE = 'agy-hook.cmd';
const ACTIVITY_SCRIPT_FILE = 'michi-actividad.ps1';
const ACTIVITY_CMD_FILE = 'michi-actividad.cmd';
const NOTICE_SCRIPT_FILE = 'michi-aviso.ps1';
const NOTICE_CMD_FILE = 'michi-aviso.cmd';
const AGY_PERMISSION_MATCHER =
  'run_command|write_file|write_to_file|edit_file|multi_edit_file|replace_file_content|multi_replace_file_content|replace';

let server = null;
let token = null;
let activePort = 0;

/** El token (lo crea la primera vez). */
function getToken() {
  if (token) return token;
  const filePath = path.join(app.getPath('userData'), TOKEN_FILE);
  try {
    const saved = fs.readFileSync(filePath, 'utf8').trim();
    if (/^[a-f0-9]{48}$/.test(saved)) token = saved;
  } catch {
    // no existe todavía: lo creamos abajo
  }
  if (!token) {
    token = crypto.randomBytes(24).toString('hex');
    try {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, token, { encoding: 'utf8', mode: 0o600 });
    } catch (error) {
      console.warn(`[ia] No se pudo guardar el token: ${error.message}`);
    }
  }
  return token;
}

/**
 * Crea o actualiza agy-hook.cmd en %APPDATA%\notch con el puerto y el token actuales.
 * En Windows, Antigravity lanza los hooks con `cmd /c` y escapa las comillas dobles
 * como \" (que cmd.exe no desescapa). Usando este .cmd evitamos comillas en hooks.json
 * y, si Notch está cerrado, devolvemos una respuesta válida para no bloquear agy.
 */
function ensureAgyHookScript(portOverride) {
  const filePath = path.join(app.getPath('userData'), AGY_SCRIPT_FILE);
  const port = portOverride || activePort || state.settings.aiPort;
  const secret = getToken();
  const lines = [
    '@echo off',
    'setlocal',
    'set "EVENT=%~1"',
    'if "%EVENT%"=="" set "EVENT=PostToolUse"',
    'set "MAXTIME=3"',
    'if /I "%EVENT%"=="PreToolUse" set "MAXTIME=600"',
    `"%SystemRoot%\\System32\\curl.exe" -s -f --connect-timeout 1 -m %MAXTIME% -X POST -H "Content-Type: application/json" -H "Authorization: Bearer ${secret}" --data-binary @- "http://127.0.0.1:${port}/agy/%EVENT%"`,
    'if errorlevel 1 (',
    '  if /I "%EVENT%"=="PreToolUse" (',
    '    echo {"decision":"ask"}',
    '  ) else (',
    '    echo {}',
    '  )',
    ')',
    'exit /b 0',
    '',
  ];
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, lines.join('\r\n'), { encoding: 'utf8', mode: 0o600 });
  } catch (error) {
    console.warn(`[ia] No se pudo guardar ${AGY_SCRIPT_FILE}: ${error.message}`);
  }
  return filePath;
}

/**
 * Crea «michi-actividad» en %APPDATA%\notch: ejecuta un comando y lo muestra en la isla
 * mientras dura (Premium · Actividades en vivo).
 *   michi-actividad "Compilar" npm run build
 * Si Michi está cerrado, el comando se ejecuta igual.
 */
function ensureActivityScript(portOverride) {
  const dir = app.getPath('userData');
  const port = portOverride || activePort || state.settings.aiPort;
  const secret = getToken();
  const ps1 = [
    'param([Parameter(Mandatory=$true)][string]$Titulo, [Parameter(ValueFromRemainingArguments=$true)][string[]]$Comando)',
    `$url = 'http://127.0.0.1:${port}/activity'`,
    `$headers = @{ Authorization = 'Bearer ${secret}' }`,
    '$id = [guid]::NewGuid().ToString("N").Substring(0, 12)',
    '',
    '# «michi-actividad npm run build», sin nombre delante: todo es el comando.',
    'function Es-Programa($nombre) {',
    "  if ($nombre -match '^(copy|move|xcopy|robocopy)$') { return $true }",
    "  if ($nombre -match '[\\\\/:]') { return ($nombre -match '\\.(exe|cmd|bat|com)$') }",
    '  return [bool](Get-Command -Name $nombre -CommandType Application -ErrorAction SilentlyContinue)',
    '}',
    'if ($Comando -and $Titulo -notmatch "\\s" -and (Es-Programa $Titulo) -and -not (Es-Programa $Comando[0])) {',
    '  $Comando = @($Titulo) + $Comando',
    '  $Titulo = $Comando -join " "',
    '}',
    '# Las comillas de las rutas con espacios se pierden al llegar aquí: se vuelven a poner.',
    '$orden = ""',
    'if ($Comando) {',
    '  if (@($Comando).Count -eq 1) { $orden = "$($Comando[0])" }',
    `  else { $orden = ($Comando | ForEach-Object { if ($_ -match '\\s' -and $_ -notmatch '"') { '"' + ($_ -replace '(\\\\+)$', '$1$1') + '"' } else { $_ } }) -join " " }`,
    '}',
    '',
    '# robocopy dice el porcentaje de cada archivo, no el de toda la copia: se cuenta aquí.',
    `$copia = $orden -match '^\\s*(?:"(?:[^"]*[\\\\/])?robocopy(?:\\.exe)?"|(?:\\S*[\\\\/])?robocopy(?:\\.exe)?)(?:\\s|$)'`,
    '$unidad = @{ "" = 1; k = 1KB; m = 1MB; g = 1GB; t = 1TB }',
    '$archivos = 0; $total = 0; $bytes = 0; $totalBytes = 0',
    '$abierto = $false; $peso = 0; $parte = 0; $porcentajes = $false; $actual = ""; $fallo = ""',
    '',
    'function Send-Michi($estado, $codigo, $linea) {',
    '  $body = @{ id = $id; title = $Titulo; state = $estado; command = $orden; pid = $PID }',
    '  if ($null -ne $codigo) { $body.code = $codigo }',
    '  if ($linea) { $body.line = "$linea" }',
    '  if ($copia) { $body.files = $archivos; $body.filesTotal = $total; $body.bytes = [long]($bytes + $peso * $parte); $body.bytesTotal = $totalBytes }',
    '  try { Invoke-RestMethod -Uri $url -Method Post -Headers $headers -ContentType "application/json; charset=utf-8" -Body ([Text.Encoding]::UTF8.GetBytes(($body | ConvertTo-Json -Compress))) -TimeoutSec 2 | Out-Null } catch {}',
    '}',
    'Send-Michi "running" $null $null',
    '',
    '# Antes de copiar, robocopy mira cuánto hay (/L solo mira: no copia ni borra nada). Si tarda, se copia sin saberlo.',
    `if ($copia -and $orden -notmatch '[&|<>^\\r\\n]' -and $orden -notmatch '(?i)\\s/(?:l(?:\\s|$)|log|unilog|job|save|quit|mon|mot|rh)') {`,
    '  try {',
    `    $mirar = New-Object System.Diagnostics.ProcessStartInfo 'cmd.exe', ('/d /c "' + $orden + ' /L /BYTES /NJH /NFL /NDL /NC /NS /NP"')`,
    '    $mirar.UseShellExecute = $false; $mirar.RedirectStandardOutput = $true; $mirar.CreateNoWindow = $true',
    '    $mirar.WorkingDirectory = (Get-Location).ProviderPath',
    '    $proceso = [System.Diagnostics.Process]::Start($mirar)',
    '    $texto = $proceso.StandardOutput.ReadToEndAsync()',
    '    if ($proceso.WaitForExit(8000)) {',
    `      $filas = [regex]::Matches($texto.Result, ':\\s+(\\d+)\\s+(\\d+)\\s+(\\d+)\\s+(\\d+)\\s+(\\d+)\\s+(\\d+)')`,
    '      if ($filas.Count -ge 3) { $total = [long]$filas[1].Groups[2].Value; $totalBytes = [long]$filas[2].Groups[2].Value }',
    '    } else { & taskkill.exe /PID $proceso.Id /T /F 2>$null | Out-Null }',
    '  } catch {}',
    '}',
    '',
    '$codigo = 0',
    '$ultima = ""',
    '$enviada = [DateTime]::MinValue',
    'if ($orden) {',
    '  # La salida sigue en tu terminal; la isla recibe la última línea como mucho una vez por segundo.',
    '  & cmd.exe /d /c $orden 2>&1 | ForEach-Object {',
    '    $linea = "$_"',
    '    Write-Host $linea',
    '    if ($linea.Trim() -and -not $copia) { $ultima = $linea }',
    '    if ($copia) {',
    "      $f = [regex]::Match($linea, '(?i)\\t\\s*(\\d+(?:[.,]\\d+)?)\\s?([kmgt]?)\\t([^\\t]*[^\\\\\\t\\s])\\s*$')",
    "      $p = [regex]::Match($linea, '^\\s*(\\d{1,3}(?:[.,]\\d+)?)%')",
    "      if ($f.Success -and $linea -notmatch '^\\s*\\*') {",
    '        if ($abierto -and -not $porcentajes) { $archivos++; $bytes += $peso }',
    "        $peso = [double]($f.Groups[1].Value -replace ',', '.') * $unidad[$f.Groups[2].Value]",
    '        $actual = $f.Groups[3].Value; $abierto = $true; $parte = 0',
    '      }',
    '      if ($p.Success) {',
    "        $porcentajes = $true; $parte = [Math]::Min([double]1, [double]($p.Groups[1].Value -replace ',', '.') / 100)",
    '        if ($parte -ge 1) { if ($abierto) { $archivos++; $bytes += $peso }; $abierto = $false; $peso = 0; $parte = 0 }',
    '      }',
    "      if ($linea -match 'ERROR(?: \\d+ \\(0x|\\s*:)') { $fallo = $linea }",
    '      if ($actual) { $ultima = $actual }',
    '    }',
    '    if (($ultima -or $copia) -and ([DateTime]::Now - $enviada).TotalMilliseconds -ge 1000) { $enviada = [DateTime]::Now; Send-Michi "running" $null $ultima }',
    '  }',
    '  $codigo = $LASTEXITCODE',
    '}',
    'if ($abierto -and -not $porcentajes) { $archivos++; $bytes += $peso }',
    '$peso = 0',
    '# robocopy: 1 a 7 también es bien (1 = copió archivos); a partir de 8 algo no se copió.',
    'if ($codigo -eq 0 -or ($copia -and $codigo -gt 0 -and $codigo -lt 8)) { Send-Michi "done" 0 $ultima } else { if ($fallo) { $ultima = $fallo }; Send-Michi "error" $codigo $ultima }',
    'exit $codigo',
    '',
  ];
  const cmd = [
    '@echo off',
    `powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0${ACTIVITY_SCRIPT_FILE}" %*`,
    'exit /b %errorlevel%',
    '',
  ];
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, ACTIVITY_SCRIPT_FILE), ps1.join('\r\n'), { encoding: 'utf8', mode: 0o600 });
    fs.writeFileSync(path.join(dir, ACTIVITY_CMD_FILE), cmd.join('\r\n'), { encoding: 'utf8', mode: 0o600 });
  } catch (error) {
    console.warn(`[ia] No se pudo guardar ${ACTIVITY_CMD_FILE}: ${error.message}`);
  }
  return path.join(dir, ACTIVITY_CMD_FILE);
}

/**
 * Crea «michi-aviso» en %APPDATA%\notch: tus scripts y plugins muestran un aviso
 * en la isla (Premium).
 *   michi-aviso "Copia lista" "Fotos de diciembre" success
 * Si Michi está cerrado, no pasa nada y el script sigue.
 */
function ensureNoticeScript(portOverride) {
  const dir = app.getPath('userData');
  const port = portOverride || activePort || state.settings.aiPort;
  const secret = getToken();
  const ps1 = [
    'param([Parameter(Mandatory=$true)][string]$Titulo, [string]$Texto = "", [string]$Tono = "info")',
    `$url = 'http://127.0.0.1:${port}/notice'`,
    `$headers = @{ Authorization = 'Bearer ${secret}' }`,
    '$body = @{ title = $Titulo; text = $Texto; tone = $Tono } | ConvertTo-Json -Compress',
    'try { Invoke-RestMethod -Uri $url -Method Post -Headers $headers -ContentType "application/json; charset=utf-8" -Body ([Text.Encoding]::UTF8.GetBytes($body)) -TimeoutSec 2 | Out-Null } catch {}',
    'exit 0',
    '',
  ];
  const cmd = [
    '@echo off',
    `powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0${NOTICE_SCRIPT_FILE}" %*`,
    'exit /b 0',
    '',
  ];
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, NOTICE_SCRIPT_FILE), ps1.join('\r\n'), { encoding: 'utf8', mode: 0o600 });
    fs.writeFileSync(path.join(dir, NOTICE_CMD_FILE), cmd.join('\r\n'), { encoding: 'utf8', mode: 0o600 });
  } catch (error) {
    console.warn(`[ia] No se pudo guardar ${NOTICE_CMD_FILE}: ${error.message}`);
  }
  return path.join(dir, NOTICE_CMD_FILE);
}

/** ¿Trae el token bueno? (comparación en tiempo constante) */
function isAuthorized(header) {
  const match = /^Bearer\s+([a-f0-9]{48})$/i.exec(String(header || '').trim());
  if (!match) return false;
  const expected = Buffer.from(getToken());
  const received = Buffer.from(match[1].toLowerCase());
  return received.length === expected.length && crypto.timingSafeEqual(received, expected);
}

/** Solo aceptamos peticiones dirigidas a 127.0.0.1 o localhost en nuestro puerto. */
function isLocalHost(host, port) {
  return host === `127.0.0.1:${port}` || host === `localhost:${port}`;
}

function reply(res, status, body = '') {
  if (res.writableEnded || res.destroyed) return;
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

function replyJson(res, status, data) {
  reply(res, status, JSON.stringify(data));
}

/** Lee el cuerpo de la petición (máximo 1 MB). */
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error('Demasiado grande'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function handleRequest(req, res) {
  const port = activePort || state.settings.aiPort;
  if (!isLocalHost(String(req.headers.host || ''), port) || req.headers.origin) return reply(res, 403);
  if (!isAuthorized(req.headers.authorization)) return reply(res, 401);

  const { pathname } = new URL(req.url, `http://127.0.0.1:${port}`);
  if (req.method === 'GET' && pathname === '/health') return replyJson(res, 200, { ok: true, app: 'notch' });
  if (req.method !== 'POST') return reply(res, 405);

  const agyMatch = /^\/agy\/([A-Za-z]{1,40})$/.exec(pathname);
  if (pathname !== '/claude' && pathname !== '/activity' && pathname !== '/notice' && !agyMatch) return reply(res, 404);

  let payload;
  try {
    payload = JSON.parse(await readBody(req));
  } catch (error) {
    return reply(res, error.status || 400);
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return reply(res, 400);

  // Las decisiones pueden tardar (esperan tu respuesta). Si Claude Code o
  // Antigravity cuelgan antes (respondiste en la terminal, cancelaste...), lo soltamos.
  const controller = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) controller.abort();
  });

  // Actividades en vivo (Premium): lo que manda «michi-actividad».
  if (pathname === '/activity') {
    try { return replyJson(res, 200, require('./plus/live').report(payload)); } catch { return replyJson(res, 200, { ok: false }); }
  }

  // Avisos de tus scripts y plugins (Premium): lo que manda «michi-aviso».
  if (pathname === '/notice') {
    try { return replyJson(res, 200, require('./plus/sdk').notice(payload)); } catch { return replyJson(res, 200, { ok: false }); }
  }

  if (agyMatch) {
    const eventName = agyMatch[1];
    try {
      const response = await sessions.handleAgyEvent(eventName, payload, controller.signal);
      return replyJson(res, 200, response || {});
    } catch (error) {
      console.warn(`[ia] Error con un evento de Antigravity: ${error.message}`);
      return replyJson(res, 200, eventName === 'PreToolUse' ? { decision: 'ask' } : {});
    }
  }

  try {
    const response = await sessions.handleClaudeEvent(payload, controller.signal);
    // 200 vacío = "sin decisión": Claude Code sigue como siempre.
    if (response) replyJson(res, 200, response);
    else reply(res, 200);
  } catch (error) {
    console.warn(`[ia] Error con un evento de Claude Code: ${error.message}`);
    reply(res, 200);
  }
}

/** Arranca el servidor (si "ai" está activado en settings.json). */
function startAiServer(overridePort) {
  if (server || !state.settings.ai) return;
  const port = Number.isInteger(overridePort) ? overridePort : state.settings.aiPort;
  const isStudioPreview = app?.commandLine?.hasSwitch?.('studio-preview') === true;
  getToken();
  const currentServer = http.createServer((req, res) => {
    handleRequest(req, res).catch(() => reply(res, 500));
  });
  server = currentServer;
  // El cuerpo debe llegar enseguida; la RESPUESTA sí puede tardar (decisiones).
  currentServer.requestTimeout = 15 * 1000;
  currentServer.headersTimeout = 10 * 1000;

  currentServer.on('error', (error) => {
    const busy = error.code === 'EADDRINUSE';
    if (server === currentServer) {
      server = null;
      activePort = 0;
    }
    try {
      currentServer.close();
    } catch {}
    if (busy && isStudioPreview && port === 47823 && overridePort === undefined) {
      console.log('[ia] El puerto 47823 está ocupado por la app principal; Preview usa el 47824.');
      startAiServer(47824);
      return;
    }
    console.warn(`[ia] No se pudo abrir el servidor en el puerto ${port}: ${error.message}`);
    addNotice({
      key: 'ai:server',
      kind: 'ai',
      tone: 'warning',
      title: 'La IA no puede escuchar a Claude Code',
      text: busy
        ? `Otra app usa el puerto ${port}. Cambia "aiPort" en settings.json (y en tu configuración de Claude Code).`
        : error.message,
      alert: true,
    });
    sessions.setServerStatus({ listening: false, port, error: busy ? 'busy' : 'error' });
  });

  currentServer.listen(port, '127.0.0.1', () => {
    const boundPort = currentServer.address()?.port || port;
    activePort = boundPort;
    ensureAgyHookScript(boundPort);
    ensureActivityScript(boundPort);
    ensureNoticeScript(boundPort);
    clearNotice('ai:server');
    sessions.setServerStatus({ listening: true, port: boundPort, error: '' });
    console.log(`[ia] Escuchando a Claude Code y Antigravity en http://127.0.0.1:${boundPort}`);
  });
}

/** Cierra el servidor (lo pendiente vuelve a la terminal). */
function stopAiServer() {
  if (!server) return;
  sessions.releaseAll();
  server.close();
  server.closeAllConnections?.();
  server = null;
  activePort = 0;
  sessions.setServerStatus({ listening: false, port: state.settings.aiPort, error: '' });
}

/** Al guardar settings.json: encender, apagar o cambiar de puerto al momento. */
function onSettingsChanged(previous) {
  if (previous.ai === state.settings.ai && previous.aiPort === state.settings.aiPort) return;
  stopAiServer();
  startAiServer();
}

// -----------------------------------------------------------------------------
// La configuración de los agentes: para pegarla a mano o, con tu permiso, ponerla con un botón
// (claude-connect.js; de Antigravity, solo copiar)
// -----------------------------------------------------------------------------

/** El bloque "hooks" para ~/.claude/settings.json, con tu token y tu puerto. */
function getClaudeHooksConfig() {
  const url = `http://127.0.0.1:${activePort || state.settings.aiPort}/claude`;
  const headers = { Authorization: `Bearer ${getToken()}` };
  const hook = (timeout, extra = {}) => [{ hooks: [{ type: 'http', url, headers, timeout, ...extra }] }];
  const toolHook = (timeout, extra = {}) => [{ matcher: '*', hooks: [{ type: 'http', url, headers, timeout, ...extra }] }];
  return {
    hooks: {
      SessionStart: hook(5),
      UserPromptSubmit: hook(5),
      // Espera tu respuesta en las preguntas (AskUserQuestion) y los planes (ExitPlanMode)
      PreToolUse: toolHook(600),
      // Espera tu respuesta en los permisos
      PermissionRequest: toolHook(600, { statusMessage: 'Esperando tu respuesta en Michi…' }),
      PostToolUse: toolHook(5),
      PostToolUseFailure: toolHook(5),
      Notification: hook(5),
      Stop: hook(5),
      StopFailure: hook(5),
      SessionEnd: hook(2),
    },
  };
}

/** El bloque para ~/.gemini/config/hooks.json (sesión, estado en vivo y permisos). */
function getAgyHooksConfig() {
  const script = ensureAgyHookScript().replace(/\\/g, '/');
  const hook = (event) => [{ type: 'command', command: `${script} ${event}` }];
  return {
    notch: {
      SessionStart: hook('SessionStart'),
      PreInvocation: hook('PreInvocation'),
      PreToolUse: [
        {
          matcher: AGY_PERMISSION_MATCHER,
          hooks: [{ type: 'command', command: `${script} PreToolUse`, timeout: 600 }],
        },
      ],
      PostToolUse: [
        {
          matcher: '*',
          hooks: [{ type: 'command', command: `${script} PostToolUse` }],
        },
      ],
      Stop: hook('Stop'),
    },
  };
}

function getSetupText(kind) {
  const config = kind === 'agy' ? getAgyHooksConfig() : getClaudeHooksConfig();
  return `${JSON.stringify(config, null, 2)}\n`;
}

/** El mismo bloque, para verlo en Ajustes: igual línea por línea, con la clave tapada. */
function getSetupPreview(kind) {
  return getSetupText(kind).replaceAll(getToken(), '••••••••').trimEnd();
}

module.exports = { startAiServer, stopAiServer, onSettingsChanged, getClaudeHooksConfig, getSetupText, getSetupPreview, getToken };
