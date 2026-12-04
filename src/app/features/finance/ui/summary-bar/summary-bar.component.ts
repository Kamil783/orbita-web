import { Subscription } from 'rxjs';
import { ModalOverlayComponent } from '../../../../shared/ui/modal-overlay/modal-overlay.component';
import { BalanceSnapshot } from '../../../accounts/models/account.models';
import { Component, computed, inject, signal, OnDestroy } from '@angular/core';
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
  imports: [ModalOverlayComponent],
  templateUrl: './summary-bar.component.html',
  styleUrl: './summary-bar.component.scss',
})
export class SummaryBarComponent implements OnDestroy {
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
  readonly countedIn = this.accounts.countedIn;

  /** Accounts left out of the total because their currency has no rate. */
  readonly missingBalanceRates = computed(() => (this.accounts.total()?.items ?? [])
    .filter(a => a.includeInTotal && !a.isArchived && a.convertedRub === null).length);

  formatRub(kopecks: number): string {
    return formatKopecks(kopecks);
  }

  readonly balanceTrend = computed(() => this.accounts.total()?.trend ?? null);
  readonly trendUnavailable = computed(() => {
    switch (this.balanceTrend()?.unavailableReason) {
      case 'missingRates': return 'Недостаточно курсов для сравнения баланса.';
      case 'accountSetChanged': return 'Изменился набор учитываемых счетов — сравнение недоступно.';
      default: return 'Пока нет снимка для сравнения.';
    }
  });
  readonly showBalanceHistory = signal(false);
  readonly balanceHistory = signal<BalanceSnapshot[]>([]);
  readonly historyLoading = signal(false);
  readonly historyError = signal('');
  readonly expandedSnapshot = signal<string | null>(null);
  private historyRequest?: Subscription;

  openBalanceHistory(): void {
    this.historyRequest?.unsubscribe();
    this.showBalanceHistory.set(true); this.historyLoading.set(true); this.historyError.set('');
    this.balanceHistory.set([]); this.expandedSnapshot.set(null);
    this.historyRequest = this.accounts.loadBalanceHistory(items => {
      this.balanceHistory.set(items); this.historyLoading.set(false);
    }, message => { this.historyError.set(message); this.historyLoading.set(false); });
  }
  closeBalanceHistory(): void { this.historyRequest?.unsubscribe(); this.showBalanceHistory.set(false); }
  ngOnDestroy(): void { this.historyRequest?.unsubscribe(); }
  toggleSnapshot(id: string): void { this.expandedSnapshot.update(current => current === id ? null : id); }
  captureLabel(value: string): string {
    return new Date(value).toLocaleString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  formatTrendRub(value: number): string { return formatKopecks(rubToKopecks(value), 'always'); }
  formatSnapshotRub(value: number): string { return formatKopecks(rubToKopecks(value)); }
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
