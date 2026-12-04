import {
  AfterViewInit,
  Component,
  ElementRef,
  OnDestroy,
  ViewChild,
  computed,
  effect,
  inject,
  output,
  signal,
} from '@angular/core';
import { AccountTransactionKind } from '../../../accounts/models/account.models';
import { Category } from '../../../categories/models/category.models';
import { Chart, registerables } from 'chart.js';
import { FinanceService } from '../../data/finance.service';
import {
  TxSourceFilter,
  passesSourceFilter,
  toLedgerRows,
  withCategory,
} from '../../data/transaction.util';
import { AccountsService } from '../../../accounts/data/accounts.service';
import { AuthService } from '../../../auth/data/auth.service';
import { CategoriesService } from '../../../categories/data/categories.service';
import { UserService } from '../../../user/data/user.service';
import { formatKopecks } from '../../../money/data/money.util';
import { ModalOverlayComponent } from '../../../../shared/ui/modal-overlay/modal-overlay.component';

Chart.register(...registerables);

/**
 * Whether a ledger kind represents spending or earning. Transfers and
 * adjustments only move or correct a balance, so they are not analytics data.
 */
function isSpendingKind(kind: AccountTransactionKind): boolean {
  return kind === 'expense' || kind === 'income';
}

/**
 * Spending analytics: period tabs, wallet filter, category chips, the trend and
 * per-category charts, and the drill-down dialog opened by clicking a bar.
 *
 * Owns the two Chart.js instances and their lifecycle.
 */
@Component({
  selector: 'app-analytics-panel',
  standalone: true,
  imports: [ModalOverlayComponent],
  templateUrl: './analytics-panel.component.html',
  styleUrl: './analytics-panel.component.scss',
})
export class AnalyticsPanelComponent implements AfterViewInit, OnDestroy {
  private readonly financeService = inject(FinanceService);
  private readonly accounts = inject(AccountsService);
  private readonly auth = inject(AuthService);
  private readonly categoriesService = inject(CategoriesService);
  private readonly userService = inject(UserService);

  readonly isSolo = this.userService.isSolo;
  readonly categories = this.categoriesService.categories;

  /**
   * The whole account ledger, projected into the shape the charts expect:
   * signed RUB kopecks plus a wallet resolved from the owning account. The
   * page loads it once; every slice below is computed from it.
   */
  readonly transactions = computed(() =>
    toLedgerRows(this.accounts.transactions(), this.accounts.byId(), this.auth.userId()),
  );

  private readonly monthlyLimit = computed(() => this.financeService.limits().monthlyLimit);
  private readonly weeklyLimit = computed(() => this.financeService.limits().weeklyLimit);

  readonly periodOffset = signal(0);

  /**
   * A one-person team has no team/mine distinction — fall back to "суммарный".
   */
  private readonly soloFilterGuard = effect(() => {
    if (!this.isSolo()) return;
    if (this.chartFilter() === 'team' || this.chartFilter() === 'mine') {
      this.chartFilter.set('all');
    }
  });

  /**
   * The category-editing dialog belongs to the page's action bar, so the chip's
   * edit button asks the page to open it rather than owning a second copy.
   */
  readonly editCategory = output<Category>();

  formatRub(kopecks: number): string {
    return formatKopecks(kopecks);
  }

  ngAfterViewInit(): void {
    this.viewReady = true;
    this.chart?.destroy();
    this.createChart();
    this.categoryChart?.destroy();
    this.createCategoryChart();
  }

  ngOnDestroy(): void {
    this.chart?.destroy();
    this.categoryChart?.destroy();
  }

  @ViewChild('spendingChart') chartCanvas!: ElementRef<HTMLCanvasElement>;
  @ViewChild('categoryChart') categoryChartCanvas!: ElementRef<HTMLCanvasElement>;
  private chart: Chart | null = null;
  private categoryChart: Chart | null = null;
  private viewReady = false;

  readonly activeChartTab = signal<'weekly' | 'monthly' | 'yearly'>('weekly');
  // 5 modes for the chart source filter:
  //  - 'all'      — все транзакции (личные + общие + командные)
  //  - 'mine'     — «Свои»: личные + общие (всё, кроме командных)
  //  - 'personal' — только личные
  //  - 'shared'   — только общие
  //  - 'team'     — только командные
  readonly chartFilter = signal<TxSourceFilter>('all');

  private spendingChartEffect = effect(() => {
    this.spendingTrendData();
    this.financeService.limits();
    if (this.viewReady) {
      this.chart?.destroy();
      this.createChart();
    }
  });

  private categoryChartEffect = effect(() => {
    this.categoryChartDatasets();
    if (this.viewReady) {
      // Defer to next microtask so Angular renders the @if canvas first
      setTimeout(() => {
        this.categoryChart?.destroy();
        this.createCategoryChart();
      });
    }
  });
  // ─── Computed ───

  /** Compute the start/end of the active period taking offset into account */
  private readonly activePeriodRange = computed(() => {
    const tab = this.activeChartTab();
    const offset = this.periodOffset();
    const now = new Date();

    if (tab === 'weekly') {
      const day = now.getDay();
      const diffToMonday = day === 0 ? 6 : day - 1;
      const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - diffToMonday + offset * 7);
      const start = monday.getTime();
      const end = start + 7 * 86400000;
      return { start, end };
    }

    if (tab === 'yearly') {
      const year = now.getFullYear() + offset;
      const start = new Date(year, 0, 1).getTime();
      const end = new Date(year + 1, 0, 1).getTime();
      return { start, end };
    }

    // monthly
    const start = new Date(now.getFullYear(), now.getMonth() + offset, 1).getTime();
    const end = new Date(now.getFullYear(), now.getMonth() + offset + 1, 1).getTime();
    return { start, end };
  });

  /** Human-readable label for the active period */
  readonly periodLabel = computed(() => {
    const tab = this.activeChartTab();
    const offset = this.periodOffset();
    const now = new Date();
    const monthNames = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
      'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
    const monthNamesShort = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];

    if (tab === 'weekly') {
      const day = now.getDay();
      const diffToMonday = day === 0 ? 6 : day - 1;
      const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - diffToMonday + offset * 7);
      const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
      if (offset === 0) return 'Текущая неделя';
      return `${monday.getDate()} ${monthNamesShort[monday.getMonth()]} – ${sunday.getDate()} ${monthNamesShort[sunday.getMonth()]}`;
    }

    if (tab === 'yearly') {
      const year = now.getFullYear() + offset;
      if (offset === 0) return 'Текущий год';
      return `${year} год`;
    }

    // monthly
    const d = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    if (offset === 0) return 'Текущий месяц';
    return `${monthNames[d.getMonth()]} ${d.getFullYear()}`;
  });

  /**
   * Transactions filtered by active period (weekly / monthly / yearly) and chart
   * source filter.
   *
   * Transfers and adjustments are left out: moving money between one's own
   * accounts is not spending, and counting a transfer's outgoing leg would
   * inflate every chart on this panel.
   */
  private readonly periodTransactions = computed(() => {
    const filter = this.chartFilter();
    const { start, end } = this.activePeriodRange();

    return this.transactions().filter(t =>
      isSpendingKind(t.kind)
      && t.timestamp >= start
      && t.timestamp < end
      && passesSourceFilter(t, filter),
    );
  });

  readonly periodSpend = computed(() => {
    return this.periodTransactions()
      .filter((t) => t.amount < 0)
      .reduce((sum, t) => sum + Math.abs(t.amount), 0);
  });

  readonly categorySpending = computed(() => {
    const cats = this.categories();
    const txs = this.periodTransactions();
    const tab = this.activeChartTab();
    return cats
      .map((cat) => {
        const total = txs
          .filter((t) => t.categoryId === cat.id && t.amount < 0)
          .reduce((sum, t) => sum + Math.abs(t.amount), 0);
        const limit = tab === 'weekly'
          ? (cat.weeklyLimit ?? 0)
          : tab === 'yearly'
            ? (cat.monthlyLimit ?? 0) * 12
            : (cat.monthlyLimit ?? 0);
        const isOverLimit = limit > 0 && total > limit;
        const limitPercent = limit > 0 ? Math.min(100, Math.round((total / limit) * 100)) : 0;
        return { ...cat, total, limit, isOverLimit, limitPercent };
      })
      .filter((c) => c.total > 0)
      .sort((a, b) => b.total - a.total);
  });

  // ─── Category chart ───

  readonly hiddenCategoryIds = signal<Set<string>>(new Set());

  toggleCategoryVisibility(catId: string): void {
    this.hiddenCategoryIds.update(set => {
      const next = new Set(set);
      if (next.has(catId)) next.delete(catId);
      else next.add(catId);
      return next;
    });
  }

  readonly allCategoriesHidden = computed(() => {
    const datasets = this.categoryChartDatasets().datasets;
    return datasets.length > 0 && datasets.every(ds => ds.hidden);
  });

  toggleAllCategoryVisibility(): void {
    const datasets = this.categoryChartDatasets().datasets;
    if (this.allCategoriesHidden()) {
      this.hiddenCategoryIds.set(new Set());
    } else {
      this.hiddenCategoryIds.set(new Set(datasets.map(ds => ds.catId)));
    }
  }

  /** Build time buckets (day/week/month) for the active period */
  private readonly periodBuckets = computed(() => {
    const tab = this.activeChartTab();
    const offset = this.periodOffset();
    const now = new Date();
    const buckets: { key: string; label: string; start: number; end: number }[] = [];

    if (tab === 'weekly') {
      const day = now.getDay();
      const diffToMonday = day === 0 ? 6 : day - 1;
      const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - diffToMonday + offset * 7);
      const dayNames = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
      for (let i = 0; i < 7; i++) {
        const d = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
        const start = d.getTime();
        const end = start + 86400000;
        buckets.push({ key: `d${i}`, label: dayNames[i], start, end });
      }
    } else if (tab === 'monthly') {
      const monthStart = new Date(now.getFullYear(), now.getMonth() + offset, 1);
      const nextMonthStart = new Date(now.getFullYear(), now.getMonth() + offset + 1, 1);
      let weekStart = new Date(monthStart);
      let weekNum = 1;
      while (weekStart.getTime() < nextMonthStart.getTime()) {
        const weekEnd = new Date(weekStart);
        weekEnd.setDate(weekEnd.getDate() + 7);
        const end = Math.min(weekEnd.getTime(), nextMonthStart.getTime());
        const startDay = weekStart.getDate();
        const endDay = new Date(end - 1).getDate();
        buckets.push({
          key: `w${weekNum}`,
          label: `${startDay}–${endDay}`,
          start: weekStart.getTime(),
          end,
        });
        weekStart = weekEnd;
        weekNum++;
      }
    } else {
      const year = now.getFullYear() + offset;
      const monthNames = ['Янв', 'Фев', 'Мар', 'Апр', 'Май', 'Июн', 'Июл', 'Авг', 'Сен', 'Окт', 'Ноя', 'Дек'];
      for (let m = 0; m < 12; m++) {
        const start = new Date(year, m, 1).getTime();
        const end = new Date(year, m + 1, 1).getTime();
        buckets.push({ key: `m${m}`, label: monthNames[m], start, end });
      }
    }

    return buckets;
  });

  /** Aggregated spending per bucket for the spending-trend chart */
  readonly spendingTrendData = computed(() => {
    const buckets = this.periodBuckets();
    const txs = this.periodTransactions().filter(t => t.amount < 0);
    const labels = buckets.map(b => b.label);
    const data = buckets.map(b =>
      txs
        .filter(t => t.timestamp >= b.start && t.timestamp < b.end)
        .reduce((s, t) => s + Math.abs(t.amount), 0) / 100,
    );
    return { labels, data };
  });

  /** Build time-series datasets per category for the category chart */
  readonly categoryChartDatasets = computed(() => {
    const buckets = this.periodBuckets();
    const txs = this.periodTransactions().filter(t => t.amount < 0);
    const cats = this.categories();
    const hidden = this.hiddenCategoryIds();

    // Group transactions by category
    const catIds = new Set(txs.map(t => t.categoryId));
    const datasets: {
      catId: string; name: string; color: string; hidden: boolean;
      data: number[];
    }[] = [];

    for (const catId of catIds) {
      const cat = cats.find(c => c.id === catId);
      const catTxs = txs.filter(t => t.categoryId === catId);
      const data = buckets.map(b => {
        const sum = catTxs
          .filter(t => t.timestamp >= b.start && t.timestamp < b.end)
          .reduce((s, t) => s + Math.abs(t.amount), 0);
        return sum / 100; // convert kopecks to rubles
      });

      datasets.push({
        catId,
        name: cat?.name ?? 'Без категории',
        color: cat?.color ?? '#6b7280',
        hidden: hidden.has(catId),
        data,
      });
    }

    // Sort by total descending
    datasets.sort((a, b) => {
      const totalA = a.data.reduce((s, v) => s + v, 0);
      const totalB = b.data.reduce((s, v) => s + v, 0);
      return totalB - totalA;
    });

    return { labels: buckets.map(b => b.label), datasets };
  });

  readonly chartBadgeStatus = computed(() => {
    const tab = this.activeChartTab();
    const spend = this.periodSpend();
    const limit = tab === 'weekly'
      ? this.weeklyLimit()
      : tab === 'yearly'
        ? this.monthlyLimit() * 12
        : this.monthlyLimit();
    if (!limit) return { text: 'ЛИМИТ НЕ ЗАДАН', status: 'neutral' as const };
    return spend > limit
      ? { text: 'ЛИМИТ ПРЕВЫШЕН', status: 'over' as const }
      : { text: 'В РАМКАХ ПЛАНА', status: 'ok' as const };
  });

  /**
   * Category-decorated transactions for the period-detail dialog. Same kinds as
   * the charts, so the drill-down adds up to the bar it was opened from.
   */
  readonly transactionsWithCategory = computed(() =>
    withCategory(
      this.transactions().filter(t => isSpendingKind(t.kind)),
      this.categoriesService.byId(),
    ),
  );

  // ─── Period detail dialog (click on chart) ───

  readonly detailPeriodRange = signal<{ start: number; end: number; label: string; catId?: string } | null>(null);

  readonly showPeriodDetailDialog = computed(() => this.detailPeriodRange() !== null);

  readonly periodDetailTransactions = computed(() => {
    const range = this.detailPeriodRange();
    if (!range) return [];
    // Honor the same source filter as the chart (`all` / `mine` / `personal` /
    // `shared` / `team`) — the dialog is launched FROM the chart, so it must
    // reflect what the user currently sees there.
    const filter = this.chartFilter();
    return this.transactionsWithCategory()
      .filter(tx =>
        tx.timestamp >= range.start &&
        tx.timestamp < range.end &&
        (!range.catId || tx.categoryId === range.catId) &&
        passesSourceFilter(tx, filter),
      )
      .sort((a, b) => b.timestamp - a.timestamp);
  });

  readonly periodDetailTotal = computed(() =>
    this.periodDetailTransactions()
      .filter(tx => tx.amount < 0)
      .reduce((s, tx) => s + Math.abs(tx.amount), 0),
  );

  closePeriodDetail(): void {
    this.detailPeriodRange.set(null);
  }

  openCategoryDetail(catId: string, catName: string): void {
    const { start, end } = this.activePeriodRange();
    const label = `${catName} · ${this.periodLabel()}`;
    this.detailPeriodRange.set({ start, end, label, catId });
  }

  private openBucketDetail(bucketIndex: number, catId?: string): void {
    const buckets = this.periodBuckets();
    const bucket = buckets[bucketIndex];
    if (!bucket) return;
    const tab = this.activeChartTab();
    let label = bucket.label;
    if (tab === 'weekly') {
      const d = new Date(bucket.start);
      const months = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
      label = `${d.getDate()} ${months[d.getMonth()]}`;
    } else if (tab === 'monthly') {
      const s = new Date(bucket.start);
      const e = new Date(bucket.end - 1);
      label = `${s.getDate()}–${e.getDate()} ${['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'][s.getMonth()]}`;
    } else {
      const s = new Date(bucket.start);
      const months = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
      label = `${months[s.getMonth()]} ${s.getFullYear()}`;
    }
    this.detailPeriodRange.set({ start: bucket.start, end: bucket.end, label, catId });
  }
  // ─── Chart ───

  setChartTab(tab: 'weekly' | 'monthly' | 'yearly'): void {
    this.activeChartTab.set(tab);
    this.periodOffset.set(0);
  }

  goToPreviousPeriod(): void {
    this.periodOffset.update(o => o - 1);
  }

  goToNextPeriod(): void {
    if (this.periodOffset() >= 0) return;
    this.periodOffset.update(o => o + 1);
  }

  goToCurrentPeriod(): void {
    this.periodOffset.set(0);
  }
  // ─── Chart ───

  private createChart(): void {
    const canvas = this.chartCanvas?.nativeElement;
    if (!canvas) return;

    const tab = this.activeChartTab();
    const { labels, data } = this.spendingTrendData();

    const datasets: any[] = [
      {
        data,
        borderColor: '#facc15',
        backgroundColor: 'rgba(250, 204, 21, 0.12)',
        borderWidth: 3,
        pointBackgroundColor: '#facc15',
        pointBorderColor: '#ffffff',
        pointBorderWidth: 2,
        pointRadius: tab === 'yearly' ? 3 : 5,
        pointHoverRadius: tab === 'yearly' ? 5 : 7,
        tension: 0.4,
        fill: true,
      },
    ];

    // Add dashed limit line if limit is set
    const limit = tab === 'weekly'
      ? this.weeklyLimit()
      : tab === 'yearly'
        ? this.monthlyLimit() * 12
        : this.monthlyLimit();
    if (limit > 0) {
      const limitInRub = limit / 100;
      datasets.push({
        data: labels.map(() => limitInRub),
        borderColor: '#ef4444',
        borderWidth: 2,
        borderDash: [8, 4],
        pointRadius: 0,
        pointHoverRadius: 0,
        fill: false,
      });
    }

    this.chart = new Chart(canvas, {
      type: 'line',
      data: { labels, datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        onClick: (_evt, elements) => {
          if (elements.length > 0) {
            this.openBucketDetail(elements[0].index);
          }
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: '#1f2937',
            titleFont: { family: 'Inter', size: 13, weight: 600 },
            bodyFont: { family: 'Inter', size: 12 },
            padding: 10,
            cornerRadius: 8,
            callbacks: {
              label: (ctx) => {
                const val = ctx.parsed.y ?? 0;
                if (ctx.datasetIndex === 1) return '\u041B\u0438\u043C\u0438\u0442: ' + val.toLocaleString('ru-RU') + ' \u20BD';
                return val.toLocaleString('ru-RU') + ' \u20BD';
              },
            },
          },
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: {
              font: { family: 'Inter', size: 12, weight: 600 },
              color: '#6b7280',
            },
            border: { display: false },
          },
          y: {
            grid: { color: 'rgba(0, 0, 0, 0.04)' },
            ticks: {
              font: { family: 'Inter', size: 12 },
              color: '#9ca3af',
              callback: (value) => value.toLocaleString('ru-RU'),
            },
            border: { display: false },
          },
        },
      },
    });
  }

  private createCategoryChart(): void {
    const canvas = this.categoryChartCanvas?.nativeElement;
    if (!canvas) return;

    const { labels, datasets } = this.categoryChartDatasets();

    const visibleDatasets = datasets.map(ds => ({
      label: ds.name,
      data: ds.data,
      borderColor: ds.hidden ? 'transparent' : ds.color,
      backgroundColor: ds.hidden ? 'transparent' : this.hexToRgba(ds.color, 0.08),
      borderWidth: 2.5,
      pointBackgroundColor: ds.hidden ? 'transparent' : ds.color,
      pointBorderColor: ds.hidden ? 'transparent' : '#ffffff',
      pointBorderWidth: 2,
      pointRadius: ds.hidden ? 0 : 4,
      pointHoverRadius: ds.hidden ? 0 : 6,
      tension: 0.4,
      fill: false,
      hidden: ds.hidden,
    }));

    const datasetCatIds = datasets.map(d => d.catId);

    this.categoryChart = new Chart(canvas, {
      type: 'line',
      data: { labels, datasets: visibleDatasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: {
          mode: 'index',
          intersect: false,
        },
        onClick: (_evt, elements) => {
          if (elements.length > 0) {
            const el = elements[0];
            this.openBucketDetail(el.index, datasetCatIds[el.datasetIndex]);
          }
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: '#1f2937',
            titleFont: { family: 'Inter', size: 13, weight: 600 },
            bodyFont: { family: 'Inter', size: 12 },
            padding: 10,
            cornerRadius: 8,
            filter: (item) => (item.parsed.y ?? 0) > 0,
            callbacks: {
              label: (ctx) => {
                const val = ctx.parsed.y ?? 0;
                return `${ctx.dataset.label}: ${val.toLocaleString('ru-RU')} \u20BD`;
              },
            },
          },
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: {
              font: { family: 'Inter', size: 12, weight: 600 },
              color: '#6b7280',
            },
            border: { display: false },
          },
          y: {
            grid: { color: 'rgba(0, 0, 0, 0.04)' },
            ticks: {
              font: { family: 'Inter', size: 12 },
              color: '#9ca3af',
              callback: (value) => value.toLocaleString('ru-RU'),
            },
            border: { display: false },
          },
        },
      },
    });
  }

  private hexToRgba(hex: string, alpha: number): string {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
}
