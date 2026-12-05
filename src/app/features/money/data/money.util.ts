import { CurrencyKind, RUB, SignDisplay } from '../models/money.models';

/**
 * Pure money helpers — parsing user input and rendering amounts. No state, no
 * HTTP; the currency dictionary lives in `CurrenciesService`.
 */

/**
 * Kopecks in a rouble. Finance endpoints still speak integer kopecks; account
 * endpoints already use decimals. Both funnel through here so the constant
 * disappears in one place once the backend unifies on decimal amounts.
 */
export const KOPECKS_IN_RUB = 100;

/** U+2212 MINUS SIGN — lines up with digits better than a hyphen. */
const MINUS = '−';
const RUB_SYMBOL = '₽';

/** Fiat needs 2 decimals; crypto needs up to 8 and trims what it doesn't use. */
function fractionDigits(kind: CurrencyKind): { min: number; max: number } {
  return kind === 'crypto' ? { min: 2, max: 8 } : { min: 2, max: 2 };
}

function render(value: number, suffix: string, kind: CurrencyKind, sign: SignDisplay): string {
  const { min, max } = fractionDigits(kind);
  const body = new Intl.NumberFormat('ru-RU', {
    minimumFractionDigits: min,
    maximumFractionDigits: max,
  }).format(Math.abs(value)) + ' ' + suffix;

  if (value < 0 && sign !== 'never') return MINUS + body;
  if (value > 0 && sign === 'always') return '+' + body;
  return body;
}

// ─── Formatting ───

/** Roubles as a decimal: `1234.5` → `1 234,50 ₽`. */
export function formatRub(rub: number, sign: SignDisplay = 'auto'): string {
  return render(rub, RUB_SYMBOL, 'fiat', sign);
}

/**
 * Roubles stored as integer kopecks: `123450` → `1 234,50 ₽`.
 * Legacy wrapper — goes away with the kopeck representation itself.
 */
export function formatKopecks(kopecks: number, sign: SignDisplay = 'auto'): string {
  return formatRub(kopecksToRub(kopecks), sign);
}

/**
 * An amount in its own currency: `0.015` + `BTC` → `0,015 BTC`.
 * RUB is rendered with the `₽` symbol rather than the code.
 */
export function formatMoney(
  value: number,
  currencyCode: string,
  kind: CurrencyKind = 'fiat',
  sign: SignDisplay = 'auto',
): string {
  return currencyCode === RUB
    ? formatRub(value, sign)
    : render(value, currencyCode, kind, sign);
}

/** `1 USD ≈ 78,50 ₽`, or a plain notice when the currency has no rate. */
export function formatRate(currencyCode: string, rateToRub: number | null, nominal: number): string {
  if (rateToRub == null) return 'курс не найден';
  // The rate quotes `nominal` units, so a single unit costs rate / nominal.
  const perOne = rateToRub / (nominal || 1);
  const formatted = new Intl.NumberFormat('ru-RU', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  }).format(perOne);
  return `1 ${currencyCode} ≈ ${formatted} ${RUB_SYMBOL}`;
}

/** How stale a rate is, in words: `обновлён 3 ч назад`. Empty when unknown. */
export function formatRateAge(fetchedAt: number | null): string {
  if (!fetchedAt) return '';
  const minutes = Math.floor((Date.now() - fetchedAt) / 60_000);
  if (minutes < 1) return 'обновлён только что';
  if (minutes < 60) return `обновлён ${minutes} мин назад`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `обновлён ${hours} ч назад`;
  return `обновлён ${Math.floor(hours / 24)} дн назад`;
}

// ─── Conversion ───

export function kopecksToRub(kopecks: number): number {
  return kopecks / KOPECKS_IN_RUB;
}

export function rubToKopecks(rub: number): number {
  return Math.round(rub * KOPECKS_IN_RUB);
}

// ─── Parsing ───

/**
 * Parse an amount typed by a user. Accepts a comma as the decimal separator and
 * spaces as group separators (`1 234,56`). Returns `null` for empty or
 * non-numeric input — the caller decides whether that's an error or a default.
 *
 * Stricter than `parseFloat`: `12abc` is rejected instead of silently becoming
 * `12`.
 */
export function parseAmount(input: string): number | null {
  const normalized = input.replace(/\s/g, '').replace(',', '.');
  if (!normalized) return null;
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

/**
 * A money amount, or a small sum that produces one: `150+320+45`,
 * `2*99,90`, `(1200-200)/2`. Written for the operation form, where the
 * amount is often a receipt's worth of items added up by hand.
 *
 * The expression is parsed here, never handed to `eval`: only digits, a
 * decimal separator, `+ - * / ( )` and spaces get past the first check.
 * Returns `null` for anything empty, malformed or dividing by zero.
 */
export function evaluateAmount(input: string): number | null {
  const src = input.replace(/\s/g, '').replace(/,/g, '.');
  if (!src || /[^0-9.+\-*/()]/.test(src)) return null;

  let pos = 0;
  const at = (): string | undefined => src[pos];

  const number = (): number | null => {
    const start = pos;
    while (pos < src.length && /[0-9.]/.test(src[pos])) pos++;
    if (pos === start) return null;
    const value = Number(src.slice(start, pos));
    return Number.isFinite(value) ? value : null;
  };

  const factor = (): number | null => {
    const sign = at();
    if (sign === '+' || sign === '-') {
      pos++;
      const operand = factor();
      return operand === null ? null : (sign === '-' ? -operand : operand);
    }
    if (at() === '(') {
      pos++;
      const value = sum();
      if (value === null || at() !== ')') return null;
      pos++;
      return value;
    }
    return number();
  };

  const product = (): number | null => {
    let value = factor();
    while (value !== null && (at() === '*' || at() === '/')) {
      const op = src[pos++];
      const right = factor();
      if (right === null || (op === '/' && right === 0)) return null;
      value = op === '*' ? value * right : value / right;
    }
    return value;
  };

  const sum = (): number | null => {
    let value = product();
    while (value !== null && (at() === '+' || at() === '-')) {
      const op = src[pos++];
      const right = product();
      if (right === null) return null;
      value = op === '+' ? value + right : value - right;
    }
    return value;
  };

  const result = sum();
  // Trailing junk means the whole string was not an expression.
  if (result === null || pos !== src.length || !Number.isFinite(result)) return null;
  // Money has two decimals, and that also clears the dust 0.1 + 0.2 leaves.
  return Math.round(result * 100) / 100;
}

/** `parseAmount` for the endpoints that still take kopecks. */
export function parseAmountToKopecks(input: string): number | null {
  const value = parseAmount(input);
  return value === null ? null : rubToKopecks(value);
}

/**
 * A strictly positive amount in kopecks, or `null` when the field is empty,
 * unparseable or non-positive. For optional inputs — spending limits, item
 * prices — where "left blank" and "nonsense" both mean "not set".
 */
export function parsePositiveKopecks(input: string): number | null {
  const value = parseAmount(input);
  return value !== null && value > 0 ? rubToKopecks(value) : null;
}
