'use strict';

const http = require('node:http');
const os = require('node:os');
const fs = require('node:fs/promises');
const { randomBytes } = require('node:crypto');
const { pipeline } = require('node:stream/promises');

const SHARE_MS = 10 * 60 * 1000;
let active = null;
let starting = false;
let generation = 0;

function ipv4(address) {
  return address.split('.').reduce((number, part) => (number << 8) | Number(part), 0);
}

function getLocalNetworks() {
  const networks = new Map();
  for (const [name, addresses] of Object.entries(os.networkInterfaces())) {
    for (const { address, family, internal, netmask } of addresses || []) {
      if (internal || family !== 'IPv4' || !netmask || netmask === '0.0.0.0') continue;
      if (!/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(address)) continue;
      networks.set(address, { address, name, mask: ipv4(netmask) });
    }
  }
  const priority = ({ name }) => /wi-?fi|wlan|wireless/i.test(name) ? 0
    : /virtual|hyper-v|docker|wsl|vpn|veth|vmware|tailscale/i.test(name) ? 2 : 1;
  return [...networks.values()].sort((a, b) => priority(a) - priority(b));
}

function escapeHtml(text) {
  return text.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

function downloadName(name) {
  const ascii = name.replace(/[^A-Za-z0-9 ._()-]/g, '_');
  const utf8 = encodeURIComponent(name.toWellFormed()).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16)}`);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${utf8}`;
}

function downloadPage(files, route) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const number = new Intl.NumberFormat('es', { maximumFractionDigits: 1 });
  const list = files.map(({ name, stat }, index) => {
    const unit = Math.min(units.length - 1, Math.floor(Math.log(Math.max(1, stat.size)) / Math.log(1024)));
    const size = `${number.format(stat.size / 1024 ** unit)} ${units[unit]}`;
    return `<li><a href="${route}/${index}"><strong>${escapeHtml(name)}</strong><small>${size}</small><span>Descargar</span></a></li>`;
  }).join('');
  return `<!doctype html><html lang="es"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Archivos de Notch</title>
<style>
:root{color-scheme:light dark;font:16px system-ui;color:#17263a;background:#edf2f8}
body{margin:0} main{max-width:32rem;margin:auto;padding:clamp(1.2rem,6vw,2.5rem)}
h1{margin:0;font-size:clamp(1.8rem,7vw,2.4rem);letter-spacing:-.045em}
p{line-height:1.55;color:#40556e} ul{list-style:none;padding:0;display:grid;gap:.65rem}
a{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:.35rem .8rem;align-items:center;
padding:1rem;border-radius:.9rem;background:#fff;border:1px solid #ccd8e6;color:inherit;text-decoration:none}
a strong{overflow-wrap:anywhere} a small{grid-column:1;color:#40556e}
a span{grid-area:1/2/3/3;padding:.55rem .65rem;border-radius:.5rem;background:#17487c;color:#fff;font-size:.85rem}
a:focus-visible{outline:2px solid #2971b8;outline-offset:3px}
@media(prefers-color-scheme:dark){:root{color:#edf5ff;background:#101a2a}a{background:#1a2b42;border-color:#354963}
p,a small{color:#b1c4dd}a span{background:#a9d1ff;color:#142a46}}
</style>
<main><h1>Archivos de Notch</h1><p>Toca un archivo para descargarlo. El enlace vence diez minutos después de crearse.</p>
<ul>${list}</ul></main></html>`;
}

function respond(response, status, message) {
  response.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
  response.end(message);
}

async function sendFile(request, response, selected) {
  let file;
  try {
    file = await fs.open(selected.path, 'r');
    const stat = await file.stat();
    const original = selected.stat;
    if (!stat.isFile() || stat.dev !== original.dev || stat.ino !== original.ino ||
        stat.size !== original.size || stat.mtimeMs !== original.mtimeMs) {
      respond(response, 410, 'El archivo cambió. Genera otro enlace desde Notch.');
      return;
    }
    if (response.destroyed) return;
    response.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Length': stat.size,
      'Content-Disposition': downloadName(selected.name),
    });
    if (request.method === 'HEAD' || stat.size === 0) response.end();
    else await pipeline(file.createReadStream({ autoClose: false, end: stat.size - 1 }), response);
  } catch {
    if (!response.headersSent && !response.destroyed) respond(response, 410, 'El archivo ya no está disponible.');
    else response.destroy();
  } finally {
    await file?.close().catch(() => {});
  }
}

function handleRequest(request, response, share) {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'no-referrer');
  const { localAddress, remoteAddress, localPort } = request.socket;
  const network = share.networks.find(({ address }) => address === localAddress);
  if (Date.now() >= share.expiresAt || !network || !remoteAddress ||
      (ipv4(remoteAddress) & network.mask) !== (ipv4(localAddress) & network.mask) ||
      request.headers.host !== `${localAddress}:${localPort}` ||
      !['GET', 'HEAD'].includes(request.method)) {
    return respond(response, 404, 'Enlace no disponible.');
  }

  if (request.url === share.route) {
    response.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    });
    return response.end(request.method === 'HEAD' ? undefined : share.page);
  }
  const prefix = `${share.route}/`;
  const index = request.url?.startsWith(prefix) ? request.url.slice(prefix.length) : '';
  if (!/^(0|[1-9]\d?)$/.test(index) || !share.files[index]) return respond(response, 404, 'Enlace no disponible.');
  return sendFile(request, response, share.files[index]);
}

function closeServer(server) {
  server.close();
  server.closeAllConnections();
}

function stopShare() {
  generation++;
  if (!active) return { ok: true };
  clearTimeout(active.timer);
  closeServer(active.server);
  active = null;
  return { ok: true };
}

async function startShare(items) {
  if (!items.length) return { ok: false, error: 'missing' };
  if (starting) return { ok: false, error: 'busy' };
  starting = true;
  const requestGeneration = generation;
  let server;
  try {
    const networks = getLocalNetworks();
    if (!networks.length) return { ok: false, error: 'network' };
    const files = await Promise.all(items.map(async (item) => {
      const stat = await fs.stat(item.path).catch(() => null);
      return stat?.isFile() ? { path: item.path, name: item.name, stat } : null;
    }));
    if (files.includes(null)) return { ok: false, error: 'changed' };
    if (requestGeneration !== generation) return { ok: false, canceled: true };
    const route = `/f/${randomBytes(18).toString('base64url')}`;
    const share = { files, networks, route, page: downloadPage(files, route), expiresAt: Date.now() + SHARE_MS };
    server = http.createServer({ headersTimeout: 10000, requestTimeout: 15000 }, (request, response) => {
      handleRequest(request, response, share);
    });
    server.setTimeout(120000, (socket) => socket.destroy());
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '0.0.0.0', resolve);
    });
    if (requestGeneration !== generation) return { ok: false, canceled: true };
    const qrCode = require('qrcode-generator');
    const links = networks.map(({ name, address }) => {
      const url = `http://${address}:${server.address().port}${route}`;
      const qr = qrCode(0, 'M');
      qr.addData(url);
      qr.make();
      return { url, name, qr: qr.createDataURL(4) };
    });
    stopShare();
    active = { server, timer: setTimeout(stopShare, Math.max(0, share.expiresAt - Date.now())) };
    active.timer.unref();
    server = null;
    return { ok: true, links, expiresAt: share.expiresAt, count: files.length };
  } catch {
    return { ok: false, error: 'network' };
  } finally {
    if (server) closeServer(server);
    starting = false;
  }
}

module.exports = { startShare, stopShare };
