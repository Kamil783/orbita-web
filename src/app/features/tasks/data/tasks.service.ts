import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, ReplaySubject, map, of, switchMap, tap } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { UserService } from '../../user/data/user.service';
import {
  BacklogTask, CreateRecurringTaskDto, DEFAULT_CAPACITY, KanbanColumnVm,
  NewBacklogTask, RecurringTask, TaskCardVm, TaskDropEvent, TasksFilterItemVm, TimeEntry,
  UpdateRecurringTaskDto, WeekArchive, WeeklyCapacity,
} from '../models/task.models';

/**
 * API endpoints:
 *
 * GET    /api/Tasks/weekly         → KanbanColumnVm[]        Load weekly board columns with cards (assigneeIds only)
 * POST   /api/Tasks/move           → void                    Body: { taskId, fromColumnId, toColumnId, beforeTaskId | afterTaskId | toIndex }
 *                                                            Positions the card by a neighbouring card; `toIndex` counts the full
 *                                                            team column and is only read when no neighbour is sent. Moving into or
 *                                                            out of the "done" column also sets the linked backlog task's completion.
 * POST   /api/Tasks/move-to        → void                    Body: { taskId, targetStatus }. Appends to the end of the column.
 * DELETE /api/Tasks/:id            → void                    Removes the card from the board. The backlog task survives with
 *                                                            inWeek = false — nothing is actually deleted.
 *
 * GET    /api/Backlog              → BacklogTask[]           Load all backlog tasks (assigneeIds only)
 * POST   /api/Backlog              → BacklogTask             Create a new backlog task. Body: { title, priority, dueDate?, estimateMinutes?, assignee?, isRoutine? }
 * POST   /api/Backlog/:id/to-week  → { kanbanCard }          Add backlog task to weekly board. Body: { targetStatus }
 * POST   /api/Backlog/:id/from-week→ void                    Remove backlog task from weekly board
 * PATCH  /api/Backlog/:id/done     → void                    Body: { done: boolean }. May move the card between board columns,
 *                                                            so reload the board as well as the backlog afterwards.
 * PATCH  /api/Backlog/:id          → BacklogTask             Update backlog task. Body: { title?, description?, priority?, dueDate?, estimateMinutes?, assigneeIds?, isRoutine? }
 *                                                            A missing `isRoutine` keeps the current value. `null` for dueDate,
 *                                                            estimateMinutes and progressPct does NOT clear them yet; description does.
 * POST   /api/Backlog/:id/time-log → TimeEntry               Log time. Body: { minutes, description? }
 * DELETE /api/Backlog/:id/time-log/:entryId → void           Delete a time entry
 *
 * POST   /api/Columns              → { id }                 Create a new board column. Body: { title }
 *
 * GET    /api/Weeks/current        → { startDate, endDate } Get the current active week
 * POST   /api/Weeks/new            → { startDate, endDate } Closes the current week: archives it with a task snapshot, clears
 *                                                            finished work off the board and carries the rest over. Monday→Sunday only.
 *                                                            Also spawns the next copy of every routine task that was on the board —
 *                                                            the client must never create those itself.
 * GET    /api/Weeks/archives       → WeekArchive[]          Closed weeks with their frozen task lists
 *
 * GET    /api/Tasks/recurring      → RecurringTask[]        List of monthly recurring tasks (sorted by dayOfMonth, createdAt)
 * POST   /api/Tasks/recurring      → RecurringTask          Create. Body: { title, description?, dayOfMonth }. Always starts with isCompleted=false.
 * PATCH  /api/Tasks/recurring/:id  → RecurringTask          Update any field. Body fields are all optional. `clearDescription: true` resets description to null.
 * DELETE /api/Tasks/recurring/:id  → void                   Delete a recurring task.
 */

@Injectable({ providedIn: 'root' })
export class TasksService {
  private readonly apiUrl = environment.apiUrl;
  private readonly http = inject(HttpClient);
  private readonly userService = inject(UserService);

  readonly filterItems = computed<TasksFilterItemVm[]>(() => [
    { id: 'all', name: 'Все', isAll: true },
    ...this.userService.members().map(m => ({ id: m.id, name: m.name, avatar: m.avatar })),
  ]);

  readonly columns = signal<KanbanColumnVm[]>([
    { id: 'todo', title: 'К выполнению', totalCount: 0, columnType: 'todo', headerActionIcon: 'add_circle', cards: [] },
    { id: 'inprogress', title: 'В процессе', totalCount: 0, columnType: 'inprogress', headerActionIcon: 'add_circle', cards: [] },
    { id: 'done', title: 'Готово', totalCount: 0, columnType: 'done', headerActionIcon: 'checklist', muted: true, cards: [] },
  ]);
  readonly backlog = signal<BacklogTask[]>([]);
  readonly weekArchives = signal<WeekArchive[]>([]);
  readonly recurringTasks = signal<RecurringTask[]>([]);

  readonly currentWeekStart = signal<string>('');
  readonly currentWeekEnd = computed(() => {
    const start = this.currentWeekStart();
    if (!start) return '';
    const d = new Date(start);
    d.setDate(d.getDate() + 6);
    return d.toISOString().slice(0, 10);
  });

  readonly currentWeekLabel = computed(() => {
    const start = this.currentWeekStart();
    const end = this.currentWeekEnd();
    if (!start || !end) return '';
    const fmt = (iso: string) => {
      const d = new Date(iso);
      return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
    };
    return `${fmt(start)} — ${fmt(end)}`;
  });

  readonly availableBacklogTasks = computed(() =>
    this.backlog().filter(t => !t.inWeek && !t.isCompleted),
  );

  readonly completedBacklogTasks = computed(() =>
    this.backlog().filter(t => t.isCompleted),
  );

  readonly backlogCount = computed(() => this.backlog().length);

  // ── Capacity ──

  readonly capacity = signal<WeeklyCapacity>({ ...DEFAULT_CAPACITY });

  /** Weekly capacity in minutes for one person */
  readonly perPersonCapacityMinutes = computed(() => {
    const c = this.capacity();
    return (c.weekdayHours * 5 + c.weekendHours * 2) * 60;
  });

  /** Total weekly capacity in minutes (per person × team size) */
  readonly totalCapacityMinutes = computed(() => {
    const teamSize = Math.max(1, this.userService.members().length);
    return this.perPersonCapacityMinutes() * teamSize;
  });

  /** Estimated minutes for all "inWeek" tasks (not completed), grouped by assignee.
   *  Time is split equally among assignees (e.g. 60min task with 2 assignees → 30min each). */
  readonly weekLoadByAssignee = computed(() => {
    const tasks = this.backlog().filter(t => t.inWeek && !t.isCompleted);
    const map = new Map<string, number>();
    for (const t of tasks) {
      const mins = t.estimateMinutes ?? 0;
      if (!mins) continue;
      const ids = t.assigneeIds?.length ? t.assigneeIds : ['_unassigned'];
      const share = mins / ids.length;
      for (const id of ids) {
        map.set(id, (map.get(id) ?? 0) + share);
      }
    }
    return map;
  });

  /** Total estimated minutes for all "inWeek" tasks (not completed) */
  readonly totalWeekLoadMinutes = computed(() => {
    return this.backlog()
      .filter(t => t.inWeek && !t.isCompleted)
      .reduce((sum, t) => sum + (t.estimateMinutes ?? 0), 0);
  });

  loadCapacity(): void {
    this.http.get<WeeklyCapacity>(`${this.apiUrl}/api/Capacity`).subscribe({
      next: cap => this.capacity.set(cap),
      error: () => this.capacity.set({ ...DEFAULT_CAPACITY }),
    });
  }

  saveCapacity(cap: WeeklyCapacity): Observable<void> {
    const snapshot = this.capacity();
    this.capacity.set(cap);
    return this.fire(this.http.put<void>(`${this.apiUrl}/api/Capacity`, cap).pipe(
      tap({ error: () => this.capacity.set(snapshot) }),
    ));
  }

  // ── Load data from API ──

  loadWeeklyBoard(): void {
    this.http.get<KanbanColumnVm[]>(`${this.apiUrl}/api/Tasks/weekly`).subscribe(cols => {
      this.columns.set(cols);
    });
  }

  loadBacklog(): void {
    this.http.get<BacklogTask[]>(`${this.apiUrl}/api/Backlog`).subscribe(tasks => {
      this.backlog.set(tasks);
    });
  }

  // ── Kanban operations ──

  /**
   * Moves a card by dragging it. The event carries a neighbouring card instead
   * of an index, because the board may be filtered and the dragged card's
   * on-screen position says nothing about its place in the full team column.
   *
   * Completion is not touched here: the server sets the linked backlog task's
   * `isCompleted` from the target column, so a second request would only be a
   * chance for the two to disagree. The local backlog signal is updated so the
   * numbers next to the board stay right.
   */
  moveTask(event: TaskDropEvent): Observable<void> {
    const snapshot = this.columns();
    const backlogSnapshot = this.backlog();

    const target = snapshot.find(c => c.id === event.toColumnId);
    if (!target) return of(void 0);

    // Only read when no neighbour is sent: the end of the full column.
    const toIndex = target.cards.filter(c => c.id !== event.taskId).length;

    const card = this.findCard(snapshot, event.taskId);
    this.columns.update(cols => this.withCardMoved(cols, event));
    if (card?.backlogId) {
      this.setLocalCompletion(card.backlogId, target.columnType === 'done');
    }

    const body = {
      taskId: event.taskId,
      fromColumnId: event.fromColumnId,
      toColumnId: event.toColumnId,
      ...(event.afterTaskId
        ? { afterTaskId: event.afterTaskId }
        : event.beforeTaskId
          ? { beforeTaskId: event.beforeTaskId }
          : { toIndex }),
    };

    return this.fire(this.http.post<void>(`${this.apiUrl}/api/Tasks/move`, body).pipe(
      tap({
        error: () => this.restoreBoard(snapshot, backlogSnapshot),
      }),
    ));
  }

  /** Moves a card from its menu. The server appends it to the end of the
   *  target column, so the local update does the same. */
  moveTaskById(taskId: string, targetColumnId: string): Observable<void> {
    const snapshot = this.columns();
    const backlogSnapshot = this.backlog();

    const target = snapshot.find(c => c.id === targetColumnId);
    if (!target) return of(void 0);

    const card = this.findCard(snapshot, taskId);
    const from = snapshot.find(c => c.cards.some(x => x.id === taskId));
    this.columns.update(cols => this.withCardMoved(cols, {
      taskId,
      fromColumnId: from?.id ?? targetColumnId,
      toColumnId: targetColumnId,
    }));
    if (card?.backlogId) {
      this.setLocalCompletion(card.backlogId, target.columnType === 'done');
    }

    return this.fire(this.http.post<void>(`${this.apiUrl}/api/Tasks/move-to`, {
      taskId, targetStatus: targetColumnId,
    }).pipe(
      tap({
        error: () => this.restoreBoard(snapshot, backlogSnapshot),
      }),
    ));
  }

  /**
   * Takes the card off the board. The backlog task itself stays — the server
   * only clears its `inWeek` flag — so it reappears among the available tasks.
   */
  removeCardFromBoard(taskId: string): Observable<void> {
    const snapshot = this.columns();
    const backlogSnapshot = this.backlog();
    const card = this.findCard(snapshot, taskId);

    this.columns.update(cols =>
      cols.map(col => {
        const cards = col.cards.filter(c => c.id !== taskId);
        return cards.length === col.cards.length
          ? col
          : { ...col, cards, totalCount: cards.length };
      }),
    );
    if (card?.backlogId) {
      const backlogId = card.backlogId;
      this.backlog.update(list =>
        list.map(t => (t.id === backlogId ? { ...t, inWeek: false } : t)),
      );
    }

    return this.fire(this.http.delete<void>(`${this.apiUrl}/api/Tasks/${taskId}`).pipe(
      tap({
        error: () => this.restoreBoard(snapshot, backlogSnapshot),
      }),
    ));
  }

  /**
   * Starts a command now and reports its outcome to whoever is listening.
   *
   * Every mutation goes through here, because an HTTP observable only runs
   * while something is subscribed — and the something is usually a dialog.
   * Closing it a moment after pressing the button would abort the request
   * mid-flight and leave the server without the change the user asked for.
   * Subscribing here means the work finishes either way; the caller's own
   * subscription only decides whether anyone is still around to be told.
   */
  private fire<T>(request$: Observable<T>): Observable<T> {
    const outcome = new ReplaySubject<T>(1);
    request$.subscribe({
      next: value => outcome.next(value),
      error: error => outcome.error(error),
      complete: () => outcome.complete(),
    });
    return outcome.asObservable();
  }

  private findCard(cols: KanbanColumnVm[], taskId: string): TaskCardVm | undefined {
    for (const col of cols) {
      const card = col.cards.find(c => c.id === taskId);
      if (card) return card;
    }
    return undefined;
  }

  /**
   * The board as it looks after the move, built by card id — never by index,
   * which belongs to whatever subset of cards the user happens to see.
   */
  private withCardMoved(cols: KanbanColumnVm[], event: TaskDropEvent): KanbanColumnVm[] {
    const result = cols.map(col => ({ ...col, cards: [...col.cards] }));

    let card: TaskCardVm | undefined;
    for (const col of result) {
      const idx = col.cards.findIndex(c => c.id === event.taskId);
      if (idx !== -1) {
        [card] = col.cards.splice(idx, 1);
        break;
      }
    }
    if (!card) return cols;

    const target = result.find(c => c.id === event.toColumnId);
    if (!target) return cols;

    const at = (id: string | undefined, offset: number): number | null => {
      if (!id) return null;
      const idx = target.cards.findIndex(c => c.id === id);
      return idx === -1 ? null : idx + offset;
    };

    const insertAt = at(event.afterTaskId, 1) ?? at(event.beforeTaskId, 0) ?? target.cards.length;
    target.cards.splice(insertAt, 0, { ...card, status: event.toColumnId });

    return result.map(col => ({ ...col, totalCount: col.cards.length }));
  }

  /** Completion owned by the server after a move — mirrored locally, not sent. */
  private setLocalCompletion(backlogTaskId: string, isCompleted: boolean): void {
    this.backlog.update(list =>
      list.map(t => (t.id === backlogTaskId ? { ...t, isCompleted } : t)),
    );
  }

  /** Puts back what the optimistic update changed, then asks the server for
   *  the truth — the failure may have been a conflict, not a dropped request. */
  private restoreBoard(columns: KanbanColumnVm[], backlog: BacklogTask[]): void {
    this.columns.set(columns);
    this.backlog.set(backlog);
    this.loadWeeklyBoard();
    this.loadBacklog();
  }

  // ── Backlog operations ──

  addToWeek(backlogTaskId: string, targetColumnId?: string): Observable<void> {
    const columnId = targetColumnId
      ?? this.columns().find(c => c.columnType === 'todo')?.id
      ?? this.columns()[0]?.id;
    if (!columnId) return of(void 0);

    const task = this.backlog().find(t => t.id === backlogTaskId);
    if (!task || task.inWeek) return of(void 0);

    this.backlog.update(list =>
      list.map(t => (t.id === backlogTaskId ? { ...t, inWeek: true } : t)),
    );

    return this.fire(this.http.post<{ kanbanCard: TaskCardVm }>(
      `${this.apiUrl}/api/Backlog/${backlogTaskId}/to-week`,
      { targetStatus: columnId },
    ).pipe(
      tap({
        next: res => {
          this.columns.update(cols =>
            cols.map(col => {
              if (col.id !== columnId) return col;
              const cards = [...col.cards, res.kanbanCard];
              return { ...col, cards, totalCount: cards.length };
            }),
          );
          this.loadBacklog();
        },
        error: () => {
          this.backlog.update(list =>
            list.map(t => (t.id === backlogTaskId ? { ...t, inWeek: false } : t)),
          );
        },
      }),
      map(() => void 0),
    ));
  }

  removeFromWeek(backlogTaskId: string): Observable<void> {
    const snapshot = this.columns();
    const backlogSnapshot = this.backlog();

    this.backlog.update(list =>
      list.map(t => (t.id === backlogTaskId ? { ...t, inWeek: false } : t)),
    );
    this.columns.update(cols =>
      cols.map(col => {
        const cards = col.cards.filter(c => c.backlogId !== backlogTaskId);
        return cards.length === col.cards.length
          ? col
          : { ...col, cards, totalCount: cards.length };
      }),
    );

    return this.fire(this.http.post<void>(`${this.apiUrl}/api/Backlog/${backlogTaskId}/from-week`, {}).pipe(
      tap({
        next: () => this.loadBacklog(),
        error: () => this.restoreBoard(snapshot, backlogSnapshot),
      }),
    ));
  }

  /**
   * Flips completion from the backlog side. The server may move the card to
   * another column to match, so both the board and the backlog are reloaded —
   * a local guess about where the card went would be exactly that.
   */
  toggleBacklogDone(backlogTaskId: string): Observable<void> {
    const task = this.backlog().find(t => t.id === backlogTaskId);
    if (!task) return of(void 0);
    const done = !task.isCompleted;
    const backlogSnapshot = this.backlog();

    this.setLocalCompletion(backlogTaskId, done);

    return this.fire(this.http.patch<void>(
      `${this.apiUrl}/api/Backlog/${backlogTaskId}/done`,
      { done },
    ).pipe(
      tap({
        next: () => {
          this.loadWeeklyBoard();
          this.loadBacklog();
        },
        error: () => {
          this.backlog.set(backlogSnapshot);
          this.loadBacklog();
        },
      }),
    ));
  }

  /** `isRoutine` left out keeps whatever the task has; `false` turns the
   *  repetition off and leaves the instance, and its origin, in place. */
  updateBacklogTask(id: string, changes: Partial<Pick<BacklogTask, 'title' | 'description' | 'priority' | 'dueDate' | 'estimateMinutes' | 'assigneeIds' | 'progressPct' | 'isRoutine'>>): Observable<BacklogTask> {
    const backlogSnapshot = this.backlog();

    // Optimistic update
    this.backlog.update(list =>
      list.map(t => (t.id === id ? { ...t, ...changes } : t)),
    );

    return this.fire(this.http.patch<BacklogTask>(`${this.apiUrl}/api/Backlog/${id}`, changes).pipe(
      tap({
        next: updated => {
          this.backlog.update(list =>
            list.map(t => (t.id === id ? updated : t)),
          );
          this.loadWeeklyBoard();
        },
        error: () => {
          this.backlog.set(backlogSnapshot);
          this.loadBacklog();
        },
      }),
    ));
  }

  /**
   * A task on the board is two requests: create it in the backlog, then put it
   * on the week. When the second one fails the first must not be repeated, so
   * the created id is kept here and calling this again finishes the job
   * instead of creating a twin. Abandoning the form clears it.
   */
  private readonly pendingBoardTaskId = signal<string | null>(null);

  createTaskOnBoard(task: NewBacklogTask): Observable<void> {
    const pending = this.pendingBoardTaskId();
    const created$ = pending
      ? of(pending)
      : this.http.post<BacklogTask>(`${this.apiUrl}/api/Backlog`, this.toCreateDto(task)).pipe(
          tap(created => {
            this.backlog.update(list => [...list, created]);
            this.pendingBoardTaskId.set(created.id);
          }),
          map(created => created.id),
        );

    return this.fire(created$.pipe(
      switchMap(id => this.addToWeek(id)),
      tap(() => this.pendingBoardTaskId.set(null)),
    ));
  }

  /** Forgets a half-created board task, so the next attempt starts over. */
  discardPendingBoardTask(): void {
    this.pendingBoardTaskId.set(null);
  }

  addBacklogTask(task: NewBacklogTask): Observable<BacklogTask> {
    return this.fire(this.http.post<BacklogTask>(`${this.apiUrl}/api/Backlog`, this.toCreateDto(task)).pipe(
      tap(created => this.backlog.update(list => [...list, created])),
    ));
  }

  /** Note the asymmetry the API has: assignees are `assignee` when creating
   *  and `assigneeIds` when editing. */
  private toCreateDto(task: NewBacklogTask): Record<string, unknown> {
    return {
      title: task.title,
      priority: task.priority,
      dueDate: task.dueDate || null,
      estimateMinutes: task.estimateMinutes || null,
      assignee: task.assigneeIds ?? [],
      description: task.description || null,
      progressPct: task.progressPct ?? null,
      isRoutine: task.isRoutine ?? false,
    };
  }

  // ── Time logging ──

  logTime(backlogTaskId: string, minutes: number, description?: string): Observable<TimeEntry> {
    // Optimistic update
    this.backlog.update(list =>
      list.map(t => t.id === backlogTaskId
        ? { ...t, loggedMinutes: (t.loggedMinutes ?? 0) + minutes }
        : t),
    );

    return this.fire(this.http.post<TimeEntry>(
      `${this.apiUrl}/api/Backlog/${backlogTaskId}/time-log`,
      { minutes, description: description || undefined },
    ).pipe(
      tap({
        next: entry => {
          this.backlog.update(list =>
            list.map(t => t.id === backlogTaskId
              ? { ...t, timeEntries: [...(t.timeEntries ?? []), entry] }
              : t),
          );
        },
        error: () => {
          this.backlog.update(list =>
            list.map(t => t.id === backlogTaskId
              ? { ...t, loggedMinutes: (t.loggedMinutes ?? 0) - minutes }
              : t),
          );
        },
      }),
    ));
  }

  deleteTimeEntry(backlogTaskId: string, entryId: string): Observable<void> {
    const task = this.backlog().find(t => t.id === backlogTaskId);
    const entry = task?.timeEntries?.find(e => e.id === entryId);
    if (!entry) return of(void 0);

    this.backlog.update(list =>
      list.map(t => t.id === backlogTaskId
        ? {
            ...t,
            loggedMinutes: Math.max(0, (t.loggedMinutes ?? 0) - entry.minutes),
            timeEntries: (t.timeEntries ?? []).filter(e => e.id !== entryId),
          }
        : t),
    );

    return this.fire(this.http.delete<void>(`${this.apiUrl}/api/Backlog/${backlogTaskId}/time-log/${entryId}`).pipe(
      tap({ error: () => this.loadBacklog() }),
    ));
  }

  // ── Week operations ──

  loadCurrentWeek(): void {
    this.http.get<{ startDate: string; endDate: string }>(`${this.apiUrl}/api/Weeks/current`).subscribe(week => {
      this.currentWeekStart.set(week.startDate);
    });
  }

  loadWeekArchives(): void {
    this.http.get<WeekArchive[]>(`${this.apiUrl}/api/Weeks/archives`).subscribe(archives => {
      this.weekArchives.set(archives);
    });
  }

  /**
   * Closes the current week and opens the next one. Everything that happens —
   * the archive with its task snapshot, clearing finished work off the board,
   * carrying the rest over — happens on the server; building a local archive
   * here used to invent an entry that the next reload contradicted.
   */
  startNewWeek(): Observable<void> {
    const currentStart = this.currentWeekStart();
    if (!currentStart) return of(void 0);

    const nextWeekStart = this.addDays(currentStart, 7);
    const nextWeekEnd = this.addDays(nextWeekStart, 6);

    return this.fire(this.http.post<{ startDate: string; endDate: string }>(`${this.apiUrl}/api/Weeks/new`, {
      startDate: nextWeekStart,
      endDate: nextWeekEnd,
    }).pipe(
      tap(() => {
        this.loadCurrentWeek();
        this.loadWeeklyBoard();
        this.loadBacklog();
        this.loadWeekArchives();
      }),
      map(() => void 0),
    ));
  }

  private addDays(isoDate: string, days: number): string {
    const d = new Date(isoDate);
    d.setDate(d.getDate() + days);
    return d.toISOString().slice(0, 10);
  }

  // ── Column operations ──

  createColumn(title: string): Observable<void> {
    const tempId = `temp-${Date.now()}`;
    const newColumn: KanbanColumnVm = {
      id: tempId,
      title,
      totalCount: 0,
      columnType: 'custom',
      headerActionIcon: 'add_circle',
      cards: [],
    };

    // Optimistic update
    this.columns.update(cols => [...cols, newColumn]);

    return this.fire(this.http.post<{ id: string }>(`${this.apiUrl}/api/Columns`, { title }).pipe(
      tap({
        next: res => {
          this.columns.update(cols =>
            cols.map(col => col.id === tempId ? { ...col, id: res.id } : col),
          );
        },
        error: () => {
          // Rollback on failure
          this.columns.update(cols => cols.filter(col => col.id !== tempId));
        },
      }),
      map(() => void 0),
    ));
  }

  // ── Recurring (monthly) tasks ──

  loadRecurringTasks(): void {
    this.http.get<RecurringTask[]>(`${this.apiUrl}/api/Tasks/recurring`)
      .subscribe(list => this.recurringTasks.set(list));
  }

  createRecurringTask(dto: CreateRecurringTaskDto): Observable<RecurringTask> {
    return this.fire(this.http.post<RecurringTask>(`${this.apiUrl}/api/Tasks/recurring`, dto).pipe(
      tap(created => this.recurringTasks.update(list => [...list, created])),
    ));
  }

  updateRecurringTask(id: string, dto: UpdateRecurringTaskDto): Observable<RecurringTask> {
    // Optimistic update — keep a backup so we can restore on error.
    const backup = this.recurringTasks();
    this.recurringTasks.update(list => list.map(t => {
      if (t.id !== id) return t;
      const next: RecurringTask = {
        ...t,
        ...(dto.title !== undefined ? { title: dto.title } : {}),
        ...(dto.dayOfMonth !== undefined ? { dayOfMonth: dto.dayOfMonth } : {}),
        ...(dto.isCompleted !== undefined ? { isCompleted: dto.isCompleted } : {}),
      };
      if (dto.clearDescription) {
        next.description = undefined;
      } else if (dto.description !== undefined) {
        next.description = dto.description;
      }
      return next;
    }));

    return this.fire(this.http.patch<RecurringTask>(`${this.apiUrl}/api/Tasks/recurring/${id}`, dto).pipe(
      tap({
        next: updated => {
          this.recurringTasks.update(list => list.map(t => t.id === id ? updated : t));
        },
        error: () => {
          // Rollback to the snapshot we took before the optimistic mutation.
          this.recurringTasks.set(backup);
        },
      }),
    ));
  }

  /** Convenience helper used by the checkbox: just flips `isCompleted`. */
  toggleRecurringTaskCompleted(id: string, isCompleted: boolean): Observable<RecurringTask> {
    return this.updateRecurringTask(id, { isCompleted });
  }

  deleteRecurringTask(id: string): Observable<void> {
    const backup = this.recurringTasks();
    this.recurringTasks.update(list => list.filter(t => t.id !== id));
    return this.fire(this.http.delete<void>(`${this.apiUrl}/api/Tasks/recurring/${id}`).pipe(
      tap({ error: () => this.recurringTasks.set(backup) }),
    ));
  }
}
