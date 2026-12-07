import { AuthService } from '../../../auth/data/auth.service';
import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AccountsService } from '../../data/accounts.service';
import {
  AccountScope,
  AccountTransaction,
  AccountTransactionKind,
  TransactionQuery,
} from '../../models/account.models';
import { CategoriesService } from '../../../categories/data/categories.service';
import { CurrenciesService } from '../../../money/data/currencies.service';
import { NotificationService } from '../../../notifications/data/notification.service';
import { UserService } from '../../../user/data/user.service';
import { formatRub } from '../../../money/data/money.util';
import { RUB } from '../../../money/models/money.models';
import { ConfirmDialogComponent } from '../../../../shared/ui/confirm-dialog/confirm-dialog.component';
import { SelectComponent, SelectOption } from '../../../../shared/ui/select/select.component';
import { DatePickerComponent } from '../../../../shared/ui/date-picker/date-picker.component';

import { TransactionDialogComponent } from '../transaction-dialog/transaction-dialog.component';

const PAGE_SIZE = 20;

/**
 * An empty filter means "no restriction". The select renders an empty value as
 * its placeholder and hides the clear button, so the neutral state reads as
 * "Все счета" without an X that would reset an already-neutral filter.
 */
const ANY = '';
/** The one account value the server does not take as an id. */
const OFF_LEDGER = 'none';

interface OperationRow {
  transaction: AccountTransaction;
  id: string;
  version: number;
  title: string;
  formattedAmount: string;
  icon: string;
  iconColor: string;
  kindLabel: string;
  isEditable: boolean;
  isExpense: boolean;
  rubNote: string;
  dateLabel: string;
  accountName: string;
  categoryName: string | null;
  authorName: string | null;
}

/**
 * The ledger as a filtered, paged list. Keeps its own slice of the data rather
 * than the service's full collection, and reloads when the filter, the page or
 * the service's revision changes.
 */
@Component({
  selector: 'app-operations-list',
  standalone: true,
  imports: [FormsModule, ConfirmDialogComponent, SelectComponent, DatePickerComponent, TransactionDialogComponent],
  templateUrl: './operations-list.component.html',
  styleUrl: './operations-list.component.scss',
})
export class OperationsListComponent {
  private readonly accountsService = inject(AccountsService);
  private readonly auth = inject(AuthService);
  private readonly categoriesService = inject(CategoriesService);
  private readonly currenciesService = inject(CurrenciesService);
  private readonly notifications = inject(NotificationService);
  private readonly userService = inject(UserService);

  readonly isSolo = this.userService.isSolo;
  readonly initialQuery = input<TransactionQuery>({});
  readonly editing = signal<AccountTransaction | null>(null);
  readonly error = signal('');
  private readonly initializeFilter = effect(() => {
    const query = this.initialQuery();
    this.accountFilter.set(query.withoutAccount ? OFF_LEDGER : query.accountId ?? ANY);
    this.scopeFilter.set(query.scope ?? '');
    this.categoryFilter.set(query.withoutCategory ? 'none' : query.categoryId ?? '');
    this.authorFilter.set(query.creatorId ?? '');
    this.from.set(query.from ?? '');
    this.to.set(query.to ?? '');
    this.page.set(1);
  });

  // ─── Filter ───

  readonly accountFilter = signal(ANY);
  readonly scopeFilter = signal<AccountScope | ''>('');
  readonly categoryFilter = signal('');
  readonly authorFilter = signal('');
  readonly from = signal('');
  readonly to = signal('');

  readonly page = signal(1);
  readonly pageSize = PAGE_SIZE;

  readonly hasActiveFilters = computed(() =>
    !!this.accountFilter() || !!this.scopeFilter() || !!this.categoryFilter()
    || !!this.authorFilter() || !!this.from() || !!this.to(),
  );

  readonly accountOptions = computed<SelectOption[]>(() => [
    ...[...this.accountsService.byId().values()].map(a => ({ value: a.id, label: a.name })),
    { value: OFF_LEDGER, label: 'Вне учёта' },
  ]);

  readonly scopeOptions: SelectOption[] = [
    { value: 'personal', label: 'Личные' },
    { value: 'shared', label: 'Общие' },
  ];

  /**
   * The server rejects `scope` together with `withoutAccount`, and an operation
   * outside the ledger belongs to no account and therefore to no scope — so the
   * two filters are offered one at a time rather than returning a 400.
   */
  readonly canFilterByScope = computed(() => this.accountFilter() !== OFF_LEDGER);

  readonly categoryOptions = computed<SelectOption[]>(() =>
    [{ value: 'none', label: 'Без категории' }, ...this.categoriesService.categories().map(c => ({ value: c.id, label: c.name }))],
  );

  readonly authorOptions = computed<SelectOption[]>(() =>
    this.userService.members().map(m => ({ value: m.id, label: m.name })),
  );

  /** The filter as the server takes it; the view-only values are translated here. */
  private readonly query = computed<TransactionQuery>(() => {
    const account = this.accountFilter();
    return {
      kind: this.initialQuery().kind,
      ...(account === OFF_LEDGER ? { withoutAccount: true } : {}),
      ...(account && account !== OFF_LEDGER ? { accountId: account } : {}),
      ...(this.canFilterByScope() && this.scopeFilter() ? { scope: this.scopeFilter() as AccountScope } : {}),
      ...(this.categoryFilter() === 'none' ? { withoutCategory: true } : this.categoryFilter() ? { categoryId: this.categoryFilter() } : {}),
      ...(this.authorFilter() ? { creatorId: this.authorFilter() } : {}),
      ...(this.from() ? { from: this.from() } : {}),
      ...(this.to() ? { to: this.to() } : {}),
    };
  });

  // Every filter change restarts from the first page: page 3 of the old
  // result set says nothing about the new one.
  setAccountFilter(value: string): void {
    this.accountFilter.set(value);
    // "Вне учёта" has no scope, so a scope left over from a previous choice
    // would otherwise sit in the UI describing nothing.
    if (value === OFF_LEDGER) this.scopeFilter.set('');
    this.page.set(1);
  }

  setScopeFilter(value: AccountScope | ''): void { this.scopeFilter.set(value); this.page.set(1); }
  setCategoryFilter(value: string): void { this.categoryFilter.set(value); this.page.set(1); }
  setAuthorFilter(value: string): void { this.authorFilter.set(value); this.page.set(1); }
  setFrom(value: string): void { this.from.set(value); this.page.set(1); }
  setTo(value: string): void { this.to.set(value); this.page.set(1); }

  resetFilters(): void {
    this.accountFilter.set(ANY);
    this.scopeFilter.set('');
    this.categoryFilter.set('');
    this.authorFilter.set('');
    this.from.set('');
    this.to.set('');
    this.page.set(1);
  }

  // ─── Page data ───

  private readonly items = signal<AccountTransaction[]>([]);
  readonly totalCount = signal(0);
  readonly totalPages = signal(0);
  readonly loading = signal(false);

  private readonly load = effect(onCleanup => {
    const query = this.query();
    const page = this.page();
    this.accountsService.revision();   // reload after any money change

    this.loading.set(true);
    this.error.set('');
    const request = this.accountsService.loadTransactionPage(query, page, this.pageSize, result => {
      if (result.totalPages > 0 && page > result.totalPages) {
        this.page.set(result.totalPages);
        return;
      }
      this.items.set(result.items);
      this.totalCount.set(result.totalCount);
      this.totalPages.set(result.totalPages);
      this.loading.set(false);
    }, message => { this.error.set(message); this.loading.set(false); });
    onCleanup(() => request.unsubscribe());
  });

  readonly rangeLabel = computed(() => {
    const total = this.totalCount();
    if (total === 0) return '';
    const first = (this.page() - 1) * this.pageSize + 1;
    const last = Math.min(first + this.pageSize - 1, total);
    return `${first}–${last} из ${total}`;
  });

  readonly canPrev = computed(() => this.page() > 1);
  readonly canNext = computed(() => this.page() < this.totalPages());

  prevPage(): void {
    if (this.canPrev()) this.page.update(p => p - 1);
  }

  nextPage(): void {
    if (this.canNext()) this.page.update(p => p + 1);
  }

  // ─── Rows ───

  readonly rows = computed<OperationRow[]>(() => {
    const accounts = this.accountsService.byId();
    const categories = this.categoriesService.byId();
    const members = this.userService.membersMap();
    const showAuthor = !this.isSolo();

    return this.items().map(t => {
      const account = t.accountId ? accounts.get(t.accountId) : undefined;
      const category = t.categoryId ? categories.get(t.categoryId) : undefined;
      const myId = this.auth.userId();
      const canManage = t.accountId === null ? t.creatorId === myId : !!account && !account.isArchived && (account.scope === 'shared' || account.ownerUserId === myId);
      return {
        transaction: t,
        id: t.id,
        version: t.version,
        title: t.title,
        formattedAmount: this.currenciesService.format(t.amount, t.currencyCode, 'always'),
        icon: operationIcon(t.kind, category?.icon, t.amount),
        iconColor: category?.color ?? 'var(--text-500)',
        kindLabel: kindLabel(t.kind),
        isEditable: canManage && (t.kind === 'expense' || t.kind === 'income'),
        isExpense: t.amount < 0,
        rubNote: rubNote(t),
        dateLabel: formatDate(t.occurredOn),
        accountName: t.accountId === null ? 'Вне учёта' : account?.name ?? 'Архивный счёт',
        categoryName: category?.name ?? null,
        authorName: showAuthor ? members.get(t.creatorId)?.name ?? null : null,
      };
    });
  });

  // ─── Delete ───

  readonly showDeleteDialog = signal(false);
  readonly deleteTarget = signal<OperationRow | null>(null);
  /** The confirm dialog stays up until the server answers, so a refusal lands on it. */
  readonly deletePending = signal(false);

  openDelete(row: OperationRow): void {
    this.deleteTarget.set(row);
    this.showDeleteDialog.set(true);
  }

  cancelDelete(): void {
    if (this.deletePending()) return;
    this.showDeleteDialog.set(false);
    this.deleteTarget.set(null);
  }

  confirmDelete(): void {
    const row = this.deleteTarget();
    if (!row || this.deletePending()) return;
    this.deletePending.set(true);
    this.accountsService.deleteTransaction(
      row.id,
      row.version,
      () => {
        this.deletePending.set(false);
        this.showDeleteDialog.set(false);
        this.deleteTarget.set(null);
        this.notifications.showToast({ type: 'finance', title: 'Операция удалена', message: row.title });
      },
      message => {
        this.deletePending.set(false);
        this.notifications.showError('Операция не удалена', message);
      },
    );
  }
}

function kindLabel(kind: AccountTransactionKind): string {
  switch (kind) {
    case 'transfer':   return 'Перевод';
    case 'adjustment': return 'Корректировка';
    case 'income':     return 'Доход';
    default:           return 'Расход';
  }
}

/** Service operations get their own glyph; ordinary ones fall back to the category. */
function operationIcon(kind: AccountTransactionKind, categoryIcon: string | undefined, amount: number): string {
  if (kind === 'transfer') return 'swap_horiz';
  if (kind === 'adjustment') return 'tune';
  return categoryIcon ?? (amount < 0 ? 'arrow_outward' : 'arrow_downward');
}

/** `≈ 4 500,00 ₽` for a non-RUB operation, using the rate frozen on it. */
function rubNote(t: AccountTransaction): string {
  if (t.currencyCode === RUB) return '';
  if (t.amountRub === null) return 'курс не найден';
  return `≈ ${formatRub(Math.abs(t.amountRub))}`;
}

/** `25 июля`, with the year appended once it isn't the current one. */
function formatDate(iso: string): string {
  const date = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(date.getTime())) return iso;
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric',
    month: 'long',
    ...(sameYear ? {} : { year: 'numeric' }),
  }).format(date);
}
