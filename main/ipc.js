// =============================================================================
//  main/ipc.js — Lo que la página puede pedirle al proceso principal
// -----------------------------------------------------------------------------
//  Cada canal de aquí corresponde a una función de window.notch en preload.js.
//  Mirar este archivo es la forma rápida de saber TODO lo que la página puede
//  hacer (y nada más).
// =============================================================================

'use strict';

const { PAGES, state } = require('./state');
const { onRendererMessage, onRendererRequest, sendToRenderer } = require('./bridge');
const notchWindow = require('./window');
const pomodoro = require('./pomodoro');
const timers = require('./timers');
const links = require('./links');
const music = require('./music');
const lyrics = require('./lyrics');
const audio = require('./audio');
const privacy = require('./privacy');
const airpods = require('./airpods');
const calls = require('./calls');
const volume = require('./volume');
const note = require('./note');
const notices = require('./notices');
const theme = require('./theme');
const aiSessions = require('./ai-sessions');
const aiServer = require('./ai-server');
const aiChat = require('./ai-chat');
const { getLocalAi } = require('./local-ai');
const { getNotchVault } = require('./memory-vault');
const { isPremiumEdition } = require('./edition');
const { MAX_DRAFT_CHARS } = require('./chat-draft');
const idle = require('./idle');
const home = require('./home');
const clipboardHistory = require('./clipboard');
const tray = require('./tray');
const tasks = require('./tasks');
const water = require('./water');
const schedule = require('./schedule');
const focusStats = require('./focus-stats');
const gaming = require('./gaming');
const weather = require('./weather');
const { app, clipboard, shell } = require('electron');
const config = require('./config');

/** Una lista de textos de la página (ids, rutas...), revisada. */
let recordingTimer = null;
function stringList(value, max) {
  return Array.isArray(value) ? value.filter((item) => typeof item === 'string').slice(0, max) : [];
}

function registerIpcHandlers() {
  require('./plus/ipc').registerPlusIpc();
  let pendingMemoryRequest;
  const draftId = id => typeof id === 'string' && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.test(id);
  // Ventana
  onRendererRequest('edition:get', () => isPremiumEdition() ? 'premium' : 'beta');
  // Licencia Premium y actualizaciones (Casa › Premium)
  const license = require('./license');
  const updater = require('./updater');
  onRendererRequest('license:get', () => license.describe(), { casa: true });
  onRendererRequest('license:activate', (text) => (typeof text === 'string' && text.length <= 2048
    ? license.activate(text) : { ok: false, error: 'La licencia no es válida.' }), { casa: true });
  onRendererRequest('license:deactivate', () => license.deactivate(), { casa: true });
  onRendererRequest('license:start-trial', () => license.startTrial(), { casa: true });
  onRendererRequest('update:get', () => updater.getStatus(), { casa: true });
  onRendererRequest('update:check', () => updater.check({ manual: true }), { casa: true });
  onRendererRequest('update:install', () => updater.installNow(), { casa: true });
  onRendererRequest('settings:get', () => state.settings, { casa: true });
  onRendererRequest('settings:displays:get', () => notchWindow.getDisplayOptions(), { casa: true });
  onRendererRequest('settings:save-key', (key, value) => {
    // Solo claves conocidas: la Casa (otra ventana) no puede escribir claves arbitrarias.
    const cleanKey = String(key);
    if (!Object.prototype.hasOwnProperty.call(config.DEFAULT_SETTINGS, cleanKey)) return { ok: false };
    const ok = config.saveSetting(cleanKey, value) !== false;
    if (ok && state.settings && typeof state.settings === 'object') {
      const previous = { ...state.settings };
      state.settings = config.validateSettings({ ...state.settings, [cleanKey]: value });
      if (['shortcut', 'pageShortcuts', 'aiShortcut', 'voiceShortcut', 'ocrShortcut', 'translateShortcut', 'pageOrder', 'hiddenPages'].includes(cleanKey)) {
        try { require('./shortcuts').registerShortcuts(); } catch {}
      }
      if (cleanKey.startsWith('meeting')) {
        try { require('./plus/meeting').tick(); } catch {}
      }
      if (cleanKey.startsWith('task')) require('./tasks').onSettingsChanged();
      if (cleanKey.startsWith('weather')) weather.onSettingsChanged(previous, state.settings);
      if (cleanKey.startsWith('calendar')) {
        try { require('./calendar').onSettingsChanged(previous); } catch {}
      }
      if (cleanKey === 'pomodoroMinutes' || cleanKey === 'focusPreset') pomodoro.onSettingsChanged();
      if (['timerSound', 'doNotDisturb', 'hour12'].includes(cleanKey)) timers.onSettingsChanged();
      if (cleanKey.startsWith('heyMichi')) {
        try { require('./hey-michi').onSettingsChanged(previous); } catch {}
      }
      if (cleanKey === 'screenMode') {
        try { require('./plus/screens').syncScreens(); } catch {}
      }
      if (cleanKey === 'githubStreak' || cleanKey === 'michiPersonality') {
        try { require('./plus/mood').syncRepos(); } catch {}
      }
      if (cleanKey === 'githubStreakHour') {
        try { require('./plus/commits').syncCommits(); } catch {}
      }
      if (cleanKey === 'studyStreak' || cleanKey.startsWith('streak')) {
        try { require('./plus/streak').syncStreak(); } catch {}
      }
      if (cleanKey.startsWith('desktopWidget')) {
        try { require('./plus/widgets').syncWidgets(); } catch {}
      }
      if (cleanKey === 'musicPulse') {
        try { require('./plus/pulse').sync(); } catch {}
      }
      notchWindow.applyScreenPlacement(previous);
      if (cleanKey === 'smartIsland') notchWindow.syncSmartIsland(previous);
      sendToRenderer('settings:changed', state.settings);
    }
    return { ok };
  }, { casa: true });
  // Ajustes está grabando un atajo: los globales descansan para que las teclas le lleguen a él
  onRendererRequest('casa:record-shortcut', (on) => {
    const shortcuts = require('./shortcuts');
    clearTimeout(recordingTimer);
    if (on === true) {
      shortcuts.unregisterShortcuts();
      recordingTimer = setTimeout(() => shortcuts.registerShortcuts(), 20000); // por si la ventana se cierra a medias
      recordingTimer.unref?.();
    } else shortcuts.registerShortcuts();
    return true;
  }, { casa: true });
  onRendererRequest('casa:island-picture', () => require('./island-picture').islandPicture(), { casa: true });
  onRendererMessage('casa:open', (section) => {
    const casaClawd = require('./casa-clawd');
    casaClawd.openCasaClawd(section === 'sec-ia' ? section : '');
  });
  onRendererMessage('casa:open-tray', () => notchWindow.openTab('clipboard', { files: true }), { casa: true });
  // la isla lleva 30 s sin usarse: Michi suelta la RAM que no está tocando
  onRendererMessage('app:rest-memory', () => require('./memory-rest').restMemory());
  onRendererMessage('app:rest-end', () => {
    require('./memory-rest').endRest();
    try { require('./plus/commits').onWake(); } catch {} // racha de GitHub: ¿hubo commits mientras tanto?
    weather.onWake();
  });
  onRendererMessage('app:open-data-folder', () => {
    try {
      const dir = typeof app?.getPath === 'function' ? app.getPath('userData') : '';
      if (dir && typeof shell?.openPath === 'function') shell.openPath(dir);
    } catch (err) {
      console.warn('[ipc] Error abriendo carpeta de datos:', err);
    }
  }, { casa: true });
  onRendererRequest('app:get-version', () => (typeof app?.getVersion === 'function' ? app.getVersion() : '0.18.0'), { casa: true });
  onRendererRequest('theme:get', () => theme.getEffectiveTheme());
  onRendererRequest('notch:wait-launch-window', () => notchWindow.waitForLaunchWindow());
  onRendererMessage('notch:open-welcome', () => notchWindow.setExpanded(true));
  onRendererRequest('welcome:show', () => { sendToRenderer('welcome:show'); notchWindow.setExpanded(true); return true; }, { casa: true });
  // El recorrido de Premium (main/recorrido.js)
  const { getTour } = require('./recorrido');
  onRendererRequest('tour:get', () => getTour().getState());
  onRendererRequest('tour:download', (want) => getTour().download({ voice: want?.voice === true, local: want?.local === true }));
  onRendererRequest('tour:back', () => getTour().back());
  onRendererMessage('tour:view', (view, hold) => getTour().show(typeof view === 'string' ? view : '', hold === true));
  onRendererMessage('notch:launch-greeting-finished', () => notchWindow.finishLaunchGreeting());
  onRendererMessage('notch:set-mouse-interactive', (interactive) => notchWindow.setMouseInteractive(interactive === true));
  onRendererMessage('notch:expand', () => notchWindow.setExpanded(true));
  onRendererMessage('notch:collapse', () => notchWindow.setExpanded(false, { restoreFocus: true }));
  onRendererMessage('notch:context-menu', () => notchWindow.showContextMenu());
  onRendererMessage('notch:release-focus', () => notchWindow.releaseFocus());
  onRendererMessage('notch:tab-changed', (tab) => {
    if (PAGES.includes(tab)) state.currentTab = tab;
  });

  // Gaming: fixed actions only; renderer cannot supply commands or worker paths.
  onRendererRequest('gaming:get', () => gaming.getState());
  onRendererRequest('gaming:start', () => gaming.start());
  onRendererRequest('gaming:stop', () => gaming.stop());
  onRendererRequest('gaming:restore', () => gaming.restore());
  onRendererRequest('gaming:accept-offer', (id) => { const result = gaming.acceptOffer(id); notchWindow.releaseFocus(); return result; });
  onRendererRequest('gaming:decline-offer', (id) => { const result = gaming.declineOffer(id); notchWindow.releaseFocus(); return result; });
  onRendererRequest('gaming:choose-script', () => gaming.chooseScript());
  onRendererRequest('gaming:open-tool', (kind) => gaming.openTool(kind));
  onRendererMessage('gaming:visible', (visible) => gaming.setVisible(visible === true));

  // Pomodoro
  onRendererRequest('pomodoro:get', () => pomodoro.getPomodoroState());
  onRendererMessage('pomodoro:start', () => pomodoro.startPomodoro());
  onRendererMessage('pomodoro:pause', () => pomodoro.pausePomodoro());
  onRendererMessage('pomodoro:reset', () => pomodoro.resetPomodoro());
  onRendererMessage('pomodoro:set-minutes', (minutes) => pomodoro.setPomodoroMinutes(minutes));
  onRendererMessage('pomodoro:set-preset', (preset) => pomodoro.setFocusPreset(preset));

  // Temporizador y alarmas rápidas (aparte del Focus)
  onRendererRequest('timers:get', () => timers.getTimers());
  onRendererRequest('timers:start', (seconds, label) => timers.startTimer({ seconds: Number(seconds), label: typeof label === 'string' ? label : '' }));
  onRendererMessage('timers:action', (id, action) => timers.timerAction(id, action));

  // Links
  onRendererRequest('links:get', () => links.getLinksForRenderer());
  onRendererMessage('links:open', (index) => links.openLink(index));
  onRendererRequest('links:details', (id) => links.getLinkDetails(String(id)));
  onRendererRequest('links:save', (id, value) => links.saveLink(typeof id === 'string' ? id : '', value));
  onRendererRequest('links:remove', (id) => links.removeLink(String(id)));

  // Home: qué widgets se ven, en qué orden y de qué tamaño (userData/home.json)
  onRendererRequest('home:get', () => home.getHomeLayout());
  onRendererRequest('home:save', (widgets) => home.saveHomeLayout(widgets));

  // Música, letras, salidas de audio y volumen
  onRendererRequest('media:get', () => music.getMusicState());
  onRendererMessage('media:command', (command, value) => music.sendMediaCommand(String(command), Number(value)));
  onRendererRequest('island:background-get', () => require('./island-background').getBackground());
  onRendererRequest('island:background-pick', () => require('./island-background').pickBackground(), { casa: true });
  onRendererRequest('island:background-clear', () => require('./island-background').clearBackground(), { casa: true });
  onRendererRequest('player:set-open', (open) => require('./floating-player').setOpen(open === true));
  onRendererMessage('media:set-activity', (enabled) => music.setMusicActivity(enabled === true));
  onRendererRequest('lyrics:get', () => lyrics.getLyricsState());
  onRendererMessage('lyrics:retry', () => lyrics.retryLyrics());
  onRendererRequest('lyrics:clear-cache', () => lyrics.clearCache(), { casa: true });
  onRendererRequest('audio:get', () => audio.getAudioState());
  onRendererRequest('privacy:get', () => privacy.getPrivacy());
  onRendererMessage('audio:set-output', (id) => audio.setOutputDevice(String(id)));
  onRendererRequest('airpods:get', () => airpods.getAirPodsState());
  onRendererRequest('calls:get', () => calls.getCallState());
  onRendererRequest('calls:open', id => calls.openCall(String(id)));
  onRendererRequest('airpods:refresh', () => airpods.refreshAirPods());
  onRendererRequest('airpods:set-mode', mode => airpods.setNoiseMode(String(mode)));
  onRendererRequest('airpods:repair', () => airpods.repairConnection());
  onRendererRequest('airpods:setup', () => require('electron').shell.openExternal('https://github.com/arctumn/ntpods/blob/main/windows/README.md#1-install-one-time'));
  onRendererMessage('airpods:stop-scan', () => airpods.stopAirPodsScan());
  onRendererRequest('airpods:bluetooth-settings', () => require('electron').shell.openExternal('ms-settings:bluetooth'));
  onRendererRequest('volume:get', () => volume.getVolumeState());

  // Nota rápida
  onRendererRequest('note:get', () => note.readNote());
  onRendererRequest('note:save', (text) => note.saveNote(text));

  // Memoria Markdown del usuario. Las consultas envían extractos al proveedor elegido.
  onRendererRequest('memory:list', query => getNotchVault().list(query));
  onRendererRequest('memory:read', id => getNotchVault().read(id));
  onRendererRequest('memory:create', title => getNotchVault().create(title));
  onRendererRequest('memory:save', (id, text, revision) => getNotchVault().save(id, text, revision));
  onRendererRequest('memory:archive', (id, revision) => getNotchVault().archive(id, revision));
  onRendererRequest('memory:open-folder', async () => {
    try {
      const vault = getNotchVault();
      await vault.ensure();
      return { ok: !await shell.openPath(vault.directory) };
    } catch { return { ok: false }; }
  });
  onRendererRequest('memory:ask', async (question, options) => {
    const input = typeof question === 'string' ? question.trim() : '';
    const { provider, id, all, request } = options || {};
    if (!input || input.length > 1200 || typeof request !== 'string' || !/^[a-f0-9-]{36}$/.test(request)) return { ok: false, error: 'invalid' };
    if (pendingMemoryRequest) return { ok: false, error: 'busy' };
    pendingMemoryRequest = request;
    try {
      const sources = await getNotchVault().context(input, id, all === true);
      if (pendingMemoryRequest !== request) return { ok: false, error: 'cancelled' };
      return aiChat.sendMemoryChat(input, sources, provider, request);
    } catch { return { ok: false, error: 'read' }; }
    finally { if (pendingMemoryRequest === request) pendingMemoryRequest = null; }
  });
  onRendererMessage('memory:cancel', request => {
    if (typeof request !== 'string' || !request) return;
    if (pendingMemoryRequest === request) pendingMemoryRequest = null;
    aiChat.cancelMemoryChat(request);
  });
  onRendererRequest('premium:suggest-note', id => {
    if (!isPremiumEdition()) return { ok: false, error: 'edition' };
    if (!draftId(id)) return { ok: false, error: 'invalid' };
    return aiChat.suggestChatNote(id);
  });
  onRendererMessage('premium:cancel-note', id => {
    if (isPremiumEdition() && draftId(id)) aiChat.cancelChatDraft(id);
  });
  onRendererRequest('premium:save-note', async (title, text) => {
    if (!isPremiumEdition()) return { ok: false, error: 'edition' };
    if (typeof text !== 'string' || text.length > MAX_DRAFT_CHARS || !text.trim()) return { ok: false, error: 'invalid' };
    const result = await getNotchVault().create(title, text.trim());
    return result.ok ? { ok: true, id: result.note?.id } : result;
  });
  onRendererRequest('local-ai:get', () => getLocalAi().getState());
  onRendererRequest('local-ai:download', () => getLocalAi().download());
  onRendererMessage('local-ai:cancel-download', () => getLocalAi().cancelDownload());

  // Portapapeles: lo que copiaste (solo en memoria)
  onRendererRequest('clipboard:get', () => clipboardHistory.getClipboardState());
  onRendererRequest('clipboard:copy', (id) => clipboardHistory.copyClip(String(id)));
  onRendererRequest('clipboard:read', (id) => clipboardHistory.readClip(String(id)));
  onRendererRequest('clipboard:pin', (id, pinned) => clipboardHistory.pinClip(String(id), pinned === true));
  onRendererMessage('clipboard:remove', (id) => clipboardHistory.removeClip(String(id)));
  onRendererMessage('clipboard:show', (id) => clipboardHistory.showClipInFolder(String(id)));
  onRendererMessage('clipboard:clear', () => clipboardHistory.clearClips());
  onRendererMessage('clipboard:pause', (paused) => clipboardHistory.setClipboardPaused(paused === true));

  // Bandeja de archivos (la página nunca ve las rutas: las saca preload.js al soltar)
  onRendererRequest('tray:get', () => tray.getTrayState());
  onRendererRequest('tray:add', (files) => tray.addDropped(files));
  onRendererRequest('tray:pick', () => tray.pickFiles());
  onRendererMessage('tray:remove', (id) => tray.removeItem(String(id)));
  onRendererMessage('tray:clear', () => tray.clearTray());
  onRendererMessage('tray:refresh', () => tray.refreshTray());
  onRendererMessage('tray:drag', (ids) => tray.startDragOut(stringList(ids, tray.MAX_ITEMS)));
  onRendererMessage('tray:show', (id) => tray.showInFolder(String(id)));
  onRendererRequest('tray:open', (id) => tray.openFile(String(id)));
  onRendererRequest('tray:read-conversion', async (id, format) => {
    const [file] = await tray.getFiles([id]);
    return require('./file-conversion').readConversion(file, format);
  });
  onRendererRequest('tray:save-conversion', async (id, format, bytes) => {
    const [file] = await tray.getFiles([id]);
    return require('./file-conversion').saveConversion(file, format, bytes);
  });
  onRendererRequest('tray:start-share', async (ids) => {
    const wanted = [...new Set(stringList(ids, tray.MAX_ITEMS))];
    const files = await tray.getFiles(wanted);
    if (state.isQuitting) return { ok: false, canceled: true };
    if (!wanted.length || files.length !== wanted.length) return { ok: false, error: 'missing' };
    return require('./file-share').startShare(files);
  });
  onRendererRequest('tray:stop-share', () => require('./file-share').stopShare());
  onRendererRequest('tray:zip', async (ids) => {
    const wanted = [...new Set(stringList(ids, tray.MAX_ITEMS))];
    const files = await tray.getFiles(wanted);
    if (!wanted.length || files.length !== wanted.length) return { ok: false, error: 'missing' };
    return require('./file-zip').saveZip(files);
  });

  // Centro de avisos
  onRendererRequest('notices:get', () => notices.getNotices());
  onRendererMessage('notices:clear', () => notices.clearAllNotices());
  onRendererMessage('notices:dismiss', (ids) => {
    if (!Array.isArray(ids)) return;
    ids.slice(0, 50).forEach((id) => { if (Number.isSafeInteger(id)) notices.dismissNotice(id); });
  });
  onRendererRequest('notifications:open-app', (appId) => require('./windows-notifications').openNotificationApp(appId));
  onRendererRequest('notifications:apps', () => require('./windows-notifications').getNotificationApps(), { casa: true });
  // Premium: responder un correo desde su aviso (solo la isla; primero se ve a quién va)
  // Paleta: apps del menú Inicio, carpetas y archivos (Premium) y el widget Accesos.
  onRendererRequest('search:query', (query) => require('./island-search').search(String(query || '').slice(0, 80)));
  onRendererRequest('search:open-app', (appId) => require('./island-search').openApp(String(appId || '').slice(0, 200)));
  onRendererRequest('search:open-folder', (id) => require('./island-search').openFolder(String(id || '').slice(0, 20)));
  onRendererRequest('search:pin', (appId, pinned) => require('./island-search').setPinned(String(appId || '').slice(0, 200), pinned === true));
  onRendererRequest('notices:action', (request) => require('./notice-actions').runAction({
    type: typeof request?.type === 'string' ? request.type.slice(0, 20) : '',
    token: typeof request?.token === 'string' ? request.token.slice(0, 64) : '',
  }));
  onRendererRequest('notices:reply-prepare', (id) => (Number.isSafeInteger(id) ? require('./mail-reply').prepare(id) : { ok: false, error: 'Aviso no válido.' }));
  onRendererRequest('notices:reply-send', (token, text) => require('./mail-reply').send(typeof token === 'string' ? token.slice(0, 64) : '', typeof text === 'string' ? text.slice(0, 6000) : ''));
  onRendererMessage('notices:reply-cancel', (token) => { if (typeof token === 'string') require('./mail-reply').cancel(token); });

  // IA: sesiones de Claude Code / Antigravity y sus decisiones
  onRendererRequest('ai:get', () => aiSessions.getAiState(), { casa: true });
  onRendererRequest('ai:decide', (id, decision, data) => aiSessions.decide(String(id), String(decision), data));
  // Copia la configuración para pegar (Notch no toca tus archivos): 'claude' o 'agy'
  onRendererRequest('ai:copy-setup', (kind) => {
    clipboard.writeText(aiServer.getSetupText(kind === 'agy' ? 'agy' : 'claude'));
    return true;
  }, { casa: true });
  // Conectar Claude Code: solo tras pulsar «Conectar» y «Permitir», y con copia de lo anterior
  onRendererRequest('ai:claude-status', () => require('./claude-connect').getStatus(), { casa: true });
  onRendererRequest('ai:claude-connect', () => require('./claude-connect').connect(), { casa: true });
  onRendererRequest('ai:claude-disconnect', () => require('./claude-connect').disconnect(), { casa: true });
  // «Conectar» de ChatGPT, Antigravity y Gemini. Instalar solo tras la pregunta «Falta el programa de Google»
  onRendererRequest('ia:get', () => require('./ia-conexion').refresh(), { casa: true });
  onRendererRequest('ia:connect', (who) => require('./ia-conexion').connect(who), { casa: true });
  onRendererRequest('ia:install', () => require('./ia-conexion').install(), { casa: true });
  onRendererRequest('ia:cancel', (who) => require('./ia-conexion').cancel(who), { casa: true });
  onRendererRequest('ia:disconnect', (who) => require('./ia-conexion').disconnect(who === 'chatgpt' ? 'chatgpt' : 'agy'), { casa: true });
  onRendererRequest('ia:intro-seen', () => require('./ia-conexion').introSeen(), { casa: true });
  onRendererRequest('ia:usage', () => require('./ia-conexion').openUsage(), { casa: true });
  onRendererRequest('ai:setup-preview', (kind) => aiServer.getSetupPreview(kind === 'agy' ? 'agy' : 'claude'), { casa: true });

  // Clawd: ¿está dormido? (llevas un rato sin tocar el PC o está bloqueado)
  onRendererRequest('clawd:get', () => ({ sleeping: idle.isSleeping() }));

  // Chat
  onRendererRequest('chat:get', async () => {
    await Promise.all([aiChat.initChatMemory(), aiChat.refreshAvailability()]);
    return aiChat.getChatState();
  });
  onRendererRequest('chat:send', async (text, options) => {
    await aiChat.initChatMemory();
    return aiChat.sendChat(String(text), options && typeof options === 'object' ? options : {});
  });
  onRendererMessage('chat:typing', (text, quick) => aiChat.prepareLocal(typeof text === 'string' ? text : '', quick === true));
  onRendererRequest('chat:copy', (id) => aiChat.copyMessage(String(id)));
  onRendererMessage('chat:open', () => notchWindow.openTab('ai', { chat: true }));
  onRendererMessage('chat:cancel', () => aiChat.cancelChat());
  onRendererMessage('chat:clear', () => { void aiChat.initChatMemory().then(aiChat.clearChat); });
  onRendererRequest('chat:history', () => aiChat.listChatMemory(), { casa: true });
  onRendererRequest('chat:resume', async id => {
    if (typeof id !== 'string') return { ok: false };
    const result = await aiChat.resumeChat(id);
    if (result.ok) notchWindow.openTab('ai', { chat: true });
    return result;
  }, { casa: true });
  onRendererRequest('chat:forget', id => typeof id === 'string' ? aiChat.forgetChat(id) : { ok: false }, { casa: true });
  onRendererRequest('computer:get', () => require('./computer-control').getComputerState());
  onRendererMessage('computer:stop', () => require('./computer-control').stopComputer());
  onRendererMessage('computer:press', (id) => { if (['stop', 'wait', 'retry', 'leave'].includes(id)) require('./computer-control').press(id); });

  // Tareas (Fase 12 + Hito 3: edición en Agenda)
  onRendererRequest('tasks:get', () => tasks.getTasksState());
  onRendererRequest('tasks:add', (data) => tasks.addTask(data || {}));
  onRendererRequest('tasks:update', (id, changes) => tasks.updateTask(String(id), changes && typeof changes === 'object' ? changes : {}));
  onRendererRequest('tasks:toggle', (id) => tasks.toggleTask(String(id)));
  onRendererRequest('tasks:remove', (id) => tasks.removeTask(String(id)));

  // Calendario iCal / Agenda (Hito 3 · Imagen 6)
  const calendar = require('./calendar');
  onRendererRequest('calendar:get', () => calendar.getCalendarState());
  onRendererRequest('calendar:sync', (opts) => calendar.syncCalendar(opts && typeof opts === 'object' ? opts : {}));
  onRendererRequest('calendar:set-url', (url) => calendar.setCalendarUrl(typeof url === 'string' ? url : ''));

  // Premium: Outlook y Google en los dos sentidos (main/calendar-accounts.js)
  const calendarAccounts = require('./calendar-accounts');
  const cleanId = (value) => (typeof value === 'string' && value.length <= 1024 ? value : '');
  onRendererRequest('calendar-accounts:get', () => calendarAccounts.describe(), { casa: true });
  onRendererRequest('calendar-accounts:connect', (provider, options) => calendarAccounts.connect(cleanId(provider), { mail: options?.mail === true }), { casa: true });
  onRendererRequest('calendar-accounts:disconnect', (id) => calendarAccounts.disconnect(cleanId(id)), { casa: true });
  onRendererRequest('calendar-accounts:sync', () => calendarAccounts.syncAll(), { casa: true });
  onRendererRequest('calendar:event-create', (accountId, draft) => calendarAccounts.createEvent(cleanId(accountId), draft));
  onRendererRequest('calendar:event-update', (accountId, remoteId, draft) => calendarAccounts.updateEvent(cleanId(accountId), cleanId(remoteId), draft));
  onRendererRequest('calendar:event-delete', (accountId, remoteId) => calendarAccounts.deleteEvent(cleanId(accountId), cleanId(remoteId)));

  // Premium: tienda de temas y accesorios del gatito (main/store.js)
  const store = require('./store');
  onRendererRequest('store:get', () => store.describe(), { casa: true });
  onRendererRequest('store:refresh', () => store.refresh(), { casa: true });
  onRendererRequest('store:buy', (options) => store.buy(options && typeof options === 'object' ? {
    item: cleanId(options.item), email: cleanId(options.email),
    acceptedTerms: options.acceptedTerms === true, authorizedData: options.authorizedData === true,
  } : {}), { casa: true });
  onRendererRequest('store:equip', (kind, id) => store.equip(cleanId(kind), cleanId(id)), { casa: true });
  onRendererRequest('store:open-terms', () => store.openTerms(), { casa: true });
  onRendererRequest('store:look', () => store.getLook());

  // Agua / Hidratación (Fase 12)
  onRendererRequest('water:get', () => water.getWaterState());
  onRendererRequest('water:drink', (ml) => water.drinkWater(ml));

  // Horario (Fase 12)
  onRendererRequest('schedule:get', () => schedule.getScheduleState());
  onRendererRequest('schedule:add', (data) => schedule.addEvent(data || {}));
  onRendererRequest('schedule:remove', (id) => schedule.removeEvent(String(id)));
  onRendererRequest('schedule:toggle', (id) => schedule.toggleEvent(String(id)));

  // Focus Stats (Fase 12)
  onRendererRequest('focus:get-stats', () => focusStats.getFocusStats());
  onRendererRequest('focus:get-insights', () => focusStats.getFocusInsights(), { casa: true });

  // Clima (Fase 13)
  onRendererRequest('weather:get', () => weather.getWeather());
  onRendererRequest('weather:set-city', (text) => weather.setCity(String(text ?? '').slice(0, 80)), { casa: true });
  onRendererRequest('weather:set-place', (place) => weather.setPlace(place), { casa: true });
  onRendererRequest('weather:peek', (query) => weather.peek(query)); // la bienvenida: enseña tu ciudad sin guardarla

  // IA Rápida (Fase 14 + Hito 1: Divisas y Traductor paralelo)
  const aiQuick = require('./ai-quick');
  const currency = require('./currency');
  const aiTranslate = require('./ai-translate');
  onRendererMessage('ai:quick-open', (data) =>
    aiQuick.openAiQuick({ prompt: typeof data?.prompt === 'string' ? data.prompt.slice(0, 20000) : '' })
  );
  onRendererMessage('ai:quick-close', () => aiQuick.closeAiQuick());
  onRendererMessage('ai:paste-to-app', (text) => aiQuick.pasteToApp(String(text || '')));
  onRendererRequest('ai:capture-screen', () => aiQuick.captureScreen());
  onRendererRequest('ai:get-active-app', () => aiQuick.getActiveApp());
  onRendererRequest('currency:get-rates', () => currency.getCurrencyRates());
  onRendererRequest('ai:translate', (payload) => aiTranslate.translateText(payload && typeof payload === 'object' ? payload : {}));
  onRendererMessage('ai:translate-cancel', () => aiTranslate.cancelTranslation());

  // Dictado por voz (Fase 15)
  const voice = require('./voice');
  onRendererMessage('voice:start', () => voice.startVoice());
  onRendererMessage('voice:stop', () => voice.stopVoice());
  onRendererMessage('voice:cancel', () => voice.cancelVoice());
  onRendererRequest('voice:status', () => voice.getVoiceStatus(), { casa: true });
  onRendererMessage('voice:paste', (text) => voice.pasteToApp(String(text || '')));
  onRendererMessage('voice:open-privacy', () => voice.openMicPrivacySettings());
  onRendererRequest('voice:download-model', (kind) => voice.downloadModel(['precise', 'whisper'].includes(kind) ? kind : undefined), { casa: true });
  // Hey Michi: la Casa lo enciende con su interruptor (ajuste heyMichi) y descarga el modelo.
  onRendererRequest('hey:status', () => require('./hey-michi').describe(), { casa: true });
  onRendererRequest('hey:download-model', () => require('./hey-michi').downloadModel(), { casa: true });

  // Smart OCR y Notificaciones de Windows (Hito 2)
  const ocr = require('./ocr');
  const windowsNotifications = require('./windows-notifications');
  onRendererRequest('ocr:start', (opts) => ocr.startOcrCapture(opts && typeof opts === 'object' ? opts : {}));
  onRendererMessage('ocr:cancel', () => ocr.cancelOcrCapture());
  onRendererMessage('ocr:card-shown', () => ocr.cardShown());
  onRendererMessage('ocr:island-faded', () => ocr.islandFadedOut());
  onRendererRequest('ocr:status', () => ocr.getOcrStatus());
  onRendererRequest('ocr:copy', (text) => ocr.copyOcrText(typeof text === 'string' ? text : ''));
  onRendererRequest('ocr:open-link', (index) => ocr.openOcrLink(Number.isInteger(index) ? index : -1));
  onRendererMessage('ocr:open-language-settings', () => ocr.openOcrLanguageSettings());
  onRendererRequest('notifications:status', () => windowsNotifications.getNotificationsStatus());

}

module.exports = { registerIpcHandlers };
