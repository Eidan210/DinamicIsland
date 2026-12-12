// =============================================================================
//  main/plus/controls-core.js — Control rápido (Premium), la lógica
// -----------------------------------------------------------------------------
//  Limpia lo que manda el WinHelper (apps que suenan, Bluetooth) y arma las
//  órdenes de PowerShell para el brillo de la pantalla del portátil.
//  Sin Electron: lo prueba test/plus-tanda3.test.js.
// =============================================================================

'use strict';

const clampPercent = value => Math.max(0, Math.min(100, Math.round(Number(value))));

/** Las apps con sesión de audio: primero las que suenan, sin repetidas. */
function cleanApps(message) {
  const list = Array.isArray(message?.apps) ? message.apps : [];
  const apps = [];
  const seen = new Set();
  for (const app of list) {
    const pid = Number(app?.pid);
    if (!Number.isInteger(pid) || pid < 0 || seen.has(pid)) continue;
    seen.add(pid);
    apps.push({
      pid,
      name: String(app.name || `App ${pid}`).replace(/[\u0000-\u001f]/g, ' ').slice(0, 60),
      volume: Number.isFinite(Number(app.volume)) ? clampPercent(app.volume) : 100,
      muted: app.muted === true,
      active: app.active === true,
      system: app.system === true,
    });
  }
  apps.sort((a, b) => Number(b.active) - Number(a.active) || Number(a.system) - Number(b.system) || a.name.localeCompare(b.name));
  return apps.slice(0, 12);
}

/** El volumen general de la salida predeterminada (o null si el WinHelper no lo dio). */
function cleanMaster(message) {
  const master = message?.master;
  if (!master || !Number.isFinite(Number(master.volume))) return null;
  return {
    volume: clampPercent(master.volume),
    muted: master.muted === true,
    name: String(master.name || '').replace(/[\u0000-\u001f]/g, ' ').slice(0, 60),
  };
}

function cleanBluetooth(message) {
  return { available: message?.available === true, on: message?.on === true, ok: message?.ok !== false };
}

const BRIGHTNESS_GET = '(Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness -ErrorAction Stop | Select-Object -First 1).CurrentBrightness';

/** La orden para poner el brillo (solo la pantalla del portátil; los monitores externos no la aceptan). */
function brightnessSetScript(value) {
  const level = clampPercent(value);
  if (!Number.isFinite(level)) return null;
  return `Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods -ErrorAction Stop | Invoke-CimMethod -MethodName WmiSetBrightness -Arguments @{Timeout=0;Brightness=${level}} | Out-Null; ${BRIGHTNESS_GET}`;
}

function parseBrightness(output) {
  const value = Number(String(output || '').trim().split(/\s+/).pop());
  return Number.isFinite(value) && value >= 0 && value <= 100 ? Math.round(value) : null;
}

module.exports = { clampPercent, cleanApps, cleanMaster, cleanBluetooth, BRIGHTNESS_GET, brightnessSetScript, parseBrightness };
