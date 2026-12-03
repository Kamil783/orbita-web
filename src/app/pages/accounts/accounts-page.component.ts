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
import { CurrencyKind, RUB } from '../../features/money/models/money.models';
import { CategoriesService } from '../../features/categories/data/categories.service';
import { NotificationService } from '../../features/notifications/data/notification.service';
import { UserService } from '../../features/user/data/user.service';
import { Account, AccountScope, AccountsTotalItem } from '../../features/accounts/models/account.models';
import { OperationsListComponent } from '../../features/accounts/ui/operations-list/operations-list.component';
import { AccountsAnalyticsComponent } from '../../features/accounts/ui/accounts-analytics/accounts-analytics.component';

/** `''` in the account pickers means "вне учёта" — an operation with no account. */
const OFF_LEDGER = '';

interface AccountRow {
  id: string;
  name: string;
  currencyCode: string;
  currencyName: string;
  kind: CurrencyKind;
  balance: number;
  openingBalance: number;
  convertedRub: number | null;
  rateToRub: number | null;
  nominal: number;
  rateFetchedAt: number | null;
  includeInTotal: boolean;
  isArchived: boolean;
  scope: AccountScope;
  /** `false` for a personal account of another member: read-only for us. */
  canManage: boolean;
  isDefault: boolean;
  hasRate: boolean;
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
    OperationsListComponent,
    AccountsAnalyticsComponent,
  ],
  templateUrl: './accounts-page.component.html',
  styleUrl: './accounts-page.component.scss',
})
export class AccountsPageComponent implements OnInit {
  private readonly accountsService = inject(AccountsService);
  private readonly currenciesService = inject(CurrenciesService);
  private readonly categoriesService = inject(CategoriesService);
  private readonly notifications = inject(NotificationService);
  private readonly userService = inject(UserService);

  readonly categories = this.categoriesService.categories;
  readonly title = 'Счета';

  /** A one-person team has nothing to share — the scope picker stays hidden. */
  readonly isSolo = this.userService.isSolo;

  // ─── Server state ───
  readonly currencies = this.currenciesService.currencies;
  readonly accounts = this.accountsService.accounts;
  readonly total = this.accountsService.total;
  readonly totalRub = this.accountsService.totalRub;
  readonly countedIn = this.accountsService.countedIn;
  readonly defaultAccount = this.accountsService.defaultAccount;
  readonly includeArchived = this.accountsService.includeArchived;

  // ─── Pickers ───

  readonly currencyOptions = computed<SelectOption[]>(() =>
    this.currencies().map(c => ({ value: c.code, label: `${c.code} · ${c.name}` })),
  );

  readonly scopeOptions: SelectOption[] = [
    { value: 'personal', label: 'Личный — только мой' },
    { value: 'shared', label: 'Общий — для всей команды' },
  ];

  /** Categories for the operation dialog — `''` = "no category". */
  readonly categorySelectOptions = computed<SelectOption[]>(() => [
    { value: '', label: 'Без категории' },
    ...this.categories().map(c => ({ value: c.id, label: c.name })),
  ]);

  /** Accounts available for posting, plus the off-ledger option. */
  readonly txAccountOptions = computed<SelectOption[]>(() => [
    ...this.accountsService.postable().map(a => ({ value: a.id, label: `${a.name} · ${a.currencyCode}` })),
    { value: OFF_LEDGER, label: 'Вне учёта — только записать трату' },
  ]);

  readonly transferAccountOptions = computed<SelectOption[]>(() =>
    this.accountsService.postable().map(a => ({ value: a.id, label: `${a.name} · ${a.currencyCode}` })),
  );

  // ─── Derived view rows ───

  /**
   * Our own user id, which the API never hands over directly. The default
   * account belongs to the caller, so when it is a personal one its owner is
   * us. Falls back to `null` for a shared default — then we let the server
   * answer 403 instead of guessing.
   */
  private readonly myUserId = computed(() => {
    const account = this.defaultAccount();
    return account?.scope === 'personal' ? account.ownerUserId : null;
  });

  readonly rows = computed<AccountRow[]>(() => {
    const accounts = this.accounts();
    const total = this.total();
    const currencies = this.currenciesService.byCode();
    const defaultId = this.defaultAccount()?.id ?? null;
    const myId = this.myUserId();
    const itemsById = new Map<string, AccountsTotalItem>();
    if (total) for (const it of total.items) itemsById.set(it.id, it);

    return accounts.map(a => {
      const cur = currencies.get(a.currencyCode);
      const convertedRub = itemsById.get(a.id)?.convertedRub ?? null;
      return {
        id: a.id,
        name: a.name,
        currencyCode: a.currencyCode,
        currencyName: cur?.name ?? a.currencyCode,
        kind: cur?.kind ?? 'fiat',
        balance: a.balance,
        openingBalance: a.openingBalance,
        convertedRub,
        rateToRub: cur?.rateToRub ?? null,
        nominal: cur?.nominal ?? 1,
        rateFetchedAt: cur?.rateFetchedAt ?? null,
        includeInTotal: a.includeInTotal,
        isArchived: a.isArchived,
        scope: a.scope,
        canManage: a.scope === 'shared' || !myId || a.ownerUserId === myId,
        isDefault: a.id === defaultId,
        hasRate: convertedRub != null,
      };
    });
  });

  /** All-time totals breakdown for the hero card. */
  readonly summary = computed(() => {
    const rows = this.rows();
    const active = rows.filter(r => !r.isArchived);
    const excluded = active.filter(r => !r.includeInTotal && r.hasRate);
    return {
      includedCount: this.countedIn(),
      excludedSum: excluded.reduce((s, r) => s + (r.convertedRub ?? 0), 0),
      excludedCount: active.filter(r => !r.includeInTotal).length,
      noRateCount: active.filter(r => !r.hasRate).length,
      archivedCount: rows.filter(r => r.isArchived).length,
      totalAccounts: active.length,
    };
  });

  // ─── Lifecycle ───

  ngOnInit(): void {
    this.currenciesService.load();
    this.accountsService.loadAccounts();
    this.accountsService.loadTotal();
    this.accountsService.loadDefaultAccount();
    // Needed by the operation dialog and the category filter.
    this.categoriesService.loadOnce();
    // Needed by the "кто внёс" filter; skipped when already loaded.
    if (this.userService.members().length === 0) this.userService.loadMembers();
  }

  // ─── Account flags ───

  toggleIncludeInTotal(row: AccountRow): void {
    this.accountsService.updateAccount(
      row.id,
      { includeInTotal: !row.includeInTotal },
      message => this.toast('Не удалось изменить счёт', message),
    );
  }

  toggleArchived(includeArchived: boolean): void {
    this.accountsService.setIncludeArchived(includeArchived);
  }

  makeDefault(row: AccountRow): void {
    this.accountsService.setDefaultAccount(
      row.id,
      message => this.toast('Не удалось сделать основным', message),
    );
  }

  // ─── Create / edit dialog ───

  readonly showFormDialog = signal(false);
  readonly editingId = signal<string | null>(null);
  formName = '';
  formCurrencyCode = '';
  formBalance = '';
  formScope: AccountScope = 'personal';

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

  openCreate(): void {
    this.editingId.set(null);
    this.formName = '';
    // Pre-select RUB when the dictionary has it, otherwise the first currency.
    this.formCurrencyCode = this.currencies().some(c => c.code === RUB)
      ? RUB
      : this.currencies()[0]?.code ?? '';
    this.formBalance = '';
    this.formScope = 'personal';
    this.formAttempted.set(false);
    this.showFormDialog.set(true);
  }

  openEdit(row: AccountRow): void {
    this.editingId.set(row.id);
    this.formName = row.name;
    this.formCurrencyCode = row.currencyCode;
    this.formBalance = '';
    this.formScope = row.scope;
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
    const editingId = this.editingId();

    if (editingId) {
      // Only the name is editable: the currency is immutable after creation and
      // the balance moves through adjustments.
      this.accountsService.updateAccount(
        editingId,
        { name },
        message => this.toast('Не удалось обновить счёт', message),
        updated => this.toast('Счёт обновлён', updated.name),
      );
    } else {
      this.accountsService.createAccount(
        {
          name,
          currencyCode: this.formCurrencyCode,
          balance: parseAmount(this.formBalance) ?? 0,
          scope: this.isSolo() ? 'personal' : this.formScope,
        },
        created => this.toast('Счёт создан', `${created.name} · ${created.currencyCode}`),
      );
    }
    this.closeFormDialog();
  }

  // ─── Delete / archive ───

  readonly showDeleteDialog = signal(false);
  readonly deleteTarget = signal<AccountRow | null>(null);

  openDelete(row: AccountRow): void {
    this.deleteTarget.set(row);
    this.showDeleteDialog.set(true);
  }

  cancelDelete(): void {
    this.showDeleteDialog.set(false);
    this.deleteTarget.set(null);
  }

  confirmDelete(): void {
    const row = this.deleteTarget();
    if (!row) return;
    this.accountsService.deleteAccount(row.id, message =>
      this.toast('Счёт не удалён', message));
    this.cancelDelete();
  }

  readonly showArchiveDialog = signal(false);
  readonly archiveTarget = signal<AccountRow | null>(null);

  openArchive(row: AccountRow): void {
    this.archiveTarget.set(row);
    this.showArchiveDialog.set(true);
  }

  cancelArchive(): void {
    this.showArchiveDialog.set(false);
    this.archiveTarget.set(null);
  }

  confirmArchive(): void {
    const row = this.archiveTarget();
    if (!row) return;
    this.accountsService.updateAccount(
      row.id,
      { isArchived: true },
      message => this.toast('Счёт не заархивирован', message),
      () => this.toast('Счёт в архиве', row.name),
    );
    this.cancelArchive();
  }

  restore(row: AccountRow): void {
    this.accountsService.updateAccount(row.id, { isArchived: false }, message =>
      this.toast('Не удалось вернуть счёт', message));
  }

  // ─── Operation dialog ───

  readonly showTxDialog = signal(false);
  readonly txAttempted = signal(false);
  txTitle = '';
  txAmount = '';
  txDirection: 'expense' | 'income' = 'expense';
  txCategoryId = '';
  txAccountId = '';
  txDate = '';

  /** Returns " · USD" (etc.) for the amount label so the user sees the currency. */
  txAmountCurrencyHint(): string {
    const account = this.accountsService.byId().get(this.txAccountId);
    return ` · ${account?.currencyCode ?? RUB}`;
  }

  txErrors(): { title?: string; amount?: string } {
    const errors: { title?: string; amount?: string } = {};
    if (!this.txTitle.trim()) errors.title = 'Введите описание';
    const value = parseAmount(this.txAmount);
    if (value === null || value <= 0) errors.amount = 'Введите сумму больше нуля';
    return errors;
  }

  openTxDialog(presetAccountId?: string): void {
    this.txTitle = '';
    this.txAmount = '';
    this.txDirection = 'expense';
    this.txCategoryId = '';
    this.txAccountId = presetAccountId
      ?? this.defaultAccount()?.id
      ?? this.accountsService.postable()[0]?.id
      ?? OFF_LEDGER;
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
    // Amount is in the account's own currency (decimal, NOT kopecks).
    // Crypto needs sub-cent precision, so the parsed value is kept as-is.
    const value = parseAmount(this.txAmount) ?? 0;
    const signed = this.txDirection === 'expense' ? -Math.abs(value) : Math.abs(value);
    const accountId = this.txAccountId || null;
    const account = accountId ? this.accountsService.byId().get(accountId) : undefined;

    this.accountsService.createTransaction(
      {
        accountId,
        // The server derives it from the account; without one it is required.
        ...(accountId ? {} : { currencyCode: RUB }),
        title,
        amount: signed,
        categoryId: this.txCategoryId || null,
        occurredOn: this.txDate || null,
      },
      created => {
        const where = account ? account.name : 'вне учёта';
        this.toast(
          created.amount < 0 ? 'Расход добавлен' : 'Доход добавлен',
          `${created.title} · ${this.formatMoney(Math.abs(created.amount), created.currencyCode)} · ${where}`,
        );
      },
      message => this.toast('Операция не создана', message),
    );
    this.closeTxDialog();
  }

  // ─── Adjustment dialog ───

  readonly showAdjustDialog = signal(false);
  readonly adjustTarget = signal<AccountRow | null>(null);
  readonly adjustAttempted = signal(false);
  adjustAmount = '';
  adjustTitle = '';
  adjustDate = '';

  /** What the balance becomes if the typed delta is applied. */
  readonly adjustPreview = computed(() => {
    const row = this.adjustTarget();
    const delta = parseAmount(this.adjustAmount);
    if (!row || delta === null || delta === 0) return null;
    return this.formatMoney(row.balance + delta, row.currencyCode);
  });

  adjustErrors(): { amount?: string } {
    const value = parseAmount(this.adjustAmount);
    if (value === null) return { amount: 'Введите сумму' };
    if (value === 0) return { amount: 'Поправка не может быть нулевой' };
    return {};
  }

  openAdjust(row: AccountRow): void {
    this.adjustTarget.set(row);
    this.adjustAmount = '';
    this.adjustTitle = '';
    this.adjustDate = '';
    this.adjustAttempted.set(false);
    this.showAdjustDialog.set(true);
  }

  closeAdjustDialog(): void {
    this.showAdjustDialog.set(false);
    this.adjustAttempted.set(false);
    this.adjustTarget.set(null);
  }

  saveAdjust(): void {
    const row = this.adjustTarget();
    if (!row) return;
    if (Object.keys(this.adjustErrors()).length > 0) {
      this.adjustAttempted.set(true);
      return;
    }

    const amount = parseAmount(this.adjustAmount) ?? 0;
    const title = this.adjustTitle.trim() || 'Корректировка остатка';

    this.accountsService.createAdjustment(
      row.id,
      { title, amount, occurredOn: this.adjustDate || null },
      () => this.toast(
        'Остаток поправлен',
        `${row.name} · ${this.formatMoney(amount, row.currencyCode, 'always')}`,
      ),
      message => this.toast('Поправка не применена', message),
    );
    this.closeAdjustDialog();
  }

  // ─── Transfer dialog ───

  readonly showTransferDialog = signal(false);
  readonly transferAttempted = signal(false);
  transferFromId = '';
  transferToId = '';
  transferFromAmount = '';
  transferToAmount = '';
  transferTitle = '';
  transferDate = '';

  private transferAccount(id: string): Account | undefined {
    return this.accountsService.byId().get(id);
  }

  /** `true` when both sides share a currency, so one amount is enough. */
  readonly transferSameCurrency = computed(() => {
    const from = this.accountsService.byId().get(this.transferFromId);
    const to = this.accountsService.byId().get(this.transferToId);
    return !!from && !!to && from.currencyCode === to.currencyCode;
  });

  transferFromHint(): string {
    return ` · ${this.transferAccount(this.transferFromId)?.currencyCode ?? ''}`;
  }

  transferToHint(): string {
    return ` · ${this.transferAccount(this.transferToId)?.currencyCode ?? ''}`;
  }

  transferErrors(): { from?: string; to?: string; fromAmount?: string; toAmount?: string; title?: string } {
    const errors: { from?: string; to?: string; fromAmount?: string; toAmount?: string; title?: string } = {};
    if (!this.transferFromId) errors.from = 'Выберите счёт списания';
    if (!this.transferToId) errors.to = 'Выберите счёт зачисления';
    if (this.transferFromId && this.transferFromId === this.transferToId) {
      errors.to = 'Счета должны быть разными';
    }
    if (!this.transferTitle.trim()) errors.title = 'Введите описание';
    const from = parseAmount(this.transferFromAmount);
    if (from === null || from <= 0) errors.fromAmount = 'Введите сумму больше нуля';
    if (!this.transferSameCurrency()) {
      const to = parseAmount(this.transferToAmount);
      if (to === null || to <= 0) errors.toAmount = 'Введите сумму зачисления';
    }
    return errors;
  }

  openTransfer(presetFromId?: string): void {
    const postable = this.accountsService.postable();
    this.transferFromId = presetFromId ?? postable[0]?.id ?? '';
    this.transferToId = postable.find(a => a.id !== this.transferFromId)?.id ?? '';
    this.transferFromAmount = '';
    this.transferToAmount = '';
    this.transferTitle = '';
    this.transferDate = '';
    this.transferAttempted.set(false);
    this.showTransferDialog.set(true);
  }

  closeTransferDialog(): void {
    this.showTransferDialog.set(false);
    this.transferAttempted.set(false);
  }

  saveTransfer(): void {
    if (Object.keys(this.transferErrors()).length > 0) {
      this.transferAttempted.set(true);
      return;
    }

    const fromAmount = parseAmount(this.transferFromAmount) ?? 0;
    // Within one currency the server demands equal amounts — send the same value
    // rather than asking the user to type it twice.
    const toAmount = this.transferSameCurrency()
      ? fromAmount
      : parseAmount(this.transferToAmount) ?? 0;
    const from = this.transferAccount(this.transferFromId);
    const to = this.transferAccount(this.transferToId);

    this.accountsService.createTransfer(
      {
        fromAccountId: this.transferFromId,
        toAccountId: this.transferToId,
        fromAmount,
        toAmount,
        title: this.transferTitle.trim(),
        occurredOn: this.transferDate || null,
      },
      () => this.toast(
        'Перевод выполнен',
        `${from?.name ?? ''} → ${to?.name ?? ''} · ${this.formatMoney(fromAmount, from?.currencyCode ?? RUB)}`,
      ),
      message => this.toast('Перевод не выполнен', message),
    );
    this.closeTransferDialog();
  }

  // ─── Formatters (template-facing thin wrappers over features/money) ───

  formatMoney(value: number, currencyCode: string, sign: 'auto' | 'always' = 'auto'): string {
    return this.currenciesService.format(value, currencyCode, sign);
  }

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

  scopeLabel(scope: AccountScope): string {
    return scope === 'shared' ? 'Общий' : 'Личный';
  }

  private toast(title: string, message = ''): void {
    this.notifications.showToast({ type: 'finance', title, message });
  }
}
