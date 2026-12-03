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
import { ThemeService } from '../../../../shared/data/theme.service';
import { formatRub } from '../../../money/data/money.util';

Chart.register(...registerables);

type Period = 'week' | 'month' | 'year';

interface Bucket {
  label: string;
  incomeRub: number;
  expenseRub: number;
}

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
  private readonly theme = inject(ThemeService);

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
    this.buckets();
    this.theme.theme();   // chart colours are read from CSS variables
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

  /**
   * Daily bars are only readable over a week. A month became thirty thin
   * columns with half the labels dropped, so coarser periods are grouped:
   * a month by week, a year by month.
   */
  readonly buckets = computed<Bucket[]>(() => {
    const daily = this.data()?.daily ?? [];
    if (daily.length === 0) return [];
    if (this.period() === 'week') {
      return daily.map(d => ({ label: shortDate(d.date), incomeRub: d.incomeRub, expenseRub: d.expenseRub }));
    }
    const byWeek = this.period() === 'month';
    const groups = new Map<string, Bucket>();
    for (const day of daily) {
      const date = new Date(`${day.date}T00:00:00`);
      const start = byWeek ? mondayOf(date) : new Date(date.getFullYear(), date.getMonth(), 1);
      const key = start.toISOString().slice(0, 10);
      const bucket = groups.get(key)
        ?? { label: byWeek ? weekLabel(start) : monthLabel(start), incomeRub: 0, expenseRub: 0 };
      bucket.incomeRub += day.incomeRub;
      bucket.expenseRub += day.expenseRub;
      groups.set(key, bucket);
    }
    return [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([, bucket]) => bucket);
  });

  readonly bucketNote = computed(() => {
    switch (this.period()) {
      case 'week':  return 'по дням';
      case 'month': return 'по неделям';
      default:      return 'по месяцам';
    }
  });

  private renderFlowChart(): void {
    const canvas = this.flowCanvas?.nativeElement;
    const buckets = this.buckets();
    this.flowChart?.destroy();
    this.flowChart = null;
    if (!canvas || buckets.length === 0) return;

    const style = getComputedStyle(document.documentElement);
    const read = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
    const grid = read('--border-light', 'rgba(0,0,0,.08)');
    const text = read('--text-500', '#6b7280');
    const panel = read('--surface-panel', '#ffffff');
    const strong = read('--text-900', '#111827');
    const border = read('--border-color', '#e5e7eb');

    this.flowChart = new Chart(canvas, {
      type: 'bar',
      data: {
        labels: buckets.map(b => b.label),
        datasets: [
          {
            label: 'Доходы',
            data: buckets.map(b => b.incomeRub),
            backgroundColor: 'rgba(16, 185, 129, 0.8)',
            borderRadius: 4,
            maxBarThickness: 28,
          },
          {
            label: 'Расходы',
            data: buckets.map(b => b.expenseRub),
            backgroundColor: 'rgba(239, 68, 68, 0.8)',
            borderRadius: 4,
            maxBarThickness: 28,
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
            // Chart.js defaults to a dark tooltip, which disappears on the
            // dark theme; follow the app's own surfaces instead.
            backgroundColor: panel,
            titleColor: strong,
            bodyColor: strong,
            borderColor: border,
            borderWidth: 1,
            padding: 10,
            displayColors: true,
            usePointStyle: true,
            callbacks: {
              // A zero row is noise: "Доходы: 0,00 ₽" on a pure spending day.
              label: item => item.parsed.y
                ? `${item.dataset.label}: ${formatRub(item.parsed.y)}`
                : '',
            },
          },
        },
        scales: {
          x: { grid: { display: false }, ticks: { color: text, maxRotation: 0, autoSkipPadding: 12 } },
          y: {
            beginAtZero: true,
            grid: { color: grid },
            // Compact: a full "50 000,00 ₽" on every gridline crowds the axis.
            ticks: { color: text, callback: value => compactRub(Number(value)) },
          },
        },
      },
    });
  }
}

const COMPACT = new Intl.NumberFormat('ru-RU', { notation: 'compact', maximumFractionDigits: 1 });

function compactRub(value: number): string {
  return value === 0 ? '0' : `${COMPACT.format(value)} \u20BD`;
}

/** Monday of the week the date falls in. */
function mondayOf(date: Date): Date {
  const day = date.getDay();
  const shift = day === 0 ? 6 : day - 1;
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - shift);
}

function weekLabel(monday: Date): string {
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
  const day = new Intl.DateTimeFormat('ru-RU', { day: 'numeric' });
  const dayMonth = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' });
  return monday.getMonth() === sunday.getMonth()
    ? `${day.format(monday)}\u2013${dayMonth.format(sunday)}`
    : `${dayMonth.format(monday)}\u2013${dayMonth.format(sunday)}`;
}

function monthLabel(first: Date): string {
  return new Intl.DateTimeFormat('ru-RU', { month: 'short' }).format(first);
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
