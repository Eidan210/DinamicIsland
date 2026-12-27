// =============================================================================
//  main/acceso-directo.js — El acceso directo del que la barra de tareas saca el logo
// -----------------------------------------------------------------------------
//  Para saber qué logo poner en la barra, Windows no mira la ventana: busca en el
//  menú Inicio un acceso directo con el identificador de Michi y usa el suyo. Si ese
//  acceso no lleva logo, o abre un programa que ya no existe, sale una ventanita
//  genérica. Puede quedar así porque:
//    • Electron lo reescribe SIN logo al mandar la primera notificación;
//    • `npm start` deja uno que abre su propio electron.exe, y esa carpeta se va;
//    • las betas viejas abrían Notch.exe.
//  Aquí se deja bien al arrancar y cada vez que abres Ajustes. Solo en la app
//  instalada, y solo se tocan los que llevan el identificador de Michi.
// =============================================================================
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { APP_ID } = require('./state');
const { iconPath } = require('./window-icon');

const win = path.win32;
const same = (a, b) => win.normalize(String(a || '')).toLowerCase() === win.normalize(String(b || '')).toLowerCase();

/** Los .lnk de una carpeta y de sus subcarpetas (una sola vuelta: el menú Inicio no tiene más). */
function linksIn(folder, disk, deeper = true) {
  let entries = [];
  try { entries = disk.readdirSync(folder, { withFileTypes: true }); } catch { return []; }
  return entries.flatMap((entry) => {
    const full = win.join(folder, entry.name);
    if (entry.isDirectory()) return deeper ? linksIn(full, disk, false) : [];
    return /\.lnk$/i.test(entry.name) ? [full] : [];
  });
}

/**
 * Deja con el logo de Michi los accesos que llevan su identificador. Los rotos con otro nombre
 * (Electron, Notch) van a la papelera: el nombre que enseña la barra también sale de ahí.
 * @returns {string[]} lo que se cambió, para el registro
 */
function repairShortcuts({ app, shell, disk = fs, platform = process.platform, exe = process.execPath, icon = iconPath() }) {
  if (platform !== 'win32' || !app.isPackaged || /\.asar[\\/]/.test(icon)) return [];
  const programs = win.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs');
  const pinned = win.join(app.getPath('appData'), 'Microsoft', 'Internet Explorer', 'Quick Launch', 'User Pinned', 'TaskBar');
  const home = win.join(programs, `${app.name}.lnk`); // el que crea el instalador, y el que Electron reescribe
  const done = [];
  const right = { target: exe, cwd: win.dirname(exe), icon, iconIndex: 0, appUserModelId: APP_ID };
  let swept = false;
  for (const file of [...linksIn(programs, disk), ...linksIn(pinned, disk)]) {
    try {
      const link = shell.readShortcutLink(file);
      const isHome = same(file, home);
      if (link.appUserModelId !== APP_ID && !(isHome && /[\\/]electron\.exe$/i.test(link.target))) continue;
      const alive = disk.existsSync(link.target);
      if (!isHome && !same(link.target, exe) && alive && /[\\/]electron\.exe$/i.test(link.target)) {
        // uno de desarrollo que sigue sirviendo: se le quita el identificador de la app instalada
        if (shell.writeShortcutLink(file, 'update', { target: link.target, appUserModelId: `${APP_ID}.dev` })) done.push(`${win.basename(file)}: de desarrollo`);
        continue;
      }
      if (same(link.target, exe) && same(link.icon, icon) && link.appUserModelId === APP_ID) continue;
      if (!isHome && !alive && same(win.dirname(file).slice(0, programs.length), programs)) {
        shell.trashItem(file).catch(() => {});
        swept = true;
        done.push(`${win.basename(file)}: roto, a la papelera`);
        continue;
      }
      const fix = { ...right };
      // con esto puesto, Electron lo da por bueno y ya no lo reescribe
      const activator = link.toastActivatorClsid || app.toastActivatorCLSID;
      if (activator) fix.toastActivatorClsid = activator;
      if (shell.writeShortcutLink(file, 'update', fix)) done.push(`${win.basename(file)}: ${alive ? 'sin su logo' : 'abría un programa que ya no está'}`);
    } catch { /* un acceso que no se puede leer no es de Michi */ }
  }
  // si el único que había era el roto, que Michi no se quede sin el suyo en el menú Inicio
  if (swept && !disk.existsSync(home)) shell.writeShortcutLink(home, 'create', { ...right, ...(app.toastActivatorCLSID ? { toastActivatorClsid: app.toastActivatorCLSID } : {}) });
  return done;
}

/** Lo mismo, con la app de verdad. Nunca rompe a quien lo llama. */
function keepShortcutLogo() {
  try {
    const { app, shell } = require('electron');
    const done = repairShortcuts({ app, shell });
    if (done.length) console.log(`[barra de tareas] logo repuesto en ${done.join(', ')}`);
  } catch (error) {
    console.warn(`[barra de tareas] no se pudo revisar el acceso directo: ${error.message}`);
  }
}

module.exports = { repairShortcuts, keepShortcutLogo };
