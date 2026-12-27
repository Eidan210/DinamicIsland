// =============================================================================
//  main/timers.js — Temporizador y alarmas rápidas
// -----------------------------------------------------------------------------
//  Una cuenta aparte del Focus: «Hey Michi, 10 minutos», «alarma a las 7», o
//  desde el menú del clic derecho. Vive aquí (y no en la página) para que avise
//  a su hora aunque la isla esté escondida: Chromium frena los temporizadores
//  de las páginas que no se ven; los del proceso principal, no.
//
//  Se guarda en %APPDATA%\Notch\temporizadores.json con la hora exacta en que
//  termina: si cierras Michi o apagas el equipo, al volver sigue donde iba.
//
//  Un solo setTimeout, para lo próximo que toque. La página dibuja la cuenta
//  ella sola con `endsAt`: aquí no se manda nada cada segundo.
// =============================================================================

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const core = require('./timers-core');

const FILE = 'temporizadores.json';
/** Al dormir el equipo, el reloj de setTimeout se para: por si acaso se vuelve a mirar al menos cada minuto. */
const MAX_WAIT = core.MINUTE;

/**
 * @param {object} deps lo que toca fuera (en las pruebas se sustituye):
 *   now, setTimeout, clearTimeout · read(), write(data) · settings() · send(channel, payload) ·
 *   systemDnd() → Promise<boolean> · hidden() → la isla no se ve · notify({title, body}, onClick) → {close} ·
 *   notice(aviso) · focusLeft() → ms o null
 */
function createTimers(deps) {
  let list = [];
  let handle = null;
  let serial = 0;
  let stopped = true;
  const banners = new Map(); // id → notificación de Windows en pantalla

  const now = () => deps.now();
  const hour12 = () => deps.settings().hour12 === true;
  const find = (id) => list.find((timer) => timer.id === id) || null;
  const newId = () => `${now().toString(36)}${(serial++).toString(36)}`;

  // ---------------------------------------------------------------------------
  //  Lo que ve la página
  // ---------------------------------------------------------------------------

  function view(timer) {
    const ringing = timer.status === 'ringing';
    return {
      id: timer.id,
      kind: timer.kind,
      status: timer.status,
      name: core.labelOf(timer, hour12()),
      label: timer.label,
      endsAt: timer.endsAt,
      remainingMs: timer.remainingMs,
      totalMs: timer.totalMs,
      // una alarma espera en la página de Focus y sale en la isla en su última hora
      showFrom: timer.kind === 'alarm' && !ringing ? timer.endsAt - core.ALARM_SHOW_MS : 0,
      ...(ringing ? {
        title: timer.kind === 'alarm' ? `¡${/^1:/.test(core.clockText(timer.endsAt, hour12())) ? 'Es la' : 'Son las'} ${core.clockText(timer.endsAt, hour12())}!` : '¡Tiempo!',
        again: timer.kind === 'alarm' ? '+5 min' : 'Repetir',
        sound: timer.sound === true,
        quiet: timer.quiet === true,
      } : {}),
    };
  }

  const getState = () => ({ timers: core.sortTimers(list).map(view) });

  function changed() {
    deps.send('timers:state', getState());
    deps.write({ version: 1, timers: list.map(({ sound, quiet, quietAt, ...timer }) => timer) });
    arm();
  }

  /** Lo que se lee un momento en la isla: qué entendió y a qué hora avisa. `done` pone el check: false si solo contesta. */
  let lastNote = null; // lo último que dijo, en dos partes: la tarjeta de Hey Michi enseña lo mismo
  function note(title, sub, done = true) {
    lastNote = { title, sub, done };
    deps.send('timers:note', { title, sub, done });
  }

  // ---------------------------------------------------------------------------
  //  El reloj
  // ---------------------------------------------------------------------------

  function arm() {
    deps.clearTimeout(handle);
    handle = null;
    if (stopped) return;
    const at = now();
    const next = [];
    for (const timer of list) {
      if (timer.status === 'running') {
        next.push(timer.endsAt);
        if (timer.kind === 'alarm' && timer.endsAt - core.ALARM_SHOW_MS > at) next.push(timer.endsAt - core.ALARM_SHOW_MS);
      } else if (timer.status === 'ringing' && !timer.quiet) next.push(timer.quietAt);
    }
    if (!next.length) return;
    handle = deps.setTimeout(tick, Math.min(MAX_WAIT, Math.max(0, Math.min(...next) - at)));
    handle?.unref?.();
  }

  function tick() {
    if (stopped) return;
    const at = now();
    let touched = false;
    for (const timer of core.sortTimers(list)) {
      if (timer.status === 'running' && timer.endsAt - at <= 15) { finish(timer, at); touched = true; }
      else if (timer.status === 'running' && timer.kind === 'alarm' && !timer.shown && timer.endsAt - at <= core.ALARM_SHOW_MS) { timer.shown = true; touched = true; }
      else if (timer.status === 'ringing' && !timer.quiet && at >= timer.quietAt) { timer.quiet = true; touched = true; }
    }
    if (touched) changed();
    else arm();
  }

  /** Llegó a cero: suena y la isla vibra. Si acabó hace rato (equipo dormido o Michi cerrado), solo se cuenta. */
  function finish(timer, at) {
    if (at - timer.endsAt > core.LATE_MS) {
      list = list.filter((other) => other !== timer);
      const name = timer.label || (timer.kind === 'alarm' ? 'La alarma' : 'El temporizador');
      deps.notice({
        kind: 'timer', tone: 'warning', alert: true, key: `timer-${timer.id}`,
        title: `${name} ${timer.kind === 'alarm' ? 'era' : 'terminó'} ${core.atText(timer.endsAt, hour12(), true)}`,
        text: 'El equipo estaba dormido o Michi cerrado',
      });
      return;
    }
    ring(timer, at);
  }

  function ring(timer, at) {
    timer.status = 'ringing';
    timer.remainingMs = null;
    timer.quietAt = at + (deps.hidden() ? core.HIDDEN_RING_MS : core.RING_MS);
    timer.quiet = false;
    timer.sound = false;
    // Con «No molestar» (el de Michi o el de Windows) no suena, pero la isla lo muestra igual: lo pediste tú.
    const settings = deps.settings();
    if (settings.timerSound !== false && settings.doNotDisturb !== true) {
      const allow = (blocked) => {
        if (blocked || timer.status !== 'ringing' || !list.includes(timer)) return;
        timer.sound = true;
        deps.send('timers:state', getState());
      };
      if (settings.respectSystemDnd === false) timer.sound = true;
      else Promise.resolve(deps.systemDnd()).then(allow, () => allow(false));
    }
    // La isla no se ve (pantalla completa o escondida): notificación de Windows. Pulsarla es «Listo».
    if (deps.hidden()) {
      const shown = view(timer);
      const banner = deps.notify({ title: shown.title, body: shown.name }, () => done(timer.id));
      if (banner) banners.set(timer.id, banner);
    }
  }

  // ---------------------------------------------------------------------------
  //  Lo que se puede pedir
  // ---------------------------------------------------------------------------

  const tooMany = () => (list.length >= core.MAX_TIMERS ? `Ya tienes ${core.MAX_TIMERS} cuentas en marcha. Quita alguna para poner otra.` : '');

  function start({ seconds, label = '' } = {}) {
    const action = core.validateTimer({ command: 'start', seconds, label });
    if (!action) return { ok: false, error: 'Dime cuánto tiempo, de 1 segundo a 24 horas.' };
    if (tooMany()) return { ok: false, error: tooMany() };
    const at = now();
    const ms = action.seconds * core.SECOND;
    const timer = { id: newId(), kind: 'timer', label: action.label, durationMs: ms, totalMs: ms, status: 'running', endsAt: at + ms, remainingMs: null, createdAt: at };
    list.push(timer);
    changed();
    return { ok: true, id: timer.id, ...say(timer, at) };
  }

  function alarm({ time, either = false, date = null, label = '' } = {}) {
    const action = core.validateTimer({ command: 'alarm', time, either, date, label });
    if (!action) return { ok: false, error: 'Dime a qué hora, por ejemplo «alarma a las 7».' };
    const at = now();
    const endsAt = core.nextAt(action, at);
    // la misma alarma pedida dos veces es una sola
    const same = list.find((timer) => timer.kind === 'alarm' && timer.status === 'running' && timer.endsAt === endsAt);
    if (same) {
      if (action.label) same.label = action.label;
      changed();
      return { ok: true, id: same.id, ...say(same, at) };
    }
    if (tooMany()) return { ok: false, error: tooMany() };
    const timer = {
      id: newId(), kind: 'alarm', label: action.label, durationMs: Math.max(core.SECOND, endsAt - at), totalMs: Math.min(core.ALARM_SHOW_MS, endsAt - at),
      status: 'running', endsAt, remainingMs: null, createdAt: at, at: endsAt, shown: endsAt - at <= core.ALARM_SHOW_MS,
    };
    list.push(timer);
    changed();
    return { ok: true, id: timer.id, ...say(timer, at) };
  }

  /** Con su punto final, sin repetirlo en «p. m.». */
  const dot = (text) => (text.endsWith('.') ? text : `${text}.`);

  /** Confirmación: lo que se ve en la isla y lo que Michi contesta. */
  function say(timer, at) {
    const text = core.confirmText(timer, at, hour12());
    note(text.title, text.sub);
    const seconds = timer.durationMs / core.SECOND;
    const first = timer.kind === 'alarm' ? text.title : `${timer.label ? `${timer.label}: ` : 'Temporizador de '}${core.durationWords(seconds)}`;
    return { note: text, reply: `${dot(first)} ${dot(text.sub)}` };
  }

  function pause(id) {
    const timer = find(id);
    if (!timer || timer.kind !== 'timer' || timer.status !== 'running') return false;
    timer.remainingMs = Math.max(core.SECOND, timer.endsAt - now());
    timer.endsAt = null;
    timer.status = 'paused';
    changed();
    return true;
  }

  function resume(id) {
    const timer = find(id);
    if (!timer || timer.status !== 'paused') return false;
    timer.endsAt = now() + timer.remainingMs;
    timer.remainingMs = null;
    timer.status = 'running';
    changed();
    return true;
  }

  const toggle = (id) => (find(id)?.status === 'paused' ? resume(id) : pause(id));

  /** «+1»: un minuto más. Si está sonando, vuelve a contar ese tiempo. */
  function add(id, ms) {
    const timer = find(id);
    if (!timer || !(ms > 0)) return false;
    const at = now();
    if (timer.status === 'ringing') {
      hush(timer);
      Object.assign(timer, { status: 'running', endsAt: at + ms, totalMs: ms, shown: true });
    } else {
      const left = core.leftOf(timer, at) + ms;
      if (left > core.MAX_SECONDS * core.SECOND && timer.kind === 'timer') return false;
      if (timer.status === 'paused') timer.remainingMs = left;
      else timer.endsAt += ms;
      if (timer.kind === 'alarm') timer.at = timer.endsAt;
      timer.totalMs = Math.max(timer.totalMs + ms, 0);
    }
    changed();
    return true;
  }

  function hush(timer) {
    try { banners.get(timer.id)?.close?.(); } catch {}
    banners.delete(timer.id);
    for (const key of ['quietAt', 'quiet', 'sound']) delete timer[key];
  }

  /** Quitar una cuenta: «detener», «Listo» o la ✕ de la lista. */
  function stop(id) {
    const timer = find(id);
    if (!timer) return false;
    hush(timer);
    list = list.filter((other) => other !== timer);
    changed();
    return true;
  }

  const done = (id) => (find(id)?.status === 'ringing' ? stop(id) : false);

  /** «Repetir» vuelve a contar lo mismo; en una alarma, el botón es «+5 min». */
  function repeat(id) {
    const timer = find(id);
    if (!timer || timer.status !== 'ringing') return false;
    if (timer.kind === 'alarm') return add(id, core.SNOOZE_MS);
    hush(timer);
    Object.assign(timer, { status: 'running', endsAt: now() + timer.durationMs, totalMs: timer.durationMs });
    changed();
    return true;
  }

  /** Los botones de la isla y del panel. */
  function act(id, action) {
    switch (action) {
      case 'toggle': return toggle(id);
      case 'add': return add(id, core.MINUTE);
      case 'stop': return stop(id);
      case 'done': return done(id);
      case 'repeat': return repeat(id);
      default: return false;
    }
  }

  // ---------------------------------------------------------------------------
  //  Por voz y en la paleta: «cuánto falta», «quita la alarma de las 7»…
  // ---------------------------------------------------------------------------

  const plain = (text) => String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

  /** Las cuentas de las que habla la frase. */
  function match({ label = '', kind = '', seconds = 0, time = '', either = false }) {
    let found = core.sortTimers(list).filter((timer) => !kind || timer.kind === kind);
    if (label) {
      const wanted = plain(label);
      found = found.filter((timer) => plain(timer.label) === wanted || plain(timer.label).includes(wanted) || wanted.includes(plain(timer.label) || '\u0000'));
    }
    if (seconds) found = found.filter((timer) => timer.durationMs === seconds * core.SECOND);
    if (time) {
      const [hour, minute] = time.split(':').map(Number);
      found = found.filter((timer) => {
        const date = new Date(timer.at || timer.endsAt);
        return date.getMinutes() === minute && (either ? date.getHours() % 12 === hour % 12 : date.getHours() === hour);
      });
    }
    return found;
  }

  const nameOf = (timer) => (timer.kind === 'alarm' ? 'Alarma' : 'Temporizador');
  function answer(title, sub, reply, ok = true) {
    note(title, sub, ok);
    return reply;
  }
  function none(kind, asked) {
    const text = asked ? 'No encontré esa cuenta.' : kind === 'alarm' ? 'No tienes alarmas puestas.' : 'No hay ningún temporizador en marcha.';
    return answer(asked ? 'No la encontré' : kind === 'alarm' ? 'Sin alarmas' : 'Sin temporizadores', 'Di «10 minutos» para poner uno', text, false);
  }

  /** Una acción ya validada → lo que contesta Michi. */
  function command(action) {
    lastNote = null;
    const at = now();
    const asked = Boolean(action.label || action.seconds || action.time);
    switch (action.command) {
      case 'start': case 'alarm': {
        const result = action.command === 'start' ? start(action) : alarm(action);
        return result.ok ? result.reply : answer('No pude ponerlo', result.error, result.error, false);
      }
      case 'done': case 'repeat': {
        const ringing = core.sortTimers(list).find((timer) => timer.status === 'ringing');
        if (!ringing) return none('');
        const { name } = view(ringing);
        act(ringing.id, action.command);
        return action.command === 'done' ? 'Listo.' : ringing.kind === 'alarm' ? 'Te aviso en 5 minutos.' : `${name}: vuelvo a contar.`;
      }
      case 'cancel': {
        let found = match(action);
        // «quita la alarma» mientras suena: la que suena, sea alarma o temporizador
        const ringing = !asked && core.sortTimers(list).filter((timer) => timer.status === 'ringing');
        if (ringing?.length && !action.all) found = ringing;
        if (!found.length) return none(action.kind, asked);
        const gone = action.all ? found : found.slice(0, 1);
        const { name } = view(gone[0]);
        for (const timer of gone) stop(timer.id);
        if (gone.length > 1) return answer(`Quité ${gone.length} ${action.kind === 'alarm' ? 'alarmas' : 'temporizadores'}`, 'No queda ninguno', `Quité ${gone.length} ${action.kind === 'alarm' ? 'alarmas' : 'temporizadores'}.`);
        const title = `${nameOf(gone[0])} ${gone[0].kind === 'alarm' ? 'quitada' : 'cancelado'}`;
        return answer(title, name, `${title}: ${name}.`);
      }
      case 'pause': case 'resume': {
        const wanted = action.command === 'pause' ? 'running' : 'paused';
        const timer = match({ ...action, kind: 'timer' }).find((one) => one.status === wanted);
        if (!timer) return none('timer', asked);
        act(timer.id, 'toggle');
        const left = core.countText(core.leftOf(timer, at));
        const title = action.command === 'pause' ? 'Temporizador en pausa' : 'Sigue contando';
        return answer(title, `Quedan ${left}`, `${title}. Quedan ${left}.`);
      }
      case 'add': {
        const timer = match({ label: action.label })[0];
        if (!timer) return none('timer', Boolean(action.label));
        if (!add(timer.id, action.seconds * core.SECOND)) return answer('No cabe más tiempo', 'Cuento hasta 24 horas', 'No puedo contar más de 24 horas.', false);
        const words = core.durationWords(action.seconds);
        return answer(`${core.durationText(action.seconds)} más`, `Quedan ${core.countText(core.leftOf(timer, at))}`, `Le sumé ${words}. Quedan ${core.countText(core.leftOf(timer, at))}.`);
      }
      case 'left': {
        const found = match({ label: action.label }).filter((timer) => timer.status !== 'ringing');
        if (!found.length) {
          const focus = action.label ? null : deps.focusLeft();
          if (focus > 0) return answer(`Quedan ${core.countText(focus)}`, 'Focus', `Quedan ${core.durationWords(Math.ceil(focus / core.MINUTE) * 60)} de Focus.`, false);
          return none('timer', Boolean(action.label));
        }
        const said = (timer) => (timer.kind === 'alarm' && timer.endsAt - at > core.ALARM_SHOW_MS
          ? core.durationText(Math.round((timer.endsAt - at) / core.MINUTE) * 60) : core.countText(core.leftOf(timer, at)));
        return answer(`Quedan ${said(found[0])}`, view(found[0]).name,
          `Quedan ${found.slice(0, 3).map((timer) => `${said(timer)} de ${timer.label || (timer.kind === 'alarm' ? `la alarma de ${core.atText(timer.endsAt, hour12(), true).replace(/^a /, '')}` : 'temporizador')}`).join(' y ')}.`, false);
      }
      default: return 'Eso no lo puedo hacer por voz.';
    }
  }

  // ---------------------------------------------------------------------------
  //  Vida
  // ---------------------------------------------------------------------------

  function init() {
    list = core.cleanStored(deps.read());
    stopped = false;
    // lo que sonaba al cerrar vuelve a sonar (o se cuenta como tarde)
    for (const timer of list) if (timer.status === 'ringing') timer.status = 'running';
    tick();
  }

  function shutdown() {
    stopped = true;
    deps.clearTimeout(handle);
    handle = null;
    for (const banner of banners.values()) { try { banner.close?.(); } catch {} }
    banners.clear();
  }

  /** Cambió un ajuste: si apagas el sonido o enciendes «No molestar» mientras suena, calla ya. */
  function onSettingsChanged() {
    const settings = deps.settings();
    if (settings.timerSound === false || settings.doNotDisturb === true) for (const timer of list) if (timer.sound) timer.sound = false;
    if (list.length) deps.send('timers:state', getState());
  }

  return {
    init, shutdown, tick, getState, start, alarm, act, add, command, onSettingsChanged,
    isRinging: () => list.some((timer) => timer.status === 'ringing'),
    said: () => lastNote,
    running: () => core.sortTimers(list).map(view),
  };
}

// -----------------------------------------------------------------------------
//  El de verdad (con Electron)
// -----------------------------------------------------------------------------

function realDeps() {
  const { app, Notification, nativeImage } = require('electron');
  const { state, ROOT_DIR } = require('./state');
  const helper = require('./helper');
  const file = () => path.join(app.getPath('userData'), FILE);
  let saving = Promise.resolve();
  let dndWaiting = null;
  helper.onHelperMessage('notifications-status', (message) => dndWaiting?.(message?.dndActive === true));
  return {
    now: () => Date.now(),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (handle) => clearTimeout(handle),
    settings: () => state.settings || {},
    send: require('./bridge').sendToRenderer,
    read() {
      try { return JSON.parse(fs.readFileSync(file(), 'utf8')); } catch (error) {
        if (error.code !== 'ENOENT') console.warn(`[timers] No se pudo leer ${FILE}: ${error.message}`);
        return null;
      }
    },
    // Primero un archivo aparte y luego el cambio de nombre: si se va la luz, no queda a medias.
    write(data) {
      const target = file();
      saving = saving.then(async () => {
        const temp = `${target}.tmp`;
        try {
          await fs.promises.mkdir(path.dirname(target), { recursive: true });
          await fs.promises.writeFile(temp, JSON.stringify(data, null, 2) + '\n', 'utf8');
          await fs.promises.rename(temp, target);
        } catch (error) { console.warn(`[timers] No se pudo guardar ${FILE}: ${error.message}`); }
      });
    },
    /** ¿Windows está en «No molestar»? Lo sabe el ayudante; si no contesta enseguida, se da por apagado. */
    systemDnd() {
      if (process.platform !== 'win32' || helper.getHelperStatus() !== 'ok') return Promise.resolve(false);
      return new Promise((resolve) => {
        const finish = (value) => { clearTimeout(limit); dndWaiting = null; resolve(value); };
        const limit = setTimeout(() => finish(false), 400);
        dndWaiting = finish;
        helper.sendToHelper('notifications status');
      });
    },
    hidden() {
      const win = state.win;
      return Boolean(state.fullscreenHidden || state.isPaused || !win || win.isDestroyed?.() || !win.isVisible?.());
    },
    notify({ title, body }, onClick) {
      if (!Notification.isSupported()) return null;
      const banner = new Notification({ title, body, silent: true, icon: nativeImage.createFromPath(path.join(ROOT_DIR, 'assets', 'icon.png')) });
      banner.on('click', onClick);
      banner.show();
      return banner;
    },
    notice: (notice) => require('./notices').addNotice(notice),
    focusLeft() {
      const focus = require('./pomodoro').getPomodoroState();
      return ['running', 'paused'].includes(focus.status) ? focus.remainingMs : null;
    },
  };
}

let real = null;
const timers = () => (real ||= createTimers(realDeps()));

module.exports = {
  createTimers,
  initTimers: () => timers().init(),
  stopTimers: () => real?.shutdown(),
  /** El equipo despertó: puede que algo haya terminado mientras dormía. */
  onResume: () => real?.tick(),
  onSettingsChanged: () => real?.onSettingsChanged(),
  getTimers: () => timers().getState(),
  startTimer: (options) => timers().start(options),
  startAlarm: (options) => timers().alarm(options),
  timerAction: (id, action) => timers().act(String(id || ''), String(action || '')),
  command: (action) => timers().command(action),
  /** Título y detalle de la última orden, o null si solo contestó («Listo.»). */
  said: () => real?.said() || null,
  isRinging: () => real?.isRinging() === true,
  runningTimers: () => real?.running() || [],
};
