import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AccountsService } from '../../../accounts/data/accounts.service';
import { AuthService } from '../../../auth/data/auth.service';
import {
  LedgerRow,
  TransactionType,
  TxSourceFilter,
  passesSourceFilter,
  toLedgerRows,
  txTypeLabel,
  withCategory,
} from '../../data/transaction.util';
import { CategoriesService } from '../../../categories/data/categories.service';
import { NotificationService } from '../../../notifications/data/notification.service';
import { UserService } from '../../../user/data/user.service';
import { formatKopecks, parseAmount } from '../../../money/data/money.util';
import { ModalOverlayComponent } from '../../../../shared/ui/modal-overlay/modal-overlay.component';
import { DatePickerComponent } from '../../../../shared/ui/date-picker/date-picker.component';
import { SelectComponent } from '../../../../shared/ui/select/select.component';
import { SearchFieldComponent } from '../../../../shared/ui/search-field/search-field.component';
import { matchesSearch, normalizeSearch } from '../../../../shared/data/search.util';

/** Rows added to the list at a time. */
const PAGE_SIZE = 50;

/**
 * The operations column: wallet tabs, the category/date filter panel, the
 * scrollable list, and the edit / delete dialogs.
 *
 * Reads the whole ledger from `AccountsService` and slices it here, which is
 * what lets the wallet tabs and the charts share one in-memory set.
 *
 * Creating an operation is NOT here — the page owns the FAB and its dialog.
 */
@Component({
  selector: 'app-transactions-list',
  standalone: true,
  imports: [FormsModule, ModalOverlayComponent, DatePickerComponent, SelectComponent, SearchFieldComponent],
  templateUrl: './transactions-list.component.html',
  styleUrl: './transactions-list.component.scss',
})
export class TransactionsListComponent {
  private readonly accounts = inject(AccountsService);
  private readonly auth = inject(AuthService);
  private readonly categoriesService = inject(CategoriesService);
  private readonly notifications = inject(NotificationService);
  private readonly userService = inject(UserService);

  readonly isSolo = this.userService.isSolo;
  readonly categories = this.categoriesService.categories;

  /** Search box in this card's own header — matched against title and category. */
  readonly search = signal('');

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

  /** Only a team has more than one possible author. */
  readonly canFilterByAuthor = computed(() => !this.isSolo());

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

  private readonly ledger = computed(() =>
    toLedgerRows(this.accounts.transactions(), this.accounts.byId(), this.auth.userId()),
  );

  private readonly rows = computed(() =>
    withCategory(this.ledger(), this.categoriesService.byId()),
  );

  readonly filteredTransactions = computed(() => {
    const filter = this.filter();
    const categoryId = this.categoryFilter();
    const authorId = this.authorFilter();
    const from = this.dateFrom();
    const to = this.dateTo();
    const term = normalizeSearch(this.search());

    const fromTs = from ? new Date(`${from}T00:00:00`).getTime() : null;
    const toTs = to ? new Date(`${to}T23:59:59.999`).getTime() : null;

    return this.rows().filter(tx => {
      if (!passesSourceFilter(tx, filter)) return false;
      if (!matchesSearch(term, tx.title, tx.categoryName)) return false;
      if (categoryId && tx.categoryId !== categoryId) return false;
      if (authorId && tx.creatorId !== authorId) return false;
      if (fromTs !== null && tx.timestamp < fromTs) return false;
      if (toTs !== null && tx.timestamp > toTs) return false;
      return true;
    });
  });

  // ─── Paging ───
  //
  // The whole ledger lives in memory, and a long history is thousands of rows.
  // Rendering them all costs a visible freeze on every filter change, so the
  // list grows a page at a time as the user scrolls to its end.

  readonly visibleCount = signal(PAGE_SIZE);

  private readonly resetPaging = effect(() => {
    this.filter();
    this.search();
    this.categoryFilter();
    this.authorFilter();
    this.dateFrom();
    this.dateTo();
    untracked(() => this.visibleCount.set(PAGE_SIZE));
  });

  readonly visibleTransactions = computed(() =>
    this.filteredTransactions().slice(0, this.visibleCount()),
  );

  readonly hiddenCount = computed(() =>
    Math.max(0, this.filteredTransactions().length - this.visibleCount()),
  );

  showMore(): void {
    this.visibleCount.update(count => count + PAGE_SIZE);
  }

  /** Grow the list once the user is within a screenful of its end. */
  onListScroll(event: Event): void {
    const list = event.target as HTMLElement;
    const remaining = list.scrollHeight - list.scrollTop - list.clientHeight;
    if (remaining <= 200 && this.hiddenCount() > 0) this.showMore();
  }

  // ─── Formatters (template-facing) ───

  formatRub(kopecks: number): string {
    return formatKopecks(kopecks);
  }

  typeOf(tx: LedgerRow): TransactionType {
    return tx.type;
  }

  typeLabel(type: TransactionType): string {
    return txTypeLabel(type);
  }

  // ─── Edit dialog ───

  readonly showEditDialog = signal(false);
  readonly editPending = signal(false);
  readonly editError = signal('');
  private editRow: LedgerRow | null = null;
  editId = '';
  editTitle = '';
  editAmount = '';
  editType: 'expense' | 'income' = 'expense';
  editCategoryId = '';
  editFromBalance = false;
  editDate = '';

  openEdit(tx: LedgerRow): void {
    this.editRow = tx;
    this.editId = tx.id;
    this.editTitle = tx.title;
    this.editAmount = Math.abs(tx.amount / 100).toString().replace('.', ',');
    this.editType = tx.amount < 0 ? 'expense' : 'income';
    this.editCategoryId = tx.categoryId;
    // The toggle is boolean: does this operation move an account balance?
    this.editFromBalance = tx.accountId !== null;
    this.editDate = tx.date ?? '';
    this.editError.set('');
    this.editPending.set(false);
    this.showEditDialog.set(true);
  }

  closeEdit(): void {
    if (!this.editPending()) this.showEditDialog.set(false);
  }

  saveEdit(): void {
    const row = this.editRow;
    if (!row || this.editPending()) return;

    const title = this.editTitle.trim();
    const rub = parseAmount(this.editAmount);
    if (!title || rub === null || rub <= 0) {
      this.editError.set('Введите описание и положительную сумму.');
      return;
    }

    // Keeping the operation on a balance means keeping its own account; the
    // account itself is changed on the accounts page, where the currency rules
    // are visible.
    const accountId = this.editFromBalance
      ? row.accountId ?? this.accounts.defaultAccount()?.id ?? null
      : null;
    if (this.editFromBalance && accountId === null) {
      this.editError.set('Нет счёта по умолчанию — выберите его на странице счетов.');
      return;
    }

    this.editPending.set(true);
    this.editError.set('');
    this.accounts.updateTransaction(
      row.id,
      {
        version: row.version,
        title,
        amount: this.editType === 'expense' ? -rub : rub,
        categoryId: this.editCategoryId || null,
        accountId,
        occurredOn: this.editDate || row.date,
      },
      () => {
        this.editPending.set(false);
        this.showEditDialog.set(false);
        this.toast('Операция обновлена', `${title} · ${this.formatRub(Math.round(rub * 100))}`);
      },
      message => {
        this.editPending.set(false);
        this.notifications.showError('Операция не сохранена', message);
      },
    );
  }

  // ─── Delete dialog ───

  readonly showDeleteDialog = signal(false);
  /** The confirm dialog stays up until the server answers, so a refusal lands on it. */
  readonly deletePending = signal(false);
  private deleteRow: LedgerRow | null = null;
  deleteTitle = '';

  openDelete(tx: LedgerRow): void {
    this.deleteRow = tx;
    this.deleteTitle = tx.title;
    this.deletePending.set(false);
    this.showDeleteDialog.set(true);
  }

  closeDelete(): void {
    if (this.deletePending()) return;
    this.showDeleteDialog.set(false);
  }

  confirmDelete(): void {
    const row = this.deleteRow;
    if (!row || this.deletePending()) return;
    const title = row.title;
    this.deletePending.set(true);
    this.accounts.deleteTransaction(
      row.id,
      row.version,
      () => {
        this.deletePending.set(false);
        this.showDeleteDialog.set(false);
        this.toast('Операция удалена', title);
      },
      message => {
        this.deletePending.set(false);
        this.notifications.showError('Операция не удалена', message);
      },
    );
  }

  private toast(title: string, message = ''): void {
    this.notifications.showToast({ type: 'finance', title, message });
  }
}
