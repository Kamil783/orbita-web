// ─── Account ───

/**
 * Who the account belongs to. `personal` accounts are owned by one member and
 * only that member can post to them; `shared` ones belong to the whole team.
 *
 * The scope lives on the account, never on an operation — an operation's
 * "wallet" is simply the account it is posted to.
 */
export type AccountScope = 'personal' | 'shared';

export interface Account {
  id: string;
  name: string;
  /** FK → Currency.code. Immutable after creation. */
  currencyCode: string;
  /** decimal(28,8) on the server; native JS number here. */
  balance: number;
  /** Starting balance; `balance` = `openingBalance` + sum of the account's operations. */
  openingBalance: number;
  /** Whether the account counts towards `/total`. Server-side, shared by the team. */
  includeInTotal: boolean;
  /** Retired account: hidden by default and excluded from the total. */
  isArchived: boolean;
  scope: AccountScope;
  /** Set only for `personal` accounts. */
  ownerUserId: string | null;
  createdAt: number;      // ms since epoch
  updatedAt: number;      // ms since epoch
}

// `/api/Accounts/total` response

export interface AccountsTotalItem {
  id: string;
  name: string;
  currencyCode: string;
  balance: number;
  includeInTotal: boolean;
  isArchived: boolean;
  /**
   * Balance converted to RUB using the currency's current rate.
   * `null` when the currency has no rate; such accounts are excluded from
   * `totalRub` server-side and we surface them as "Курс не найден" in the UI.
   */
  convertedRub: number | null;
}

export interface AccountsTotal {
  trend?: BalanceTrend;
  /** Sum of `convertedRub` over non-archived items with `includeInTotal`. */
  totalRub: number;
  items: AccountsTotalItem[];
}

// ─── Account DTOs ───

export interface CreateAccountDto {
  name: string;
  currencyCode: string;
  /** Opening balance. Becomes both `balance` and `openingBalance`. */
  balance: number;
  scope: AccountScope;
}

/**
 * PATCH semantics: an omitted field is left alone.
 *
 * The currency cannot be changed after creation and the balance cannot be set
 * directly — both return 409. Use a new account for the former and an
 * adjustment for the latter.
 */
export interface UpdateAccountDto {
  name?: string;
  includeInTotal?: boolean;
  isArchived?: boolean;
}

// ─── Account transactions ───

/**
 * What kind of movement an operation records. Only `expense` and `income` are
 * editable and only they count as cash flow — `transfer` and `adjustment` move
 * money without being spending or earning, so analytics excludes them.
 */
export type AccountTransactionKind = 'expense' | 'income' | 'transfer' | 'adjustment';

/**
 * A single operation. The sign of `amount` carries the direction: negative =
 * expense, positive = income.
 *
 * `accountId` is `null` for an off-ledger operation — the user recorded the
 * fact of spending without tracking the wallet it came from. Those never touch
 * any balance.
 */
export interface AccountTransaction {
  id: string;
  /** Optimistic-concurrency revision; echo it back when editing or deleting. */
  version: number;
  /** `null` = off-ledger, the operation changes no balance. */
  accountId: string | null;
  creatorId: string;
  categoryId: string | null;
  title: string;
  /** Signed, in `currencyCode` (decimal, not kopecks). */
  amount: number;
  kind: AccountTransactionKind;
  /** Links the two legs of one transfer. */
  transferGroupId: string | null;
  currencyCode: string;
  /**
   * The amount in RUB, frozen when the operation was recorded. `null` when no
   * rate was available. Analytics sums this, never a freshly converted value.
   */
  amountRub: number | null;
  /** Roubles per one unit of `currencyCode`, already divided by the nominal. */
  rateToRub: number | null;
  /** When the rate was fetched (ms since epoch); `null` for RUB or no rate. */
  rateAt: number | null;
  /** `true` when `amountRub` is an estimate — anything but RUB. */
  isRateApproximate: boolean;
  /** Business date, ISO 'YYYY-MM-DD'. Editable. */
  occurredOn: string;
  /** Legacy alias of `occurredOn`. */
  date: string;
  /** `occurredOn` at midnight UTC, ms since epoch. For sorting only. */
  timestamp: number;
  /** Record creation time (ms since epoch); immutable audit value. */
  createdAt: number;
  updatedAt: number;
}

export interface CreateAccountTransactionDto {
  /** `null` records the operation off-ledger; then `currencyCode` is required. */
  accountId: string | null;
  /** Required without an account; must match the account's currency otherwise. */
  currencyCode?: string;
  title: string;           // 1..500
  /** Signed; must be non-zero. Server applies `Balance += amount` atomically. */
  amount: number;
  categoryId: string | null;
  /** ISO 'YYYY-MM-DD'. `null` → server uses today's UTC date. */
  occurredOn: string | null;
}

/**
 * PATCH semantics, exactly as documented on the server:
 *   - `title`, `amount`, `occurredOn`: omitted means "don't touch".
 *   - `categoryId`: ALWAYS applied when the key is present — `null` clears the
 *     category. Omit the key to leave it untouched.
 *   - `version`: when sent, a mismatch returns 409 instead of overwriting a
 *     concurrent edit.
 *
 * `accountId`: omitted keeps the source; null removes it; an id moves the
 * operation to an editable account in the same currency.
 */
export interface UpdateAccountTransactionDto {
  accountId?: string | null;
  version?: number;
  title?: string;
  amount?: number;
  categoryId?: string | null;
  occurredOn?: string;
}

// ─── Transfers ───

export interface CreateAccountTransferDto {
  fromAccountId: string;
  toAccountId: string;
  /** Positive, debited in the source currency. */
  fromAmount: number;
  /** Positive, credited in the destination currency; equals `fromAmount` within one currency. */
  toAmount: number;
  title: string;
  occurredOn: string | null;
}

export interface AccountTransfer {
  id: string;
  outgoing: AccountTransaction;
  incoming: AccountTransaction;
}

// ─── Adjustments ───

/** A signed correction of an account's balance, recorded as an operation. */
export interface CreateAccountAdjustmentDto {
  title: string;
  /** Delta, not the target balance. Must be non-zero. */
  amount: number;
  occurredOn: string | null;
}

// ─── Queries ───

/** Server-side filter for `/transactions`, `/transactions/page` and `/analytics`. */
export interface TransactionQuery {
  from?: string;           // ISO 'YYYY-MM-DD'
  to?: string;             // ISO 'YYYY-MM-DD', inclusive
  accountId?: string;
  categoryId?: string;
  /** Mutually exclusive with `accountId` and `scope`. */
  withoutAccount?: boolean;
  withoutCategory?: boolean;
  creatorId?: string;
  kind?: AccountTransactionKind;
  scope?: AccountScope;
}

export interface PagedResult<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}

// ─── Analytics ───

export interface CategoryCashFlow {
  categoryId: string | null;
  operationCount: number;
  incomeRub: number;
  expenseRub: number;
}

export interface DailyCashFlow {
  date: string;            // ISO 'YYYY-MM-DD'
  operationCount: number;
  incomeRub: number;
  expenseRub: number;
}

/**
 * Cash flow in the RUB values frozen on each operation. Transfers and
 * adjustments are counted out and reported separately, so income and expense
 * never double-count money that only moved between accounts.
 */
export interface TransactionAnalytics {
  from: string | null;
  to: string | null;
  incomeRub: number;
  expenseRub: number;
  netRub: number;
  currencyCode: string;
  operationCount: number;
  /** Operations that had a rate and therefore contribute to the sums. */
  valuedOperationCount: number;
  /** Operations with no RUB value — missing from the sums. */
  unvaluedOperationCount: number;
  /** Operations whose RUB value is an estimate (non-RUB currency). */
  approximateRateCount: number;
  excludedTransferCount: number;
  excludedAdjustmentCount: number;
  /** `false` when some operations could not be valued in RUB. */
  isComplete: boolean;
  categories: CategoryCashFlow[];
  daily: DailyCashFlow[];
}


export interface BalanceTrend {
  periodStart: string;
  referenceCapturedAt: string | null;
  referenceTotalRub: number | null;
  changeRub: number | null;
  changePercent: number | null;
  canCompare: boolean;
  compositionChanged: boolean;
  unvaluedAccountCount: number;
  referenceUnvaluedAccountCount: number;
  unavailableReason: 'noSnapshot' | 'missingRates' | 'accountSetChanged' | null;
}

/** Actual observations, labelled with their capture time; gaps are not reconstructed. */
export interface BalanceSnapshot {
  id: string;
  periodStart: string;
  capturedAt: string;
  totalRub: number;
  unvaluedAccountCount: number;
  isComplete: boolean;
  isDelayed: boolean;
  items: BalanceSnapshotItem[];
}

export interface BalanceSnapshotItem {
  accountId: string;
  name: string;
  currencyCode: string;
  balance: number;
  rateToRub: number | null;
  nominal: number;
  rateAt: string | null;
  balanceRub: number | null;
  includeInTotal: boolean;
  isArchived: boolean;
}
