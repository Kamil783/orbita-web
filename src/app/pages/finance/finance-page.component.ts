import { AuthService } from '../../features/auth/data/auth.service';
import { AccountsService } from '../../features/accounts/data/accounts.service';
import { CurrenciesService } from '../../features/money/data/currencies.service';
import { OperationsListComponent } from '../../features/accounts/ui/operations-list/operations-list.component';
import { AccountsAnalyticsComponent } from '../../features/accounts/ui/accounts-analytics/accounts-analytics.component';
import { TransactionDialogComponent } from '../../features/accounts/ui/transaction-dialog/transaction-dialog.component';
import { LedgerHistoryComponent } from '../../features/finance/ui/ledger-history/ledger-history.component';
import { SelectComponent } from '../../shared/ui/select/select.component';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AppShellComponent } from '../../shared/ui/app-shell/app-shell.component';
import { TopbarComponent } from '../../shared/ui/topbar/topbar.component';
import { FinanceService } from '../../features/finance/data/finance.service';
import { NotificationService } from '../../features/notifications/data/notification.service';
import { UserService } from '../../features/user/data/user.service';
import { ModalOverlayComponent } from '../../shared/ui/modal-overlay/modal-overlay.component';
import { RecurringPopoverComponent } from '../../features/finance/ui/recurring-popover/recurring-popover.component';
import { SavingsGoalsComponent } from '../../features/finance/ui/savings-goals/savings-goals.component';
import { ShoppingListsComponent } from '../../features/finance/ui/shopping-lists/shopping-lists.component';
import { SummaryBarComponent } from '../../features/finance/ui/summary-bar/summary-bar.component';
import { parseAmount, parsePositiveKopecks } from '../../features/money/data/money.util';
import { CategoriesService } from '../../features/categories/data/categories.service';
import {
  Category,
  ICON_OPTIONS,
  COLOR_OPTIONS,
} from '../../features/categories/models/category.models';

@Component({
  selector: 'app-finance-page',
  standalone: true,
  imports: [AppShellComponent, TopbarComponent, FormsModule, RouterLink, ModalOverlayComponent, RecurringPopoverComponent, SavingsGoalsComponent, ShoppingListsComponent, OperationsListComponent, TransactionDialogComponent, LedgerHistoryComponent, SelectComponent, SummaryBarComponent, AccountsAnalyticsComponent],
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

  // ─── Limits (delegated to service) ───

  readonly monthlyLimit = computed(() => this.financeService.limits().monthlyLimit);
  readonly weeklyLimit = computed(() => this.financeService.limits().weeklyLimit);


  // ─── Dialogs ───

  readonly showBalanceDialog = signal(false);
  readonly showCategoryDialog = signal(false);
  readonly showGoalDialog = signal(false);
  readonly showTransactionDialog = signal(false);
  readonly showLimitDialog = signal(false);
  readonly showHistoryDialog = signal(false);

  // Balance form
  balanceAmount = '';
  balanceAccountId = '';
  balancePending = false;
  readonly balanceAccountOptions = computed(() => {
    const me = this.auth.userId();
    return this.accounts.postable().filter(a => a.scope === 'shared' || a.ownerUserId === me)
      .map(a => ({ value: a.id, label: `${a.name} · ${a.currencyCode}` }));
  });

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
  // Planned RUB source for new shopping-list purchases.
  goalFromBalance = false;

  // Limit form
  limitMonthly = '';
  limitWeekly = '';

  // ─── Toast helper ───
  private toast(title: string, message = ''): void {
    this.notifications.showToast({ type: 'finance', title, message });
  }

  // ─── Lifecycle ───

  ngOnInit(): void {
    this.categoriesService.load();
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
    }, message => { this.balancePending = false; this.toast('Корректировка не сохранена', message); });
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

  openTransactionDialog(): void { this.showTransactionDialog.set(true); }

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

  openHistoryDialog(): void { this.showHistoryDialog.set(true); }
}
