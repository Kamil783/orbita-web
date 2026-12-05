import {
  Account,
  AccountTransaction,
  AccountTransactionKind,
} from '../../accounts/models/account.models';
import { Category } from '../../categories/models/category.models';
import { formatMoney, rubToKopecks } from '../../money/data/money.util';

/**
 * Wallet of an operation, as the finance page presents it.
 *
 *  - `personal` — моё: моя личная карта или операция вне учёта, записанная мной
 *  - `shared`   — общий счёт команды
 *  - `team`     — чужие деньги: личный счёт другого участника
 *
 * Before the ledger merge this was a stored flag plus "who is asking", so the
 * same record looked personal to its author and team to everyone else. It is
 * now derived from the account itself, so every member sees the same wallet.
 */
export type TransactionType = 'personal' | 'shared' | 'team';

/**
 * Wallet filter shared by the transactions list and the analytics charts.
 *
 *  - `all`      — все операции
 *  - `mine`     — «Свои»: личные + общие (всё, кроме чужих личных)
 *  - `personal` — только личные
 *  - `shared`   — только общие
 *  - `team`     — только чужие личные
 */
export type TxSourceFilter = 'all' | 'mine' | TransactionType;

/**
 * An account-ledger operation in the shape the finance page works with:
 * amounts in RUB kopecks, a resolved wallet, and the handful of ledger fields
 * the edit and delete flows need.
 */
export interface LedgerRow {
  id: string;
  /** Optimistic-concurrency revision; required to edit or delete. */
  version: number;
  accountId: string | null;
  creatorId: string;
  /** `''` when the operation has no category. */
  categoryId: string;
  title: string;
  /** ISO 'YYYY-MM-DD'. */
  date: string;
  timestamp: number;
  /**
   * Signed, RUB kopecks. `0` when the operation is in another currency and no
   * rate was stored — such operations must not distort a sum, so they are
   * counted as nothing and flagged by `hasRate`.
   */
  amount: number;
  /** `false` when `amount` is not a usable RUB value. */
  hasRate: boolean;
  /** Ready-to-render signed amount, in the operation's own currency. */
  amountLabel: string;
  currencyCode: string;
  kind: AccountTransactionKind;
  type: TransactionType;
  /** Transfers and adjustments are changed through the accounts page only. */
  editable: boolean;
}

/** Resolves an operation's wallet from the account it belongs to. */
function walletOf(
  transaction: AccountTransaction,
  account: Account | undefined,
  myUserId: string | null,
): TransactionType {
  if (account) {
    if (account.scope === 'shared') return 'shared';
    return account.ownerUserId === myUserId ? 'personal' : 'team';
  }
  // Off-ledger: it belongs to whoever recorded it.
  return transaction.creatorId === myUserId ? 'personal' : 'team';
}

/** Projects ledger operations into the shape the finance page renders. */
export function toLedgerRows(
  transactions: AccountTransaction[],
  accounts: Map<string, Account>,
  myUserId: string | null,
): LedgerRow[] {
  return transactions.map(t => {
    const account = t.accountId ? accounts.get(t.accountId) : undefined;
    const hasRate = t.amountRub !== null;
    return {
      id: t.id,
      version: t.version,
      accountId: t.accountId,
      creatorId: t.creatorId,
      categoryId: t.categoryId ?? '',
      title: t.title,
      date: t.occurredOn,
      timestamp: t.timestamp,
      amount: hasRate ? rubToKopecks(t.amountRub as number) : 0,
      hasRate,
      amountLabel: formatMoney(t.amount, t.currencyCode, 'fiat', 'always'),
      currencyCode: t.currencyCode,
      kind: t.kind,
      type: walletOf(t, account, myUserId),
      editable: t.kind === 'expense' || t.kind === 'income',
    };
  });
}

/** Returns true if an operation passes the given source filter. */
export function passesSourceFilter(row: LedgerRow, filter: TxSourceFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'mine') return row.type === 'personal' || row.type === 'shared';
  return row.type === filter;
}

/** Display label for a wallet. */
export function txTypeLabel(type: TransactionType): string {
  switch (type) {
    case 'personal': return 'Личный';
    case 'shared':   return 'Общий';
    case 'team':     return 'Командный';
  }
}

/** An operation with its category resolved for rendering. */
export interface TransactionRow extends LedgerRow {
  icon: string;
  iconBg: string;
  iconColor: string;
  categoryName: string;
}

/**
 * Attach category presentation to operations. Used by every list of
 * operations — the main list and the period-detail dialog — so the fallbacks
 * for an unknown/absent category stay in one place.
 */
export function withCategory(
  rows: LedgerRow[],
  categories: Map<string, Category>,
): TransactionRow[] {
  return rows.map(row => {
    const category = row.categoryId ? categories.get(row.categoryId) : undefined;
    return {
      ...row,
      icon: category?.icon ?? 'receipt',
      iconBg: category?.bg ?? '#f5f7f8',
      iconColor: category?.color ?? '#6b7280',
      categoryName: category?.name ?? 'Без категории',
    };
  });
}
