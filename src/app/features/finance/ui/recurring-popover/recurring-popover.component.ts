import { Component, ElementRef, HostListener, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { FinanceService } from '../../data/finance.service';
import { RecurringPayment } from '../../models/finance.models';
import { NotificationService } from '../../../notifications/data/notification.service';
import { formatKopecks, parseAmount, rubToKopecks } from '../../../money/data/money.util';

/**
 * Mandatory monthly payments: the action-bar trigger plus the popover it opens.
 *
 * Owns the trigger so the outside-click dismissal can measure against its own
 * host element instead of leaking a `@ViewChild` into the page.
 */
@Component({
  selector: 'app-recurring-popover',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './recurring-popover.component.html',
  styleUrl: './recurring-popover.component.scss',
})
export class RecurringPopoverComponent {
  private readonly financeService = inject(FinanceService);
  private readonly notifications = inject(NotificationService);
  private readonly host = inject(ElementRef<HTMLElement>);

  readonly open = signal(false);
  readonly editingId = signal<string | null>(null);

  titleInput = '';
  amountInput = '';
  dayInput = '';

  private readonly payments = this.financeService.recurringPayments;

  readonly sortedPayments = computed(() =>
    [...this.payments()].sort((a, b) => a.dayOfMonth - b.dayOfMonth),
  );

  readonly total = computed(() =>
    this.payments().reduce((sum, p) => sum + p.amount, 0),
  );

  formatRub(kopecks: number): string {
    return formatKopecks(kopecks);
  }

  // ─── Open / close ───

  toggle(event: MouseEvent): void {
    event.stopPropagation();
    this.open.update(v => !v);
    if (!this.open()) this.cancelEdit();
  }

  close(): void {
    this.open.set(false);
    this.cancelEdit();
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    if (!this.open()) return;
    if (!this.host.nativeElement.contains(event.target as Node)) this.close();
  }

  // ─── Form ───

  startEdit(payment: RecurringPayment): void {
    this.editingId.set(payment.id);
    this.titleInput = payment.title;
    this.amountInput = (payment.amount / 100).toString();
    this.dayInput = payment.dayOfMonth.toString();
  }

  cancelEdit(): void {
    this.editingId.set(null);
    this.titleInput = '';
    this.amountInput = '';
    this.dayInput = '';
  }

  submit(): void {
    const title = this.titleInput.trim();
    const amountRub = parseAmount(this.amountInput);
    const day = parseInt(this.dayInput, 10);

    if (!title || amountRub === null || amountRub <= 0) return;
    if (!Number.isInteger(day) || day < 1 || day > 31) return;

    const dto = { title, amount: rubToKopecks(amountRub), dayOfMonth: day };
    const editingId = this.editingId();

    if (editingId) {
      this.financeService.updateRecurringPayment(editingId, dto);
      this.toast('Платёж обновлён', `${title} · ${day}-го числа`);
    } else {
      this.financeService.createRecurringPayment(dto);
      this.toast('Платёж добавлен', `${title} · ${day}-го числа`);
    }

    this.cancelEdit();
  }

  remove(id: string, event: MouseEvent): void {
    event.stopPropagation();
    const removed = this.payments().find(p => p.id === id);
    this.financeService.deleteRecurringPayment(id);
    if (this.editingId() === id) this.cancelEdit();
    this.toast('Платёж удалён', removed?.title ?? '');
  }

  private toast(title: string, message = ''): void {
    this.notifications.showToast({ type: 'finance', title, message });
  }
}
