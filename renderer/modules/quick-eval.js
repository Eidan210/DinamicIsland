// =============================================================================
//  renderer/modules/quick-eval.js — Quick Math (=) y Conversión de Divisas (=)
// -----------------------------------------------------------------------------
//  Evaluador 100% seguro (sin eval / Function) para expresiones matemáticas
//  offline y conversión de divisas con tasas diarias cacheadas en el main.
// =============================================================================

export const CURRENCY_ALIASES = Object.freeze({
  '$': 'USD', 'usd': 'USD', 'us$': 'USD', 'dollar': 'USD', 'dollars': 'USD', 'dolar': 'USD', 'dolares': 'USD', 'dólar': 'USD', 'dólares': 'USD',
  '€': 'EUR', 'eur': 'EUR', 'euro': 'EUR', 'euros': 'EUR',
  '£': 'GBP', 'gbp': 'GBP', 'pound': 'GBP', 'pounds': 'GBP', 'libra': 'GBP', 'libras': 'GBP',
  '¥': 'JPY', 'jpy': 'JPY', 'yen': 'JPY', 'yenes': 'JPY',
  'cny': 'CNY', 'rmb': 'CNY', 'yuan': 'CNY',
  'rp': 'IDR', 'idr': 'IDR', 'rupiah': 'IDR', 'rupia': 'IDR',
  'cop': 'COP',
  'mxn': 'MXN',
  'ars': 'ARS',
  'clp': 'CLP',
  'pen': 'PEN',
  'brl': 'BRL', 'r$': 'BRL',
  'cad': 'CAD',
  'aud': 'AUD',
  'nzd': 'NZD',
  'chf': 'CHF',
  'krw': 'KRW', '₩': 'KRW', 'won': 'KRW',
  'inr': 'INR', '₹': 'INR', 'rupee': 'INR', 'rupees': 'INR',
  'sgd': 'SGD',
  'myr': 'MYR',
  'thb': 'THB', '฿': 'THB',
  'vnd': 'VND', '₫': 'VND',
  'php': 'PHP', '₱': 'PHP',
  'try': 'TRY', '₺': 'TRY',
  'rub': 'RUB', '₽': 'RUB',
  'sek': 'SEK',
  'nok': 'NOK',
  'dkk': 'DKK',
  'pln': 'PLN',
  'czk': 'CZK',
  'ron': 'RON',
  'uah': 'UAH',
  'hkd': 'HKD',
  'twd': 'TWD',
  'aed': 'AED',
  'sar': 'SAR',
});

export const CURRENCY_SYMBOLS = Object.freeze({
  USD: '$',
  EUR: '€',
  GBP: '£',
  JPY: '¥',
  CNY: '¥',
  IDR: 'Rp',
  KRW: '₩',
  INR: '₹',
  THB: '฿',
  VND: '₫',
  PHP: '₱',
  BRL: 'R$',
  TRY: '₺',
});

const DOT_GROUP_CURRENCIES = new Set(['IDR', 'COP', 'CLP', 'ARS', 'EUR', 'BRL']);
const INTEGER_CURRENCIES = new Set(['IDR', 'JPY', 'KRW', 'VND', 'COP', 'CLP', 'PYG', 'HUF', 'ISK']);

/**
 * Parsea un número con separadores locales flexibles:
 *   "1.500.000" -> 1500000 (dot-thousands)
 *   "1,500,000" -> 1500000 (comma-thousands)
 *   "1.500,25"  -> 1500.25 (dot-thousands)
 *   "1,500.25"  -> 1500.25 (comma-thousands)
 *   "12.5" / "12,5" -> 12.5
 */
export function parseFlexibleNumber(rawToken, preferDotThousands = false) {
  const token = String(rawToken || '').trim().replace(/\s+/g, '');
  if (!/^\d[\d.,]*$/.test(token)) return null;

  const dots = (token.match(/\./g) || []).length;
  const commas = (token.match(/,/g) || []).length;

  let normalized = token;
  let style = 'plain';

  if (dots > 0 && commas > 0) {
    if (token.lastIndexOf(',') > token.lastIndexOf('.')) {
      normalized = token.replace(/\./g, '').replace(',', '.');
      style = 'dot';
    } else {
      normalized = token.replace(/,/g, '');
      style = 'comma';
    }
  } else if (dots > 1) {
    if (!/^\d{1,3}(\.\d{3})+$/.test(token)) return null;
    normalized = token.replace(/\./g, '');
    style = 'dot';
  } else if (commas > 1) {
    if (!/^\d{1,3}(,\d{3})+$/.test(token)) return null;
    normalized = token.replace(/,/g, '');
    style = 'comma';
  } else if (dots === 1) {
    const [intPart, fracPart] = token.split('.');
    if (preferDotThousands && /^[1-9]\d{0,2}$/.test(intPart) && /^\d{3}$/.test(fracPart)) {
      normalized = `${intPart}${fracPart}`;
      style = 'dot';
    } else if (/^[1-9]\d{0,2}$/.test(intPart) && fracPart === '000') {
      normalized = `${intPart}000`;
      style = 'dot';
    } else {
      normalized = token;
    }
  } else if (commas === 1) {
    const [intPart, fracPart] = token.split(',');
    if (/^[1-9]\d{0,2}$/.test(intPart) && /^\d{3}$/.test(fracPart)) {
      normalized = `${intPart}${fracPart}`;
      style = 'comma';
    } else {
      normalized = `${intPart}.${fracPart}`;
      style = 'comma-dec';
    }
  }

  const value = Number(normalized);
  if (!Number.isFinite(value)) return null;
  return { value, style };
}

function formatGroupedNumber(num, style = 'plain', maxDecimals = 6) {
  if (!Number.isFinite(num)) return '';
  const rounded = Number(num.toPrecision(12));
  const absVal = Math.abs(rounded);
  const fixedStr = Number.isInteger(rounded)
    ? String(Math.trunc(rounded))
    : String(Number(rounded.toFixed(maxDecimals)));

  const sign = fixedStr.startsWith('-') ? '-' : '';
  const unsigned = fixedStr.replace(/^-/, '');
  const [intDigits, decDigits] = unsigned.split('.');

  const thousandSep = style === 'dot' ? '.' : style === 'comma' ? ',' : absVal >= 10000 ? ',' : '';
  const decSep = style === 'dot' || style === 'comma-dec' ? ',' : '.';
  const groupedInt = thousandSep
    ? intDigits.replace(/\B(?=(\d{3})+(?!\d))/g, thousandSep)
    : intDigits;

  return decDigits ? `${sign}${groupedInt}${decSep}${decDigits}` : `${sign}${groupedInt}`;
}

export function formatMathOutput(value, detectedStyle = 'plain') {
  return formatGroupedNumber(value, detectedStyle, 6);
}

function tokenizeMath(expr, preferDotThousands) {
  const tokens = [];
  let i = 0;
  let styleHint = 'plain';

  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    if (/\d/.test(ch)) {
      let j = i;
      while (j < expr.length && /[\d.,]/.test(expr[j])) j++;
      const parsed = parseFlexibleNumber(expr.slice(i, j), preferDotThousands);
      if (!parsed) return null;
      if (parsed.style === 'dot' || parsed.style === 'comma') styleHint = parsed.style;
      tokens.push({ type: 'number', value: parsed.value });
      i = j;
      continue;
    }

    if (ch === '×' || ch === '·' || ch === '*') {
      tokens.push({ type: 'op', value: '*' });
      i++;
      continue;
    }
    if ((ch === 'x' || ch === 'X') && tokens.length > 0 && (tokens[tokens.length - 1].type === 'number' || tokens[tokens.length - 1].value === ')' || tokens[tokens.length - 1].type === 'percent')) {
      tokens.push({ type: 'op', value: '*' });
      i++;
      continue;
    }
    if (ch === '÷' || ch === '/') {
      tokens.push({ type: 'op', value: '/' });
      i++;
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '^') {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    if (ch === '(' || ch === ')') {
      tokens.push({ type: 'paren', value: ch });
      i++;
      continue;
    }
    if (ch === '%') {
      tokens.push({ type: 'percent', value: '%' });
      i++;
      continue;
    }

    // "12% of 500" o "12% de 1.500.000"
    const rest = expr.slice(i);
    const ofMatch = rest.match(/^(?:of|de)(?=\s|\d|\()/i);
    if (ofMatch && tokens.length > 0) {
      tokens.push({ type: 'op', value: '*' });
      i += ofMatch[0].length;
      continue;
    }

    return null;
  }

  return { tokens, styleHint };
}

function evaluateTokenList(tokens) {
  let pos = 0;
  const peek = () => tokens[pos] || null;
  const consume = () => tokens[pos++];

  function parseExpression() {
    let left = parseTerm();
    if (left === null) return null;

    while (peek()?.type === 'op' && (peek().value === '+' || peek().value === '-')) {
      const op = consume().value;
      const rightInfo = parseTermWithPercent();
      if (rightInfo === null) return null;
      if (rightInfo.isPercent) {
        const delta = left * rightInfo.value;
        left = op === '+' ? left + delta : left - delta;
      } else {
        left = op === '+' ? left + rightInfo.value : left - rightInfo.value;
      }
    }
    return left;
  }

  function parseTermWithPercent() {
    const startPos = pos;
    const val = parsePower(false);
    if (val !== null && peek()?.type === 'percent' && (!tokens[pos + 1] || (tokens[pos + 1].type !== 'op' || (tokens[pos + 1].value !== '*' && tokens[pos + 1].value !== '/' && tokens[pos + 1].value !== '^')))) {
      consume();
      return { value: val / 100, isPercent: true };
    }
    pos = startPos;
    const fullTerm = parseTerm();
    if (fullTerm === null) return null;
    return { value: fullTerm, isPercent: false };
  }

  function parseTerm() {
    let left = parsePower(true);
    if (left === null) return null;
    while (peek()?.type === 'op' && (peek().value === '*' || peek().value === '/')) {
      const op = consume().value;
      const right = parsePower(true);
      if (right === null) return null;
      if (op === '/') {
        if (right === 0) return null;
        left /= right;
      } else {
        left *= right;
      }
    }
    return left;
  }

  function parsePower(allowPercentPostfix = true) {
    let base = parsePostfix(allowPercentPostfix);
    if (base === null) return null;
    if (peek()?.type === 'op' && peek().value === '^') {
      consume();
      const exp = parsePower(allowPercentPostfix);
      if (exp === null) return null;
      base = Math.pow(base, exp);
    }
    return base;
  }

  function parsePostfix(allowPercentPostfix = true) {
    let val = parseUnary();
    if (val === null) return null;
    if (allowPercentPostfix) {
      while (peek()?.type === 'percent') {
        consume();
        val /= 100;
      }
    }
    return val;
  }

  function parseUnary() {
    if (peek()?.type === 'op' && (peek().value === '+' || peek().value === '-')) {
      const op = consume().value;
      const inner = parseUnary();
      if (inner === null) return null;
      return op === '-' ? -inner : inner;
    }
    return parsePrimary();
  }

  function parsePrimary() {
    const tok = peek();
    if (!tok) return null;
    if (tok.type === 'number') {
      consume();
      return tok.value;
    }
    if (tok.type === 'paren' && tok.value === '(') {
      consume();
      const inner = parseExpression();
      if (inner === null || peek()?.type !== 'paren' || peek().value !== ')') return null;
      consume();
      return inner;
    }
    return null;
  }

  const value = parseExpression();
  if (value === null || pos !== tokens.length || !Number.isFinite(value)) return null;
  return Number(value.toPrecision(12));
}

export function evaluateMath(lhs) {
  const trimmed = String(lhs || '').trim();
  if (!trimmed || trimmed.length > 200) return null;
  // Debe haber al menos un operador o porcentaje para no mostrar "=" sobre un número suelto "5 = 5".
  if (!/[+\-*/×÷·^%]|(?:\d|%|\))\s*x\s*(?:\d|\()|\b(?:of|de)\b/i.test(trimmed)) return null;

  const hasMultiDot = /\d{1,3}(?:\.\d{3}){2,}/.test(trimmed);
  const tokenized = tokenizeMath(trimmed, hasMultiDot);
  if (!tokenized || tokenized.tokens.length === 0) return null;

  const value = evaluateTokenList(tokenized.tokens);
  if (value === null) return null;

  const formatted = formatMathOutput(value, tokenized.styleHint);
  return {
    kind: 'math',
    value,
    formatted,
    copyText: formatted,
    sourceText: 'Offline · cálculo',
  };
}

function resolveCurrencyToken(raw, rates) {
  if (!raw) return null;
  const cleaned = String(raw).trim().toLowerCase();
  if (CURRENCY_ALIASES[cleaned]) return CURRENCY_ALIASES[cleaned];
  const upper = cleaned.toUpperCase();
  if (/^[A-Z]{3}$/.test(upper) && rates && Number.isFinite(rates[upper])) return upper;
  return null;
}

export function formatCurrencyOutput(amount, code, styleHint = 'plain') {
  const upper = String(code || '').toUpperCase();
  const abs = Math.abs(amount);
  const symbol = CURRENCY_SYMBOLS[upper];
  const useDot = DOT_GROUP_CURRENCIES.has(upper) || styleHint === 'dot';
  const groupSep = useDot ? '.' : ',';
  const decSep = useDot ? ',' : '.';

  let decimals = 2;
  if (INTEGER_CURRENCIES.has(upper) && abs >= 10) decimals = 0;
  else if (abs > 0 && abs < 0.05) decimals = 4;
  else if (abs >= 100 && Math.abs(amount - Math.round(amount)) < 0.005) decimals = 0;

  const fixed = amount.toFixed(decimals);
  const sign = fixed.startsWith('-') ? '-' : '';
  const unsigned = fixed.replace(/^-/, '');
  const [intPart, decPart] = unsigned.split('.');
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, groupSep);
  const numStr = decimals > 0 ? `${sign}${grouped}${decSep}${decPart}` : `${sign}${grouped}`;

  if (upper === 'IDR') return `${sign}Rp${grouped}${decimals > 0 ? `${decSep}${decPart}` : ''}`;
  if (symbol) return `${sign}${symbol}${grouped}${decimals > 0 ? `${decSep}${decPart}` : ''}${upper === 'COP' || upper === 'MXN' || upper === 'CAD' || upper === 'AUD' || upper === 'ARS' || upper === 'CLP' ? ` ${upper}` : ''}`;
  return `${numStr} ${upper}`;
}

export function evaluateCurrency(lhs, ratesSnapshot) {
  const trimmed = String(lhs || '').trim();
  if (!trimmed || trimmed.length > 180) return null;
  const rates = ratesSnapshot?.rates;
  if (!rates || !rates.USD) return null;

  // Separar divisa destino desde la derecha sin ambigüedad con palabras clave (to/in/a/en/->)
  let leftSide = null;
  let targetToken = null;
  const explicitSepMatch = trimmed.match(/^(.+?)(?:\s*(?:->|=>)\s*|\s+(?:to|in|a|en)\s+)([\p{L}$€£¥₩₹฿₫₱₺₽]{1,8})$/iu);
  if (explicitSepMatch) {
    leftSide = explicitSepMatch[1].trim();
    targetToken = explicitSepMatch[2].trim();
  } else {
    const spaceSepMatch = trimmed.match(/^(.+?)\s+([\p{L}$€£¥₩₹฿₫₱₺₽]{1,8})$/iu);
    if (!spaceSepMatch) return null;
    leftSide = spaceSepMatch[1].trim();
    targetToken = spaceSepMatch[2].trim();
  }

  const toCode = resolveCurrencyToken(targetToken, rates);
  if (!toCode || !Number.isFinite(rates[toCode])) return null;

  // Extraer prefijo/sufijo de moneda origen en leftSide: "$100", "Rp 1.620.500", "100usd", "(50+50) usd"
  let fromToken = null;
  let amountExpr = leftSide;

  const prefixMatch = leftSide.match(/^(us\$|r\$|rp|[$€£¥₩₹฿₫₱₺₽])\s*(.+)$/i);
  const suffixMatch = leftSide.match(/^(.+?)\s*(us\$|r\$|[$€£¥₩₹฿₫₱₺₽]|[\p{L}]{2,8})$/iu);

  if (suffixMatch && resolveCurrencyToken(suffixMatch[2], rates)) {
    amountExpr = suffixMatch[1].trim();
    fromToken = suffixMatch[2];
  } else if (prefixMatch && resolveCurrencyToken(prefixMatch[1], rates)) {
    fromToken = prefixMatch[1];
    amountExpr = prefixMatch[2].trim();
  } else {
    return null;
  }

  const fromCode = resolveCurrencyToken(fromToken, rates);
  if (!fromCode || !Number.isFinite(rates[fromCode])) return null;

  let amount = null;
  let styleHint = 'plain';

  const simpleNum = parseFlexibleNumber(amountExpr, DOT_GROUP_CURRENCIES.has(fromCode) || /\d{1,3}(?:\.\d{3}){2,}/.test(amountExpr));
  if (simpleNum) {
    amount = simpleNum.value;
    styleHint = simpleNum.style;
  } else {
    const mathVal = evaluateMath(amountExpr);
    if (mathVal) amount = mathVal.value;
  }

  if (amount === null || !Number.isFinite(amount)) return null;

  const usdAmount = amount / rates[fromCode];
  const converted = usdAmount * rates[toCode];
  if (!Number.isFinite(converted)) return null;

  const formatted = formatCurrencyOutput(converted, toCode, styleHint);
  const source = ratesSnapshot?.source || 'ExchangeRate-API';
  const dateLabel = ratesSnapshot?.dateLabel || 'today';

  return {
    kind: 'currency',
    value: converted,
    fromCode,
    toCode,
    amount,
    formatted,
    copyText: formatted,
    sourceText: `${source} · ${dateLabel}`,
  };
}

/**
 * Evalúa la caja Ask Notch en tiempo real si el texto termina en "=".
 * Prioriza conversión de divisas (cuando hay monedas explícitas) y si no, matemáticas offline.
 */
export function evaluateQuickExpression(rawInput, ratesSnapshot = null) {
  let str = String(rawInput || '');
  // «cuánto es 20 + 20 * 95», «calcula 12% de 300»: es un cálculo aunque no termine en «=».
  // Se resuelve aquí, exacto y al instante, en vez de mandarlo a un modelo que puede equivocarse.
  const asked = str.match(/^\s*(?:cu[aá]nto\s+(?:es|son|da|vale)|calcula(?:r|me)?|resuelve|what\s+is|how\s+much\s+is)\s+(.+?)\s*[?=]?\s*$/i);
  if (asked) str = `${asked[1]} =`;
  if (!/=\s*$/.test(str)) return null;
  const lhs = str.replace(/=\s*$/, '').trim();
  if (!lhs || lhs.includes('=')) return null;

  if (ratesSnapshot?.rates) {
    const currencyResult = evaluateCurrency(lhs, ratesSnapshot);
    if (currencyResult) return currencyResult;
  }

  return evaluateMath(lhs);
}
