// ─── Currency ───

export type CurrencyKind = 'fiat' | 'crypto';

export interface Currency {
  /** Primary key, 3..10 chars (e.g. 'RUB', 'USD', 'BTC', 'USDT'). */
  code: string;
  name: string;
  /** ISO-4217 numeric code, present for fiat currencies. */
  numCode?: number | null;
  kind: CurrencyKind;
  /**
   * How many RUB you get for `nominal` units of this currency.
   * For RUB always 1. `null` when no rate source — the currency cannot be
   * converted (newly added crypto, etc.).
   */
  rateToRub: number | null;
  /** Quote nominal — e.g. 100 JPY = N RUB → nominal: 100. Defaults to 1. */
  nominal: number;
  /** Unix-ms timestamp the rate was fetched at, `null` for RUB or stale. */
  rateFetchedAt: number | null;
}

/** The base currency everything is converted to for cross-currency totals. */
export const RUB = 'RUB';

// ─── Formatting ───

/** How the sign of an amount is rendered. */
export type SignDisplay =
  /** Minus only for negatives: `−1 234,56 ₽`. */
  | 'auto'
  /** Absolute value, no sign at all: `1 234,56 ₽`. */
  | 'never'
  /** Explicit sign for both directions: `+1 234,56 ₽` / `−1 234,56 ₽`. */
  | 'always';
