import { Component, computed, inject } from '@angular/core';
import { AccountsService } from '../../../accounts/data/accounts.service';
import { AuthService } from '../../../auth/data/auth.service';
import { FinanceService } from '../../data/finance.service';
import { TransactionType, toLedgerRows } from '../../data/transaction.util';
import { UserService } from '../../../user/data/user.service';
import { formatKopecks, rubToKopecks } from '../../../money/data/money.util';

/**
 * The headline strip: the balance of the accounts that count towards the total,
 * and the month's spending broken down by wallet with the monthly-limit gauge.
 *
 * Both figures come from what the finance page already holds — the accounts
 * total and the in-memory ledger — so every number on the page agrees.
 */
@Component({
  selector: 'app-summary-bar',
  standalone: true,
  templateUrl: './summary-bar.component.html',
  styleUrl: './summary-bar.component.scss',
})
export class SummaryBarComponent {
  private readonly accounts = inject(AccountsService);
  private readonly auth = inject(AuthService);
  private readonly financeService = inject(FinanceService);
  private readonly userService = inject(UserService);

  readonly isSolo = this.userService.isSolo;

  /**
   * The accounts total, in kopecks — `/total` reports roubles as a decimal,
   * while every other figure on this strip is kopecks.
   */
  readonly balance = computed(() => rubToKopecks(this.accounts.totalRub()));
  readonly balanceTrend = computed(() => this.accounts.total()?.trend ?? null);

  /** Accounts left out of the total because their currency has no rate. */
  readonly missingBalanceRates = computed(() => (this.accounts.total()?.items ?? [])
    .filter(a => a.includeInTotal && !a.isArchived && a.convertedRub === null).length);

  formatRub(kopecks: number): string {
    return formatKopecks(kopecks);
  }

  formatTrendRub(value: number): string {
    return formatKopecks(rubToKopecks(value), 'always');
  }

  formatPercent(value: number): string {
    return new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1, signDisplay: 'always' }).format(value) + '%';
  }

  // ─── Monthly spend ───

  /** This month's expenses, with their wallet resolved from the account. */
  private readonly monthExpenses = computed(() => {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    const nextMonthStart = new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime();

    return toLedgerRows(this.accounts.transactions(), this.accounts.byId(), this.auth.userId())
      .filter(t =>
        t.kind === 'expense'
        && t.timestamp >= monthStart
        && t.timestamp < nextMonthStart,
      );
  });

  readonly monthlySpend = computed(() => this.sumExpenses());
  readonly monthlySpendPersonal = computed(() => this.sumExpenses('personal'));
  readonly monthlySpendShared = computed(() => this.sumExpenses('shared'));
  readonly monthlySpendTeam = computed(() => this.sumExpenses('team'));

  /** Operations whose currency had no rate, so they add nothing to the sums. */
  readonly unvaluedCount = computed(() =>
    this.monthExpenses().filter(t => !t.hasRate).length,
  );

  /** Sums this month's expenses, optionally limited to one wallet. */
  private sumExpenses(only?: TransactionType): number {
    return this.monthExpenses()
      .filter(t => only === undefined || t.type === only)
      .reduce((sum, t) => sum + Math.abs(t.amount), 0);
  }

  // ─── Limit ───

  readonly monthlyLimitStatus = computed(() => {
    const limit = this.financeService.limits().monthlyLimit;
    const spend = this.monthlySpend();
    if (!limit) return { hasLimit: false, percent: 0, barPercent: 0, isOver: false, diff: 0 };
    const percent = Math.round((spend / limit) * 100);
    return {
      hasLimit: true,
      percent,
      barPercent: Math.min(100, percent),
      isOver: spend > limit,
      diff: Math.abs(limit - spend),
    };
  });
}
