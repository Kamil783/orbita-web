import {
  AfterViewInit,
  Component,
  ElementRef,
  OnDestroy,
  ViewChild,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { Chart, registerables } from 'chart.js';
import { AccountsService } from '../../data/accounts.service';
import { TransactionAnalytics } from '../../models/account.models';
import { CategoriesService } from '../../../categories/data/categories.service';
import { formatRub } from '../../../money/data/money.util';

Chart.register(...registerables);

type Period = 'week' | 'month' | 'year';

interface CategorySlice {
  name: string;
  color: string;
  expenseRub: number;
  share: number;
}

/**
 * Cash flow over the account ledger, drawn from the server's analytics
 * endpoint. The sums come from the RUB value frozen on each operation, and
 * transfers and adjustments are excluded upstream — moving money between your
 * own accounts is neither income nor spending.
 */
@Component({
  selector: 'app-accounts-analytics',
  standalone: true,
  templateUrl: './accounts-analytics.component.html',
  styleUrl: './accounts-analytics.component.scss',
})
export class AccountsAnalyticsComponent implements AfterViewInit, OnDestroy {
  private readonly accountsService = inject(AccountsService);
  private readonly categoriesService = inject(CategoriesService);

  @ViewChild('flowChart') flowCanvas?: ElementRef<HTMLCanvasElement>;
  private flowChart: Chart | null = null;
  private viewReady = false;

  readonly period = signal<Period>('month');
  readonly data = signal<TransactionAnalytics | null>(null);

  readonly periods: { value: Period; label: string }[] = [
    { value: 'week', label: 'За неделю' },
    { value: 'month', label: 'За месяц' },
    { value: 'year', label: 'За год' },
  ];

  /** Inclusive ISO range for the selected period, ending today. */
  private readonly range = computed(() => {
    const today = new Date();
    const start = new Date(today);
    if (this.period() === 'week') start.setDate(today.getDate() - 6);
    else if (this.period() === 'month') start.setMonth(today.getMonth() - 1);
    else start.setFullYear(today.getFullYear() - 1);
    return { from: iso(start), to: iso(today) };
  });

  private readonly load = effect(() => {
    const { from, to } = this.range();
    this.accountsService.revision();   // reload after any money change

    this.accountsService.loadAnalytics({ from, to }, result => this.data.set(result));
  });

  private readonly draw = effect(() => {
    this.data();
    if (!this.viewReady) return;
    // Let Angular render the canvas for the first non-empty result first.
    setTimeout(() => this.renderFlowChart());
  });

  ngAfterViewInit(): void {
    this.viewReady = true;
    this.renderFlowChart();
  }

  ngOnDestroy(): void {
    this.flowChart?.destroy();
  }

  // ─── Derived view data ───

  readonly hasData = computed(() => (this.data()?.operationCount ?? 0) > 0);

  readonly income = computed(() => this.data()?.incomeRub ?? 0);
  readonly expense = computed(() => this.data()?.expenseRub ?? 0);
  readonly net = computed(() => this.data()?.netRub ?? 0);

  /**
   * What the figures leave out. Operations with no rate are missing from the
   * sums entirely, so staying quiet about them would overstate completeness.
   */
  readonly caveats = computed(() => {
    const data = this.data();
    if (!data) return [];
    const notes: string[] = [];
    if (data.unvaluedOperationCount > 0) {
      notes.push(`${data.unvaluedOperationCount} ${plural(data.unvaluedOperationCount, 'операция', 'операции', 'операций')} без курса не вошли в суммы`);
    }
    if (data.approximateRateCount > 0) {
      notes.push(`${data.approximateRateCount} в валюте — пересчёт по курсу на момент операции`);
    }
    const service = data.excludedTransferCount + data.excludedAdjustmentCount;
    if (service > 0) {
      notes.push(`${service} ${plural(service, 'перевод и поправка', 'перевода и поправки', 'переводов и поправок')} не считаются тратами`);
    }
    return notes;
  });

  readonly topCategories = computed<CategorySlice[]>(() => {
    const data = this.data();
    if (!data) return [];
    const categories = this.categoriesService.byId();
    const spending = data.categories.filter(c => c.expenseRub > 0);
    const total = spending.reduce((sum, c) => sum + c.expenseRub, 0);
    if (total === 0) return [];

    return spending
      .map(c => {
        const category = c.categoryId ? categories.get(c.categoryId) : undefined;
        return {
          name: category?.name ?? 'Без категории',
          color: category?.color ?? '#6b7280',
          expenseRub: c.expenseRub,
          share: Math.round((c.expenseRub / total) * 100),
        };
      })
      .sort((a, b) => b.expenseRub - a.expenseRub)
      .slice(0, 6);
  });

  formatRub(value: number): string {
    return formatRub(value);
  }

  // ─── Chart ───

  private renderFlowChart(): void {
    const canvas = this.flowCanvas?.nativeElement;
    const data = this.data();
    this.flowChart?.destroy();
    this.flowChart = null;
    if (!canvas || !data || data.daily.length === 0) return;

    const style = getComputedStyle(document.documentElement);
    const grid = style.getPropertyValue('--border-light').trim() || 'rgba(0,0,0,.08)';
    const text = style.getPropertyValue('--text-500').trim() || '#6b7280';

    this.flowChart = new Chart(canvas, {
      type: 'bar',
      data: {
        labels: data.daily.map(d => shortDate(d.date)),
        datasets: [
          {
            label: 'Доходы',
            data: data.daily.map(d => d.incomeRub),
            backgroundColor: 'rgba(16, 185, 129, 0.75)',
            borderRadius: 4,
          },
          {
            label: 'Расходы',
            data: data.daily.map(d => d.expenseRub),
            backgroundColor: 'rgba(239, 68, 68, 0.75)',
            borderRadius: 4,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { labels: { color: text, boxWidth: 12, boxHeight: 12, usePointStyle: true } },
          tooltip: {
            callbacks: {
              label: item => `${item.dataset.label}: ${formatRub(item.parsed.y ?? 0)}`,
            },
          },
        },
        scales: {
          x: { grid: { display: false }, ticks: { color: text, maxRotation: 0, autoSkipPadding: 16 } },
          y: {
            beginAtZero: true,
            grid: { color: grid },
            ticks: { color: text, callback: value => formatRub(Number(value)) },
          },
        },
      },
    });
  }
}

function iso(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function shortDate(value: string): string {
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' }).format(date);
}

function plural(count: number, one: string, few: string, many: string): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}
