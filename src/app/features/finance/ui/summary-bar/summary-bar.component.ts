import { Component, computed, inject } from '@angular/core';
import { FinanceService } from '../../data/finance.service';
import { txType } from '../../data/transaction.util';
import { TransactionType } from '../../models/finance.models';
import { UserService } from '../../../user/data/user.service';
import { formatKopecks } from '../../../money/data/money.util';

/**
 * The headline strip: current balance with its month-over-month trend, and the
 * month's spending broken down by wallet with the monthly-limit gauge.
 */
@Component({
  selector: 'app-summary-bar',
  standalone: true,
  templateUrl: './summary-bar.component.html',
  styleUrl: './summary-bar.component.scss',
})
export class SummaryBarComponent {
  private readonly financeService = inject(FinanceService);
  private readonly userService = inject(UserService);

  readonly isSolo = this.userService.isSolo;
  readonly balance = this.financeService.balance;

  formatRub(kopecks: number): string {
    return formatKopecks(kopecks);
  }

  // ─── Monthly spend ───

  readonly monthlySpend = computed(() => this.sumMonthlyExpenses());
  readonly monthlySpendPersonal = computed(() => this.sumMonthlyExpenses('personal'));
  readonly monthlySpendShared = computed(() => this.sumMonthlyExpenses('shared'));
  readonly monthlySpendTeam = computed(() => this.sumMonthlyExpenses('team'));

  /**
   * Sum expenses of the current month, optionally filtered by wallet type.
   * Pass `undefined` to count all wallets.
   */
  private sumMonthlyExpenses(only?: TransactionType): number {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    const nextMonthStart = new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime();

    return this.financeService.transactions()
      .filter(t =>
        t.amount < 0
        && t.timestamp >= monthStart
        && t.timestamp < nextMonthStart
        && (only === undefined || txType(t) === only),
      )
      .reduce((sum, t) => sum + Math.abs(t.amount), 0);
  }

  // ─── Trend and limit ───

  readonly balanceTrend = computed(() => {
    const current = this.balance();
    const previous = this.financeService.previousMonthBalance();

    if (previous === null || previous === 0) {
      return { hasData: false, percent: 0, formatted: '' };
    }

    const percent = ((current - previous) / Math.abs(previous)) * 100;
    const rounded = Math.round(percent * 10) / 10;
    const sign = rounded >= 0 ? '+' : '';

    return { hasData: true, percent: rounded, formatted: `${sign}${rounded.toLocaleString('ru-RU')}%` };
  });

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
