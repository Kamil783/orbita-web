import { Component, computed, effect, inject, signal } from '@angular/core';
import { AccountsService } from '../../../accounts/data/accounts.service';
import { TransactionAnalytics } from '../../../accounts/models/account.models';
import { FinanceService } from '../../data/finance.service';
import { formatRub } from '../../../money/data/money.util';

@Component({
  selector: 'app-summary-bar', standalone: true,
  templateUrl: './summary-bar.component.html', styleUrl: './summary-bar.component.scss',
})
export class SummaryBarComponent {
  private readonly accounts = inject(AccountsService);
  private readonly finance = inject(FinanceService);
  readonly balance = this.accounts.totalRub;
  readonly countedIn = this.accounts.countedIn;
  readonly monthly = signal<TransactionAnalytics | null>(null);
  readonly error = signal('');
  readonly missingBalanceRates = computed(() => (this.accounts.total()?.items ?? [])
    .filter(a => a.includeInTotal && !a.isArchived && a.convertedRub === null).length);
  private readonly load = effect(onCleanup => {
    this.accounts.revision();
    const now = new Date();
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const end = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    this.error.set('');
    const request = this.accounts.loadAnalytics({ from: `${month}-01`, to: `${month}-${end}` },
      result => this.monthly.set(result), message => this.error.set(message));
    onCleanup(() => request.unsubscribe());
  });
  readonly monthlySpend = computed(() => this.monthly()?.expenseRub ?? 0);
  readonly monthlyLimitStatus = computed(() => {
    const limit = this.finance.limits().monthlyLimit / 100;
    const spend = this.monthlySpend();
    return { hasLimit: limit > 0, barPercent: limit > 0 ? Math.min(100, spend / limit * 100) : 0,
      isOver: spend > limit, diff: Math.abs(limit - spend) };
  });
  formatRub = formatRub;
}
