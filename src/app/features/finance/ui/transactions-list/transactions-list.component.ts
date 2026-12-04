import { Component, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { FinanceService } from '../../data/finance.service';
import {
  TxSourceFilter,
  passesSourceFilter,
  txType,
  txTypeLabel,
  withCategory,
} from '../../data/transaction.util';
import { Transaction, TransactionType } from '../../models/finance.models';
import { CategoriesService } from '../../../categories/data/categories.service';
import { NotificationService } from '../../../notifications/data/notification.service';
import { UserService } from '../../../user/data/user.service';
import { formatKopecks, parsePositiveKopecks } from '../../../money/data/money.util';
import { ModalOverlayComponent } from '../../../../shared/ui/modal-overlay/modal-overlay.component';
import { DatePickerComponent } from '../../../../shared/ui/date-picker/date-picker.component';
import { SelectComponent } from '../../../../shared/ui/select/select.component';

/**
 * The operations column: wallet tabs, the category/date filter panel, the
 * scrollable list, and the edit / delete dialogs.
 *
 * Creating an operation is NOT here — the page owns the FAB and its dialog,
 * because that flow will be replaced by the shared account-aware dialog.
 */
@Component({
  selector: 'app-transactions-list',
  standalone: true,
  imports: [FormsModule, ModalOverlayComponent, DatePickerComponent, SelectComponent],
  templateUrl: './transactions-list.component.html',
  styleUrl: './transactions-list.component.scss',
})
export class TransactionsListComponent {
  private readonly financeService = inject(FinanceService);
  private readonly categoriesService = inject(CategoriesService);
  private readonly notifications = inject(NotificationService);
  private readonly userService = inject(UserService);

  readonly isSolo = this.userService.isSolo;
  readonly categories = this.categoriesService.categories;

  // ─── Filters ───

  readonly filter = signal<TxSourceFilter>('all');
  readonly categoryFilter = signal('');   // category id, '' = все
  readonly authorFilter = signal('');     // creator id, '' = все
  readonly dateFrom = signal('');         // ISO 'YYYY-MM-DD'
  readonly dateTo = signal('');           // ISO 'YYYY-MM-DD'
  readonly showFilters = signal(false);

  /** A one-person team has no team/mine distinction — fall back to "все". */
  private readonly soloFilterGuard = effect(() => {
    if (!this.isSolo()) return;
    if (this.filter() === 'team' || this.filter() === 'mine') this.filter.set('all');
  });

  readonly hasActiveFilters = computed(() =>
    !!this.categoryFilter() || !!this.authorFilter() || !!this.dateFrom() || !!this.dateTo(),
  );

  /**
   * The author filter needs `creatorId`, which the legacy finance endpoint only
   * started returning recently. Feature-detect it instead of offering a control
   * that silently matches nothing against older payloads.
   */
  readonly canFilterByAuthor = computed(() =>
    !this.isSolo() && this.financeService.transactions().some(t => !!t.creatorId),
  );

  readonly authorFilterOptions = computed(() =>
    this.userService.members().map(m => ({ value: m.id, label: m.name })),
  );

  readonly categoryFilterOptions = computed(() =>
    this.categories().map(c => ({ value: c.id, label: c.name })),
  );

  resetFilters(): void {
    this.categoryFilter.set('');
    this.authorFilter.set('');
    this.dateFrom.set('');
    this.dateTo.set('');
  }

  setDateToday(): void {
    const today = new Date();
    const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    this.dateFrom.set(iso);
    this.dateTo.set(iso);
  }

  // ─── List ───

  private readonly rows = computed(() =>
    withCategory(this.financeService.transactions(), this.categoriesService.byId()),
  );

  readonly filteredTransactions = computed(() => {
    const filter = this.filter();
    const categoryId = this.categoryFilter();
    const authorId = this.authorFilter();
    const from = this.dateFrom();
    const to = this.dateTo();

    const fromTs = from ? new Date(`${from}T00:00:00`).getTime() : null;
    const toTs = to ? new Date(`${to}T23:59:59.999`).getTime() : null;

    return this.rows().filter(tx => {
      if (!passesSourceFilter(tx, filter)) return false;
      if (categoryId && tx.categoryId !== categoryId) return false;
      if (authorId && tx.creatorId !== authorId) return false;
      if (fromTs !== null && tx.timestamp < fromTs) return false;
      if (toTs !== null && tx.timestamp > toTs) return false;
      return true;
    });
  });

  // ─── Formatters (template-facing) ───

  formatRub(kopecks: number): string {
    return formatKopecks(kopecks);
  }

  formatAmount(kopecks: number): string {
    return formatKopecks(kopecks, 'always');
  }

  typeOf(tx: Transaction): TransactionType {
    return txType(tx);
  }

  typeLabel(type: TransactionType): string {
    return txTypeLabel(type);
  }

  // ─── Edit dialog ───

  readonly showEditDialog = signal(false);
  editId = '';
  editTitle = '';
  editAmount = '';
  editType: 'expense' | 'income' = 'expense';
  editCategoryId = '';
  editFromBalance = false;
  editDate = '';

  openEdit(tx: Transaction): void {
    this.editId = tx.id;
    this.editTitle = tx.title;
    this.editAmount = (Math.abs(tx.amount) / 100).toString().replace('.', ',');
    this.editType = tx.amount < 0 ? 'expense' : 'income';
    this.editCategoryId = tx.categoryId;
    // The toggle is boolean (shared vs. not). A team transaction — another
    // member's off-ledger one — maps to `false`, which matches its stored
    // source, so leaving the toggle alone never moves it.
    this.editFromBalance = txType(tx) === 'shared';
    this.editDate = tx.date ?? '';
    this.showEditDialog.set(true);
  }

  saveEdit(): void {
    const title = this.editTitle.trim();
    const kopecks = parsePositiveKopecks(this.editAmount);
    if (!title || kopecks === null) return;

    this.financeService.updateTransaction(this.editId, {
      title,
      amount: this.editType === 'expense' ? -kopecks : kopecks,
      categoryId: this.editCategoryId || undefined,
      // Flipping this moves the operation between the shared account and
      // off-ledger; the server rebalances both sides in one transaction.
      fromBalance: this.editFromBalance,
      date: this.editDate || undefined,
    });
    this.toast('Транзакция обновлена', `${title} · ${this.formatRub(kopecks)}`);
    this.showEditDialog.set(false);
  }

  // ─── Delete dialog ───

  readonly showDeleteDialog = signal(false);
  deleteId = '';
  deleteTitle = '';

  openDelete(tx: Transaction): void {
    this.deleteId = tx.id;
    this.deleteTitle = tx.title;
    this.showDeleteDialog.set(true);
  }

  confirmDelete(): void {
    const title = this.deleteTitle;
    this.financeService.deleteTransaction(this.deleteId);
    this.toast('Транзакция удалена', title);
    this.showDeleteDialog.set(false);
  }

  private toast(title: string, message = ''): void {
    this.notifications.showToast({ type: 'finance', title, message });
  }
}
