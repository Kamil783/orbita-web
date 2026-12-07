import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../features/auth/data/auth.service';
import { AccountsService } from '../../features/accounts/data/accounts.service';
import { AccountTransactionKind } from '../../features/accounts/models/account.models';
import { CurrenciesService } from '../../features/money/data/currencies.service';
import { AppShellComponent } from '../../shared/ui/app-shell/app-shell.component';
import { TopbarComponent } from '../../shared/ui/topbar/topbar.component';
import { SearchFieldComponent } from '../../shared/ui/search-field/search-field.component';
import { FinanceService } from '../../features/finance/data/finance.service';
import { NotificationService } from '../../features/notifications/data/notification.service';
import { UserService } from '../../features/user/data/user.service';
import { ModalOverlayComponent } from '../../shared/ui/modal-overlay/modal-overlay.component';
import { DatePickerComponent } from '../../shared/ui/date-picker/date-picker.component';
import { SelectComponent } from '../../shared/ui/select/select.component';
import { RecurringPopoverComponent } from '../../features/finance/ui/recurring-popover/recurring-popover.component';
import { SavingsGoalsComponent } from '../../features/finance/ui/savings-goals/savings-goals.component';
import { ShoppingListsComponent } from '../../features/finance/ui/shopping-lists/shopping-lists.component';
import { SummaryBarComponent } from '../../features/finance/ui/summary-bar/summary-bar.component';
import { TransactionsListComponent } from '../../features/finance/ui/transactions-list/transactions-list.component';
import { AnalyticsPanelComponent } from '../../features/finance/ui/analytics-panel/analytics-panel.component';
import { LedgerRow, toLedgerRows } from '../../features/finance/data/transaction.util';
import { evaluateAmount, formatKopecks, formatMoney, parseAmount, parsePositiveKopecks } from '../../features/money/data/money.util';
import { matchesSearch, normalizeSearch } from '../../shared/data/search.util';

/**
 * One line of the category grid: either a category to pick, or the heading
 * that opens a group of them.
 */
type CategoryPickerRow =
  | { kind: 'group'; label: string }
  | { kind: 'category'; id: string; name: string; icon: string; color: string };
import { CategoriesService } from '../../features/categories/data/categories.service';
import {
  Category,
  ICON_OPTIONS,
  COLOR_OPTIONS,
} from '../../features/categories/models/category.models';

@Component({
  selector: 'app-finance-page',
  standalone: true,
  imports: [
    AppShellComponent,
    TopbarComponent,
    FormsModule,
    RouterLink,
    ModalOverlayComponent,
    DatePickerComponent,
    SelectComponent,
    RecurringPopoverComponent,
    SavingsGoalsComponent,
    ShoppingListsComponent,
    SummaryBarComponent,
    TransactionsListComponent,
    AnalyticsPanelComponent,
    SearchFieldComponent,
  ],
  templateUrl: './finance-page.component.html',
  styleUrl: './finance-page.component.scss',
})
export class FinancePageComponent implements OnInit {
  private readonly financeService = inject(FinanceService);
  private readonly accounts = inject(AccountsService);
  private readonly auth = inject(AuthService);
  private readonly currencies = inject(CurrenciesService);
  private readonly categoriesService = inject(CategoriesService);
  private readonly notifications = inject(NotificationService);
  private readonly userService = inject(UserService);

  readonly title = 'Финансы';
  readonly iconOptions = ICON_OPTIONS;
  readonly colorOptions = COLOR_OPTIONS;

  readonly categories = this.categoriesService.categories;

  /**
   * The account ledger in the shape this page reads: signed RUB kopecks plus a
   * wallet resolved from the owning account. The detail dialog below slices it.
   */
  private readonly ledger = computed(() =>
    toLedgerRows(this.accounts.transactions(), this.accounts.byId(), this.auth.userId()),
  );

  // ─── Limits (delegated to service) ───

  readonly monthlyLimit = computed(() => this.financeService.limits().monthlyLimit);
  readonly weeklyLimit = computed(() => this.financeService.limits().weeklyLimit);

  formatRub(kopecks: number): string {
    return formatKopecks(kopecks);
  }

  // ─── History ───

  readonly historyMode = signal<'weekly' | 'monthly'>('weekly');
  readonly expandedPeriodKey = signal<string | null>(null);

  readonly historyData = computed(() => {
    const mode = this.historyMode();
    // Spending only: transfers and adjustments move money without being an
    // expense, so counting them would inflate every period here.
    const txs = this.ledger().filter(t => isSpendingKind(t.kind) && t.amount < 0);
    const cats = this.categories();

    const groups = new Map<string, LedgerRow[]>();
    for (const tx of txs) {
      let key: string;
      if (mode === 'weekly') {
        const { year, week } = getISOWeekInfo(tx.timestamp);
        key = `${year}-W${week.toString().padStart(2, '0')}`;
      } else {
        const d = new Date(tx.timestamp);
        key = `${d.getFullYear()}-${(d.getMonth() + 1).toString().padStart(2, '0')}`;
      }
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(tx);
    }

    const monthNames = [
      'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
      'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь',
    ];

    const periods: {
      key: string; label: string; dateRange: string; year: number;
      total: number; limit: number; isOverLimit: boolean;
      categories: { name: string; icon: string; bg: string; color: string; total: number; limit: number; isOverLimit: boolean }[];
    }[] = [];

    for (const [key, periodTxs] of groups) {
      let year: number, label: string, dateRange: string;
      if (mode === 'weekly') {
        const [y, w] = key.split('-W').map(Number);
        year = y;
        label = `Неделя ${w}`;
        const monday = getWeekMonday(y, w);
        const sunday = new Date(monday);
        sunday.setDate(monday.getDate() + 6);
        dateRange = `${formatDateShort(monday)} – ${formatDateShort(sunday)}`;
      } else {
        const [y, m] = key.split('-').map(Number);
        year = y;
        label = monthNames[m - 1];
        dateRange = '';
      }

      const total = periodTxs.reduce((sum, t) => sum + Math.abs(t.amount), 0);

      const catMap = new Map<string, number>();
      for (const tx of periodTxs) {
        catMap.set(tx.categoryId, (catMap.get(tx.categoryId) ?? 0) + Math.abs(tx.amount));
      }

      const overallLimit = mode === 'weekly' ? this.weeklyLimit() : this.monthlyLimit();

      const categoryDetails = Array.from(catMap.entries())
        .map(([catId, catTotal]) => {
          const cat = cats.find(c => c.id === catId);
          const catLimit = mode === 'weekly' ? (cat?.weeklyLimit ?? 0) : (cat?.monthlyLimit ?? 0);
          return {
            name: cat?.name ?? 'Без категории',
            icon: cat?.icon ?? 'receipt',
            bg: cat?.bg ?? '#f5f7f8',
            color: cat?.color ?? '#6b7280',
            total: catTotal,
            limit: catLimit,
            isOverLimit: catLimit > 0 && catTotal > catLimit,
          };
        })
        .sort((a, b) => b.total - a.total);

      periods.push({
        key, label, dateRange, year, total,
        limit: overallLimit,
        isOverLimit: overallLimit > 0 && total > overallLimit,
        categories: categoryDetails,
      });
    }

    periods.sort((a, b) => b.key.localeCompare(a.key));

    const yearMap = new Map<number, typeof periods>();
    for (const p of periods) {
      if (!yearMap.has(p.year)) yearMap.set(p.year, []);
      yearMap.get(p.year)!.push(p);
    }

    return Array.from(yearMap.entries())
      .map(([year, pds]) => ({ year, periods: pds }))
      .sort((a, b) => b.year - a.year);
  });

  setHistoryMode(mode: 'weekly' | 'monthly'): void {
    this.historyMode.set(mode);
    this.expandedPeriodKey.set(null);
  }

  togglePeriodDetail(key: string): void {
    this.expandedPeriodKey.update(current => (current === key ? null : key));
  }

  // ─── Dialogs ───

  readonly showBalanceDialog = signal(false);
  readonly showCategoryDialog = signal(false);
  readonly showGoalDialog = signal(false);
  readonly showTransactionDialog = signal(false);
  readonly showLimitDialog = signal(false);
  readonly showHistoryDialog = signal(false);

  /**
   * Accounts this member may post to: the team's shared ones and their own.
   * Shared by the balance, operation and shopping-list dialogs.
   */
  readonly postableAccountOptions = computed(() => {
    const me = this.auth.userId();
    return this.accounts.postable().filter(a => a.scope === 'shared' || a.ownerUserId === me)
      .map(a => ({ value: a.id, label: `${a.name} · ${a.currencyCode}` }));
  });

  // Balance form
  balanceAmount = '';
  balanceAccountId = '';
  balancePending = false;

  // Category form
  categoryName = '';
  categorySelectedIcon = 'restaurant';
  categorySelectedColorIdx = 0;
  categoryWeeklyLimit = '';
  categoryMonthlyLimit = '';
  editCategoryId: string | null = null;

  // Goal form
  goalType: 'goal' | 'shoppingList' = 'goal';
  goalName = '';
  goalTarget = '';
  goalAccountId = 'none';
  goalPending = false;
  goalError = '';
  readonly shoppingAccountOptions = computed(() => [
    ...this.postableAccountOptions().filter(o => this.accounts.byId().get(o.value)?.currencyCode === 'RUB'),
    { value: 'none', label: 'Без счёта' },
  ]);

  // Transaction form
  txTitle = '';
  readonly txAmount = signal('');
  txType: 'expense' | 'income' = 'expense';
  readonly txCategoryId = signal('');
  /** Narrows the category grid below it; see `categoryRows`. */
  readonly categorySearch = signal('');
  // Default `true` — the typical case is that the operation actually moves
  // money through an account. `false` is for record-keeping only.
  txFromBalance = true;
  txAccountId = '';
  txDate = '';
  txPending = false;
  txError = '';

  // Limit form
  limitMonthly = '';
  limitWeekly = '';

  // ─── Toast helper ───
  private toast(title: string, message = ''): void {
    this.notifications.showToast({ type: 'finance', title, message });
  }

  /** Отказ сервера: отдельный тип уведомления, чтобы ошибка не читалась как событие финансов. */
  private error(title: string, message = ''): void {
    this.notifications.showError(title, message);
  }

  // ─── Lifecycle ───

  ngOnInit(): void {
    this.categoriesService.load();
    // This page's charts, wallet tabs and detail dialog all slice one in-memory
    // ledger, so ask the service to keep it loaded before the first refresh.
    this.accounts.trackLedger();
    this.accounts.refresh();
    this.accounts.loadDefaultAccount();
    this.currencies.load();
    this.financeService.loadSavingsGoals();
    this.financeService.loadShoppingLists();
    this.financeService.loadLimits();
    this.financeService.loadRecurringPayments();
    // Members feed the author filter and the `isSolo` flag in the operations
    // and analytics blocks below.
    if (this.userService.members().length === 0) this.userService.loadMembers();
  }

  // ─── Balance dialog ───

  openBalanceDialog(): void {
    this.balanceAccountId = this.accounts.defaultAccount()?.id ?? '';
    this.balanceAmount = '';
    this.showBalanceDialog.set(true);
  }

  saveBalance(): void {
    const amount = parseAmount(this.balanceAmount);
    if (this.balancePending || amount === null || amount === 0 || !this.balanceAccountId) return;
    this.balancePending = true;
    this.accounts.createAdjustment(this.balanceAccountId, {
      title: 'Корректировка остатка', amount, occurredOn: null,
    }, () => {
      this.balancePending = false;
      this.showBalanceDialog.set(false);
      this.toast('Корректировка сохранена');
    }, message => { this.balancePending = false; this.error('Корректировка не сохранена', message); });
  }

  // ─── Category dialog ───

  openCategoryDialog(): void {
    this.editCategoryId = null;
    this.categoryName = '';
    this.categorySelectedIcon = 'restaurant';
    this.categorySelectedColorIdx = 0;
    this.categoryWeeklyLimit = '';
    this.categoryMonthlyLimit = '';
    this.showCategoryDialog.set(true);
  }

  openEditCategoryDialog(cat: Category): void {
    this.editCategoryId = cat.id;
    this.categoryName = cat.name;
    this.categorySelectedIcon = cat.icon;
    this.categorySelectedColorIdx = this.colorOptions.findIndex(c => c.bg === cat.bg && c.color === cat.color);
    if (this.categorySelectedColorIdx < 0) this.categorySelectedColorIdx = 0;
    this.categoryWeeklyLimit = cat.weeklyLimit ? (cat.weeklyLimit / 100).toString() : '';
    this.categoryMonthlyLimit = cat.monthlyLimit ? (cat.monthlyLimit / 100).toString() : '';
    this.showCategoryDialog.set(true);
  }

  saveCategory(): void {
    const name = this.categoryName.trim();
    if (!name) return;
    const c = this.colorOptions[this.categorySelectedColorIdx];
    const data = {
      name,
      icon: this.categorySelectedIcon,
      bg: c.bg,
      color: c.color,
      weeklyLimit: parsePositiveKopecks(this.categoryWeeklyLimit) ?? undefined,
      monthlyLimit: parsePositiveKopecks(this.categoryMonthlyLimit) ?? undefined,
    };
    if (this.editCategoryId) {
      this.categoriesService.update(this.editCategoryId, data);
      this.toast('Категория обновлена', name);
    } else {
      this.categoriesService.create(data);
      this.toast('Категория создана', name);
    }
    this.showCategoryDialog.set(false);
  }

  // ─── Goal dialog ───

  openGoalDialog(): void {
    this.goalType = 'goal';
    this.goalName = '';
    this.goalTarget = '';
    this.goalAccountId = this.accounts.defaultAccount()?.id ?? 'none';
    this.goalPending = false; this.goalError = '';
    this.showGoalDialog.set(true);
  }

  closeGoalDialog(): void { if (!this.goalPending) this.showGoalDialog.set(false); }

  saveGoal(): void {
    if (this.goalPending) return;
    const name = this.goalName.trim();
    if (!name) return;

    if (this.goalType === 'shoppingList') {
      if (!this.shoppingAccountOptions().some(o => o.value === this.goalAccountId)) { this.goalError = 'Выберите счёт или вариант «Без счёта».'; return; }
      this.goalPending = true; this.goalError = '';
      this.financeService.createShoppingList(name, this.goalAccountId === 'none' ? null : this.goalAccountId,
        () => { this.goalPending = false; this.toast('Список покупок создан', name); this.showGoalDialog.set(false); },
        message => { this.goalPending = false; this.error('Список покупок не создан', message); });
      return;
    }

    const target = parsePositiveKopecks(this.goalTarget);
    if (target === null) return;
    this.financeService.createSavingsGoal({ name, target });
    this.toast('Цель создана', name);
    this.showGoalDialog.set(false);
  }

  // ─── Operation dialog ───

  openTransactionDialog(): void {
    this.txTitle = '';
    this.txAmount.set('');
    this.txType = 'expense';
    this.txCategoryId.set('');
    this.categorySearch.set('');
    this.txFromBalance = true;
    this.txAccountId = this.accounts.defaultAccount()?.id
      ?? this.postableAccountOptions()[0]?.value
      ?? '';
    this.txDate = '';
    this.txPending = false;
    this.txError = '';
    this.showTransactionDialog.set(true);
  }

  closeTransactionDialog(): void {
    if (!this.txPending) this.showTransactionDialog.set(false);
  }

  /**
   * What to echo under the amount field. A plain number needs no echo; a sum
   * does, so you can see the receipt add up before you save it.
   */
  readonly amountPreview = computed<{ total: string | null } | null>(() => {
    const raw = this.txAmount().trim();
    // Anything beyond digits, separators and a leading sign is arithmetic.
    if (!/[+*/()]/.test(raw) && !/\d\s*-/.test(raw)) return null;
    const value = evaluateAmount(raw);
    // `null` total: it is arithmetic, but not arithmetic that adds up.
    if (value === null || value <= 0) return { total: null };
    return { total: formatMoney(value, this.transactionCurrency()) };
  });

  // ─── Category picker ───

  /** How many of the most-used categories are offered before the full list. */
  private static readonly FREQUENT_CATEGORIES = 6;

  /** Times each category appears in the ledger — the whole history counts. */
  private readonly categoryUsage = computed(() => {
    const counts = new Map<string, number>();
    for (const tx of this.accounts.transactions()) {
      if (tx.categoryId) counts.set(tx.categoryId, (counts.get(tx.categoryId) ?? 0) + 1);
    }
    return counts;
  });

  private readonly frequentCategories = computed(() => {
    const usage = this.categoryUsage();
    return this.categories()
      .filter(c => usage.has(c.id))
      .sort((a, b) => usage.get(b.id)! - usage.get(a.id)!)
      .slice(0, FinancePageComponent.FREQUENT_CATEGORIES);
  });

  /**
   * The grid under the search box. With a term it is a flat list of matches;
   * without one, the categories this person actually uses come first, so the
   * common case needs no scrolling and no typing.
   */
  readonly categoryRows = computed<CategoryPickerRow[]>(() => {
    const none = {
      kind: 'category', id: '', name: 'Без категории', icon: 'receipt', color: '#6b7280',
    } as const satisfies CategoryPickerRow;
    const toRow = (c: Category): CategoryPickerRow =>
      ({ kind: 'category', id: c.id, name: c.name, icon: c.icon, color: c.color });

    const term = normalizeSearch(this.categorySearch());
    if (term) {
      const rows = matchesSearch(term, none.name) ? [none] : [];
      return [...rows, ...this.categories().filter(c => matchesSearch(term, c.name)).map(toRow)];
    }

    const frequent = this.frequentCategories();
    if (frequent.length === 0) return [none, ...this.categories().map(toRow)];

    const shown = new Set(frequent.map(c => c.id));
    return [
      none,
      { kind: 'group', label: 'Часто используемые' },
      ...frequent.map(toRow),
      { kind: 'group', label: 'Все категории' },
      ...this.categories().filter(c => !shown.has(c.id)).map(toRow),
    ];
  });

  /** The currency the amount is typed in: the chosen account's, or RUB. */
  transactionCurrency(): string {
    if (!this.txFromBalance) return 'RUB';
    return this.accounts.byId().get(this.txAccountId)?.currencyCode ?? 'RUB';
  }

  saveTransaction(): void {
    if (this.txPending) return;
    const title = this.txTitle.trim();
    const amount = evaluateAmount(this.txAmount());
    if (!title || amount === null || amount <= 0) {
      this.txError = 'Введите описание и положительную сумму.';
      return;
    }
    if (this.txFromBalance && !this.postableAccountOptions().some(o => o.value === this.txAccountId)) {
      this.txError = 'Выберите доступный счёт.';
      return;
    }

    this.txPending = true;
    this.txError = '';
    this.accounts.createTransaction(
      {
        accountId: this.txFromBalance ? this.txAccountId : null,
        currencyCode: this.transactionCurrency(),
        title,
        amount: this.txType === 'expense' ? -amount : amount,
        categoryId: this.txCategoryId() || null,
        occurredOn: this.txDate || null,
      },
      () => {
        this.txPending = false;
        this.showTransactionDialog.set(false);
        this.toast('Операция добавлена', title);
      },
      message => {
        this.txPending = false;
        this.error('Операция не добавлена', message);
      },
    );
  }

  // ─── Limit dialog ───

  openLimitDialog(): void {
    const ml = this.monthlyLimit();
    const wl = this.weeklyLimit();
    this.limitMonthly = ml > 0 ? (ml / 100).toString() : '';
    this.limitWeekly = wl > 0 ? (wl / 100).toString() : '';
    this.showLimitDialog.set(true);
  }

  saveLimits(): void {
    this.financeService.updateLimits({
      monthlyLimit: parsePositiveKopecks(this.limitMonthly) ?? 0,
      weeklyLimit: parsePositiveKopecks(this.limitWeekly) ?? 0,
    });
    this.toast('Лимиты обновлены');
    this.showLimitDialog.set(false);
  }

  openHistoryDialog(): void {
    this.expandedPeriodKey.set(null);
    this.showHistoryDialog.set(true);
  }
}

/** Spending and earning only — transfers and adjustments are not cash flow. */
function isSpendingKind(kind: AccountTransactionKind): boolean {
  return kind === 'expense' || kind === 'income';
}

/** ISO-8601 week number and its week-numbering year for a timestamp. */
function getISOWeekInfo(timestamp: number): { year: number; week: number } {
  const d = new Date(timestamp);
  const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  date.setUTCDate(date.getUTCDate() + 4 - (date.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((date.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
  return { year: date.getUTCFullYear(), week: weekNo };
}

/** The Monday of an ISO week, in local time. */
function getWeekMonday(isoYear: number, isoWeek: number): Date {
  const jan4 = new Date(isoYear, 0, 4);
  const dayOfWeek = jan4.getDay() || 7;
  const monday1 = new Date(jan4);
  monday1.setDate(jan4.getDate() - (dayOfWeek - 1));
  const result = new Date(monday1);
  result.setDate(monday1.getDate() + (isoWeek - 1) * 7);
  return result;
}

/** 'D месяц' for the week-range caption. */
function formatDateShort(date: Date): string {
  const months = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
  return `${date.getDate()} ${months[date.getMonth()]}`;
}
