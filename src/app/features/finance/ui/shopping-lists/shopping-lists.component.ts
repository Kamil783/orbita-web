import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CdkDropList, CdkDrag, CdkDragHandle, CdkDragDrop, moveItemInArray } from '@angular/cdk/drag-drop';
import { FinanceService } from '../../data/finance.service';
import { ShoppingList, ShoppingListItem } from '../../models/finance.models';
import { NotificationService } from '../../../notifications/data/notification.service';
import { UserService } from '../../../user/data/user.service';
import { formatKopecks, parsePositiveKopecks } from '../../../money/data/money.util';
import { ModalOverlayComponent } from '../../../../shared/ui/modal-overlay/modal-overlay.component';

import { AccountsService } from '../../../accounts/data/accounts.service';
import { AuthService } from '../../../auth/data/auth.service';
import { SelectComponent, SelectOption } from '../../../../shared/ui/select/select.component';

/**
 * Shopping lists column: independent author/source filters, plus the detail,
 * add-item, edit and delete dialogs.
 *
 * Creating a list is NOT here — the page's "Новая цель" dialog doubles as the
 * list-creation entry point, so it stays with the page for now.
 */
@Component({
  selector: 'app-shopping-lists',
  standalone: true,
  imports: [FormsModule, ModalOverlayComponent, CdkDropList, CdkDrag, CdkDragHandle, SelectComponent],
  templateUrl: './shopping-lists.component.html',
  styleUrl: './shopping-lists.component.scss',
})
export class ShoppingListsComponent {
  private readonly financeService = inject(FinanceService);
  private readonly accounts = inject(AccountsService);
  private readonly auth = inject(AuthService);
  private readonly notifications = inject(NotificationService);
  private readonly userService = inject(UserService);

  readonly lists = this.financeService.shoppingLists;
  /** A solo user is the only possible author, so that filter stays hidden. */
  readonly isSolo = this.userService.isSolo;
  readonly sourceFilter = signal('');
  readonly authorFilter = signal('mine');
  /** Filters live inside the card, behind this toggle, so the card's top edge
   * stays level with the operations card standing next to it. */
  readonly showFilters = signal(false);
  readonly hasActiveFilters = computed(() => !!this.sourceFilter() || this.authorFilter() !== 'mine');

  resetFilters(): void {
    this.sourceFilter.set('');
    this.authorFilter.set('mine');
  }

  readonly authorOptions = computed<SelectOption[]>(() => [{ value: 'mine', label: 'Мои списки' }, ...this.userService.members().filter(m => m.id !== this.auth.userId()).map(m => ({ value: m.id, label: m.name }))]);
  readonly sourceOptions = computed<SelectOption[]>(() => [
    ...[...this.accounts.byId().values()].filter(a => a.currencyCode === 'RUB')
      .map(a => ({ value: a.id, label: a.name })),
    { value: 'none', label: 'Без счёта' },
  ]);
  readonly editSourceOptions = computed<SelectOption[]>(() => {
    const options = this.accounts.postable().filter(a => a.currencyCode === 'RUB'
      && (a.scope === 'shared' || a.ownerUserId === this.auth.userId()))
      .map(a => ({ value: a.id, label: a.name }));
    const current = this.lists().find(l => l.id === this.editId())?.accountId;
    if (current && !options.some(o => o.value === current)) {
      const account = this.accounts.byId().get(current);
      options.push({ value: current, label: account?.name ?? 'Текущий счёт' });
    }
    return [...options, { value: 'none', label: 'Без счёта' }];
  });

  readonly filteredLists = computed(() => {
    const source = this.sourceFilter();
    const mine = this.authorFilter() === 'mine';
    const author = mine ? this.auth.userId() : this.authorFilter();
    if (mine && !author) return [];
    const all = this.lists().filter(list => (!source || (source === 'none' ? list.accountId === null : list.accountId === source))
      && (!author || list.creatorId === author));

    // Pinned first, then newest.
    return [...all].sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return b.createdAt - a.createdAt;
    });
  });

  formatRub(kopecks: number): string {
    return formatKopecks(kopecks);
  }

  // ─── Per-list totals ───

  total(list: ShoppingList): number {
    return list.items.reduce((sum, i) => sum + (i.price ?? 0), 0);
  }

  boughtTotal(list: ShoppingList): number {
    return list.items.filter(i => i.bought).reduce((sum, i) => sum + (i.price ?? 0), 0);
  }

  remainingTotal(list: ShoppingList): number {
    return list.items.filter(i => !i.bought).reduce((sum, i) => sum + (i.price ?? 0), 0);
  }

  boughtCount(list: ShoppingList): number {
    return list.items.filter(i => i.bought).length;
  }

  percent(list: ShoppingList): number {
    const total = this.total(list);
    if (total <= 0) return 0;
    return Math.min(100, Math.round((this.boughtTotal(list) / total) * 100));
  }

  sourceLabel(list: ShoppingList): string {
    return list.accountId ? this.accounts.byId().get(list.accountId)?.name ?? 'Счёт недоступен' : 'Без счёта';
  }

  authorLabel(list: ShoppingList): string {
    return this.userService.membersMap().get(list.creatorId)?.name ?? 'Участник команды';
  }

  // ─── Card actions ───

  togglePin(list: ShoppingList): void {
    this.financeService.updateShoppingList(list.id, { pinned: !list.pinned }, undefined, message => this.notifications.showError('Не удалось закрепить список', message));
  }

  // ─── Detail dialog ───

  readonly showDetail = signal(false);
  private readonly detailId = signal('');

  readonly detailList = computed(() =>
    this.lists().find(l => l.id === this.detailId()) ?? null,
  );

  openDetail(list: ShoppingList): void {
    this.detailId.set(list.id);
    this.showDetail.set(true);
  }

  toggleItem(listId: string, itemId: string): void {
    this.financeService.toggleShoppingListItem(listId, itemId, message => this.notifications.showError('Не удалось изменить оплату', message));
  }

  removeItem(listId: string, itemId: string): void {
    this.financeService.removeShoppingListItem(listId, itemId);
  }

  onItemDrop(listId: string, event: CdkDragDrop<ShoppingListItem[]>): void {
    if (event.previousIndex === event.currentIndex) return;
    const list = this.lists().find(l => l.id === listId);
    if (!list) return;
    const ids = list.items.map(i => i.id);
    moveItemInArray(ids, event.previousIndex, event.currentIndex);
    this.financeService.reorderShoppingListItems(listId, ids);
  }

  // ─── Inline item edit ───

  readonly editingItemId = signal<string | null>(null);
  editItemListId = '';
  editItemName = '';
  editItemPrice = '';

  startEditItem(listId: string, item: ShoppingListItem): void {
    this.editItemListId = listId;
    this.editItemName = item.name;
    this.editItemPrice = item.price !== null ? (item.price / 100).toString().replace('.', ',') : '';
    this.editingItemId.set(item.id);
  }

  saveEditItem(): void {
    const itemId = this.editingItemId();
    if (!itemId) return;
    const name = this.editItemName.trim();
    if (!name) return;
    const price = parsePositiveKopecks(this.editItemPrice);
    this.financeService.updateShoppingListItem(this.editItemListId, itemId, { name, price });
    this.toast('Товар обновлён', name);
    this.editingItemId.set(null);
  }

  cancelEditItem(): void {
    this.editingItemId.set(null);
  }

  // ─── Add item dialog ───

  readonly showAddItemDialog = signal(false);
  addItemListId = '';
  addItemName = '';
  addItemPrice = '';

  openAddItem(list: ShoppingList): void {
    this.addItemListId = list.id;
    this.addItemName = '';
    this.addItemPrice = '';
    this.showAddItemDialog.set(true);
  }

  openAddItemFromDetail(): void {
    const list = this.detailList();
    if (!list) return;
    this.showDetail.set(false);
    this.openAddItem(list);
  }

  saveAddItem(): void {
    const name = this.addItemName.trim();
    if (!name) return;
    const price = parsePositiveKopecks(this.addItemPrice);
    this.financeService.addShoppingListItem(this.addItemListId, name, price);
    this.toast('Товар добавлен', name);
    this.showAddItemDialog.set(false);
  }

  // ─── Edit list dialog ───

  readonly showEditDialog = signal(false);
  readonly editId = signal('');
  editName = '';
  editAccountId = 'none';
  readonly editPending = signal(false);
  readonly editError = signal('');

  openEdit(list: ShoppingList): void {
    this.editId.set(list.id);
    this.editName = list.name;
    this.editAccountId = list.accountId ?? 'none';
    this.editPending.set(false); this.editError.set('');
    this.showEditDialog.set(true);
  }

  closeEdit(): void { if (!this.editPending()) this.showEditDialog.set(false); }

  saveEdit(): void {
    if (this.editPending()) return;
    const name = this.editName.trim();
    if (!name) { this.editError.set('Введите название списка.'); return; }
    if (!this.editSourceOptions().some(o => o.value === this.editAccountId)) { this.editError.set('Выберите счёт или вариант «Без счёта».'); return; }
    this.editPending.set(true); this.editError.set('');
    this.financeService.updateShoppingList(this.editId(),
      { name, accountId: this.editAccountId === 'none' ? null : this.editAccountId },
      () => { this.editPending.set(false); this.toast('План обновлён', name); this.showEditDialog.set(false); },
      message => { this.editPending.set(false); this.notifications.showError('План не сохранён', message); });
  }

  // ─── Delete list dialog ───

  readonly showDeleteDialog = signal(false);
  deleteId = '';
  deleteName = '';

  openDelete(list: ShoppingList): void {
    this.deleteId = list.id;
    this.deleteName = list.name;
    this.showDeleteDialog.set(true);
  }

  confirmDelete(): void {
    const name = this.deleteName;
    this.financeService.deleteShoppingList(this.deleteId);
    this.toast('Список удалён', name);
    this.showDeleteDialog.set(false);
  }

  private toast(title: string, message = ''): void {
    this.notifications.showToast({ type: 'finance', title, message });
  }
}
