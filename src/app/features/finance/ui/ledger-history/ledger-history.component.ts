import { Component, computed, effect, inject, output, signal } from '@angular/core';
import { AccountsService } from '../../../accounts/data/accounts.service';
import { TransactionAnalytics } from '../../../accounts/models/account.models';
import { CategoriesService } from '../../../categories/data/categories.service';
import { FinanceService } from '../../data/finance.service';
import { ModalOverlayComponent } from '../../../../shared/ui/modal-overlay/modal-overlay.component';
import { formatRub } from '../../../money/data/money.util';

interface Period { key: string; label: string; from: string; to: string; total: number; }
@Component({
  selector: 'app-ledger-history', standalone: true, imports: [ModalOverlayComponent],
  templateUrl: './ledger-history.component.html', styleUrl: './ledger-history.component.scss',
})
export class LedgerHistoryComponent {
  private readonly accounts = inject(AccountsService);
  private readonly categories = inject(CategoriesService);
  private readonly finance = inject(FinanceService);
  readonly closed = output<void>();
  readonly mode = signal<'weekly' | 'monthly'>('monthly');
  readonly data = signal<TransactionAnalytics | null>(null);
  readonly expanded = signal<Period | null>(null);
  readonly detail = signal<TransactionAnalytics | null>(null);
  readonly error = signal('');
  readonly detailError = signal('');
  readonly loading = signal(true);
  readonly detailLoading = signal(false);
  private readonly load = effect(onCleanup => {
    this.accounts.revision();
    this.loading.set(true); this.error.set('');
    const request = this.accounts.loadAnalytics({}, result => { this.data.set(result); this.loading.set(false); },
      message => { this.error.set(message); this.loading.set(false); });
    onCleanup(() => request.unsubscribe());
  });
  private readonly loadDetail = effect(onCleanup => {
    const period = this.expanded();
    this.accounts.revision();
    if (!period) return;
    this.detail.set(null); this.detailError.set(''); this.detailLoading.set(true);
    const request = this.accounts.loadAnalytics({ from: period.from, to: period.to },
      result => { this.detail.set(result); this.detailLoading.set(false); },
      message => { this.detailError.set(message); this.detailLoading.set(false); });
    onCleanup(() => request.unsubscribe());
  });
  readonly limit = computed(() => (this.mode() === 'weekly'
    ? this.finance.limits().weeklyLimit : this.finance.limits().monthlyLimit) / 100);
  readonly periods = computed(() => {
    const groups = new Map<string, Period>();
    for (const day of this.data()?.daily ?? []) {
      const date = new Date(`${day.date}T00:00:00Z`);
      let start: Date, end: Date;
      if (this.mode() === 'weekly') {
        start = new Date(date); start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
        end = new Date(start); end.setUTCDate(end.getUTCDate() + 6);
      } else {
        start = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
        end = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0));
      }
      const from = start.toISOString().slice(0, 10), to = end.toISOString().slice(0, 10);
      const label = this.mode() === 'weekly' ? `${from} — ${to}`
        : start.toLocaleDateString('ru-RU', { month: 'long', year: 'numeric', timeZone: 'UTC' });
      const period = groups.get(from) ?? { key: from, from, to, label, total: 0 };
      period.total += day.expenseRub; groups.set(from, period);
    }
    return [...groups.values()].sort((a, b) => b.key.localeCompare(a.key));
  });
  readonly categoryRows = computed(() => (this.detail()?.categories ?? []).map(row => {
    const category = row.categoryId ? this.categories.byId().get(row.categoryId) : undefined;
    const limit = (this.mode() === 'weekly' ? category?.weeklyLimit : category?.monthlyLimit) ?? 0;
    return { id: row.categoryId, name: category?.name ?? 'Без категории', total: row.expenseRub, limit: limit / 100 };
  }).filter(row => row.total > 0));
  setMode(mode: 'weekly' | 'monthly'): void { this.mode.set(mode); this.expanded.set(null); }
  toggle(period: Period): void { this.expanded.set(this.expanded()?.key === period.key ? null : period); }
  formatRub = formatRub;
}
