import { Component, DestroyRef, ElementRef, HostListener, OnInit, ViewChild, WritableSignal, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable } from 'rxjs';
import { FormsModule } from '@angular/forms';
import { AppShellComponent } from '../../shared/ui/app-shell/app-shell.component';
import { KanbanBoardComponent } from '../../features/tasks/ui/kanban-board/kanban-board.component';
import { TopbarComponent } from '../../shared/ui/topbar/topbar.component';
import { matchesSearch, normalizeSearch } from '../../shared/data/search.util';
import { describeHttpError } from '../../shared/data/http-error.util';
import { SearchFieldComponent } from '../../shared/ui/search-field/search-field.component';
import { TasksService } from '../../features/tasks/data/tasks.service';
import { UserService } from '../../features/user/data/user.service';
import { NotificationService } from '../../features/notifications/data/notification.service';
import { TasksFilterComponent } from '../../features/tasks/ui/tasks-filter/tasks-filter.component';
import { ConfirmDialogComponent } from '../../shared/ui/confirm-dialog/confirm-dialog.component';
import { TaskCreatePanelComponent } from '../../features/tasks/ui/task-create-panel/task-create-panel.component';
import { BacklogViewComponent } from '../../features/tasks/ui/backlog-view/backlog-view.component';
import { BacklogPickerDialogComponent } from '../../features/tasks/ui/backlog-picker-dialog/backlog-picker-dialog.component';
import { CompletedTasksDialogComponent } from '../../features/tasks/ui/completed-tasks-dialog/completed-tasks-dialog.component';
import { ColumnCreateDialogComponent } from '../../features/tasks/ui/column-create-dialog/column-create-dialog.component';
import { TaskDetailDialogComponent } from '../../features/tasks/ui/task-detail-dialog/task-detail-dialog.component';
import { ModalOverlayComponent } from '../../shared/ui/modal-overlay/modal-overlay.component';
import {
  ColumnHeaderAction, RecurringTask, TaskCardVm, TaskCreatePayload,
  TaskDropEvent, TasksTab, TaskMenuAction,
} from '../../features/tasks/models/task.models';

@Component({
  selector: 'app-tasks-page',
  standalone: true,
  imports: [
    AppShellComponent, KanbanBoardComponent, TopbarComponent,
    TasksFilterComponent, ConfirmDialogComponent, TaskCreatePanelComponent,
    BacklogViewComponent, BacklogPickerDialogComponent, CompletedTasksDialogComponent,
    ColumnCreateDialogComponent, TaskDetailDialogComponent, FormsModule,
    ModalOverlayComponent, SearchFieldComponent,
  ],
  templateUrl: './tasks-page.component.html',
  styleUrl: './tasks-page.component.scss',
})
export class TasksPageComponent implements OnInit {
  private readonly tasksService = inject(TasksService);
  private readonly userService = inject(UserService);
  private readonly notifications = inject(NotificationService);
  private readonly destroyRef = inject(DestroyRef);

  readonly title = 'Задачи';
  readonly activeTab = signal<TasksTab>('board');

  readonly filterItems = this.tasksService.filterItems;
  readonly assigneeOptions = this.userService.members;

  ngOnInit(): void {
    this.tasksService.loadCurrentWeek();
    this.tasksService.loadWeeklyBoard();
    this.tasksService.loadBacklog();
    this.tasksService.loadWeekArchives();
    this.tasksService.loadCapacity();
    this.tasksService.loadRecurringTasks();
    this.userService.loadMembers();
  }

  // ─── Recurring tasks popover ───
  @ViewChild('recurringWrap') recurringWrap?: ElementRef<HTMLElement>;

  readonly recurringTasks = this.tasksService.recurringTasks;
  readonly showRecurringPopover = signal(false);
  readonly recurringEditingId = signal<string | null>(null);

  // ─── Recurring task detail dialog ───
  /** Stores the id; the row itself is re-resolved from the signal so it stays
   *  fresh when checkbox / edits / deletes happen elsewhere. */
  readonly recurringDetailId = signal<string | null>(null);
  readonly recurringDetailTask = computed<RecurringTask | null>(() => {
    const id = this.recurringDetailId();
    if (!id) return null;
    return this.recurringTasks().find(t => t.id === id) ?? null;
  });

  recurringTitleInput = '';
  recurringDescriptionInput = '';
  recurringDayInput = '';

  /** Sorted by due day, then alphabetically for ties. */
  readonly sortedRecurringTasks = computed(() =>
    [...this.recurringTasks()].sort((a, b) => {
      if (a.dayOfMonth !== b.dayOfMonth) return a.dayOfMonth - b.dayOfMonth;
      return a.title.localeCompare(b.title, 'ru');
    }),
  );

  readonly recurringDoneCount = computed(() =>
    this.recurringTasks().filter(t => t.isCompleted).length,
  );

  toggleRecurringPopover(event: MouseEvent): void {
    event.stopPropagation();
    this.showRecurringPopover.update(v => !v);
    if (!this.showRecurringPopover()) {
      this.cancelRecurringEdit();
    }
  }

  closeRecurringPopover(): void {
    this.showRecurringPopover.set(false);
    this.cancelRecurringEdit();
  }

  @HostListener('document:click', ['$event'])
  onDocumentClickForRecurring(event: MouseEvent): void {
    if (!this.showRecurringPopover()) return;
    const target = event.target as Node;
    if (this.recurringWrap && !this.recurringWrap.nativeElement.contains(target)) {
      this.closeRecurringPopover();
    }
  }

  private resetRecurringForm(): void {
    this.recurringTitleInput = '';
    this.recurringDescriptionInput = '';
    this.recurringDayInput = '';
  }

  cancelRecurringEdit(): void {
    this.recurringEditingId.set(null);
    this.resetRecurringForm();
  }

  startEditRecurring(task: RecurringTask): void {
    this.recurringEditingId.set(task.id);
    this.recurringTitleInput = task.title;
    this.recurringDescriptionInput = task.description ?? '';
    this.recurringDayInput = task.dayOfMonth.toString();
  }

  submitRecurring(): void {
    const title = String(this.recurringTitleInput ?? '').trim();
    const description = String(this.recurringDescriptionInput ?? '').trim();
    const day = parseInt(String(this.recurringDayInput ?? ''), 10);

    if (!title) return;
    if (!Number.isInteger(day) || day < 1 || day > 31) return;

    const editingId = this.recurringEditingId();

    const request$ = editingId
      // On edit, an empty description means "clear" (per API contract).
      ? this.tasksService.updateRecurringTask(editingId, {
          title,
          dayOfMonth: day,
          description: description || undefined,
          clearDescription: !description,
        })
      : this.tasksService.createRecurringTask({
          title,
          dayOfMonth: day,
          description: description || undefined,
        });

    this.run(request$, {
      pending: this.recurringPending,
      onSuccess: () => {
        this.toast(
          editingId ? 'Дело обновлено' : 'Дело добавлено',
          `${title} · ${day}-го числа`,
        );
        this.cancelRecurringEdit();
      },
    });
  }

  toggleRecurringDone(task: RecurringTask): void {
    const next = !task.isCompleted;
    this.run(this.tasksService.toggleRecurringTaskCompleted(task.id, next));
  }

  openRecurringDetail(task: RecurringTask, event?: MouseEvent): void {
    event?.stopPropagation();
    this.recurringDetailId.set(task.id);
  }

  closeRecurringDetail(): void {
    this.recurringDetailId.set(null);
  }

  /** Edit-from-detail: close the detail modal, surface the row in the form. */
  editRecurringFromDetail(): void {
    const t = this.recurringDetailTask();
    if (!t) return;
    this.startEditRecurring(t);
    this.closeRecurringDetail();
  }

  deleteRecurringFromDetail(): void {
    const t = this.recurringDetailTask();
    if (!t) return;
    this.closeRecurringDetail();
    this.deleteRecurringTask(t.id, t.title);
  }

  deleteRecurring(id: string, event: MouseEvent): void {
    event.stopPropagation();
    const removed = this.recurringTasks().find(t => t.id === id);
    this.deleteRecurringTask(id, removed?.title ?? '');
  }

  private deleteRecurringTask(id: string, title: string): void {
    if (this.recurringEditingId() === id) {
      this.cancelRecurringEdit();
    }
    this.run(this.tasksService.deleteRecurringTask(id), {
      pending: this.recurringPending,
      onSuccess: () => this.toast('Дело удалено', title),
    });
  }

  readonly selectedFilterId = signal('all');
  /** Search box in the week bar — narrows the board below it. */
  readonly searchTerm = signal('');

  readonly filteredColumns = computed(() => {
    const all = this.tasksService.columns();
    const filterId = this.selectedFilterId();
    // Enrich each card with estimate/logged-time from the matching backlog
    // task — the API returns these on the backlog endpoint, not on the
    // weekly-board endpoint, so we join on the client.
    const backlog = this.tasksService.backlog();
    const backlogById = new Map(backlog.map(t => [t.id, t]));
    const term = normalizeSearch(this.searchTerm());

    const enrich = (cards: TaskCardVm[]): TaskCardVm[] => cards.map(c => {
      const bl = c.backlogId ? backlogById.get(c.backlogId) : undefined;
      if (!bl) return c;
      return {
        ...c,
        estimateMinutes: c.estimateMinutes ?? bl.estimateMinutes,
        loggedMinutes: c.loggedMinutes ?? bl.loggedMinutes,
        isRoutine: bl.isRoutine,
      };
    });

    const keep = (card: TaskCardVm): boolean => {
      if (filterId !== 'all' && !card.assigneeIds?.map(String).includes(filterId)) return false;
      return matchesSearch(term, card.title);
    };

    return all
      .map(col => ({ ...col, cards: enrich(col.cards.filter(keep)) }))
      .map(col => ({ ...col, totalCount: col.cards.length }));
  });

  readonly showCreatePanel = signal(false);
  readonly removeCardId = signal<string | null>(null);
  readonly pickerTargetStatus = signal<string | null>(null);
  readonly showCompletedDialog = signal(false);
  readonly showColumnCreateDialog = signal(false);
  readonly showNewWeekConfirm = signal(false);
  readonly detailCard = signal<TaskCardVm | null>(null);
  readonly weekLabel = this.tasksService.currentWeekLabel;

  // ─── Requests in flight ───
  // Each one blocks the button or dialog that started it, so a second click
  // can't send the same thing twice while the first request is still out.
  readonly savingTask = signal(false);
  readonly removingCard = signal(false);
  readonly startingWeek = signal(false);
  readonly savingColumn = signal(false);
  readonly recurringPending = signal(false);

  /**
   * Runs a request, flipping its pending flag, and reports what happened:
   * `onSuccess` is what closes forms and shows the toast, so nothing claims
   * success before the server has answered. The service itself rolls its own
   * optimistic update back, so a failure only needs to be said out loud.
   *
   * `conflict` is the sentence for a 409, which means something different in
   * every flow — the card is already somewhere else, the week is already closed.
   */
  private run(
    request$: Observable<unknown>,
    options: { pending?: WritableSignal<boolean>; onSuccess?: () => void; conflict?: string } = {},
  ): void {
    const { pending, onSuccess, conflict } = options;
    pending?.set(true);
    request$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        pending?.set(false);
        onSuccess?.();
      },
      error: (error: unknown) => {
        pending?.set(false);
        this.notifications.showError('Не получилось', describeHttpError(error, conflict));
      },
    });
  }

  setTab(tab: TasksTab): void {
    this.activeTab.set(tab);
  }

  onMenuAction(action: TaskMenuAction): void {
    switch (action.type) {
      case 'delete':
        this.removeCardId.set(action.taskId);
        break;
      case 'moveTo': {
        const title = this.findCardTitle(action.taskId);
        const columnTitle = this.findColumnTitle(action.targetColumnId);
        this.run(this.tasksService.moveTaskById(action.taskId, action.targetColumnId), {
          onSuccess: () => this.toast('Задача перемещена', columnTitle ? `${title} → ${columnTitle}` : title),
          conflict: 'Карточка уже не там, где была — доска обновлена',
        });
        break;
      }
      case 'edit':
        this.openDetailByTaskId(action.taskId);
        break;
    }
  }

  onCardClick(card: TaskCardVm): void {
    this.detailCard.set(card);
  }

  onCloseDetail(): void {
    this.detailCard.set(null);
  }

  private openDetailByTaskId(taskId: string): void {
    for (const col of this.tasksService.columns()) {
      const card = col.cards.find(c => c.id === taskId);
      if (card) {
        this.detailCard.set(card);
        return;
      }
    }
  }

  onTaskDrop(event: TaskDropEvent): void {
    this.run(this.tasksService.moveTask(event), {
      conflict: 'Карточка уже не там, где была — доска обновлена',
    });
  }

  onHeaderAction(action: ColumnHeaderAction): void {
    if (action.columnType === 'done') {
      this.showCompletedDialog.set(true);
    } else {
      this.pickerTargetStatus.set(action.columnId);
    }
  }

  /** Takes the card off the board. The task itself stays in the backlog, so
   *  this is "убрать с доски", never a delete. */
  onConfirmRemoveCard(): void {
    const taskId = this.removeCardId();
    if (!taskId) return;
    const title = this.findCardTitle(taskId);
    this.run(this.tasksService.removeCardFromBoard(taskId), {
      pending: this.removingCard,
      onSuccess: () => {
        this.toast('Задача убрана с доски', title ? `${title} · осталась в бэклоге` : 'Осталась в бэклоге');
        this.removeCardId.set(null);
      },
      conflict: 'Карточки на доске уже нет',
    });
  }

  onCancelRemoveCard(): void {
    this.removeCardId.set(null);
  }

  onQuickAdd(): void {
    this.showCreatePanel.set(true);
  }

  /**
   * Creating a board task is two requests. The panel stays open until both
   * land, and pressing «Сохранить» again after a half-failure repeats only
   * the half that failed — the service remembers the created task.
   */
  onSaveTask(payload: TaskCreatePayload): void {
    this.run(
      this.tasksService.createTaskOnBoard({
        title: payload.title,
        priority: payload.priority,
        dueDate: payload.dueDate || undefined,
        description: payload.description || undefined,
        assigneeIds: payload.assigneeIds.length ? payload.assigneeIds : undefined,
        progressPct: payload.trackProgress ? 0 : undefined,
        estimateMinutes: payload.estimateMinutes,
        isRoutine: payload.isRoutine,
      }),
      {
        pending: this.savingTask,
        onSuccess: () => {
          this.toast(
            'Задача создана',
            payload.isRoutine ? `${payload.title} · будет повторяться` : payload.title,
          );
          this.showCreatePanel.set(false);
        },
        conflict: 'Задача уже на доске',
      },
    );
  }

  onCancelCreate(): void {
    // The next task must not inherit a half-created one.
    this.tasksService.discardPendingBoardTask();
    this.showCreatePanel.set(false);
  }

  onClosePickerDialog(): void {
    this.pickerTargetStatus.set(null);
  }

  onCloseCompletedDialog(): void {
    this.showCompletedDialog.set(false);
  }

  onNewWeek(): void {
    this.showNewWeekConfirm.set(true);
  }

  onConfirmNewWeek(): void {
    this.run(this.tasksService.startNewWeek(), {
      pending: this.startingWeek,
      onSuccess: () => {
        this.toast('Новая неделя начата', 'Прошлая неделя ушла в архив');
        this.showNewWeekConfirm.set(false);
      },
      conflict: 'Неделя уже закрыта — обновите страницу',
    });
  }

  onNewColumn(): void {
    this.showColumnCreateDialog.set(true);
  }

  onSaveColumn(title: string): void {
    this.run(this.tasksService.createColumn(title), {
      pending: this.savingColumn,
      onSuccess: () => {
        this.toast('Колонка создана', title);
        this.showColumnCreateDialog.set(false);
      },
    });
  }

  onCancelColumnCreate(): void {
    this.showColumnCreateDialog.set(false);
  }

  private toast(title: string, message = ''): void {
    this.notifications.showToast({ type: 'task', title, message });
  }

  private findCardTitle(taskId: string): string {
    for (const col of this.tasksService.columns()) {
      const card = col.cards.find(c => c.id === taskId);
      if (card) return card.title;
    }
    return '';
  }

  private findColumnTitle(columnId: string): string {
    return this.tasksService.columns().find(c => c.id === columnId)?.title ?? '';
  }
}
