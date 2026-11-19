'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { execFileSync, spawn } = require('node:child_process');

// Safe functions replace the user script; every write stays inside this fixture.
const fixtureSource = `param([switch]$DryRun)
$script:Version = '11.3'
$script:StatePath = Join-Path $PSScriptRoot 'session.json'
$script:TracePath = Join-Path $PSScriptRoot 'trace.txt'
$script:DryRunMode = [bool]$DryRun
function Trace { param($Text); Add-Content -LiteralPath $script:TracePath -Value $Text }
function Find-NvidiaSmi { return $null }
function Get-GpuTelemetry { return $null }
function Read-Config { return [pscustomobject]@{ Games = (New-Object 'System.Collections.Generic.HashSet[string]'); CpuProfile50W=1; Unlock50W=$false; Live2sHud=$false; EcoQos=@(); PollSeconds=2 } }
function Write-Result { param($Text, $Kind); Trace ($Kind + ':' + $Text) }
function Register-RunOnce { Trace 'REGISTER_RECOVERY' }
function Restore-GameSession {
  param([switch]$Quiet)
  Trace 'RESTORE'
  Remove-Item -LiteralPath $script:StatePath -Force -ErrorAction SilentlyContinue
  if (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'fail')) { Write-Result 'Restauracion con 1 fallo(s)' 'AVISO' }
}
function Invoke-GameMonitor { param($Cfg, $State, $Stats); throw 'The adapter must override this monitor' }
function Invoke-MonitorCycle {
  param($Cfg, $State, $Seen, [switch]$Quiet)
  Trace 'MONITOR'
  [IO.File]::WriteAllText(($RequestPath + '.stop'), $script:BridgeRequest.token)
  return ,@()
}
function Test-GamesOnDgpu { param($Cfg, $Games, $Checked) }
function Invoke-KeepServicesPaused { param($State, $Restops) }
function Invoke-Keep50WLimitersPaused { param($State, $Restops) }
function Start-GameSession {
  param($Cfg)
  Trace ('START:' + $Cfg.CpuProfile50W + ':' + $Cfg.Unlock50W)
  [IO.File]::WriteAllText($script:StatePath, '{"services":[]}')
  try { Invoke-GameMonitor -Cfg $Cfg -State @{} -Stats @{} } finally { Restore-GameSession }
}
if ($MyInvocation.InvocationName -ne '.') { throw 'The original menu must never run' }
`;
function fixture(t, action = 'start') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'notch-gaming-bridge-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const sourcePath = path.join(dir, 'MODO_BESTIA_PRO.ps1'); fs.writeFileSync(sourcePath, fixtureSource);
  const bridgePath = path.join(dir, 'Bridge.ps1');
  const source = fs.readFileSync(path.join(__dirname, '../helpers/GamingBridge.ps1'), 'utf8').replace(/^\uFEFF/, '');
  // Tests have no elevation. Remove only the role check and isolate the mutex.
  const roleCheck = "if (-not $identity.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'Windows no concedió permisos de administrador.' }";
  assert.ok(source.includes(roleCheck));
  fs.writeFileSync(bridgePath, '\uFEFF' + source.replace(roleCheck, '# fixture: no system changes')
    .replace("'Local\\ModoBestiaProV11'", `'Local\\NotchGamingTest${crypto.randomBytes(8).toString('hex')}'`));
  const requestPath = path.join(dir, 'request.json'), token = crypto.randomBytes(16).toString('hex');
  const req = { token, action, parentPid: process.pid, sourcePath, sourceHash: crypto.createHash('sha256').update(fixtureSource).digest('hex').toUpperCase() };
  fs.writeFileSync(requestPath, JSON.stringify(req)); fs.writeFileSync(requestPath + '.pulse', '1');
  const run = () => {
    let exit = 0;
    try { execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', bridgePath, '-Mode', 'Worker', '-RequestPath', requestPath], { windowsHide: true, timeout: 12000, stdio: 'pipe' }); }
    catch (error) { exit = error.status; }
    return { exit, status: fs.existsSync(requestPath + '.status') ? JSON.parse(fs.readFileSync(requestPath + '.status', 'utf8').replace(/^\uFEFF/, '')) : null, trace: fs.existsSync(path.join(dir, 'trace.txt')) ? fs.readFileSync(path.join(dir, 'trace.txt'), 'utf8') : '' };
  };
  return { dir, sourcePath, bridgePath, requestPath, req, run };
}
test('native bridge starts profile 3 and always restores after a normal stop', { skip: process.platform !== 'win32' }, t => {
  const f = fixture(t); const result = f.run();
  assert.equal(result.exit, 0, result.status.message);
  assert.match(result.trace, /START:3:True/); assert.match(result.trace, /MONITOR/); assert.match(result.trace, /RESTORE/);
  assert.equal(result.status.phase, 'idle'); assert.equal(fs.existsSync(path.join(f.dir, 'session.json')), false);
});
test('native restore errors preserve state and re-register original recovery', { skip: process.platform !== 'win32' }, t => {
  const f = fixture(t); fs.writeFileSync(path.join(f.dir, 'fail'), '1'); const result = f.run();
  assert.equal(result.exit, 1); assert.equal(result.status.phase, 'error');
  assert.match(result.trace, /REGISTER_RECOVERY/); assert.equal(fs.existsSync(path.join(f.dir, 'session.json')), true);
});
test('a failed UI status write cannot interrupt native restoration', { skip: process.platform !== 'win32' }, t => {
  const f = fixture(t); fs.mkdirSync(f.requestPath + '.status.tmp');
  const result = f.run();
  assert.equal(result.exit, 0); assert.match(result.trace, /RESTORE/);
  assert.equal(fs.existsSync(path.join(f.dir, 'session.json')), false);
});
test('native recovery restores only; changed script or dead parent cannot apply settings', { skip: process.platform !== 'win32' }, t => {
  const f = fixture(t, 'restore'); fs.writeFileSync(path.join(f.dir, 'session.json'), '{}');
  const result = f.run(); assert.equal(result.exit, 0, result.status.message); assert.match(result.trace, /RESTORE/); assert.doesNotMatch(result.trace, /START/);
  fs.appendFileSync(f.sourcePath, '\n# changed'); const changed = f.run();
  assert.equal(changed.exit, 1); assert.match(changed.status.message, /cambi/);
  fs.writeFileSync(f.sourcePath, fixtureSource); fs.writeFileSync(f.requestPath, JSON.stringify({ ...f.req, parentPid: 0, action: 'start' }));
  const dead = f.run(); assert.equal(dead.exit, 0); assert.match(dead.status.message, /cancelado/);
});
test('Observe reads telemetry without calling any optimization or restoration entry', { skip: process.platform !== 'win32' }, async t => {
  const f = fixture(t);
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', f.bridgePath, '-Mode', 'Observe', '-SourcePath', f.sourcePath, '-HostProcessId', String(process.pid)], { windowsHide: true });
  t.after(() => child.kill());
  const line = await new Promise((resolve, reject) => {
    let buffer = ''; let errors = '';
    const timeout = setTimeout(() => { child.kill(); reject(new Error(errors || 'Observe timeout')); }, 10000);
    child.stderr.on('data', data => { errors += data; });
    child.on('error', error => { clearTimeout(timeout); reject(error); });
    child.stdout.on('data', data => { buffer += data.toString('utf8'); if (buffer.includes('\n')) { clearTimeout(timeout); resolve(buffer.split('\n')[0]); } });
  });
  child.kill(); await new Promise(resolve => child.once('exit', resolve));
  assert.equal(JSON.parse(line).gpu, null); assert.equal(fs.existsSync(path.join(f.dir, 'trace.txt')), false);
});
