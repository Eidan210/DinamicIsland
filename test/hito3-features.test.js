// =============================================================================
//  test/hito3-features.test.js — Pruebas unitarias, de integración y regresión (Hito 3)
// -----------------------------------------------------------------------------
//  Cubre:
//    1. Nueva pestaña dedicada «Agenda» (Google Calendar iCal + TodoList — Imagen 6):
//       - Configuración y validación (pageOrder, hiddenPages, calendarIcsUrl,
//         calendarSyncMinutes, calendarReminderMinutes, calendarReminders).
//       - Parser RFC 5545 .ics (plegado de líneas, UTC, TZID, Todo el día,
//         RRULE diario/semanal/mensual y EXDATE, cancelados).
//       - Descarga HTTP de enlace .ics, caché local atómica y modo offline.
//       - Recordatorios previos en la isla y supervivencia a suspensión/reanudación.
//       - Creación, edición (updateTask) y completado de tareas con contador hechas/total.
//       - Tablero de 3 bloques en renderer/modules/agenda.js (TodoList 4/5 + Nueva/Editar,
//         lista combinada eventos+tareas, calendario Semana/Mes + tira 06..24).
//    2. Configuración de «Páginas» (Reordenar y ocultar — Imagen 7):
//       - Sincronización en caliente de orden, visibilidad, pestaña activa y
//         navegación por teclado en renderer/modules/tabs.js.
//       - Registro selectivo de atajos globales en main/shortcuts.js (omite ocultas).
//       - Controles de Páginas (tarjetas arrastrables ↕ + interruptores) y
//         calendario .ics en Casa de Clawd.
// =============================================================================

'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');

async function importRenderer(relPath) {
  return import(`${pathToFileURL(path.join(ROOT, relPath)).href}?t=${Date.now()}_${Math.random()}`);
}

// -----------------------------------------------------------------------------
// 1. Configuración, estado y validación (main/state.js & main/config.js)
// -----------------------------------------------------------------------------

describe('Hito 3 · Configuración de Páginas y Agenda iCal (main/state.js & main/config.js)', () => {
  it('PAGES incluye "agenda" y DEFAULT_SETTINGS define pageOrder, hiddenPages y ajustes de calendario iCal', () => {
    const { PAGES } = require('../main/state');
    const { DEFAULT_SETTINGS, validateSettings } = require('../main/config');

    assert.ok(PAGES.includes('agenda'), 'PAGES debe incluir "agenda"');
    assert.equal(DEFAULT_SETTINGS.pageShortcuts.agenda, 'Control+Alt+8');
    // el mismo orden que la barra y «Más» de la isla; quien guardó el de fábrica de antes pasa a este
    const order = ['home', 'music', 'focus', 'ai', 'gaming', 'note', 'clipboard', 'agenda'];
    assert.deepEqual(DEFAULT_SETTINGS.pageOrder, order);
    assert.deepEqual(validateSettings({ pageOrder: ['home', 'music', 'ai', 'focus', 'agenda', 'clipboard', 'note', 'gaming'] }).pageOrder, order);
    assert.deepEqual(DEFAULT_SETTINGS.hiddenPages, []);
    assert.equal(DEFAULT_SETTINGS.calendarIcsUrl, '');
    assert.equal(DEFAULT_SETTINGS.calendarSyncMinutes, 30);
    assert.equal(DEFAULT_SETTINGS.calendarReminderMinutes, 10);
    assert.equal(DEFAULT_SETTINGS.calendarReminders, true);

    // Permutación parcial de pageOrder añade páginas restantes y descarta inválidas
    const custom = validateSettings({
      pageOrder: ['agenda', 'home', 'focus', 'invalida', 'agenda'],
      hiddenPages: ['gaming', 'note', 'invalida', 'gaming'],
      calendarIcsUrl: '  webcal://calendar.google.com/calendar/ical/test/basic.ics  ',
      calendarSyncMinutes: 15,
      calendarReminderMinutes: 5,
      calendarReminders: false,
    });

    assert.deepEqual(custom.pageOrder, [
      'agenda', 'home', 'focus', 'music', 'ai', 'gaming', 'note', 'clipboard',
    ]);
    assert.deepEqual(custom.hiddenPages, ['gaming', 'note']);
    assert.equal(custom.calendarIcsUrl, 'webcal://calendar.google.com/calendar/ical/test/basic.ics');
    assert.equal(custom.calendarSyncMinutes, 15);
    assert.equal(custom.calendarReminderMinutes, 5);
    assert.equal(custom.calendarReminders, false);

    // Intentar ocultar TODAS las páginas conserva al menos la primera de pageOrder visible
    const allHidden = validateSettings({
      pageOrder: ['focus', 'home', 'music', 'ai', 'agenda', 'clipboard', 'note', 'gaming'],
      hiddenPages: ['home', 'music', 'ai', 'focus', 'agenda', 'clipboard', 'note', 'gaming'],
    });
    assert.equal(allHidden.hiddenPages.includes('focus'), false, 'La primera página del orden debe quedar visible');
    assert.equal(allHidden.hiddenPages.length, 7);

    // URLs con esquemas peligrosos o fuera de rango se limpian
    const unsafe = validateSettings({
      calendarIcsUrl: 'javascript:alert(1)',
      calendarSyncMinutes: 1,
      calendarReminderMinutes: 999,
    });
    assert.equal(unsafe.calendarIcsUrl, '');
    assert.equal(unsafe.calendarSyncMinutes, 30);
    assert.equal(unsafe.calendarReminderMinutes, 10);
  });

  it('shortcuts.js registra el atajo de Agenda y omite páginas ocultas en hiddenPages', () => {
    const registered = new Map();
    const toggledPages = [];
    const state = {
      settings: {
        shortcut: 'Control+Alt+T',
        aiShortcut: 'Control+Alt+I',
        voiceShortcut: 'Control+Alt+D',
        ocrShortcut: 'Control+Alt+O',
        hiddenPages: ['gaming', 'note'],
        pageShortcuts: {
          home: 'Control+Alt+1',
          agenda: 'Control+Alt+8',
          gaming: 'Control+Alt+7',
          note: 'Control+Alt+6',
        },
      },
    };
    const mocks = {
      electron: {
        globalShortcut: {
          unregisterAll() { registered.clear(); },
          register(acc, fn) { registered.set(acc, fn); return true; },
        },
      },
      './state': { PAGES: ['home', 'agenda', 'note', 'gaming'], state },
      './window': {
        toggleExpanded() {},
        togglePage(p) { toggledPages.push(p); },
      },
      './notices': { addNotice() {}, clearNotice() {} },
      './computer-control': { stopComputer() {} },
      './ai-quick': { toggleAiQuick() {} },
      './voice': { toggleVoice() {} },
      './ocr': { startOcrCapture() {} },
    };

    const src = fs.readFileSync(path.join(ROOT, 'main', 'shortcuts.js'), 'utf8');
    const mod = { exports: {} };
    vm.runInNewContext(`(function(require,module,exports){${src}\n})`, { console })(
      (name) => mocks[name] || require(name),
      mod,
      mod.exports
    );

    mod.exports.registerShortcuts();
    assert.ok(registered.has('Control+Alt+1'), 'Home visible debe registrarse');
    assert.ok(registered.has('Control+Alt+8'), 'Agenda visible debe registrarse');
    assert.ok(!registered.has('Control+Alt+7'), 'Gaming oculta NO debe registrar atajo');
    assert.ok(!registered.has('Control+Alt+6'), 'Nota oculta NO debe registrar atajo');

    registered.get('Control+Alt+8')();
    assert.deepEqual(toggledPages, ['agenda']);
  });
});

// -----------------------------------------------------------------------------
// 2. Motor de Calendario iCal (main/calendar.js) y Tareas editables (main/tasks.js)
// -----------------------------------------------------------------------------

describe('Hito 3 · Motor iCal RFC 5545, caché local, recordatorios y tareas editables', () => {
  it('parseIcs parsea eventos plegados, UTC, TZID, Todo el día, RRULE semanal con EXDATE e ignora CANCELLED', () => {
    const calendar = require('../main/calendar');
    const baseNow = new Date(2026, 10, 17, 8, 0, 0, 0); // 17 nov 2026 (Martes)

    const sampleIcs = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:ev-folded-1',
      'SUMMARY:Revisión de arquitectura y ',
      ' diseño de interfaz',
      'DESCRIPTION:Preparar demo\\nCon equipo',
      'LOCATION:Sala 3\\, Piso 2',
      'DTSTART:20261117T110000',
      'DTEND:20261117T120000',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:ev-allday-1',
      'SUMMARY:Feriado de innovación',
      'DTSTART;VALUE=DATE:20261117',
      'DTEND;VALUE=DATE:20261118',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:ev-weekly-1',
      'SUMMARY:Daily Standup',
      'DTSTART:20261116T093000',
      'DTEND:20261116T094500',
      'RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;COUNT=5',
      'EXDATE:20261118T093000',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:ev-cancelled-1',
      'SUMMARY:Evento cancelado',
      'STATUS:CANCELLED',
      'DTSTART:20261117T160000',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    const events = calendar.parseIcs(sampleIcs, { now: baseNow });

    // No debe incluir el evento cancelado
    assert.ok(!events.some((e) => e.uid === 'ev-cancelled-1'));

    // Evento con línea plegada y caracteres escapados
    const folded = events.find((e) => e.uid === 'ev-folded-1');
    assert.ok(folded);
    assert.equal(folded.title, 'Revisión de arquitectura y diseño de interfaz');
    assert.equal(folded.description, 'Preparar demo\nCon equipo');
    assert.equal(folded.location, 'Sala 3, Piso 2');
    assert.equal(folded.date, '2026-11-17');
    assert.equal(folded.time, '11:00');
    assert.equal(folded.endTime, '12:00');
    assert.equal(folded.allDay, false);

    // Evento de todo el día
    const allDay = events.find((e) => e.uid === 'ev-allday-1');
    assert.ok(allDay);
    assert.equal(allDay.allDay, true);
    assert.equal(allDay.date, '2026-11-17');
    assert.equal(allDay.time, 'Todo el día');

    // Evento recurrente semanal (5 ocurrencias L-V menos miércoles 18 excluido por EXDATE = 4 ocurrencias)
    const standups = events.filter((e) => e.uid === 'ev-weekly-1');
    assert.equal(standups.length, 4);
    assert.deepEqual(
      standups.map((s) => s.date),
      ['2026-11-16', '2026-11-17', '2026-11-19', '2026-11-20']
    );
  });

  it('sincroniza desde un servidor HTTP .ics real, guarda caché local y dispara recordatorios sobreviviendo a suspensión (onSystemResume)', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notch-cal-test-'));
    const notices = [];
    const rendererMessages = [];
    const savedSettings = {};
    const state = {
      settings: {
        calendarIcsUrl: '',
        calendarSyncMinutes: 30,
        calendarReminderMinutes: 10,
        calendarReminders: true,
      },
    };

    const mocks = {
      electron: {
        app: { getPath: () => tmpDir },
        powerMonitor: { on() {} },
      },
      './state': { state },
      './bridge': { sendToRenderer: (ch, data) => rendererMessages.push([ch, data]) },
      './notices': { addNotice: (n) => { notices.push(n); return n; } },
      './config': {
        stripBom: (t) => t.replace(/^\uFEFF/, ''),
        saveSetting: (k, v) => { savedSettings[k] = v; return true; },
      },
      './schedule': {
        getScheduleState: () => ({
          events: [{ id: 's1', title: 'Clase Campuslands', days: [2], time: '08:00', enabled: true }],
        }),
      },
    };

    const src = fs.readFileSync(path.join(ROOT, 'main', 'calendar.js'), 'utf8');
    const mod = { exports: {} };
    vm.runInNewContext(
      `(function(require,module,exports,__dirname){${src}\n})`,
      { console, setTimeout, clearTimeout, setInterval, clearInterval, Buffer, URL, Intl }
    )((name) => mocks[name] || require(name), mod, mod.exports, path.join(ROOT, 'main'));

    const cal = mod.exports;

    // Servidor HTTP local efímero que entrega un .ics
    const icsPayload = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:google-ev-101',
      'SUMMARY:Sprint Planning',
      'DTSTART:20261117T100000',
      'DTEND:20261117T110000',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    const server = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/calendar; charset=utf-8' });
      res.end(icsPayload);
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    const icsUrl = `http://127.0.0.1:${port}/basic.ics`;

    try {
      const nowBefore = new Date(2026, 10, 17, 9, 30, 0, 0); // 09:30 (30 min antes de las 10:00)
      const setRes = await cal.setCalendarUrl(icsUrl, { now: nowBefore });
      assert.equal(setRes.ok, true);
      assert.equal(setRes.count, 1);
      assert.equal(savedSettings.calendarIcsUrl, icsUrl);

      // Verificar que el archivo de caché se escribió en disco
      const cacheFile = path.join(tmpDir, 'calendario-cache.json');
      assert.ok(fs.existsSync(cacheFile), 'Debe persistir calendario-cache.json');

      // Verificar que combina eventos iCal + eventos semanales de schedule.js
      const st = cal.getCalendarState(nowBefore);
      assert.equal(st.configured, true);
      const day17 = st.events.filter((e) => e.date === '2026-11-17');
      assert.equal(day17.length, 2);
      assert.equal(day17[0].title, 'Clase Campuslands');
      assert.equal(day17[1].title, 'Sprint Planning');

      // Simular que el portátil se suspendió y despierta a las 09:53 (a 7 min del evento de las 10:00)
      const nowWake = new Date(2026, 10, 17, 9, 53, 0, 0);
      cal.onSystemResume(nowWake);

      assert.equal(notices.length, 1, 'Debe emitir recordatorio al despertar dentro de la ventana de 10 min');
      assert.equal(notices[0].kind, 'calendar');
      assert.match(notices[0].title, /Sprint Planning/);
      assert.match(notices[0].text, /Empieza en 7 min/);

      // Llamar de nuevo a onSystemResume no duplica el aviso del mismo evento
      cal.onSystemResume(new Date(2026, 10, 17, 9, 55, 0, 0));
      assert.equal(notices.length, 1, 'No debe duplicar el aviso del mismo evento');
    } finally {
      cal.stopCalendar();
      server.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('los avisos de tareas urgentes esperan a la fecha asignada y se emiten una vez por vencimiento', () => {
    let now = new Date(2026, 0, 31, 12, 0).getTime();
    let timer;
    class TestDate extends Date {
      constructor(...args) { super(...(args.length ? args : [now])); }
      static now() { return now; }
    }
    const notices = [];
    const mocks = {
      electron: { app: { getPath: () => '/profile' } },
      'node:fs': { promises: { mkdir: async () => {}, writeFile: async () => {}, rename: async () => {} } },
      './bridge': { sendToRenderer() {} },
      './notices': { addNotice: (notice) => notices.push(notice) },
      './config': { stripBom: (text) => text },
    };
    const src = fs.readFileSync(path.join(ROOT, 'main', 'tasks.js'), 'utf8');
    const mod = { exports: {} };
    vm.runInNewContext(`(function(require,module,exports){${src}\n})`, { console, Date: TestDate, setTimeout: (callback, delay) => { timer = { callback, delay }; return timer; }, clearTimeout: () => { timer = null; } })(
      (name) => mocks[name] || require(name), mod, mod.exports,
    );
    const tasks = mod.exports;
    const task = tasks.addTask({ text: 'Entrega', priority: 'urgent', date: '2026-02-01', dueTime: '9:30' }).task;
    assert.equal(notices.length, 0);
    assert.equal(timer.delay, new Date(2026, 1, 1, 9, 30).getTime() - now + 100);

    now = new Date(2026, 1, 1, 9, 31).getTime();
    timer.callback();
    tasks.onSystemResume();
    assert.equal(notices.length, 1);

    tasks.updateTask(task.id, { date: '2026-04-01' });
    assert.equal(notices.length, 1);
    assert.equal(timer.delay, 2 ** 31 - 1);
  });

  it('main/tasks.js permite crear tareas con fecha/hora, editarlas con updateTask y expone completedCount/totalCount', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notch-tasks-test-'));
    const mocks = {
      electron: {
        app: { getPath: () => tmpDir },
        powerMonitor: { on() {} },
      },
      './bridge': { sendToRenderer() {} },
      './notices': { addNotice() {} },
      './config': { stripBom: (t) => t },
    };

    const src = fs.readFileSync(path.join(ROOT, 'main', 'tasks.js'), 'utf8');
    const mod = { exports: {} };
    vm.runInNewContext(`(function(require,module,exports){${src}\n})`, { console, setTimeout, clearTimeout })(
      (name) => mocks[name] || require(name),
      mod,
      mod.exports
    );
    const tasks = mod.exports;

    try {
      const added = tasks.addTask({
        text: 'Preparar entrega Hito 3',
        priority: 'normal',
        dueTime: '14:00',
        date: '2026-11-17',
      });
      assert.equal(added.ok, true);
      assert.equal(added.task.text, 'Preparar entrega Hito 3');
      assert.equal(added.task.dueTime, '14:00');
      assert.equal(added.task.date, '2026-11-17');

      // Editar tarea con updateTask
      const updated = tasks.updateTask(added.task.id, {
        text: 'Preparar entrega final Hito 3',
        dueTime: '15:30',
        priority: 'urgent',
      });
      assert.equal(updated.ok, true);
      assert.equal(updated.task.text, 'Preparar entrega final Hito 3');
      assert.equal(updated.task.dueTime, '15:30');
      assert.equal(updated.task.priority, 'urgent');

      // Completar tarea y verificar contadores hechas/total
      tasks.toggleTask(added.task.id);
      const st = tasks.getTasksState();
      assert.equal(st.completedCount, 1);
      assert.equal(st.totalCount, 1);

      // Validación de errores en updateTask
      assert.equal(tasks.updateTask('id_inexistente', { text: 'X' }).error, 'not-found');
      assert.equal(tasks.updateTask(added.task.id, { text: '   ' }).error, 'empty');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

// -----------------------------------------------------------------------------
// 3. Renderer: Tablero de 3 bloques «Agenda» y gestión en vivo de «Páginas»
// -----------------------------------------------------------------------------

describe('Hito 3 · Renderer: Tablero Agenda (Imagen 6) y sincronización de Páginas en #tabbar (Imagen 7)', () => {
  it('applyTabConfig en tabs.js reordena pestañas, oculta desactivadas y redirige si la pestaña activa se oculta', async () => {
    const { planPanelHandoff, planTabMarker } = await import('../renderer/modules/panel-motion.js');
    const buttons = new Map();
    const views = new Map();
    const tabNames = ['home', 'music', 'ai', 'focus', 'agenda', 'clipboard', 'note', 'gaming'];
    const appendedOrder = [];

    for (const name of tabNames) {
      const classes = new Set(name === 'home' ? ['is-active'] : []);
      buttons.set(name, {
        id: `tab-${name}`,
        dataset: { tab: name },
        hidden: false,
        tabIndex: name === 'home' ? 0 : -1,
        title: '',
        offsetLeft: 10,
        offsetWidth: 50,
        attributes: {},
        classList: {
          toggle(c, v) { if (v) classes.add(c); else classes.delete(c); },
          contains(c) { return classes.has(c); },
        },
        setAttribute(k, v) { this.attributes[k] = v; },
        removeAttribute(k) { delete this.attributes[k]; },
        addEventListener() {},
        focus() {},
      });
      views.set(name, {
        id: `view-${name}`,
        inert: name !== 'home',
        attributes: {},
        classList: { remove() {}, add() {} },
        setAttribute(k, v) { this.attributes[k] = v; },
        contains: () => false,
        getAnimations: () => [],
      });
    }

    const indicator = {
      style: { getPropertyValue: () => '0px', setProperty() {} },
      classList: { toggle() {} },
    };

    const tabbar = {
      dataset: {},
      style: { removeProperty() {}, setProperty() {} },
      appendChild(btn) {
        const idx = appendedOrder.indexOf(btn.dataset.tab);
        if (idx !== -1) appendedOrder.splice(idx, 1);
        appendedOrder.push(btn.dataset.tab);
      },
      querySelector(sel) {
        if (sel === '.tab.is-active') {
          return [...buttons.values()].find((b) => b.classList.contains('is-active')) || null;
        }
        const m = /\.tab\[data-tab="(\w+)"\]/.exec(sel);
        return m ? buttons.get(m[1]) : null;
      },
      addEventListener() {},
    };

    const state = {
      isExpanded: true,
      airpodsOpen: false,
      settings: {
        pageOrder: ['agenda', 'home', 'focus', 'music', 'ai', 'clipboard', 'note', 'gaming'],
        hiddenPages: ['gaming', 'clipboard'],
        pageShortcuts: { agenda: 'Control+Alt+8', home: 'Control+Alt+1' },
      },
    };

    const rawSrc = fs
      .readFileSync(path.join(ROOT, 'renderer', 'modules', 'tabs.js'), 'utf8')
      .replace(/^import .*;\r?\n/gm, '')
      .replace(/^export /gm, '');

    const ctx = vm.createContext({
      state,
      $: (id) => ({ tabbar, 'tab-indicator': indicator })[id] || null,
      planPanelHandoff, planTabMarker,
      animate: () => ({ cancel() {} }),
      cssEasing: () => 'ease-out',
      prettyAccelerator: (a) => a.replace('Control', 'Ctrl'),
      getMotionScale: () => 1,
      isMotionReduced: () => true,
      getComputedStyle: () => ({ translate: '0px', width: '50px' }),
      ResizeObserver: class { observe() {} },
      requestAnimationFrame: (fn) => fn(),
      cancelAnimationFrame() {},
      document: {
        hidden: false,
        activeElement: null,
        fonts: { ready: Promise.resolve() },
        getElementById: () => ({ dataset: {} }),
        querySelector: (sel) => {
          if (sel === '.panel') return { dataset: {} };
          const m = /\.view\[data-view="(\w+)"\]/.exec(sel);
          return m ? views.get(m[1]) : null;
        },
        querySelectorAll: () => [...buttons.values()],
        addEventListener() {},
      },
      window: {
        notch: {
          setCurrentTab() {},
          onShowTab() {},
        },
      },
    });

    vm.runInContext(`${rawSrc}\ninitTabs(); applyTabShortcuts();`, ctx);

    // 1. Verificar que el orden de apendizado y visibilidad coinciden con settings
    assert.deepEqual(appendedOrder.slice(0, 3), ['agenda', 'home', 'focus']);
    assert.equal(buttons.get('gaming').hidden, true);
    assert.equal(buttons.get('clipboard').hidden, true);
    assert.equal(buttons.get('agenda').hidden, false);
    assert.equal(tabbar.dataset.visibleCount, '6');
    assert.equal(tabbar.dataset.dense, 'false');

    // 2. Si mostramos 'agenda' y luego ocultamos 'agenda', salta automáticamente a la primera visible ('home')
    ctx.showTab('agenda');
    assert.equal(ctx.getCurrentTab(), 'agenda');
    state.settings.hiddenPages = ['agenda', 'gaming'];
    ctx.applyTabConfig();
    assert.equal(ctx.getCurrentTab(), 'home');
  });

  it('agenda.js renderiza TodoList 4/5, crea y edita tareas, conecta .ics, alterna Semana/Mes y posiciona la tira 06..24', async () => {
    const elements = new Map();
    const makeEl = (id) => {
      if (elements.has(id)) return elements.get(id);
      const listeners = new Map();
      const classes = new Set();
      const el = {
        id,
        hidden: id.includes('drawer') || id.includes('empty') || id.includes('delete') || id.includes('dot'),
        disabled: false,
        value: '',
        textContent: '',
        title: '',
        dataset: {},
        attributes: {},
        children: [],
        style: {
          props: {},
          setProperty(k, v) { this.props[k] = v; },
          getPropertyValue(k) { return this.props[k] || ''; },
          removeProperty(k) { delete this.props[k]; },
        },
        classList: {
          toggle(c, v) { if (v) classes.add(c); else classes.delete(c); },
          add(c) { classes.add(c); },
          remove(c) { classes.delete(c); },
          contains(c) { return classes.has(c); },
        },
        addEventListener(type, fn) {
          if (!listeners.has(type)) listeners.set(type, []);
          listeners.get(type).push(fn);
        },
        emit(type, payload = {}) {
          for (const fn of listeners.get(type) || []) {
            fn({ type, target: this, preventDefault() {}, stopPropagation() {}, ...payload });
          }
        },
        setAttribute(k, v) { this.attributes[k] = v; },
        getAttribute(k) { return this.attributes[k]; },
        removeAttribute(k) { delete this.attributes[k]; },
        appendChild(child) { this.children.push(child); return child; },
        append(...nodes) { this.children.push(...nodes); },
        replaceChildren(...nodes) { this.children = [...nodes]; },
        focus() {},
      };
      elements.set(id, el);
      return el;
    };

    const addedTasks = [];
    const updatedTasks = [];
    const toggledTasks = [];
    const setUrls = [];

    const state = { isExpanded: true, settings: { locale: 'es-ES', calendarIcsUrl: '' } };
    const rawSrc = fs
      .readFileSync(path.join(ROOT, 'renderer', 'modules', 'agenda.js'), 'utf8')
      .replace(/^import .*;\r?\n/gm, '')
      .replace(/^export /gm, '');

    let clockTickCb = null;

    const ctx = vm.createContext({
      state,
      Date,
      Math,
      Number,
      String,
      Array,
      Boolean,
      Promise,
      Intl,
      console,
      setTimeout: (fn) => { fn(); return 1; },
      clearTimeout() {},
      $: makeEl,
      setText: (el, v) => { if (el) el.textContent = v; },
      capitalize: (s) => (s ? s[0].toUpperCase() + s.slice(1) : ''),
      createMotionGroup: () => ({ play() {}, cancel() {} }),
      getMotionScale: () => 0,
      getCurrentTab: () => 'agenda',
      onTabChange() {},
      onPanelChange() {},
      onClockTick: (cb) => { clockTickCb = cb; },
      syncNoteTasks: () => {},
      document: {
        createElement: (tag) => makeEl(`${tag}_${Math.random()}`),
        createElementNS: (_ns, tag) => makeEl(`svg_${tag}_${Math.random()}`),
      },
      window: {
        notch: {
          tasks: {
            get: async () => ({ tasks: [] }),
            add: async (data) => {
              const t = { id: `t_${addedTasks.length + 1}`, completed: false, ...data };
              addedTasks.push(t);
              return { ok: true, task: t };
            },
            update: async (id, changes) => {
              updatedTasks.push({ id, changes });
              return { ok: true };
            },
            toggle: async (id) => {
              toggledTasks.push(id);
              return { ok: true };
            },
            remove: async () => ({ ok: true }),
            onChange() {},
          },
          calendar: {
            get: async () => ({ configured: false, events: [] }),
            sync: async () => ({ ok: true, count: 2 }),
            setUrl: async (url) => {
              setUrls.push(url);
              return {
                ok: true,
                count: 2,
                state: {
                  configured: true,
                  url,
                  lastError: '',
                  icalCount: 2,
                  events: [],
                },
              };
            },
            onChange() {},
          },
          schedule: {
            onChange() {},
          },
        },
      },
    });

    vm.runInContext(`${rawSrc}\ninitAgenda();`, ctx);

    makeEl('view-agenda').classList.add('is-active');
    const todayStr = ctx.formatLocalDate(new Date());

    // 1. Cargar 5 tareas (4 completadas, 1 pendiente) y 2 eventos iCal para hoy
    ctx.setAgendaTasks({
      tasks: [
        { id: 't1', text: 'Revisar PR de seguridad', dueTime: '08:30', priority: 'urgent', date: todayStr, completed: false },
        { id: 't2', text: 'Actualizar esquema iCal', dueTime: '10:00', priority: 'normal', date: todayStr, completed: true },
        { id: 't3', text: 'Pruebas unitarias Hito 3', dueTime: '11:30', priority: 'normal', date: todayStr, completed: true },
        { id: 't4', text: 'Ajustar dock 720px', dueTime: '13:00', priority: 'normal', date: todayStr, completed: true },
        { id: 't5', text: 'Documentar cambios', dueTime: '16:00', priority: 'normal', date: todayStr, completed: true },
      ],
      urgentCount: 1,
      completedCount: 4,
      totalCount: 5,
    });

    ctx.setAgendaCalendar({
      configured: true,
      url: 'https://calendar.google.com/calendar/ical/demo/basic.ics',
      icalCount: 2,
      events: [
        { id: 'ev1', title: 'Daily Sync Google Meet', date: todayStr, time: '09:00', allDay: false, source: 'ical' },
        { id: 'ev2', title: 'Demo de producto', date: todayStr, time: '14:30', allDay: false, source: 'ical' },
      ],
    });

    // Verificar contador 4/5 y lista combinada (2 eventos + 5 tareas = 7 filas)
    assert.equal(makeEl('agenda-todo-ratio').textContent, '4/5');
    assert.equal(makeEl('agenda-center-counts').textContent, '2 eventos · 5 tareas');
    const listItems = makeEl('agenda-combined-list').children;
    assert.equal(listItems.length, 7);
    assert.ok(listItems.some((li) => li.className.includes('is-event')));
    assert.ok(listItems.some((li) => li.className.includes('is-task')));

    // 2. "+ Nueva tarea" abre el drawer y envía tasks.add
    makeEl('agenda-add-task-btn').emit('click');
    assert.equal(makeEl('agenda-task-drawer').hidden, false);
    makeEl('agenda-task-title').value = 'Preparar release';
    makeEl('agenda-task-time').value = '17:45';
    makeEl('agenda-task-urgent').emit('click');
    makeEl('agenda-task-form').emit('submit');
    await new Promise((r) => setImmediate(r));
    assert.equal(addedTasks.length, 1);
    assert.equal(addedTasks[0].text, 'Preparar release');
    assert.equal(addedTasks[0].dueTime, '17:45');
    assert.equal(addedTasks[0].priority, 'urgent');

    // 3. "Editar tarea" abre el drawer con la tarea seleccionada y envía tasks.update
    makeEl('agenda-edit-task-btn').emit('click');
    assert.equal(makeEl('agenda-task-drawer').hidden, false);
    assert.equal(makeEl('agenda-task-title').value, 'Revisar PR de seguridad');
    makeEl('agenda-task-title').value = 'Revisar PR de seguridad (aprobado)';
    makeEl('agenda-task-time').value = '08:45';
    ctx.selectDay('2030-02-01');
    assert.equal(makeEl('agenda-todo-ratio').textContent, '0/0');
    assert.equal(makeEl('agenda-edit-task-btn').disabled, true);
    makeEl('agenda-task-form').emit('submit');
    await new Promise((r) => setImmediate(r));
    assert.equal(updatedTasks.length, 1);
    assert.equal(updatedTasks[0].id, 't1');
    assert.equal(updatedTasks[0].changes.text, 'Revisar PR de seguridad (aprobado)');
    assert.equal(updatedTasks[0].changes.dueTime, '08:45');
    assert.equal(Object.hasOwn(updatedTasks[0].changes, 'date'), false, 'Editar el texto no mueve la tarea a otro día');

    // 4. Conmutador Semana / Mes y tira horaria 06..24
    assert.ok(makeEl('agenda-cal-grid').children.length >= 35, 'En modo Mes debe pintar 35 o 42 días');
    makeEl('agenda-mode-week').emit('click');
    assert.equal(makeEl('agenda-cal-grid').dataset.mode, 'week');
    assert.equal(makeEl('agenda-cal-grid').children.length, 7, 'En modo Semana debe pintar 7 días');

    // A las 15:00 (9h después de las 06:00 sobre un tramo de 18h -> 50.0%)
    clockTickCb?.(new Date(2026, 10, 17, 15, 0, 0, 0));
    assert.equal(makeEl('agenda-time-marker').style.getPropertyValue('--time-pos'), '50.0%');
    state.isExpanded = false;
    clockTickCb?.(new Date(2026, 10, 17, 16, 0, 0, 0));
    assert.equal(makeEl('agenda-time-marker').style.getPropertyValue('--time-pos'), '50.0%');

    makeEl('agenda-mode-month').emit('click');
    ctx.selectDay('2026-01-31');
    makeEl('agenda-cal-next').emit('click');
    assert.match(makeEl('agenda-cal-period').textContent, /febrero/i);

    // 5. Configurar enlace .ics desde la vista Agenda
    makeEl('agenda-ical-btn').emit('click');
    assert.equal(makeEl('agenda-ical-drawer').hidden, false);
    makeEl('agenda-ical-input').value = 'https://calendar.google.com/calendar/ical/user/basic.ics';
    makeEl('agenda-ical-form').emit('submit');
    await new Promise((r) => setImmediate(r));
    assert.equal(setUrls[0], 'https://calendar.google.com/calendar/ical/user/basic.ics');
  });

  it('Casa de Clawd expone el gestor de Páginas (tarjetas arrastrables ↕ e interruptores) y ajustes de Google Calendar (.ics)', () => {
    const html = fs.readFileSync(path.join(ROOT, 'renderer', 'casa-clawd.html'), 'utf8');
    const css = fs.readFileSync(path.join(ROOT, 'renderer', 'casa-clawd.css'), 'utf8');
    const js = fs.readFileSync(path.join(ROOT, 'renderer', 'casa-clawd.js'), 'utf8');

    assert.ok(html.includes('id="casa-pages-manager"'), 'casa-clawd.html debe incluir #casa-pages-manager');
    assert.ok(html.includes('id="casa-pages-list"'), 'casa-clawd.html debe incluir #casa-pages-list');
    assert.ok(html.includes('id="btn-reset-pages"'), 'casa-clawd.html debe incluir #btn-reset-pages');
    for (const key of ['calendarIcsUrl', 'calendarSyncMinutes', 'calendarReminders', 'calendarReminderMinutes']) {
      assert.ok(html.includes(`data-key="${key}"`), `casa-clawd.html debe incluir control data-key="${key}"`);
    }

    assert.ok(css.includes('.casa-page-card'), 'casa-clawd.css debe estilizar .casa-page-card');
    assert.ok(css.includes('.casa-page-handle'), 'casa-clawd.css debe estilizar .casa-page-handle');
    assert.ok(css.includes('touch-action: none'), 'El asa de arrastre debe declarar touch-action: none');
    assert.ok(js.includes('PAGE_CATALOG'), 'casa-clawd.js debe definir PAGE_CATALOG con las 8 páginas');
    assert.ok(js.includes("saveSetting('pageOrder'"), 'casa-clawd.js debe guardar pageOrder');
    assert.ok(js.includes("saveSetting('hiddenPages'"), 'casa-clawd.js debe guardar hiddenPages');
  });
});

