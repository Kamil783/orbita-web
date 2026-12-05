import { Component, HostListener, input, output, signal } from '@angular/core';
import { CdkDropList, CdkDrag, CdkDragDrop, CdkDragPlaceholder } from '@angular/cdk/drag-drop';
import { TaskCardComponent } from '../task-card/task-card.component';
import { ColumnHeaderAction, KanbanColumnVm, TaskCardVm, TaskDropEvent, TaskMenuAction } from '../../models/task.models';

@Component({
  selector: 'app-kanban-column',
  standalone: true,
  imports: [TaskCardComponent, CdkDropList, CdkDrag, CdkDragPlaceholder],
  templateUrl: './kanban-column.component.html',
  styleUrl: './kanban-column.component.scss',
  host: {
    '[class.divider]': 'showDivider()',
  },
})
export class KanbanColumnComponent {
  readonly showDivider = input(false);

  readonly isMobile = signal(
    typeof window !== 'undefined' && window.innerWidth <= 768,
  );

  @HostListener('window:resize')
  onResize(): void {
    this.isMobile.set(window.innerWidth <= 768);
  }
  readonly column = input.required<KanbanColumnVm>();
  readonly allColumns = input<KanbanColumnVm[]>([]);
  readonly menuAction = output<TaskMenuAction>();
  readonly taskDrop = output<TaskDropEvent>();
  readonly headerAction = output<ColumnHeaderAction>();
  readonly cardClick = output<TaskCardVm>();

  /**
   * Describes the drop by the card it landed next to, not by its index.
   *
   * `column()` here is the drop target, and its cards are only the ones that
   * passed the board's filters — so `currentIndex` counts visible cards and
   * would land the card somewhere else entirely in the full team column. A
   * neighbouring card means the same thing in both lists.
   */
  onDrop(event: CdkDragDrop<string, string, string>): void {
    const taskId = event.item.data;
    const toColumnId = event.container.data;

    // The order the user ends up seeing: the target column without the
    // dragged card, which is where the drag library's index points.
    const neighbours = this.column().cards
      .map(c => c.id)
      .filter(id => id !== taskId);

    const after = neighbours[event.currentIndex - 1];
    const before = after ? undefined : neighbours[event.currentIndex];

    this.taskDrop.emit({
      taskId,
      fromColumnId: event.previousContainer.data,
      toColumnId,
      ...(after ? { afterTaskId: after } : before ? { beforeTaskId: before } : {}),
    });
  }

  onHeaderAction(): void {
    const col = this.column();
    this.headerAction.emit({ columnId: col.id, columnType: col.columnType, icon: col.headerActionIcon });
  }
}
