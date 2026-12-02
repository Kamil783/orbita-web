import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AppShellComponent } from '../../shared/ui/app-shell/app-shell.component';
import { TopbarComponent } from '../../shared/ui/topbar/topbar.component';
import { FinanceService } from '../../features/finance/data/finance.service';
import { NotificationService } from '../../features/notifications/data/notification.service';
import { UserService } from '../../features/user/data/user.service';
import { ModalOverlayComponent } from '../../shared/ui/modal-overlay/modal-overlay.component';
import { DatePickerComponent } from '../../shared/ui/date-picker/date-picker.component';
import { SelectComponent } from '../../shared/ui/select/select.component';
import { RecurringPopoverComponent } from '../../features/finance/ui/recurring-popover/recurring-popover.component';
import { SavingsGoalsComponent } from '../../features/finance/ui/savings-goals/savings-goals.component';
import { ShoppingListsComponent } from '../../features/finance/ui/shopping-lists/shopping-lists.component';
import { TransactionsListComponent } from '../../features/finance/ui/transactions-list/transactions-list.component';
import { SummaryBarComponent } from '../../features/finance/ui/summary-bar/summary-bar.component';
import { AnalyticsPanelComponent } from '../../features/finance/ui/analytics-panel/analytics-panel.component';
import {
  formatKopecks,
  parseAmount,
  parsePositiveKopecks,
  rubToKopecks,
} from '../../features/money/data/money.util';
import { CategoriesService } from '../../features/categories/data/categories.service';
import {
  Category,
  ICON_OPTIONS,
  COLOR_OPTIONS,
} from '../../features/categories/models/category.models';
import { Transaction } from '../../features/finance/models/finance.models';

@Component({
  selector: 'app-finance-page',
  standalone: true,
  imports: [AppShellComponent, TopbarComponent, FormsModule, RouterLink, ModalOverlayComponent, DatePickerComponent, SelectComponent, RecurringPopoverComponent, SavingsGoalsComponent, ShoppingListsComponent, TransactionsListComponent, SummaryBarComponent, AnalyticsPanelComponent],
  templateUrl: './finance-page.component.html',
  styleUrl: './finance-page.component.scss',
})
export class FinancePageComponent implements OnInit {
  private readonly financeService = inject(FinanceService);
  private readonly categoriesService = inject(CategoriesService);
  private readonly notifications = inject(NotificationService);
  private readonly userService = inject(UserService);

  /** Exposed to the template to hide team-specific UI when the user is solo. */
  readonly isSolo = this.userService.isSolo;

  readonly title = 'Финансы';
  readonly iconOptions = ICON_OPTIONS;
  readonly colorOptions = COLOR_OPTIONS;

  // ─── State (delegated to service) ───

  readonly categories = this.categoriesService.categories;
  readonly transactions = this.financeService.transactions;

  // ─── Limits (delegated to service) ───

  readonly monthlyLimit = computed(() => this.financeService.limits().monthlyLimit);
  readonly weeklyLimit = computed(() => this.financeService.limits().weeklyLimit);


  // ─── History ───

  readonly historyMode = signal<'weekly' | 'monthly'>('weekly');
  readonly expandedPeriodKey = signal<string | null>(null);

  readonly historyData = computed(() => {
    const mode = this.historyMode();
    const txs = this.transactions().filter((t) => t.amount < 0);
    const cats = this.categories();

    const groups = new Map<string, Transaction[]>();
    for (const tx of txs) {
      let key: string;
      if (mode === 'weekly') {
        const { year, week } = this.getISOWeekInfo(tx.timestamp);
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
        const monday = this.getWeekMonday(y, w);
        const sunday = new Date(monday);
        sunday.setDate(monday.getDate() + 6);
        dateRange = `${this.formatDateShort(monday)} \u2013 ${this.formatDateShort(sunday)}`;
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
          const cat = cats.find((c) => c.id === catId);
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

  // ─── Dialogs ───

  readonly showBalanceDialog = signal(false);
  readonly showCategoryDialog = signal(false);
  readonly showGoalDialog = signal(false);
  readonly showTransactionDialog = signal(false);
  readonly showLimitDialog = signal(false);
  readonly showHistoryDialog = signal(false);

  // Balance form
  balanceAmount = '';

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
  // Shopping list creation wallet — mirrors transaction's fromBalance:
  //   false → personal, true → shared. Team lists aren't created from this UI.
  goalFromBalance = false;

  // Transaction form
  txTitle = '';
  txAmount = '';
  txType: 'expense' | 'income' = 'expense';
  txCategoryId = '';
  // Default `true` — the typical case is that the operation actually moves
  // money through the team balance. `false` is for record-keeping only.
  txFromBalance = true;
  txDate = '';

  // Limit form
  limitMonthly = '';
  limitWeekly = '';

  // ─── Toast helper ───
  private toast(title: string, message = ''): void {
    this.notifications.showToast({ type: 'finance', title, message });
  }

  // ─── Lifecycle ───

  ngOnInit(): void {
    this.financeService.loadBalance();
    this.financeService.loadPreviousMonthBalance();
    this.categoriesService.load();
    this.financeService.loadTransactions();
    this.financeService.loadSavingsGoals();
    this.financeService.loadShoppingLists();
    this.financeService.loadLimits();
    this.financeService.loadRecurringPayments();
    // Team members drive the `isSolo` flag — used to hide team-only UI on
    // this page when the user has no teammates.
    if (this.userService.members().length === 0) this.userService.loadMembers();
  }

  // ─── Formatters ───

  formatRub(kopecks: number): string {
    return formatKopecks(kopecks);
  }

  formatAmount(amount: number): string {
    return formatKopecks(amount, 'always');
  }

  // ─── Balance dialog ───

  openBalanceDialog(): void {
    this.balanceAmount = '';
    this.showBalanceDialog.set(true);
  }

  saveBalance(): void {
    const val = parseAmount(this.balanceAmount);
    if (val === null || val === 0) return;
    const kopecks = rubToKopecks(val);
    this.financeService.adjustBalance(kopecks);
    this.showBalanceDialog.set(false);
    this.toast(
      val > 0 ? 'Баланс пополнен' : 'Баланс уменьшен',
      this.formatRub(Math.abs(kopecks)),
    );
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
    this.goalFromBalance = false;
    this.showGoalDialog.set(true);
  }

  saveGoal(): void {
    const name = this.goalName.trim();
    if (!name) return;

    if (this.goalType === 'shoppingList') {
      this.financeService.createShoppingList(name, this.goalFromBalance);
      this.toast('Список покупок создан', name);
      this.showGoalDialog.set(false);
      return;
    }

    const target = parsePositiveKopecks(this.goalTarget);
    if (target === null) return;
    this.financeService.createSavingsGoal({ name, target });
    this.toast('Цель создана', name);
    this.showGoalDialog.set(false);
  }

  // ─── Transaction dialog ───

  openTransactionDialog(): void {
    this.txTitle = '';
    this.txAmount = '';
    this.txType = 'expense';
    this.txCategoryId = '';
    // Default to "Со счёта" — most transactions actually affect the balance.
    this.txFromBalance = true;
    this.txDate = '';
    this.showTransactionDialog.set(true);
  }

  saveTransaction(): void {
    const title = this.txTitle.trim();
    const kopecks = parsePositiveKopecks(this.txAmount);
    if (!title || kopecks === null) return;

    const amount = this.txType === 'expense' ? -kopecks : kopecks;

    this.financeService.createTransaction(
      {
        categoryId: this.txCategoryId || '',
        title,
        amount,
        fromBalance: this.txFromBalance,
        date: this.txDate || undefined,
      },
      (created) => {
        const isExpense = created.amount < 0;
        this.notifications.showToast({
          type: 'finance',
          title: 'Транзакция добавлена',
          message: `${created.title} · ${this.formatRub(Math.abs(created.amount))}`,
        });
      },
    );
    this.showTransactionDialog.set(false);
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

  // ─── History dialog ───

  openHistoryDialog(): void {
    this.expandedPeriodKey.set(null);
    this.showHistoryDialog.set(true);
  }

  setHistoryMode(mode: 'weekly' | 'monthly'): void {
    this.historyMode.set(mode);
    this.expandedPeriodKey.set(null);
  }

  togglePeriodDetail(key: string): void {
    this.expandedPeriodKey.update((k) => (k === key ? null : key));
  }

  // ─── Dialog backdrop ───


  // ─── Date helpers ───

  private getISOWeekInfo(timestamp: number): { year: number; week: number } {
    const d = new Date(timestamp);
    const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    date.setUTCDate(date.getUTCDate() + 4 - (date.getUTCDay() || 7));
    const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil((((date.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
    return { year: date.getUTCFullYear(), week: weekNo };
  }

  private getWeekMonday(isoYear: number, isoWeek: number): Date {
    const jan4 = new Date(isoYear, 0, 4);
    const dayOfWeek = jan4.getDay() || 7;
    const monday1 = new Date(jan4);
    monday1.setDate(jan4.getDate() - (dayOfWeek - 1));
    const result = new Date(monday1);
    result.setDate(monday1.getDate() + (isoWeek - 1) * 7);
    return result;
  }

  private formatDateShort(d: Date): string {
    const months = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
    return `${d.getDate()} ${months[d.getMonth()]}`;
  }

}
