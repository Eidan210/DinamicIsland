// =============================================================================
//  main/brightness-watch.js — El brillo de la pantalla del portátil, en vivo
// -----------------------------------------------------------------------------
//  Windows avisa por WMI (WmiMonitorBrightnessEvent) cada vez que cambia el
//  brillo: con las teclas Fn, el control de Windows o Control rápido. Un solo
//  PowerShell espera ese evento (sin preguntar cada X segundos) y escribe una
//  línea por cambio:
//    I:<0-100>   el brillo al arrancar (no se enseña)
//    B:<0-100>   el brillo nuevo → la isla lo enseña 1,5 s (renderer/modules/volume.js)
//    N           esta pantalla no deja leer el brillo (un monitor externo): se
//                apaga y no lo vuelve a intentar hasta reiniciar Notch.
//  "brightnessIndicator": false en settings.json lo apaga.
// =============================================================================

'use strict';

const SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  'try {',
  "  $first = Get-CimInstance -Namespace root/wmi -ClassName WmiMonitorBrightness | Select-Object -First 1",
  '  if ($null -eq $first) { [Console]::Out.WriteLine("N"); exit }',
  '  [Console]::Out.WriteLine("I:" + $first.CurrentBrightness); [Console]::Out.Flush()',
  "  $scope = New-Object System.Management.ManagementScope('root\\wmi')",
  "  $query = New-Object System.Management.WqlEventQuery('SELECT * FROM WmiMonitorBrightnessEvent')",
  '  $watcher = New-Object System.Management.ManagementEventWatcher($scope, $query)',
  '  while ($true) { $event = $watcher.WaitForNextEvent(); [Console]::Out.WriteLine("B:" + $event.Brightness); [Console]::Out.Flush() }',
  '} catch { [Console]::Out.WriteLine("N") }',
].join('\n');

/** Una línea del PowerShell → { kind: 'initial'|'change'|'none', level } o null. */
function parseLine(line) {
  const text = String(line || '').trim();
  if (text === 'N') return { kind: 'none' };
  const match = /^([IB]):(\d{1,3})$/.exec(text);
  if (!match) return null;
  const value = Math.min(100, Number(match[2]));
  return { kind: match[1] === 'I' ? 'initial' : 'change', level: value / 100 };
}

function createBrightnessWatch(deps) {
  let child = null;
  let unsupported = false;
  let buffer = '';
  let last = null;

  function handle(line) {
    const parsed = parseLine(line);
    if (!parsed) return;
    if (parsed.kind === 'none') { unsupported = true; stop(); return; }
    const changed = last !== null && Math.abs(parsed.level - last) >= 0.005;
    last = parsed.level;
    if (parsed.kind === 'change' && changed) deps.send({ level: parsed.level });
  }

  function start() {
    if (child || unsupported || deps.platform !== 'win32' || deps.enabled() === false) return false;
    const proc = deps.spawn(SCRIPT);
    if (!proc) return false;
    child = proc;
    proc.on?.('exit', () => { if (child === proc) { child = null; buffer = ''; } });
    proc.on?.('error', () => { if (child === proc) child = null; unsupported = true; });
    proc.stdout?.on?.('data', chunk => {
      if (child !== proc) return;
      buffer += String(chunk);
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop();
      for (const line of lines) if (child === proc) handle(line);
    });
    return child === proc;
  }

  function stop() {
    if (!child) return;
    const running = child;
    child = null;
    try { running.kill(); } catch { /* ya terminó */ }
  }

  /** Tras cambiar los ajustes: encender o apagar. */
  function sync() {
    if (deps.enabled() === false) stop();
    else start();
  }

  return { start, stop, sync, handle, running: () => child !== null, unsupported: () => unsupported };
}

let watch = null;
function getWatch() {
  if (watch) return watch;
  const { spawn } = require('node:child_process');
  const { state } = require('./state');
  watch = createBrightnessWatch({
    platform: process.platform,
    enabled: () => state.settings?.brightnessIndicator !== false,
    send: value => require('./bridge').sendToRenderer('brightness:change', value),
    spawn: script => spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }),
  });
  return watch;
}

module.exports = {
  SCRIPT,
  parseLine,
  createBrightnessWatch,
  startBrightnessWatch: () => getWatch().start(),
  stopBrightnessWatch: () => getWatch().stop(),
  syncBrightnessWatch: () => getWatch().sync(),
};
