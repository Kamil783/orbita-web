import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { FinanceService } from '../../data/finance.service';
import { SavingsGoal } from '../../models/finance.models';
import { NotificationService } from '../../../notifications/data/notification.service';
import { formatKopecks, parsePositiveKopecks } from '../../../money/data/money.util';
import { ModalOverlayComponent } from '../../../../shared/ui/modal-overlay/modal-overlay.component';

/**
 * Savings goals: the card grid plus every per-goal dialog (top up, withdraw,
 * edit, close).
 *
 * Creating a goal is NOT here — the page's "Новая цель" dialog is a shared
 * entry point that also creates shopping lists, so it stays with the page
 * until that dialog is split in two.
 */
@Component({
  selector: 'app-savings-goals',
  standalone: true,
  imports: [FormsModule, ModalOverlayComponent],
  templateUrl: './savings-goals.component.html',
  styleUrl: './savings-goals.component.scss',
})
export class SavingsGoalsComponent {
  private readonly financeService = inject(FinanceService);
  private readonly notifications = inject(NotificationService);

  readonly goals = this.financeService.savingsGoals;

  formatRub(kopecks: number): string {
    return formatKopecks(kopecks);
  }

  percent(goal: SavingsGoal): number {
    if (goal.target <= 0) return 0;
    return Math.min(100, Math.round((goal.current / goal.target) * 100));
  }

  remaining(goal: SavingsGoal): number {
    return Math.max(0, goal.target - goal.current);
  }

  // ─── Top up ───

  readonly showFundDialog = signal(false);
  fundId = '';
  fundName = '';
  fundAmount = '';

  openFund(goal: SavingsGoal): void {
    this.fundId = goal.id;
    this.fundName = goal.name;
    this.fundAmount = '';
    this.showFundDialog.set(true);
  }

  saveFund(): void {
    const kopecks = parsePositiveKopecks(this.fundAmount);
    if (kopecks === null) return;
    this.financeService.fundSavingsGoal(this.fundId, kopecks);
    this.toast('Пополнено', `${this.fundName} · ${this.formatRub(kopecks)}`);
    this.showFundDialog.set(false);
  }

  // ─── Withdraw ───

  readonly showWithdrawDialog = signal(false);
  withdrawId = '';
  withdrawName = '';
  withdrawMax = 0;
  withdrawAmount = '';

  openWithdraw(goal: SavingsGoal): void {
    this.withdrawId = goal.id;
    this.withdrawName = goal.name;
    this.withdrawMax = goal.current;
    this.withdrawAmount = '';
    this.showWithdrawDialog.set(true);
  }

  saveWithdraw(): void {
    const kopecks = parsePositiveKopecks(this.withdrawAmount);
    if (kopecks === null) return;
    const clamped = Math.min(kopecks, this.withdrawMax);
    if (clamped <= 0) return;
    this.financeService.withdrawSavingsGoal(this.withdrawId, clamped);
    this.toast('Снято с цели', `${this.withdrawName} · ${this.formatRub(clamped)}`);
    this.showWithdrawDialog.set(false);
  }

  // ─── Edit ───

  readonly showEditDialog = signal(false);
  editId = '';
  editName = '';
  editTarget = '';

  openEdit(goal: SavingsGoal): void {
    this.editId = goal.id;
    this.editName = goal.name;
    this.editTarget = (goal.target / 100).toString().replace('.', ',');
    this.showEditDialog.set(true);
  }

  saveEdit(): void {
    const name = this.editName.trim();
    if (!name) return;
    const target = parsePositiveKopecks(this.editTarget);
    if (target === null) return;
    this.financeService.updateSavingsGoal(this.editId, { name, target });
    this.toast('Цель обновлена', name);
    this.showEditDialog.set(false);
  }

  // ─── Close (delete) ───

  readonly showDeleteDialog = signal(false);
  deleteId = '';
  deleteName = '';
  readonly deletePending = signal(false);
  readonly deleteError = signal('');

  openDelete(goal: SavingsGoal): void {
    this.deleteId = goal.id;
    this.deleteName = goal.name;
    this.deleteError.set('');
    this.showDeleteDialog.set(true);
  }

  confirmDelete(): void {
    if (this.deletePending()) return;
    const name = this.deleteName;
    this.deletePending.set(true);
    this.deleteError.set('');
    this.financeService.deleteSavingsGoal(this.deleteId, () => {
      this.deletePending.set(false);
      this.toast('Цель закрыта', name);
      this.showDeleteDialog.set(false);
    }, message => {
      this.deletePending.set(false);
      this.deleteError.set(message);
    });
  }

  private toast(title: string, message = ''): void {
    this.notifications.showToast({ type: 'finance', title, message });
  }
}
