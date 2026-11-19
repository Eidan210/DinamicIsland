// =============================================================================
//  main/currency.js — Tasas de divisas con caché diaria (sin API keys)
// -----------------------------------------------------------------------------
//  Obtiene tasas diarias de ExchangeRate-API (open.er-api.com) sin requerir
//  clave API ni registro, las guarda en caché en %APPDATA%\Notch y solo vuelve
//  a consultar una vez al día. Incluye respaldo offline por si no hay red.
// =============================================================================

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');

const PRIMARY_URL = 'https://open.er-api.com/v6/latest/USD';
const BACKUP_URL = 'https://api.frankfurter.app/latest?from=USD';
const FETCH_TIMEOUT_MS = 4500;
const DAY_MS = 24 * 60 * 60 * 1000;

// Respaldo básico por si el primer arranque ocurre completamente sin conexión.
const DEFAULT_FALLBACK_RATES = Object.freeze({
  USD: 1,
  EUR: 0.92,
  GBP: 0.79,
  IDR: 16205,
  JPY: 154,
  KRW: 1380,
  CNY: 7.25,
  COP: 4180,
  MXN: 18.2,
  ARS: 990,
  CLP: 950,
  PEN: 3.75,
  BRL: 5.55,
  CAD: 1.38,
  AUD: 1.52,
  NZD: 1.66,
  CHF: 0.88,
  INR: 84.1,
  SGD: 1.33,
  MYR: 4.42,
  RUB: 97.5,
  THB: 34.5,
  VND: 25300,
  PHP: 58.2,
  TRY: 34.3,
  PLN: 4.02,
  SEK: 10.6,
  NOK: 10.9,
  DKK: 6.86,
  CZK: 23.4,
  RON: 4.58,
  UAH: 41.2,
  HKD: 7.78,
  TWD: 32.1,
  AED: 3.6725,
  SAR: 3.75,
});

let memoryCache = null;
let inFlightFetch = null;

function computeTodayKey(nowMs = Date.now()) {
  const d = new Date(nowMs);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getDefaultCachePath() {
  try {
    const { app } = require('electron');
    if (app && typeof app.getPath === 'function') {
      return path.join(app.getPath('userData'), 'currency-rates.json');
    }
  } catch { /* pruebas en Node puro */ }
  const base = process.env.APPDATA || process.cwd();
  return path.join(base, 'Notch', 'currency-rates.json');
}

function readDiskCache(filePath) {
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.rates === 'object' && parsed.rates.USD) {
      return parsed;
    }
  } catch { /* sin caché previa o corrupta */ }
  return null;
}

function writeDiskCache(filePath, entry) {
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(entry), 'utf8');
  } catch { /* no bloquear si disco es solo lectura */ }
}

function isCacheFresh(entry, nowMs) {
  if (!entry || !entry.rates || !entry.rates.USD) return false;
  if (entry.dateKey === computeTodayKey(nowMs)) return true;
  if (Number.isFinite(entry.nextUpdateAt) && nowMs < entry.nextUpdateAt && (nowMs - (entry.fetchedAt || 0)) < DAY_MS) {
    return true;
  }
  return false;
}

function defaultFetchJson(url, timeoutMs = FETCH_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { timeout: timeoutMs, headers: { Accept: 'application/json' } }, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`HTTP ${res.statusCode}`));
        return;
      }
      const chunks = [];
      res.setEncoding('utf8');
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        try {
          resolve(JSON.parse(chunks.join('')));
        } catch (err) {
          reject(err);
        }
      });
    });
    req.on('timeout', () => {
      req.destroy(new Error('Timeout consultando tasas de cambio'));
    });
    req.on('error', reject);
  });
}

function normalizeRatesPayload(payload, sourceName) {
  if (!payload || typeof payload !== 'object') return null;
  const rawRates = payload.rates;
  if (!rawRates || typeof rawRates !== 'object') return null;
  const rates = { ...DEFAULT_FALLBACK_RATES };
  let validCount = 0;
  for (const [code, val] of Object.entries(rawRates)) {
    const num = Number(val);
    if (/^[A-Z]{3}$/.test(code) && Number.isFinite(num) && num > 0) {
      rates[code] = num;
      validCount++;
    }
  }
  if (validCount < 5) return null;
  rates.USD = 1;
  const nextUpdateAt = Number.isFinite(payload.time_next_update_unix)
    ? payload.time_next_update_unix * 1000
    : undefined;
  return { rates, source: sourceName, nextUpdateAt };
}

async function fetchRemoteRates(fetchJson) {
  try {
    const primary = await fetchJson(PRIMARY_URL);
    if (primary && primary.result !== 'error') {
      const normalized = normalizeRatesPayload(primary, 'ExchangeRate-API');
      if (normalized) return normalized;
    }
  } catch { /* pasamos al respaldo */ }

  try {
    const backup = await fetchJson(BACKUP_URL);
    const normalized = normalizeRatesPayload(backup, 'Frankfurter');
    if (normalized) return normalized;
  } catch { /* sin red */ }

  return null;
}

async function getCurrencyRates(options = {}) {
  const nowMs = typeof options.now === 'number' ? options.now : Date.now();
  const cacheFile = options.cacheFile || getDefaultCachePath();
  const fetchJson = options.fetchJson || defaultFetchJson;
  const force = Boolean(options.force);
  const useMemoryCache = !options.cacheFile && !force;

  if (useMemoryCache && isCacheFresh(memoryCache, nowMs)) {
    return {
      ok: true,
      base: 'USD',
      rates: memoryCache.rates,
      source: memoryCache.source || 'ExchangeRate-API',
      dateLabel: 'today',
      dateKey: memoryCache.dateKey,
      cached: true,
    };
  }

  const diskCache = readDiskCache(cacheFile);
  if (!force && isCacheFresh(diskCache, nowMs)) {
    if (!options.cacheFile) memoryCache = diskCache;
    return {
      ok: true,
      base: 'USD',
      rates: diskCache.rates,
      source: diskCache.source || 'ExchangeRate-API',
      dateLabel: 'today',
      dateKey: diskCache.dateKey,
      cached: true,
    };
  }

  const runFetch = async () => {
    const remote = await fetchRemoteRates(fetchJson);
    if (remote) {
      const entry = {
        base: 'USD',
        dateKey: computeTodayKey(nowMs),
        fetchedAt: nowMs,
        nextUpdateAt: remote.nextUpdateAt || (nowMs + DAY_MS),
        source: remote.source,
        rates: remote.rates,
      };
      writeDiskCache(cacheFile, entry);
      if (!options.cacheFile) memoryCache = entry;
      return {
        ok: true,
        base: 'USD',
        rates: entry.rates,
        source: entry.source,
        dateLabel: 'today',
        dateKey: entry.dateKey,
        cached: false,
      };
    }

    if (diskCache?.rates) {
      if (!options.cacheFile) memoryCache = diskCache;
      return {
        ok: true,
        base: 'USD',
        rates: diskCache.rates,
        source: diskCache.source || 'ExchangeRate-API',
        dateLabel: diskCache.dateKey || 'cached',
        dateKey: diskCache.dateKey || '',
        cached: true,
        stale: true,
      };
    }

    return {
      ok: true,
      base: 'USD',
      rates: { ...DEFAULT_FALLBACK_RATES },
      source: 'Offline fallback',
      dateLabel: 'offline',
      dateKey: computeTodayKey(nowMs),
      cached: false,
      offlineFallback: true,
    };
  };

  if (options.fetchJson || options.cacheFile) {
    return runFetch();
  }

  if (!inFlightFetch) {
    inFlightFetch = runFetch().finally(() => {
      inFlightFetch = null;
    });
  }
  return inFlightFetch;
}

function resetCurrencyMemoryCache() {
  memoryCache = null;
  inFlightFetch = null;
}

module.exports = {
  getCurrencyRates,
  computeTodayKey,
  normalizeRatesPayload,
  resetCurrencyMemoryCache,
  DEFAULT_FALLBACK_RATES,
};
