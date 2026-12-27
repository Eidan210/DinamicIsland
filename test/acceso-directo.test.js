'use strict';

// La barra de tareas saca el logo del acceso directo con el identificador de Michi (main/acceso-directo.js).

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { repairShortcuts } = require('../main/acceso-directo');
const { APP_ID } = require('../main/state');

const ROAMING = 'C:\\Users\\yo\\AppData\\Roaming';
const PROGRAMS = `${ROAMING}\\Microsoft\\Windows\\Start Menu\\Programs`;
const PINNED = `${ROAMING}\\Microsoft\\Internet Explorer\\Quick Launch\\User Pinned\\TaskBar`;
const EXE = 'C:\\Users\\yo\\AppData\\Local\\Programs\\notch\\Michi.exe';
const ICON = 'C:\\Users\\yo\\AppData\\Local\\Programs\\notch\\resources\\michi.ico';
const DEV = 'C:\\code\\node_modules\\electron\\dist\\electron.exe';
const HOME = `${PROGRAMS}\\Michi.lnk`;

/** Un Windows de mentira: los accesos que hay y los programas que existen. */
function pc(links, { files = [EXE], packaged = true, icon = ICON } = {}) {
  const writes = []; const trashed = [];
  const disk = {
    existsSync: (file) => files.includes(file) || (file in links && !trashed.includes(file)),
    readdirSync(folder) {
      const names = new Map();
      for (const file of Object.keys(links)) {
        if (!file.startsWith(`${folder}\\`)) continue;
        const [name, ...rest] = file.slice(folder.length + 1).split('\\');
        names.set(name, rest.length > 0);
      }
      if (!names.size) throw new Error('no existe');
      return [...names].map(([name, dir]) => ({ name, isDirectory: () => dir }));
    },
  };
  const shell = {
    readShortcutLink(file) { if (!links[file].target) throw new Error('ilegible'); return { icon: '', iconIndex: 0, appUserModelId: '', ...links[file] }; },
    writeShortcutLink(file, operation, details) { writes.push([file, operation, details]); links[file] = { ...(operation === 'update' ? links[file] : {}), ...details }; return true; },
    trashItem: async (file) => { trashed.push(file); },
  };
  const app = { isPackaged: packaged, name: 'Michi', toastActivatorCLSID: '{NUEVO}', getPath: () => ROAMING };
  const run = () => repairShortcuts({ app, shell, disk, platform: 'win32', exe: EXE, icon });
  return { run, writes, trashed, links };
}

describe('El acceso directo que da el logo a la barra de tareas', () => {
  it('si Electron lo dejó sin logo al mandar una notificación, se lo pone y no le quita lo suyo', () => {
    const p = pc({ [HOME]: { target: EXE, appUserModelId: APP_ID, toastActivatorClsid: '{VIEJO}' } });
    assert.equal(p.run().length, 1);
    const [file, operation, details] = p.writes[0];
    assert.deepEqual([file, operation], [HOME, 'update']);
    assert.deepEqual(details, { target: EXE, cwd: EXE.replace('\\Michi.exe', ''), icon: ICON, iconIndex: 0, appUserModelId: APP_ID, toastActivatorClsid: '{VIEJO}' });
    assert.deepEqual(p.run(), [], 'a la segunda ya está bien y no se toca');
  });

  it('el del instalador recibe también el dato que mira Electron, para que no lo reescriba', () => {
    const p = pc({ [HOME]: { target: EXE, icon: EXE, appUserModelId: APP_ID } });
    p.run();
    assert.equal(p.links[HOME].toastActivatorClsid, '{NUEVO}');
    assert.equal(p.links[HOME].icon, ICON);
  });

  it('si `npm start` se quedó con el de Michi, vuelve a abrir Michi', () => {
    for (const files of [[EXE], [EXE, DEV]]) {
      const p = pc({ [HOME]: { target: DEV, appUserModelId: APP_ID } }, { files });
      p.run();
      assert.equal(p.links[HOME].target, EXE);
      assert.equal(p.links[HOME].icon, ICON);
    }
  });

  it('uno roto con otro nombre va a la papelera, y Michi no se queda sin el suyo', () => {
    const old = `${PROGRAMS}\\Notch.lnk`;
    const p = pc({ [old]: { target: 'C:\\viejo\\Notch.exe', appUserModelId: APP_ID } });
    p.run();
    assert.deepEqual(p.trashed, [old]);
    assert.equal(p.links[HOME].target, EXE);
    const both = pc({ [old]: { target: 'C:\\viejo\\Notch.exe', appUserModelId: APP_ID }, [HOME]: { target: EXE, icon: ICON, appUserModelId: APP_ID } });
    both.run();
    assert.deepEqual([both.trashed, both.writes], [[old], []]);
  });

  it('uno de desarrollo que aún sirve sigue abriendo lo mismo, con otro identificador', () => {
    const dev = `${PROGRAMS}\\Electron.lnk`;
    const p = pc({ [dev]: { target: DEV, appUserModelId: APP_ID } }, { files: [EXE, DEV] });
    p.run();
    assert.deepEqual(p.writes, [[dev, 'update', { target: DEV, appUserModelId: `${APP_ID}.dev` }]]);
    assert.deepEqual(p.trashed, []);
  });

  it('lo anclado a la barra se arregla sin desanclarlo', () => {
    const pin = `${PINNED}\\Notch.lnk`;
    const p = pc({ [pin]: { target: 'C:\\viejo\\Notch.exe', appUserModelId: APP_ID } });
    p.run();
    assert.deepEqual(p.trashed, []);
    assert.equal(p.links[pin].target, EXE);
  });

  it('los de otros programas no se tocan nunca, ni los que no se pueden leer', () => {
    const p = pc({
      [`${PROGRAMS}\\Chrome.lnk`]: { target: 'C:\\no\\existe.exe', appUserModelId: 'Chrome' },
      [`${PROGRAMS}\\Notas\\Bloc.lnk`]: { target: 'C:\\no\\bloc.exe' },
      [`${PROGRAMS}\\Raro.lnk`]: {},
    });
    assert.deepEqual([p.run(), p.writes, p.trashed], [[], [], []]);
  });

  it('en desarrollo, o sin el logo suelto en el disco, no hace nada', () => {
    const broken = { [HOME]: { target: DEV, appUserModelId: APP_ID } };
    assert.deepEqual(pc({ ...broken }, { packaged: false }).run(), []);
    assert.deepEqual(pc({ ...broken }, { icon: 'C:\\x\\app.asar\\assets\\michi.ico' }).run(), []);
  });
});
