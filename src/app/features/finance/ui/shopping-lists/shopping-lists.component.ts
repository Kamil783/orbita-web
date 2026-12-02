import { Component, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CdkDropList, CdkDrag, CdkDragHandle, CdkDragDrop, moveItemInArray } from '@angular/cdk/drag-drop';
import { FinanceService } from '../../data/finance.service';
import { ShoppingList, ShoppingListItem, ShoppingListType } from '../../models/finance.models';
import { NotificationService } from '../../../notifications/data/notification.service';
import { UserService } from '../../../user/data/user.service';
import { formatKopecks, parsePositiveKopecks } from '../../../money/data/money.util';
import { ModalOverlayComponent } from '../../../../shared/ui/modal-overlay/modal-overlay.component';

type ListFilter = 'all' | ShoppingListType;

/**
 * Shopping lists column: the card list with its wallet tabs, plus the detail,
 * add-item, edit and delete dialogs.
 *
 * Creating a list is NOT here — the page's "Новая цель" dialog doubles as the
 * list-creation entry point, so it stays with the page for now.
 */
@Component({
  selector: 'app-shopping-lists',
  standalone: true,
  imports: [FormsModule, ModalOverlayComponent, CdkDropList, CdkDrag, CdkDragHandle],
  templateUrl: './shopping-lists.component.html',
  styleUrl: './shopping-lists.component.scss',
})
export class ShoppingListsComponent {
  private readonly financeService = inject(FinanceService);
  private readonly notifications = inject(NotificationService);
  private readonly userService = inject(UserService);

  readonly isSolo = this.userService.isSolo;
  readonly lists = this.financeService.shoppingLists;

  readonly filter = signal<ListFilter>('personal');

  /** A one-person team has no team lists — fall back to "все". */
  private readonly soloFilterGuard = effect(() => {
    if (this.isSolo() && this.filter() === 'team') this.filter.set('all');
  });

  readonly filteredLists = computed(() => {
    const filter = this.filter();
    const all = filter === 'all'
      ? this.lists()
      : this.lists().filter(l => l.listType === filter);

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

  sourceLabel(type: ShoppingListType): string {
    switch (type) {
      case 'shared': return 'Общий';
      case 'team':   return 'Командный';
      default:       return 'Личный';
    }
  }

  // ─── Card actions ───

  togglePin(list: ShoppingList): void {
    this.financeService.updateShoppingList(list.id, { pinned: !list.pinned });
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
    this.financeService.toggleShoppingListItem(listId, itemId);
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
  editId = '';
  editName = '';
  editType: ShoppingListType = 'personal';

  openEdit(list: ShoppingList): void {
    this.editId = list.id;
    this.editName = list.name;
    this.editType = list.listType;
    this.showEditDialog.set(true);
  }

  saveEdit(): void {
    const name = this.editName.trim();
    if (!name) return;
    this.financeService.updateShoppingList(this.editId, { name, listType: this.editType });
    this.toast('План обновлён', name);
    this.showEditDialog.set(false);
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
