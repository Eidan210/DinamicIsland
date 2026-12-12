// =============================================================================
//  main/plus/github-core.js — Panel de GitHub (Premium): datos, sin red
// -----------------------------------------------------------------------------
//  Convierte las respuestas de la API de GitHub en lo que enseña el panel y
//  compara dos lecturas para avisar solo de lo nuevo: alguien te pidió una
//  revisión, las pruebas de tu PR fallaron o volvieron a pasar.
// =============================================================================

'use strict';

const clean = (value, length = 160) => typeof value === 'string' ? value.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, length) : '';
const LOGIN = /^[a-z\d](?:[a-z\d-]{0,38})$/i;
const REPO = /^[\w.-]{1,100}\/[\w.-]{1,100}$/;

function githubUrl(value) {
  const text = clean(value, 400);
  try {
    const url = new URL(text);
    return url.protocol === 'https:' && url.hostname === 'github.com' ? url.toString() : '';
  } catch {
    return '';
  }
}

function repoFromApiUrl(url) {
  const match = /\/repos\/([^/]+\/[^/]+)$/.exec(clean(url, 300));
  return match && REPO.test(match[1]) ? match[1] : '';
}

/** Un resultado de /search/issues → lo que pinta el panel. */
function cleanPull(item) {
  if (!item || typeof item !== 'object') return null;
  const repo = repoFromApiUrl(item.repository_url);
  const number = Number(item.number);
  const url = githubUrl(item.html_url);
  if (!repo || !Number.isInteger(number) || number <= 0 || !url) return null;
  return {
    id: `${repo}#${number}`, repo, number, url,
    title: clean(item.title, 140) || `PR #${number}`,
    author: LOGIN.test(item.user?.login || '') ? item.user.login : '',
    draft: item.draft === true,
    updatedAt: Date.parse(item.updated_at) || 0,
  };
}

function cleanPulls(body, max = 10) {
  const items = Array.isArray(body?.items) ? body.items : [];
  return items.map(cleanPull).filter(Boolean).slice(0, max);
}

/** Las comprobaciones de un commit → 'failure' | 'pending' | 'success' | 'none'. */
function summarizeChecks(body) {
  const runs = Array.isArray(body?.check_runs) ? body.check_runs : [];
  if (!runs.length) return 'none';
  if (runs.some((r) => ['failure', 'timed_out', 'cancelled', 'action_required', 'startup_failure'].includes(r?.conclusion))) return 'failure';
  if (runs.some((r) => r?.status !== 'completed')) return 'pending';
  return 'success';
}

function cleanUser(body) {
  const login = LOGIN.test(body?.login || '') ? body.login : '';
  return login ? { login, name: clean(body.name, 80) } : null;
}

/**
 * Qué cambió entre la lectura anterior y la nueva. La primera lectura no
 * avisa de nada (sería repetirte todo lo que ya sabes).
 */
function diff(prev, next) {
  if (!prev) return [];
  const events = [];
  const before = new Set((prev.reviews || []).map((p) => p.id));
  for (const pull of next.reviews || []) {
    if (!before.has(pull.id)) events.push({ type: 'review', pull });
  }
  const prevChecks = new Map((prev.mine || []).map((p) => [p.id, p.checks]));
  for (const pull of next.mine || []) {
    const was = prevChecks.get(pull.id);
    if (pull.checks === 'failure' && was && was !== 'failure') events.push({ type: 'failed', pull });
    if (pull.checks === 'success' && was === 'failure') events.push({ type: 'fixed', pull });
  }
  return events.slice(0, 5);
}

function eventMessage(event) {
  const { pull } = event;
  const where = `${pull.repo} #${pull.number}`;
  if (event.type === 'review') return { title: 'Te piden una revisión', text: `${pull.author ? `${pull.author} · ` : ''}${pull.title} (${where})`, tone: 'info' };
  if (event.type === 'failed') return { title: 'Fallaron las pruebas de tu PR', text: `${pull.title} (${where})`, tone: 'warning' };
  return { title: 'Tu PR vuelve a pasar las pruebas', text: `${pull.title} (${where})`, tone: 'success' };
}

/** Un token clásico (ghp_), fino (github_pat_) o de app; nada de espacios ni saltos. */
function looksLikeToken(value) {
  return typeof value === 'string' && /^(gh[pousr]_[A-Za-z0-9]{20,255}|github_pat_[A-Za-z0-9_]{20,255})$/.test(value.trim());
}

module.exports = { githubUrl, cleanPull, cleanPulls, summarizeChecks, cleanUser, diff, eventMessage, looksLikeToken };
