export type TaskPriority = 'critical' | 'high' | 'medium' | 'low';
export type TaskStatus = 'todo' | 'inprogress' | 'done';
export type TasksTab = 'board' | 'backlog';

export interface TaskCardVm {
  id: string;
  title: string;
  /** Column ID the card belongs to (e.g. 'todo', 'inprogress', 'done', or a custom column ID) */
  status: string;
  priority: TaskPriority;
  deadlineText?: string;
  completedText?: string;
  progressPct?: number;
  assigneeIds?: string[];
  backlogId?: string;
  /** Latest week label this task belongs to (e.g. "23 марта — 29 марта") */
  weekLabel?: string;
  /** Planned estimate for the task in minutes (from backlog). */
  estimateMinutes?: number;
  /** Time already logged against the task in minutes (from backlog). */
  loggedMinutes?: number;
  /**
   * Whether the task repeats. The weekly-board endpoint does not carry it —
   * the page joins it in from the backlog task behind `backlogId`.
   */
  isRoutine?: boolean;
}

/** Роль колонки на доске. Дефолтные три — всегда присутствуют, custom — пользовательские */
export type ColumnType = 'todo' | 'inprogress' | 'done' | 'custom';

export interface KanbanColumnVm {
  id: string;
  title: string;
  /** Общее число задач на сервере (может не совпадать с cards.length при пагинации) */
  totalCount: number;
  columnType: ColumnType;
  headerActionIcon: string;
  muted?: boolean;
  cards: TaskCardVm[];
}

export interface TimeEntry {
  id: string;
  userId: string;
  minutes: number;
  description?: string;
  createdAt: string; // ISO date-time
}

export interface BacklogTask {
  id: string;
  title: string;
  description?: string;
  priority: TaskPriority;
  dueDate?: string;
  dueDisplayText?: string;
  estimateMinutes?: number;
  estimateDisplayText?: string;
  loggedMinutes?: number;
  timeEntries?: TimeEntry[];
  isCompleted: boolean;
  inWeek: boolean;
  assigneeIds?: string[];
  progressPct?: number;
  /** Labels of weeks this task has been assigned to (e.g. ["17 марта — 23 марта", "24 марта — 30 марта"]) */
  weekLabels?: string[];
  /**
   * Whether closing a week creates the next copy of this task.
   *
   * The copy is made by the server, never here: closing the week archives
   * this instance with everything it accumulated and puts a fresh one in the
   * backlog. A routine task that is not on the board when the week closes
   * simply does not repeat that week.
   */
  isRoutine: boolean;
  /** The instance this one grew out of; null when a person created it. */
  routineSourceTaskId: string | null;
  /** The week whose closing created this instance; null for the first one. */
  routineSourceWeekId: string | null;
}

/** Everything needed to create a backlog task; the server owns the rest. */
export type NewBacklogTask =
  Omit<BacklogTask, 'id' | 'inWeek' | 'isCompleted' | 'isRoutine' | 'routineSourceTaskId' | 'routineSourceWeekId'> & {
    progressPct?: number;
    /** Left out means a one-off task: the server defaults it to false. */
    isRoutine?: boolean;
  };

export interface TasksFilterItemVm {
  id: string;
  name: string;
  avatar?: string;
  isAll?: boolean;
}

export type TaskMenuAction =
  | { type: 'edit'; taskId: string }
  | { type: 'moveTo'; taskId: string; targetColumnId: string }
  | { type: 'delete'; taskId: string };

export type ColumnHeaderAction = { columnId: string; columnType: ColumnType; icon: string };

export interface TaskCreatePayload {
  title: string;
  priority: TaskPriority;
  dueDate: string;
  assigneeIds: string[];
  description: string;
  trackProgress: boolean;
  estimateMinutes?: number;
  isRoutine: boolean;
}

/**
 * A drag-and-drop move, described by its neighbour rather than by an index.
 *
 * The board can be filtered, so the indices the drag library reports count
 * only the cards on screen — they mean nothing in the full team column. An
 * anchor card does: the server finds it in the column and inserts next to it.
 * Neither anchor is set when the card lands where no other card is visible;
 * then the move appends to the end of the full column.
 */
export interface TaskDropEvent {
  taskId: string;
  fromColumnId: string;
  toColumnId: string;
  /** Card the dragged one landed in front of. */
  beforeTaskId?: string;
  /** Card it landed behind. At most one anchor is set. */
  afterTaskId?: string;
}

export interface WeekArchive {
  id: string;
  label: string;
  startDate: string;
  endDate: string;
  /**
   * Both finished and carried-over work of that week — tell them apart by
   * `isCompleted`, which is frozen as it was when the week closed.
   */
  tasks: BacklogTask[];
  /**
   * Whether the week was closed with a task snapshot. Weeks closed before
   * snapshots existed report `false`: their rows are the tasks as they are
   * today, not as they were, so the historical state is unknown.
   */
  isSnapshot: boolean;
}

export interface WeeklyCapacity {
  weekdayHours: number;  // free hours per weekday (Mon–Fri)
  weekendHours: number;  // free hours per weekend day (Sat–Sun)
}

export const DEFAULT_CAPACITY: WeeklyCapacity = {
  weekdayHours: 8,
  weekendHours: 0,
};

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  todo: 'К выполнению',
  inprogress: 'В процессе',
  done: 'Готово',
};

export const PRIORITY_LABELS: Record<TaskPriority, string> = {
  critical: 'Критичный',
  high: 'Высокий',
  medium: 'Средний',
  low: 'Низкий',
};

// ─── Recurring (mandatory monthly) tasks ───

/**
 * Monthly recurring task that has to be done by a given day each month.
 * `isCompleted` is owned by the server — it's toggled via PATCH.
 */
export interface RecurringTask {
  id: string;
  title: string;
  description?: string;
  dayOfMonth: number;    // 1..31, due day each month
  isCompleted: boolean;
}

export interface CreateRecurringTaskDto {
  title: string;
  description?: string;
  dayOfMonth: number;    // 1..31
}

export interface UpdateRecurringTaskDto {
  title?: string;
  description?: string;
  dayOfMonth?: number;   // 1..31
  isCompleted?: boolean;
  /** When `true`, server sets `description` to null regardless of `description` value. */
  clearDescription?: boolean;
}
