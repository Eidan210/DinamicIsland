'use strict';

// Racha de GitHub (idea 4): qué cuenta como día, cuándo se avisa por la noche, el commit que
// salva el día y lo que enseña la isla. Los commits se cuentan con repositorios de git de verdad.

const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, execFile } = require('node:child_process');
const core = require('../main/plus/commits-core');
const commits = require('../main/plus/commits');
const { DEFAULT_SETTINGS, validateSettings } = require('../main/config');
const { M, read, pageModule, fakeCtx, drawn } = require('./isla-ayuda');

const NOON = new Date(2026, 11, 22, 12, 0).getTime();
const at = (daysAgo, hour = 10, minute = 0) => { const d = new Date(NOON); return new Date(d.getFullYear(), d.getMonth(), d.getDate() - daysAgo, hour, minute).getTime(); };
const repo = (name, times, older = []) => ({ name, commits: new Map(times.map((ms, i) => [`${ms} ${i}`, { at: ms, hash: `${name}${i}` }])), days: new Set([...times, ...older].map(core.dayKey)) });
const H = 'a'.repeat(40);

describe('racha de GitHub: las cuentas', () => {
  it('días seguidos: hoy no la rompe hasta que acaba el día', () => {
    const week = repo('Michi', [at(0), at(0, 11), at(1), at(2)], [at(8), at(9)]);
    let view = core.summarize([week], NOON);
    assert.deepEqual([view.days, view.today, view.heat.slice(-7), view.repo], [3, 2, [0, 0, 0, 0, 1, 1, 2], 'Michi']);
    view = core.summarize([repo('Michi', [at(1), at(2)])], NOON);
    assert.deepEqual([view.days, view.today], [2, 0], 'aún puede salvarse');
    view = core.summarize([repo('Michi', [at(2), at(3)])], NOON);
    assert.equal(view.days, 0, 'ayer no hubo');
    assert.equal(core.summarize([], NOON).show, false);
  });

  it('junta las carpetas; la copia de un proyecto no cuenta dos veces; manda la última con cambios', () => {
    const a = repo('A', [at(0, 9)]);
    const b = { name: 'B', commits: new Map([...a.commits, ['1 lo último: todo', { at: at(0, 11), hash: H }], ['2 ayer', { at: at(1), hash: 'x' }]]), days: new Set() };
    const view = core.summarize([a, b], NOON);
    assert.deepEqual([view.today, view.days, view.repo, view.more], [2, 2, 'B', 1]);
    assert.deepEqual(view.last, { title: 'lo último: todo', repo: 'B', at: at(0, 11), hash: H, added: 0, removed: 0 });
  });

  it('un commit con fecha de mañana no cuenta, y la medianoche separa los días', () => {
    const view = core.summarize([repo('A', [at(-1), at(0, 0, 0), at(1, 23, 59)])], NOON);
    assert.deepEqual([view.today, view.heat.slice(-2)], [1, [1, 1]]);
  });

  it('la cuadrícula: 13 semanas y esta, de domingo a hoy, y un día suelto con muchísimos no apaga a los demás', () => {
    const view = core.summarize([repo('A', [at(0)])], NOON);
    assert.equal(view.heat.length, 13 * 7 + new Date(NOON).getDay() + 1);
    assert.equal(new Date(core.heatStart(NOON)).getDay(), 0);
    assert.ok(core.heatStart(NOON) >= core.dayStart(NOON, 1 - core.WINDOWS[0]), 'la primera lectura la cubre entera');
    assert.deepEqual(core.levels([0, 1, 2, 3, 4, 9]).slice(0, 5), [0, 1, 2, 3, 4]);
    assert.deepEqual(core.levels([1, 5, 10, 20]), [1, 2, 4, 4]);
    assert.equal(core.levels([...new Array(30).fill(3), 200])[0], 3);
    assert.deepEqual(core.levels([0, 0]), [0, 0]);
  });

  it('lee la salida de git, el correo de la firma y, sin git, el registro de la carpeta', () => {
    assert.deepEqual(core.parseLog(`${H} 1797923022 arreglo: la hora\nbasura\n${H} 1797923000 \n`), [
      { at: 1797923022000, id: '1797923022 arreglo: la hora', hash: H }, { at: 1797923000000, id: '1797923000 ', hash: H }]);
    assert.deepEqual(core.parseStat(' 3 files changed, 124 insertions(+), 1 deletion(-)\n'), { added: 124, removed: 1 });
    assert.deepEqual([core.parseStat(null), core.linesText({ added: 3, removed: 1 }), core.linesText({ added: 0, removed: 2 }), core.linesText({ added: 0, removed: 0 })], [{ added: 0, removed: 0 }, '+3 −1', '−2', '']);
    assert.equal(core.emailOf('Ana B <a.b+c@x.test> 1797923022 -0500\n'), 'a.b+c@x.test');
    assert.equal(core.emailOf(null), '');
    const h = 'a'.repeat(40);
    const log = [`${h} ${h} Yo <y@x> 1797923000 -0500\tcommit (initial): uno`, `${h} ${h} Yo <y@x> 1797923100 -0500\tcheckout: moving from a to b`,
      `${h} ${h} Yo <y@x> 1797923200 -0500\tcommit: dos`, `${h} ${h} Yo <y@x> 1797923300 -0500\tcommit (amend): dos bis`].join('\n');
    assert.deepEqual(core.parseReflog(log).map((c) => c.id), ['1797923000 uno', '1797923200 dos'], 'corregir un commit no es otro');
    assert.equal(core.parseReflog(log, 1797923100000).length, 1);
  });

  it('el aviso de la noche: a su hora, solo sin commit y una vez al día', () => {
    const view = { show: true, day: core.dayKey(NOON), today: 0, days: 4 };
    const due = (hour, extra = {}) => core.nightDue({ now: at(0, 21, 5), hour, told: '', view, ...extra });
    assert.equal(due(21), true);
    assert.equal(due(22), false);
    assert.equal(due(-1), false, '«Nunca»');
    assert.equal(due(21, { told: view.day }), false);
    assert.equal(due(21, { view: { ...view, today: 1 } }), false);
    assert.equal(due(21, { view: { ...view, day: core.dayKey(at(1)) } }), false, 'con la cuenta de ayer no se avisa');
    assert.match(core.nightNotice(view).text, /4 días/);
    assert.match(core.nightNotice({ ...view, days: 1 }).text, /1 día /);
    assert.doesNotMatch(core.nightNotice({ ...view, days: 0 }).text, /\d/);
  });

  it('la próxima vuelta: cada 10 minutos, o antes si toca el aviso o cambia el día', () => {
    const every = 600_000;
    const next = (now, extra = {}) => core.nextCheck({ now, hour: 21, told: '', every, ...extra });
    assert.equal(next(NOON), every);
    assert.equal(next(at(0, 20, 55)), 301_000);
    assert.equal(next(at(0, 20, 55), { hour: -1 }), every);
    assert.equal(next(at(0, 21, 30)), every, 'si no se pudo avisar, lo reintenta');
    assert.equal(next(at(0, 23, 59)), 62_000);
  });

  it('ajustes: encendida, a las 9 p. m., y no se cuela otra hora', () => {
    assert.equal(DEFAULT_SETTINGS.githubStreak, true);
    assert.equal(DEFAULT_SETTINGS.githubStreakHour, 21);
    assert.deepEqual(['22', -1, 3, 'x', null].map((v) => validateSettings({ githubStreakHour: v }).githubStreakHour), [22, -1, 21, 21, 21]);
    assert.equal(validateSettings({ githubStreak: false }).githubStreak, false);
    assert.deepEqual([DEFAULT_SETTINGS.githubStreakEach, validateSettings({ githubStreakEach: false }).githubStreakEach], [true, false]);
    const html = read('renderer/casa-clawd.html');
    const options = [...html.match(/id="setting-githubStreakHour"[\s\S]*?<\/select>/)[0].matchAll(/value="(-?\d+)"/g)].map((m) => Number(m[1]));
    assert.deepEqual(options.map((v) => validateSettings({ githubStreakHour: v }).githubStreakHour), options, 'cada opción de la Casa vale');
    assert.match(html, /id="setting-githubStreak" data-key="githubStreak"/);
    assert.match(html, /id="setting-githubStreakEach" data-key="githubStreakEach"/);
    for (const part of ['', '-empty', '-add', '-status']) assert.equal(html.split(`data-repos${part}`).length - 1 - (part ? 0 : html.split('data-repos-').length - 1), 2, `la lista de carpetas está en los dos sitios${part}`);
  });
});

describe('racha de GitHub: con git de verdad', () => {
  let root, env;
  const git = (dir, args, extra = {}) => execFileSync('git', ['-C', dir, ...args], { env: { ...process.env, ...extra }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const make = (name) => {
    const dir = path.join(root, name);
    fs.mkdirSync(dir);
    git(dir, ['init', '-q', '-b', 'main']); git(dir, ['config', 'user.email', 'Yo.a+b@casa.test']); git(dir, ['config', 'user.name', 'Yo']);
    return dir;
  };
  const commit = (dir, ms, msg = 'cambio', { by, written = ms } = {}) => git(dir, ['commit', '-q', '--allow-empty', '-m', msg], {
    GIT_AUTHOR_DATE: `@${written / 1000} +0000`, GIT_COMMITTER_DATE: `@${ms / 1000} +0000`, ...(by ? { GIT_AUTHOR_EMAIL: by } : {}) });

  before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'michi-racha-')); });
  after(() => { commits.configureForTests(null); fs.rmSync(root, { recursive: true, force: true }); });
  beforeEach(() => {
    env = { now: NOON, sent: [], notices: [], cleared: [], told: '', away: false, asked: [], jobs: [], hasGit: true, settings: { personalityRepos: [], githubStreak: true, githubStreakHour: 21 } };
    commits.configureForTests({
      now: () => env.now, settings: () => env.settings, premium: () => env.premium !== false,
      git: (args) => { env.asked.push(args); return new Promise((resolve) => { execFile('git', ['--no-pager', ...args], (error, out) => resolve(error || env.broken ? null : out)); }); },
      hasGit: () => env.hasGit, readReflog: (dir) => { try { return env.broken ? null : fs.readFileSync(path.join(dir, '.git/logs/HEAD'), 'utf8'); } catch { return null; } },
      basename: path.basename, readTold: () => env.told, writeTold: (day) => { env.told = day; }, away: () => env.away,
      notices: { addNotice: (n) => env.notices.push(n), clearNotice: (key) => env.cleared.push(key) },
      send: (channel, value) => env.sent.push([channel, value]), onResume: (fn) => { env.resume = fn; return () => { env.resume = null; }; },
      setTimeout: (fn, ms) => { const job = { fn, ms, unref() {} }; env.jobs.push(job); return job; }, clearTimeout: (job) => { env.jobs = env.jobs.filter((other) => other !== job); },
    });
  });
  const start = async (...dirs) => { env.settings.personalityRepos = dirs; commits.startCommits(); await commits.refresh(); return commits.describe(); };

  it('solo cuenta lo tuyo: ni lo de otros, ni un stash, ni otra vez lo que copió un rebase', async () => {
    const dir = make('mio');
    commit(dir, at(1), 'ayer');
    commit(dir, at(0, 9), 'mío');
    commit(dir, at(0, 9, 30), 'de otra persona', { by: 'yoXa+b@casa.test' });
    git(dir, ['branch', 'copia']);
    git(dir, ['commit', '-q', '--amend', '--allow-empty', '--no-edit', '--author=Yo <Yo.a+b@casa.test>', `--date=@${at(0, 9) / 1000} +0000`, '-m', 'mío'], { GIT_COMMITTER_DATE: `@${at(0, 11) / 1000} +0000` });
    fs.writeFileSync(path.join(dir, 'a.txt'), 'x'); git(dir, ['add', '.']); git(dir, ['stash', '-q'], { GIT_AUTHOR_DATE: `@${at(0, 11) / 1000} +0000` });
    const view = await start(dir);
    assert.deepEqual([view.today, view.days, view.repo], [1, 2, 'mio']);
  });

  it('un rebase de hoy no mueve a hoy el trabajo de ayer, y otra rama también cuenta', async () => {
    const dir = make('ramas');
    commit(dir, at(0, 8), 'reescrito hoy', { written: at(2) });
    git(dir, ['checkout', '-q', '-b', 'otra']); commit(dir, at(1), 'en otra rama'); git(dir, ['checkout', '-q', 'main']);
    const view = await start(dir);
    assert.deepEqual([view.today, view.days, view.heat.slice(-7)], [0, 2, [0, 0, 0, 0, 1, 1, 0]]);
  });

  it('una racha larga: mira más atrás solo si hace falta, y después solo la última semana', async () => {
    const dir = make('larga');
    const days = Array.from({ length: 71 }, (_, i) => `commit refs/heads/main\ncommitter Yo <Yo.a+b@casa.test> ${at(70 - i) / 1000} +0000\ndata 4\ndía`);
    execFileSync('git', ['-C', dir, 'fast-import', '--quiet'], { input: `${days.join('\n')}\n` });
    assert.equal((await start(dir)).days, 71);
    const logs = env.asked.filter((args) => args.includes('--all'));
    env.asked = [];
    await commits.refresh();
    assert.equal(commits.describe().days, 71);
    assert.equal(env.asked.length, 1);
    assert.ok(env.asked[0].includes(`--since=${core.dayKey(at(7))}T00:00:00`));
    assert.equal(logs.filter((args) => !args.includes(`--since=${core.dayKey(at(7))}T00:00:00`)).length, 1, 'cabe en la primera lectura');
    assert.ok(commits.describe().heat.slice(-71).every((level) => level === 1), 'la vuelta corta no borra las semanas de antes');
  });

  it('una carpeta sin commits todavía sale en gris; sin carpetas, sin Premium o apagada no sale nada ni queda un reloj', async () => {
    const dir = make('vacia');
    assert.deepEqual([(await start(dir)).show, commits.describe().today, env.jobs.length], [true, 0, 1]);
    for (const off of [() => { env.settings.personalityRepos = []; }, () => { env.settings.personalityRepos = [dir]; env.settings.githubStreak = false; }, () => { env.settings.githubStreak = true; env.premium = false; }]) {
      off(); commits.syncCommits(); await commits.refresh();
      assert.equal(commits.describe().show, false);
      assert.deepEqual([env.sent.at(-1), env.jobs.length], [['plus:commits', null], 0]);
    }
  });

  const saved = () => env.sent.filter(([channel]) => channel === 'plus:commits-saved').map(([, view]) => view);

  it('cada commit sale en la isla: el primero del día con la racha, una vez; los demás con los de hoy', async () => {
    const dir = make('salva');
    commit(dir, at(1));
    await start(dir);
    assert.equal(saved().length, 0);
    fs.writeFileSync(path.join(dir, 'a.txt'), 'uno\ndos\n'); git(dir, ['add', '.']);
    commit(dir, at(0, 11, 58), 'el que salva el día');
    commits.onCommit(); commits.onCommit();
    assert.equal(env.jobs.filter((job) => job.ms === 500).length, 1, 'varios seguidos se leen una vez');
    await commits.refresh();
    assert.deepEqual(saved().map((view) => [view.first, view.atNight, view.days, view.today]), [[true, false, 2, 1]]);
    const { title, repo: where, added, removed } = saved()[0].last;
    assert.deepEqual([title, where, added, removed], ['el que salva el día', 'salva', 2, 0]);
    assert.deepEqual(env.cleared, ['commits:night']);
    fs.writeFileSync(path.join(dir, 'a.txt'), 'uno\n'); git(dir, ['add', '.']);
    commit(dir, at(0, 11, 59), 'otro'); await commits.refresh();
    assert.deepEqual([saved()[1].first, saved()[1].today, saved()[1].last.removed], [false, 2, 1]);
    git(dir, ['reset', '-q', '--hard', 'HEAD~2']); await commits.refresh();
    assert.deepEqual([commits.describe().today, saved().length], [0, 2]);
    commit(dir, at(0, 12), 'de nuevo'); await commits.refresh();
    assert.deepEqual([saved().length, saved()[2].first], [3, false], 'deshacerlo y repetirlo no vuelve a salvar la racha');
  });

  it('no sale lo que trae un «pull» de otro equipo, ni corregir un commit, ni con «No molestar»; y se puede dejar solo el primero', async () => {
    const dir = make('calla');
    commit(dir, at(0, 9)); await start(dir);
    commit(dir, at(0, 10), 'de otro equipo'); await commits.refresh();
    assert.deepEqual([commits.describe().today, saved().length], [2, 0]);
    commit(dir, at(0, 11, 59), 'nuevo'); env.settings.doNotDisturb = true; await commits.refresh();
    assert.equal(saved().length, 0);
    env.settings.doNotDisturb = false; env.settings.githubStreakEach = false; commit(dir, at(0, 12), 'otro'); await commits.refresh();
    assert.equal(saved().length, 0);
    env.settings.githubStreakEach = true;
    git(dir, ['commit', '-q', '--amend', '--allow-empty', '-m', 'otro, corregido'], { GIT_COMMITTER_DATE: `@${at(0, 12) / 1000} +0000` }); await commits.refresh();
    assert.deepEqual([commits.describe().today, saved().length], [4, 0]);
  });

  it('de noche dice que la racha se salvó, y las líneas de un commit van a la lista de avisos', async () => {
    const dir = make('tarde');
    commit(dir, at(1)); env.now = at(0, 21, 30); await start(dir);
    fs.writeFileSync(path.join(dir, 'b.txt'), 'x\n'); git(dir, ['add', '.']); commit(dir, at(0, 21, 29), 'a tiempo'); await commits.refresh();
    assert.equal(saved()[0].atNight, true);
    assert.equal(await commits.linesText(dir, saved()[0].last.hash), '+1');
    env.broken = true;
    assert.equal(await commits.linesText(dir, 'b'.repeat(40)), '');
  });

  it('añadir una carpeta que ya tenía commits hoy no se celebra', async () => {
    const a = make('nueva-a'), b = make('nueva-b');
    commit(b, at(0, 9));
    await start(a);
    env.settings.personalityRepos = [a, b]; commits.syncCommits(); await commits.refresh();
    assert.equal(commits.describe().today, 1);
    assert.equal(env.sent.some(([channel]) => channel === 'plus:commits-saved'), false);
  });

  it('por la noche avisa una vez, sin bajar encima de un juego ni con «No molestar»', async () => {
    const dir = make('noche');
    commit(dir, at(1));
    env.now = at(0, 21, 0) + 1000;
    env.away = true;
    await start(dir);
    assert.equal(env.notices.length, 0);
    env.away = false; env.settings.doNotDisturb = true; await commits.refresh();
    assert.equal(env.notices.length, 0);
    env.settings.doNotDisturb = false; await commits.refresh(); await commits.refresh();
    assert.equal(env.notices.length, 1);
    assert.deepEqual([env.notices[0].kind, env.notices[0].alert, env.told], ['commits', true, core.dayKey(NOON)]);
    commits.stopCommits(); commits.startCommits(); await commits.refresh();
    assert.equal(env.notices.length, 1, 'al reabrir Michi tampoco se repite');
  });

  it('si el disco no contesta se queda lo que se sabía, y sin git se lee el registro de la carpeta', async () => {
    const dir = make('disco');
    commit(dir, at(1)); commit(dir, at(0, 9));
    assert.equal((await start(dir)).days, 2);
    env.broken = true; await commits.refresh();
    assert.deepEqual([commits.describe().today, commits.describe().days], [1, 2]);
    env.broken = false; await commits.refresh();
    assert.equal(env.sent.some(([channel]) => channel === 'plus:commits-saved'), false, 'volver no es un commit nuevo');
    env.hasGit = false; env.settings.personalityRepos = [make('sin-git')];
    commit(env.settings.personalityRepos[0], at(0, 9)); env.asked = [];
    commits.syncCommits(); await commits.refresh();
    assert.deepEqual([commits.describe().today, env.asked.length], [1, 0]);
  });

  it('lo que subiste desde otro sitio cuenta en cuanto llega con un «pull»; y «hoy no hay» solo se dice si se pudo mirar', async () => {
    // GitHub, otra copia (la nube) y la de este PC, con la misma firma
    const hub = path.join(root, 'hub.git'), nube = make('nube'), pc = path.join(root, 'pc');
    commit(nube, at(1), 'ayer');
    execFileSync('git', ['clone', '-q', '--bare', nube, hub]); execFileSync('git', ['clone', '-q', hub, pc]);
    git(pc, ['config', 'user.email', 'Yo.a+b@casa.test']); git(pc, ['config', 'user.name', 'Yo']);
    commit(nube, at(0, 9), 'desde la nube'); git(nube, ['push', '-q', hub, 'main']);
    let view = await start(pc);
    assert.deepEqual([view.today, view.days, view.known], [0, 1, true], 'este PC todavía no lo tiene');
    const log = path.join(pc, '.git/logs/HEAD'), before = fs.statSync(log).size;
    git(pc, ['pull', '-q', '--ff-only']);
    assert.ok(fs.statSync(log).size > before, 'el pull escribe en el registro que vigila mood.js: se mira al momento');
    commits.onCommit(); assert.equal(env.jobs.filter((job) => job.ms === 500).length, 1);
    await commits.refresh(); view = commits.describe();
    assert.deepEqual([view.today, view.days, view.known], [1, 2, true]);
    // una carpeta que ya no está: no se sabe si hoy hubo, así que ni se afirma ni se avisa por la noche
    env.settings.personalityRepos = [path.join(root, 'no-existe')]; env.now = at(0, 21, 30); env.told = '';
    commits.syncCommits(); await commits.refresh(); view = commits.describe();
    assert.deepEqual([view.show, view.today, view.known, env.notices.length], [true, 0, false, 0]);
    env.settings.personalityRepos = [pc, path.join(root, 'no-existe')]; commits.syncCommits(); await commits.refresh();
    assert.deepEqual([commits.describe().today, commits.describe().known], [1, true], 'con uno visto basta');
  });

  it('se vuelve a mirar al despertar el equipo o la isla, como mucho una vez por minuto', async () => {
    const dir = make('despierta');
    await start(dir);
    env.asked = []; commits.onWake();
    assert.equal(env.asked.length, 0);
    env.now += 61_000; commits.onWake(); await commits.refresh();
    assert.ok(env.asked.length >= 1);
    assert.equal(typeof env.resume, 'function');
    commits.stopCommits();
    assert.deepEqual([env.resume, env.jobs.length], [null, 0]);
  });
});

describe('racha de GitHub: en la isla', () => {
  const heat = Array.from({ length: 94 }, (_, i) => i % 5);
  const view = (extra) => ({ show: true, today: 3, days: 12, heat, repo: 'DinamicIsland', more: 0, last: { title: 'La isla enseña la racha', repo: 'DinamicIsland', at: NOON, hash: H, added: 124, removed: 18 }, ...extra });
  let state, notes, repaints, on, page, act;
  beforeEach(() => {
    state = { commits: null, commitCard: null, settings: {} }; notes = []; repaints = 0; on = {};
    page = pageModule('renderer/modules/plus-commits.js', {
      state, showCommitNote: (note, ms) => notes.push([note.title, note.text, ms]), refreshLienzo: () => { repaints++; },
      window: { notch: { plus: { commits: async () => view(), onCommits: (fn) => { on.commits = fn; }, onCommitsSaved: (fn) => { on.saved = fn; } } } },
    }, ['streakData', 'commitNote', 'initPlusCommits']);
    act = pageModule('renderer/modules/michi-actividades.js', {
      state, meetingData: () => null, drawData: () => null, finishData: () => null, window: {}, countData: () => null, BEAT: 1.6, timerAction() {},
      document: { getElementById: () => null, querySelectorAll: () => [] },
    }, ['OPEN_SHAPES', 'enters', 'pickAlert', 'pickRest', 'restSpot', 'streakFeed', 'dayLeft']);
  });

  it('las frases de cada caso', () => {
    const say = (extra) => page.streakData(view(extra)).sub;
    assert.equal(say(), 'Hoy: 3 commits en DinamicIsland');
    assert.equal(say({ today: 1, days: 1, more: 2 }), 'Hoy: 1 commit en DinamicIsland y 2 más');
    assert.equal(say({ today: 0 }), 'Hoy sin commit en este PC');
    assert.equal(say({ today: 0, known: false }), 'No pude leer tus commits en este PC');
    assert.deepEqual([page.streakData(view()).known, page.streakData(view({ known: false })).known], [true, false]);
    assert.equal(page.streakData(null), null);
    assert.equal(page.streakData({ show: false }), null);
    const note = (extra) => page.commitNote({ ...view(), ...extra }).title;
    assert.deepEqual([note({ first: true }), note({ first: true, atNight: true, days: 1 }), note({ first: false }), note({ today: 1 })],
      ['Racha: 12 días', 'Racha salvada: 1 día', '3 commits hoy', '1 commit hoy']);
  });

  it('llega, se repinta y sale la tarjeta; con el panel abierto no', async () => {
    page.initPlusCommits();
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual([state.commits.days, repaints, state.commitCard], [12, 1, null]);
    on.saved(view({ days: 13, first: true }));
    on.saved(view({ days: 13, today: 4, first: false }));
    assert.deepEqual(notes, [['Racha: 13 días', 'La isla enseña la racha · DinamicIsland', 4600], ['4 commits hoy', 'La isla enseña la racha · DinamicIsland', 3400]]);
    const card = state.commitCard;
    state.isExpanded = true; on.saved(view({ days: 14, first: true }));
    assert.deepEqual([notes.length, state.commits.days, state.commitCard === card], [2, 14, true]);
    on.commits(null);
    assert.equal(state.commits, null);
  });

  it('lo que queda de día se escribe una vez por minuto', () => {
    assert.deepEqual(act.dayLeft(at(0, 21, 15)), { left: '2 h 45 min', leftFrac: 165 / 1440 });
    assert.deepEqual([act.dayLeft(at(0, 21)).left, act.dayLeft(at(0, 23, 2)).left, act.dayLeft(at(1, 24, 0) - 10).left], ['3 h', '58 min', '1 min']);
    assert.equal(act.streakFeed(NOON), null);
    state.commits = page.streakData(view());
    const fed = act.streakFeed(NOON);
    assert.equal(act.streakFeed(NOON + 30_000), fed);
    assert.notEqual(act.streakFeed(NOON + 60_000), fed);
    assert.equal(act.streakFeed(NOON).left, '12 h');
  });

  it('el puntero en cualquier parte de la isla abre el clima, con el commit de hoy dentro; su renglón abre la racha', () => {
    assert.equal(act.restSpot(), '', 'sin clima ni racha, nada');
    state.commits = page.streakData(view());
    assert.equal(act.restSpot(), 'racha', 'sin clima, la racha');
    state.sky = { temp: '17°', tone: 'nubes', title: 'Floridablanca · Nublado', sub: 'Máx 22° · Mín 15°' };
    assert.equal(act.restSpot(), 'clima');
    assert.deepEqual([act.pickRest('clima'), act.pickRest('racha'), act.pickRest('')], ['climaAbierto', 'rachaAbierta', 'reposo']);
    assert.ok(act.OPEN_SHAPES.has('rachaAbierta') && act.enters('rachaAbierta'));
    const card = (streak) => { const seen = drawn('climaAbierto', { sky: state.sky, streak }); return [seen.h, seen.hits.map((h) => h.id), seen.words.join('|')]; };
    let [h, hits, words] = card(state.commits);
    assert.deepEqual([h, hits], [90, ['racha']]); assert.match(words, /17°/); assert.match(words, /Commit de hoy hecho\| · racha de 12 días/);
    [h, hits, words] = card(page.streakData(view({ today: 0, days: 1 })));
    assert.deepEqual([h, hits], [90, ['racha']]); assert.match(words, /Hoy sin commit en este PC\| · racha de 1 día/);
    [h, hits, words] = card(page.streakData(view({ today: 0, known: false })));
    assert.deepEqual([h, hits], [90, []]); assert.match(words, /No pude leer tus commits/); assert.doesNotMatch(words, /sin commit/);
    [h, hits, words] = card(null);
    assert.deepEqual([h, hits], [72, []]); assert.doesNotMatch(words, /commit|racha/, 'sin racha no se inventa nada');
    assert.match(read('renderer/modules/michi-lienzo.js'), /proto === 'climaAbierto' && pressed === 'racha'/);
    state.commits = null;
    assert.equal(act.pickRest('racha'), 'reposo', 'si se quitan las carpetas se cierra');
  });

  it('la estrella del día: llena, solo el contorno o ninguna, y se enciende al volver a la isla cerrada', () => {
    const look = (streak, before) => {
      const log = []; const { ctx } = fakeCtx();
      const spy = new Proxy(ctx, { get: (o, k) => (k === 'fill' ? () => { if (o.fillStyle === '#FFF6DC') log.push('llena'); } : k === 'stroke' ? () => { if (o.strokeStyle === 'rgba(255,255,255,0.74)') log.push('contorno'); } : o[k]), set: (o, k, v) => { o[k] = v; return true; } });
      const isl = new M.Island(700, 6); Object.assign(isl.data, { clock: '10:42', streak: before === undefined ? streak : before });
      const run = (n) => { for (let i = 0; i < n; i++) { isl.step(1 / 30); log.length = 0; isl.draw(spy); } return [...new Set(log)].join('+'); };
      const first = run(60); isl.data.streak = streak; return [first, run(20), run(60)];
    };
    const yes = page.streakData(view()), no = page.streakData(view({ today: 0 })), unknown = page.streakData(view({ today: 0, known: false }));
    assert.deepEqual(look(yes), ['llena', 'llena', 'llena']);
    assert.deepEqual(look(no), ['contorno', 'contorno', 'contorno']);
    assert.deepEqual([look(unknown)[2], look(null)[2]], ['', '']);
    const lit = look(yes, no); assert.deepEqual([lit[0], lit[1], lit[2]], ['contorno', 'contorno+llena', 'llena']);
  });

  it('los avisos: el de la noche y el del commit; sin datos, la tarjeta normal', () => {
    const alert = (tone) => act.pickAlert({ dataset: { kind: 'commits', tone } });
    assert.equal(alert('info'), '');
    state.commits = page.streakData(view());
    assert.equal(alert('info'), 'rachaAviso');
    assert.equal(alert('success'), '', 'sin un commit que enseñar');
    state.commitCard = { ...state.commits, first: true };
    assert.equal(alert('success'), 'commitNuevo');
    for (const proto of ['rachaAviso', 'commitNuevo']) assert.ok(act.enters(proto));
    assert.match(read('renderer/modules/notices.js'), /kind === 'commits'\) return 5200/);
    assert.match(read('renderer/index.html'), /<symbol id="i-github"/);
  });

  it('cada momento dice lo suyo, cabe en la isla y el reposo no cambia de ancho', () => {
    const see = (proto, extra, card) => { state.commits = page.streakData(view(extra)); return drawn(proto, { streak: act.streakFeed(at(0, 21, 15)), commit: { ...state.commits, first: true, ...card } }); };
    assert.equal(see('reposo').w, drawn('reposo', {}).w, 'la estrella no ocupa sitio aparte');
    assert.equal(see('reposo').w, see('reposo', { today: 0 }).w);
    const has = (seen, ...parts) => { for (const part of parts) assert.ok(seen.words.join('|').includes(part), `${part} en ${seen.words.join('|')}`); };
    has(see('rachaAbierta'), '12', 'días', 'Hoy: 3 commits en Dinam', 'La isla enseña la racha');
    has(see('rachaAviso', { today: 0 }), 'Aún no hay commit hoy', 'Tu racha acaba en 2 h 45 min', 'días');
    has(see('commitNuevo'), 'La isla enseña la racha', 'DinamicIsland', '+124', '−18', 'días');
    has(see('commitNuevo', {}, { first: false }), 'hoy');
    const none = see('rachaAviso', { today: 0, days: 0 });
    has(none, 'Quedan 2 h 45 min para empezar una racha');
    assert.doesNotMatch(none.words.join('|'), /día/);
    const name = 'un-proyecto-con-un-nombre-larguísimo-de-verdad', title = 'Un mensaje de commit que nadie debería escribir en una sola línea, pero pasa';
    const last = { title, repo: name, at: NOON, hash: H, added: 12480, removed: 3021 };
    for (const [proto, most] of [['rachaAbierta', 450], ['commitNuevo', 430]]) { const long = see(proto, { repo: name, more: 3, last }); assert.ok(long.w <= most && long.words.some((w) => w.includes('…')), proto); }
    assert.ok(see('commitNuevo', { last: null }).words.includes('Commit guardado'));
  });

  it('al pulsar un aviso se ve la lista: el panel dibujado se aparta mientras está abierta', () => {
    const panel = read('renderer/modules/michi-panel.js');
    assert.match(panel, /\$\('notices'\)\?\.classList\.contains\('is-open'\)\) return ''/);
    assert.match(read('renderer/modules/michi-lienzo.js'), /'airpods-panel', 'notices'\]\) watchAttr/, 'se entera al abrirla y al cerrarla');
    assert.match(read('renderer/plus-tools.css'), /\.notice\[data-kind="commits"\] \.notice-icon \{ background: rgba\(var\(--ink\), 0\.1\); color: rgb\(var\(--ink\)\)/, 'el logo de GitHub, sin teñir');
  });

  it('apagar las animaciones a mitad de un cambio de tamaño no deja la isla a medias ni dibujando sin parar', () => {
    const isl = new M.Island(700, 6);
    isl.set('commitNuevo'); isl.step(1 / 60); isl.press.x = 0.96;
    assert.equal(isl.settled(), false);
    isl.snap(isl.w.target, isl.h.target, isl.r.target); isl.press.x = isl.press.target; isl.press.v = 0;
    assert.equal(isl.settled(), true);
    assert.match(read('renderer/modules/michi-lienzo.js'), /if \(!isl\.settled\(\)\) \{ isl\.snap\(isl\.w\.target, isl\.h\.target, isl\.r\.target\);/);
  });

  it('la tarjeta del commit no deja nada moviéndose: a los dos segundos el dibujo es el mismo', () => {
    const src = read('renderer/vendor/michi-isla.js'), body = src.slice(src.indexOf('    commitNuevo(ctx, b, t, d) {'), src.indexOf('    // El puntero sobre la isla en reposo: el tiempo que hace'));
    assert.doesNotMatch(body.replace(/commitNuevo\(ctx, b, t, d\)/, ''), /[^a-zA-Z.]t[^a-zA-Z(\[]/, 'solo depende de cuánto lleva en pantalla');
    assert.match(body, /if \(!d\.still && E\.lt < 1\.8\) commitWave/);
  });
});
