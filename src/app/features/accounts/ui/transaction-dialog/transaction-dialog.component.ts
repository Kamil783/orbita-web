import { AuthService } from '../../../auth/data/auth.service';
import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AccountsService } from '../../data/accounts.service';
import { AccountTransaction } from '../../models/account.models';
import { CategoriesService } from '../../../categories/data/categories.service';
import { CurrenciesService } from '../../../money/data/currencies.service';
import { NotificationService } from '../../../notifications/data/notification.service';
import { parseAmount } from '../../../money/data/money.util';
import { ModalOverlayComponent } from '../../../../shared/ui/modal-overlay/modal-overlay.component';
import { SelectComponent, SelectOption } from '../../../../shared/ui/select/select.component';
import { DatePickerComponent } from '../../../../shared/ui/date-picker/date-picker.component';

@Component({
  selector: 'app-transaction-dialog',
  standalone: true,
  imports: [FormsModule, ModalOverlayComponent, SelectComponent, DatePickerComponent],
  templateUrl: './transaction-dialog.component.html',
  styleUrl: './transaction-dialog.component.scss',
})
export class TransactionDialogComponent {
  private readonly accounts = inject(AccountsService);
  private readonly auth = inject(AuthService);
  private readonly categories = inject(CategoriesService);
  private readonly currencies = inject(CurrenciesService);
  private readonly notifications = inject(NotificationService);

  readonly transaction = input<AccountTransaction | null>(null);
  readonly presetAccountId = input<string | null>(null);
  readonly closed = output<void>();
  readonly pending = signal(false);
  /** Проверка формы — показывается в самом диалоге, рядом с полями. */
  readonly error = signal('');
  title = '';
  amount = '';
  direction: 'expense' | 'income' = 'expense';
  accountId = 'none';
  currencyCode = 'RUB';
  categoryId = '';
  occurredOn = '';

  private readonly initialize = effect(() => {
    const transaction = this.transaction();
    const preset = this.presetAccountId();
    untracked(() => {
      this.title = transaction?.title ?? '';
      this.amount = transaction ? String(Math.abs(transaction.amount)) : '';
      this.direction = transaction && transaction.amount > 0 ? 'income' : 'expense';
      this.accountId = transaction ? transaction.accountId ?? 'none'
        : preset ?? this.accounts.defaultAccount()?.id ?? this.accounts.postable().find(a => this.canManage(a.ownerUserId, a.scope))?.id ?? 'none';
      this.currencyCode = transaction?.currencyCode ?? 'RUB';
      this.categoryId = transaction?.categoryId ?? '';
      this.occurredOn = transaction?.occurredOn ?? '';
      this.error.set('');
    });
  });

  private canManage(owner: string | null, scope: string): boolean {
    return scope === 'shared' || owner === this.auth.userId();
  }

  readonly accountOptions = computed<SelectOption[]>(() => {
    const transaction = this.transaction();
    const myId = this.auth.userId();
    const options = this.accounts.postable()
      .filter(a => this.canManage(a.ownerUserId, a.scope) && (!transaction || a.currencyCode === transaction.currencyCode))
      .map(a => ({ value: a.id, label: `${a.name} · ${a.currencyCode}` }));
    if (!transaction || transaction.creatorId === myId)
      options.push({ value: 'none', label: 'Без счёта' });
    return options;
  });
  readonly categoryOptions = computed<SelectOption[]>(() =>
    this.categories.categories().map(c => ({ value: c.id, label: c.name })));
  readonly currencyOptions = computed<SelectOption[]>(() =>
    this.currencies.currencies().map(c => ({ value: c.code, label: c.code })));

  selectedCurrency(): string {
    return this.accounts.byId().get(this.accountId)?.currencyCode ?? this.currencyCode;
  }

  close(): void { if (!this.pending()) this.closed.emit(); }

  save(): void {
    if (this.pending()) return;
    const amount = parseAmount(this.amount);
    if (!this.title.trim() || amount === null || amount <= 0) {
      this.error.set('Введите описание и положительную сумму.');
      return;
    }
    if (!this.accountOptions().some(a => a.value === this.accountId)) {
      this.error.set('Выберите доступный счёт.');
      return;
    }
    this.pending.set(true);
    this.error.set('');
    // Отказ сервера — обычное уведомление приложения: его текст объясняет не
    // форму, а права и состояние данных, и внутри диалога читался плохо.
    const failed = this.transaction() ? 'Операция не сохранена' : 'Операция не добавлена';
    const onError = (message: string) => {
      this.pending.set(false);
      this.notifications.showError(failed, message);
    };
    const onSuccess = () => {
      this.pending.set(false);
      this.notifications.showToast({ type: 'finance', title: this.transaction() ? 'Операция обновлена' : 'Операция добавлена', message: this.title.trim() });
      this.closed.emit();
    };
    const signed = this.direction === 'expense' ? -amount : amount;
    const transaction = this.transaction();
    if (transaction) {
      this.accounts.updateTransaction(transaction.id, {
        version: transaction.version,
        accountId: this.accountId === 'none' ? null : this.accountId,
        title: this.title.trim(), amount: signed, categoryId: this.categoryId || null,
        occurredOn: this.occurredOn || transaction.occurredOn,
      }, onSuccess, onError);
    } else {
      this.accounts.createTransaction({
        accountId: this.accountId === 'none' ? null : this.accountId,
        currencyCode: this.selectedCurrency(), title: this.title.trim(), amount: signed,
        categoryId: this.categoryId || null, occurredOn: this.occurredOn || null,
      }, onSuccess, onError);
    }
  }
}
