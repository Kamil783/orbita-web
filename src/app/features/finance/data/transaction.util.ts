import { Transaction, TransactionType } from '../models/finance.models';
import { Category } from '../../categories/models/category.models';

/**
 * Wallet filter shared by the transactions list and the analytics charts.
 *
 *  - `all`      — все транзакции (личные + общие + командные)
 *  - `mine`     — «Свои»: личные + общие (всё, кроме командных)
 *  - `personal` — только личные
 *  - `shared`   — только общие
 *  - `team`     — только командные
 */
export type TxSourceFilter = 'all' | 'mine' | TransactionType;

/**
 * Resolve a transaction's wallet, preferring the new `transactionType` field
 * and falling back to the legacy `fromBalance` boolean for older payloads.
 */
export function txType(tx: Transaction): TransactionType {
  if (tx.transactionType) return tx.transactionType;
  return tx.fromBalance ? 'shared' : 'personal';
}

/** Returns true if a transaction passes the given source filter. */
export function passesSourceFilter(tx: Transaction, filter: TxSourceFilter): boolean {
  if (filter === 'all') return true;
  const type = txType(tx);
  if (filter === 'mine') return type === 'personal' || type === 'shared';
  return type === filter;
}

/** Display label for a wallet type. */
export function txTypeLabel(type: TransactionType): string {
  switch (type) {
    case 'personal': return 'Личный';
    case 'shared':   return 'Общий';
    case 'team':     return 'Командный';
  }
}

/** A transaction with its category resolved for rendering. */
export interface TransactionRow extends Transaction {
  icon: string;
  iconBg: string;
  iconColor: string;
  categoryName: string;
}

/**
 * Attach category presentation to transactions. Used by every list of
 * operations — the main list and the period-detail dialog — so the fallbacks
 * for an unknown/absent category stay in one place.
 */
export function withCategory(
  transactions: Transaction[],
  categories: Map<string, Category>,
): TransactionRow[] {
  return transactions.map(tx => {
    const category = tx.categoryId ? categories.get(tx.categoryId) : undefined;
    return {
      ...tx,
      icon: category?.icon ?? 'receipt',
      iconBg: category?.bg ?? '#f5f7f8',
      iconColor: category?.color ?? '#6b7280',
      categoryName: category?.name ?? 'Без категории',
    };
  });
}
