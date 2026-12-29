// =============================================================================
//  main/chatgpt-cuenta-core.js — «Iniciar sesión con ChatGPT»: las piezas sin Electron
// -----------------------------------------------------------------------------
//  Es la entrada oficial de OpenAI para apps en tu equipo (OAuth con PKCE y una
//  dirección local): https://developers.openai.com/siwc/token-sharing-open-source
//  Aquí solo hay direcciones, comprobaciones y textos; la red y el archivo cifrado
//  están en chatgpt-cuenta.js. Se prueba en test/chatgpt-cuenta.test.js.
// =============================================================================

'use strict';

const crypto = require('node:crypto');

const ISSUER = 'https://auth.openai.com';
const AUTHORIZE_URL = `${ISSUER}/api/accounts/authorize`;
const TOKEN_URL = `${ISSUER}/api/accounts/oauth/token`;
const DISCOVERY_URL = `${ISSUER}/.well-known/openid-configuration`;
const RESOURCE = 'https://api.openai.com/v1';
const USAGE_URL = 'https://chatgpt.com/settings/usage';
const FIRST_CLIENT = 'dynamic_agent_client'; // solo la primera vez: OpenAI devuelve el nuestro al volver
const CALLBACK_PATH = '/auth/callback';
const PLAN_SCOPE = 'chatgpt.tokens.use.direct';
const SCOPES = `openid profile email offline_access resource.invoke ${PLAN_SCOPE}`;
const CLOCK_SKEW_S = 120;

const random = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');

/** Lo que cambia en cada intento: nunca se repite ni se guarda en disco. */
function createAttempt() {
  const verifier = random(48);
  return { verifier, challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), state: random(), nonce: random() };
}

function authorizeUrl({ clientId, hostId, redirectUri, attempt, idToken }) {
  const first = !clientId;
  const query = new URLSearchParams({
    client_id: clientId || FIRST_CLIENT, ext_agent_host_id: hostId, response_type: 'code', redirect_uri: redirectUri,
    scope: SCOPES, resource: RESOURCE, state: attempt.state, nonce: attempt.nonce,
    code_challenge_method: 'S256', code_challenge: attempt.challenge,
    ...(first ? { agent_name_hint: 'Michi' } : {}),
    ...(!first && idToken ? { id_token_hint: idToken } : {}),
  });
  return `${AUTHORIZE_URL}?${query}`;
}

/** La vuelta del navegador. null: no es nuestra (otra pestaña, otro intento) y se ignora. */
function readCallback(url, attempt, knownClientId = '') {
  if (url.pathname !== CALLBACK_PATH || url.searchParams.get('state') !== attempt.state) return null;
  const error = url.searchParams.get('error');
  if (error) return { error: error === 'access_denied' ? 'denied' : 'failed' };
  const code = url.searchParams.get('code') || '';
  const clientId = url.searchParams.get('client_id') || knownClientId;
  return code && clientId ? { code, clientId } : { error: 'failed' };
}

const codeForm = ({ clientId, code, verifier, redirectUri }) => new URLSearchParams({
  grant_type: 'authorization_code', client_id: clientId, code, code_verifier: verifier, redirect_uri: redirectUri, resource: RESOURCE,
});
const refreshForm = ({ clientId, refreshToken }) => new URLSearchParams({
  grant_type: 'refresh_token', client_id: clientId, refresh_token: refreshToken, resource: RESOURCE,
});

/** Lo que devuelve OpenAI, en limpio. Sin lo que falte, se conserva lo de antes. */
function tokensFrom(json, now = Date.now(), previous = {}) {
  const seconds = Number(json?.expires_in);
  return {
    accessToken: String(json?.access_token || ''),
    refreshToken: String(json?.refresh_token || previous.refreshToken || ''),
    idToken: String(json?.id_token || previous.idToken || ''),
    // un minuto antes, para no quedarnos con uno que vence a mitad de la respuesta
    expiresAt: now + Math.max(0, (Number.isFinite(seconds) ? seconds : 3600) - 60) * 1000,
    scopes: String(json?.scope ?? (previous.scopes || []).join(' ')).split(/\s+/).filter(Boolean),
  };
}
const allowsPlan = (tokens) => tokens.scopes.includes(PLAN_SCOPE);

const part = (text) => JSON.parse(Buffer.from(text, 'base64url').toString('utf8'));

/** Comprueba quién firma el carné (id_token) y que sea de este intento. Devuelve { sub, email } o lanza. */
function verifyIdToken(token, keys, { clientId, nonce, now = Date.now() }) {
  const [head, body, signature] = String(token || '').split('.');
  if (!signature) throw new Error('id_token');
  const header = part(head);
  const algorithm = { RS256: 'RSA-SHA256', ES256: 'SHA256' }[header.alg];
  const jwk = (Array.isArray(keys) ? keys : []).find((key) => key.kid === header.kid);
  if (!algorithm || !jwk) throw new Error('id_token');
  const key = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  if (key.asymmetricKeyType !== (header.alg === 'RS256' ? 'rsa' : 'ec')) throw new Error('id_token');
  const signed = crypto.verify(algorithm, Buffer.from(`${head}.${body}`), header.alg === 'ES256' ? { key, dsaEncoding: 'ieee-p1363' } : key, Buffer.from(signature, 'base64url'));
  const claims = part(body);
  const seconds = now / 1000;
  const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!signed || claims.iss !== ISSUER || !audience.includes(clientId) || claims.nonce !== nonce
    || !(claims.exp > seconds - CLOCK_SKEW_S) || !claims.sub) throw new Error('id_token');
  return { sub: String(claims.sub), email: typeof claims.email === 'string' ? claims.email.slice(0, 200) : '' };
}

/** Los modelos que OpenAI deja usar a esta cuenta, en su orden. */
function modelsFrom(json) {
  const list = Array.isArray(json?.models) ? json.models : [];
  return list.filter((item) => item?.visibility === 'list' && /^[A-Za-z0-9._:-]{1,80}$/.test(String(item.slug || '')))
    .map((item) => ({ id: item.slug, name: String(item.display_name || item.slug).slice(0, 60) }));
}

function responseBody({ model, instructions, prompt, image }) {
  const content = image
    ? [{ type: 'input_text', text: prompt }, { type: 'input_image', image_url: `data:image/jpeg;base64,${image.base64}` }]
    : prompt;
  return { model, instructions, input: [{ role: 'user', content }], store: false, stream: true };
}

/** Junta los trozos de la red y entrega cada evento (data: {...}) ya leído. */
function createEventReader(onEvent) {
  let buffer = '';
  const flush = (block) => {
    const data = block.split('\n').filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trimStart()).join('\n');
    if (!data || data === '[DONE]') return;
    let event = null;
    try { event = JSON.parse(data); } catch { return; }
    onEvent(event);
  };
  return {
    push(text) {
      buffer = (buffer + text).replace(/\r\n/g, '\n');
      const blocks = buffer.split('\n\n');
      buffer = blocks.pop();
      blocks.forEach(flush);
    },
    end() { if (buffer.trim()) flush(buffer); buffer = ''; },
  };
}

/** { delta } texto · { done } bien terminado · { error } código · null = nada útil */
function readEvent(event) {
  if (event?.type === 'response.output_text.delta' && typeof event.delta === 'string') return { delta: event.delta };
  if (event?.type === 'response.completed') return { done: true };
  if (event?.type === 'response.incomplete') return { error: 'incomplete' };
  if (event?.type === 'response.failed' || event?.type === 'error') {
    const error = event.response?.error || event.error || event;
    return { error: String(error.code || 'failed') };
  }
  return null;
}

// Qué le pasa a la conexión según el código de OpenAI: 'limit' | 'plan' | 'session' | 'busy' | 'net' | 'failed'
function problemOf(code, status = 0) {
  const text = String(code || '');
  if (/usage_limit_exceeded|usage_unavailable/.test(text)) return 'limit';
  if (/user_not_eligible/.test(text)) return 'plan';
  if (/user_unavailable/.test(text) || status >= 500) return 'busy';
  if (/token_expired|invalid_grant|invalid_refresh_token|refresh_token_|invalid_user|session/.test(text) || status === 401) return 'session';
  if (/^(?:ENOTFOUND|ECONN|EAI_AGAIN|ETIMEDOUT|UND_ERR|net)/.test(text)) return 'net';
  return status === 429 ? 'limit' : 'failed';
}

const PROBLEM_TEXT = {
  limit: 'Llegaste al límite de tu plan de ChatGPT. Míralo en ChatGPT o pregunta con otra IA.',
  plan: 'Esta cuenta de ChatGPT no sirve aquí. Hace falta un plan Plus o Pro.',
  session: 'Tu sesión de ChatGPT se cerró. Entra otra vez en Ajustes › Chat e IA.',
  busy: 'ChatGPT está saturado ahora mismo. Prueba en un momento.',
  net: 'No hay conexión con ChatGPT. Revisa tu internet y vuelve a intentarlo.',
  incomplete: 'ChatGPT dejó la respuesta a medias. Pídesela otra vez.',
  failed: 'ChatGPT no pudo responder. Vuelve a intentarlo.',
};

module.exports = {
  ISSUER, TOKEN_URL, DISCOVERY_URL, RESOURCE, USAGE_URL, CALLBACK_PATH, PROBLEM_TEXT,
  createAttempt, authorizeUrl, readCallback, codeForm, refreshForm, tokensFrom, allowsPlan, verifyIdToken,
  modelsFrom, responseBody, createEventReader, readEvent, problemOf,
};
