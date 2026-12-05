import { Component, DestroyRef, computed, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TasksService } from '../../data/tasks.service';
import { NotificationService } from '../../../notifications/data/notification.service';
import { describeHttpError } from '../../../../shared/data/http-error.util';
import { BacklogTask, TaskPriority } from '../../models/task.models';
import { ModalOverlayComponent } from '../../../../shared/ui/modal-overlay/modal-overlay.component';

@Component({
  selector: 'app-backlog-picker-dialog',
  standalone: true,
  imports: [ModalOverlayComponent],
  templateUrl: './backlog-picker-dialog.component.html',
  styleUrl: './backlog-picker-dialog.component.scss',
})
export class BacklogPickerDialogComponent {
  private readonly tasksService = inject(TasksService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly notifications = inject(NotificationService);

  readonly targetStatus = input.required<string>();
  readonly close = output<void>();

  readonly searchQuery = signal('');

  readonly tasks = computed(() => {
    const available = this.tasksService.availableBacklogTasks();
    const q = this.searchQuery().toLowerCase().trim();
    if (!q) return available;
    return available.filter(t => t.title.toLowerCase().includes(q));
  });

  onSearch(event: Event): void {
    this.searchQuery.set((event.target as HTMLInputElement).value);
  }

  priorityClass(priority: TaskPriority): string {
    return `priority--${priority}`;
  }

  /** Ids of tasks being added right now — their row's button is dead until
   *  the server answers, so one task can't be sent to the board twice. */
  readonly addingIds = signal<ReadonlySet<string>>(new Set());

  isAdding(taskId: string): boolean {
    return this.addingIds().has(taskId);
  }

  addTask(task: BacklogTask): void {
    if (this.isAdding(task.id)) return;
    this.setAdding(task.id, true);
    this.tasksService.addToWeek(task.id, this.targetStatus())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.setAdding(task.id, false),
        error: (error: unknown) => {
          this.setAdding(task.id, false);
          this.notifications.showToast({
            type: 'task',
            title: 'Не получилось',
            message: describeHttpError(error, 'Задача уже на доске'),
          });
        },
      });
  }

  private setAdding(taskId: string, adding: boolean): void {
    this.addingIds.update(ids => {
      const next = new Set(ids);
      if (adding) next.add(taskId); else next.delete(taskId);
      return next;
    });
  }
}
