import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AppShellComponent } from '../../shared/ui/app-shell/app-shell.component';
import { TopbarComponent } from '../../shared/ui/topbar/topbar.component';
import { ModalOverlayComponent } from '../../shared/ui/modal-overlay/modal-overlay.component';
import { ConfirmDialogComponent } from '../../shared/ui/confirm-dialog/confirm-dialog.component';
import { SelectComponent, SelectOption } from '../../shared/ui/select/select.component';
import { DatePickerComponent } from '../../shared/ui/date-picker/date-picker.component';
import { AccountsService } from '../../features/accounts/data/accounts.service';
import { CurrenciesService } from '../../features/money/data/currencies.service';
import { formatRate, formatRateAge, formatRub, parseAmount } from '../../features/money/data/money.util';
import { CurrencyKind } from '../../features/money/models/money.models';
import { CategoriesService } from '../../features/categories/data/categories.service';
import { NotificationService } from '../../features/notifications/data/notification.service';
import { Account, AccountsTotalItem } from '../../features/accounts/models/account.models';

interface AccountRow {
  id: string;
  name: string;
  currencyCode: string;
  currencyName: string;
  kind: CurrencyKind;
  balance: number;
  convertedRub: number | null;
  rateToRub: number | null;
  nominal: number;
  rateFetchedAt: number | null;
  included: boolean;
  hasRate: boolean;
}

/** A single operation, resolved against its account and category for display. */
interface TransactionRow {
  id: string;
  title: string;
  amount: number;
  formattedAmount: string;
  isExpense: boolean;
  dateLabel: string;
  accountId: string;
  accountName: string;
  category: { name: string; icon: string; bg: string; color: string } | null;
}

@Component({
  selector: 'app-accounts-page',
  standalone: true,
  imports: [
    AppShellComponent,
    TopbarComponent,
    ModalOverlayComponent,
    ConfirmDialogComponent,
    SelectComponent,
    DatePickerComponent,
    FormsModule,
  ],
  templateUrl: './accounts-page.component.html',
  styleUrl: './accounts-page.component.scss',
})
export class AccountsPageComponent implements OnInit {
  private readonly accountsService = inject(AccountsService);
  private readonly currenciesService = inject(CurrenciesService);
  private readonly categoriesService = inject(CategoriesService);
  private readonly notifications = inject(NotificationService);

  readonly categories = this.categoriesService.categories;

  readonly title = 'Счета';

  // ─── Server state ───
  readonly currencies = this.currenciesService.currencies;
  readonly accounts = this.accountsService.accounts;
  readonly total = this.accountsService.total;
  readonly effectiveTotalRub = this.accountsService.effectiveTotalRub;
  readonly effectiveCount = this.accountsService.effectiveCount;

  // ─── Currency picker options for forms ───
  readonly currencyOptions = computed<SelectOption[]>(() =>
    this.currencies().map(c => ({
      value: c.code,
      label: `${c.code} · ${c.name}`,
    })),
  );

  /** Categories for the transaction modal — `''` = "no category". */
  readonly categorySelectOptions = computed<SelectOption[]>(() => [
    { value: '', label: 'Без категории' },
    ...this.categories().map(c => ({ value: c.id, label: c.name })),
  ]);

  // ─── Dialog state ───
  readonly showFormDialog = signal(false);
  readonly editingId = signal<string | null>(null);
  formName = '';
  formCurrencyCode = '';
  formBalance = '';

  /** Set to `true` after the first failed save attempt — turns on inline error UI. */
  readonly formAttempted = signal(false);

  /** Field-level error keys; missing keys mean "ok". Computed on-the-fly. */
  formErrors(): { name?: string; currency?: string; balance?: string } {
    const errors: { name?: string; currency?: string; balance?: string } = {};
    if (!this.formName.trim()) {
      errors.name = 'Введите название счёта';
    } else if (this.formName.trim().length > 100) {
      errors.name = 'Максимум 100 символов';
    }
    if (!this.formCurrencyCode) {
      errors.currency = 'Выберите валюту';
    }
    if (this.formBalance.trim() !== '' && parseAmount(this.formBalance) === null) {
      errors.balance = 'Сумма должна быть числом';
    }
    return errors;
  }

  readonly showDeleteDialog = signal(false);
  readonly deleteTargetId = signal<string | null>(null);
  readonly deleteTargetName = signal('');

  // ─── Derived view rows ───
  readonly rows = computed<AccountRow[]>(() => {
    const accounts = this.accounts();
    const total = this.total();
    const currencies = this.currenciesService.byCode();
    const excluded = this.accountsService.excludedIds();
    const itemsById = new Map<string, AccountsTotalItem>();
    if (total) for (const it of total.items) itemsById.set(it.id, it);

    return accounts.map(a => {
      const cur = currencies.get(a.currencyCode);
      const item = itemsById.get(a.id);
      const convertedRub = item ? item.convertedRub : null;
      return {
        id: a.id,
        name: a.name,
        currencyCode: a.currencyCode,
        currencyName: cur?.name ?? a.currencyCode,
        kind: cur?.kind ?? 'fiat',
        balance: a.balance,
        convertedRub,
        rateToRub: cur?.rateToRub ?? null,
        nominal: cur?.nominal ?? 1,
        rateFetchedAt: cur?.rateFetchedAt ?? null,
        included: !excluded.has(a.id),
        hasRate: convertedRub != null,
      };
    });
  });

  /** All-time totals breakdown for the hero card. */
  readonly summary = computed(() => {
    const rows = this.rows();
    const included = rows.filter(r => r.included && r.hasRate);
    const excluded = rows.filter(r => !r.included);
    const noRate = rows.filter(r => !r.hasRate);
    return {
      includedSum: included.reduce((s, r) => s + (r.convertedRub ?? 0), 0),
      includedCount: included.length,
      excludedSum: excluded
        .filter(r => r.hasRate)
        .reduce((s, r) => s + (r.convertedRub ?? 0), 0),
      excludedCount: excluded.length,
      noRateCount: noRate.length,
      totalAccounts: rows.length,
    };
  });

  // ─── Operations history ───

  readonly transactions = this.accountsService.transactions;

  /** Account id the history is narrowed to; `''` = all accounts. */
  readonly txAccountFilter = signal('');

  readonly txFilterOptions = computed<SelectOption[]>(() => [
    { value: '', label: 'Все счета' },
    ...this.accounts().map(a => ({ value: a.id, label: a.name })),
  ]);

  readonly transactionRows = computed<TransactionRow[]>(() => {
    const accounts = new Map(this.accounts().map(a => [a.id, a]));
    const categories = this.categoriesService.byId();
    const accountFilter = this.txAccountFilter();

    return this.transactions()
      .filter(t => !accountFilter || t.accountId === accountFilter)
      .map(t => {
        const account = accounts.get(t.accountId);
        const category = t.categoryId ? categories.get(t.categoryId) : undefined;
        const currencyCode = account?.currencyCode ?? '';
        return {
          id: t.id,
          title: t.title,
          amount: t.amount,
          formattedAmount: this.currenciesService.format(t.amount, currencyCode, 'always'),
          isExpense: t.amount < 0,
          dateLabel: this.formatTxDate(t.date),
          accountId: t.accountId,
          accountName: account?.name ?? 'Удалённый счёт',
          category: category
            ? { name: category.name, icon: category.icon, bg: category.bg, color: category.color }
            : null,
        };
      });
  });

  /** `25 июля`, with the year appended once it isn't the current one. */
  private formatTxDate(iso: string): string {
    const date = new Date(`${iso}T00:00:00`);
    if (Number.isNaN(date.getTime())) return iso;
    const sameYear = date.getFullYear() === new Date().getFullYear();
    return new Intl.DateTimeFormat('ru-RU', {
      day: 'numeric',
      month: 'long',
      ...(sameYear ? {} : { year: 'numeric' }),
    }).format(date);
  }

  // ─── Delete an operation ───

  readonly showTxDeleteDialog = signal(false);
  readonly txDeleteTarget = signal<TransactionRow | null>(null);

  openTxDelete(row: TransactionRow): void {
    this.txDeleteTarget.set(row);
    this.showTxDeleteDialog.set(true);
  }

  cancelTxDelete(): void {
    this.showTxDeleteDialog.set(false);
    this.txDeleteTarget.set(null);
  }

  confirmTxDelete(): void {
    const row = this.txDeleteTarget();
    if (!row) return;
    this.accountsService.deleteAccountTransaction(row.id);
    this.toast('Операция удалена', `${row.title} · ${row.accountName}`);
    this.cancelTxDelete();
  }

  // ─── Lifecycle ───

  ngOnInit(): void {
    this.currenciesService.load();
    this.accountsService.loadAccounts();
    this.accountsService.loadTotal();
    this.accountsService.loadAccountTransactions();
    // Needed by the transaction modal; the Finance page may already have them.
    this.categoriesService.loadOnce();
  }

  // ─── Toggle inclusion ───

  toggleIncluded(row: AccountRow): void {
    this.accountsService.toggleIncluded(row.id);
  }

  // ─── Create / edit dialog ───

  openCreate(): void {
    this.editingId.set(null);
    this.formName = '';
    // Pre-select the first currency (server should always return RUB at least).
    this.formCurrencyCode = this.currencies()[0]?.code ?? '';
    this.formBalance = '';
    this.formAttempted.set(false);
    this.showFormDialog.set(true);
  }

  openEdit(row: AccountRow): void {
    this.editingId.set(row.id);
    this.formName = row.name;
    this.formCurrencyCode = row.currencyCode;
    this.formBalance = row.balance.toString().replace('.', ',');
    this.formAttempted.set(false);
    this.showFormDialog.set(true);
  }

  closeFormDialog(): void {
    this.showFormDialog.set(false);
    this.formAttempted.set(false);
  }

  saveForm(): void {
    const errors = this.formErrors();
    if (Object.keys(errors).length > 0) {
      // Surface inline errors and bail. The button itself is not disabled
      // because we want the user to discover what's wrong by clicking.
      this.formAttempted.set(true);
      return;
    }

    const name = this.formName.trim();
    const balance = parseAmount(this.formBalance) ?? 0;

    const editingId = this.editingId();
    if (editingId) {
      this.accountsService.updateAccount(editingId, {
        name,
        currencyCode: this.formCurrencyCode,
        balance,
      });
      this.toast('Счёт обновлён', `${name} · ${this.formCurrencyCode}`);
    } else {
      this.accountsService.createAccount(
        { name, currencyCode: this.formCurrencyCode, balance },
        (created) => this.toast('Счёт создан', `${created.name} · ${created.currencyCode}`),
      );
    }
    this.closeFormDialog();
  }

  // ─── Delete dialog ───

  openDelete(row: AccountRow): void {
    this.deleteTargetId.set(row.id);
    this.deleteTargetName.set(row.name);
    this.showDeleteDialog.set(true);
  }

  cancelDelete(): void {
    this.showDeleteDialog.set(false);
    this.deleteTargetId.set(null);
  }

  confirmDelete(): void {
    const id = this.deleteTargetId();
    const name = this.deleteTargetName();
    if (!id) return;
    this.accountsService.deleteAccount(id);
    this.toast('Счёт удалён', name);
    this.cancelDelete();
  }

  // ─── Transaction dialog (always `fromBalance: false`; account is required) ───
  readonly showTxDialog = signal(false);
  readonly txAttempted = signal(false);
  txTitle = '';
  txAmount = '';
  txType: 'expense' | 'income' = 'expense';
  txCategoryId = '';
  txAccountId = '';
  txDate = '';

  /** Returns " · USD" (etc.) for the amount label so the user sees the currency. */
  txAmountCurrencyHint(): string {
    const a = this.accounts().find(x => x.id === this.txAccountId);
    return a ? ` · ${a.currencyCode}` : '';
  }

  txErrors(): { title?: string; amount?: string; account?: string } {
    const errors: { title?: string; amount?: string; account?: string } = {};
    if (!this.txTitle.trim()) errors.title = 'Введите описание';
    const v = parseAmount(this.txAmount);
    if (v === null || v <= 0) errors.amount = 'Введите сумму больше нуля';
    if (!this.txAccountId) errors.account = 'Выберите счёт';
    return errors;
  }

  openTxDialog(presetAccountId?: string): void {
    this.txTitle = '';
    this.txAmount = '';
    this.txType = 'expense';
    this.txCategoryId = '';
    this.txAccountId = presetAccountId ?? this.accounts()[0]?.id ?? '';
    this.txDate = '';
    this.txAttempted.set(false);
    this.showTxDialog.set(true);
  }

  closeTxDialog(): void {
    this.showTxDialog.set(false);
    this.txAttempted.set(false);
  }

  saveTransaction(): void {
    const errors = this.txErrors();
    if (Object.keys(errors).length > 0) {
      this.txAttempted.set(true);
      return;
    }

    const title = this.txTitle.trim();
    // Amount is in the account's native currency (decimal — NOT kopecks).
    // Crypto needs sub-cent precision, so we keep the parsed float as-is.
    const value = parseAmount(this.txAmount) ?? 0;
    const signed = this.txType === 'expense' ? -Math.abs(value) : Math.abs(value);

    const account = this.accounts().find(a => a.id === this.txAccountId);

    this.accountsService.createAccountTransaction(
      {
        accountId: this.txAccountId,
        title,
        amount: signed,
        categoryId: this.txCategoryId || null,
        // Server expects an ISO datetime or `null` for "now".
        date: this.txDate ? new Date(`${this.txDate}T00:00:00`).toISOString() : null,
      },
      (created) => {
        const accName = account?.name ?? '';
        const cur = account?.currencyCode ?? '';
        this.toast(
          created.amount < 0 ? 'Расход добавлен' : 'Доход добавлен',
          `${created.title} · ${this.formatBalance(Math.abs(created.amount), cur)} · ${accName}`,
        );
      },
    );
    this.closeTxDialog();
  }

  // ─── Formatters (template-facing thin wrappers over features/money) ───

  formatBalance(value: number, currencyCode: string): string {
    return this.currenciesService.format(value, currencyCode);
  }

  formatRub(value: number): string {
    return formatRub(value);
  }

  formatRateAgeNote(ts: number | null): string {
    return formatRateAge(ts);
  }

  formatRate(row: AccountRow): string {
    return formatRate(row.currencyCode, row.rateToRub, row.nominal);
  }

  private toast(title: string, message = ''): void {
    this.notifications.showToast({ type: 'finance', title, message });
  }
}
