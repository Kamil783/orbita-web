import { Component, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ModalOverlayComponent } from '../../../../shared/ui/modal-overlay/modal-overlay.component';

@Component({
  selector: 'app-column-create-dialog',
  standalone: true,
  imports: [FormsModule, ModalOverlayComponent],
  templateUrl: './column-create-dialog.component.html',
  styleUrl: './column-create-dialog.component.scss',
})
export class ColumnCreateDialogComponent {
  /** While the column is being created on the server. */
  readonly pending = input(false);

  readonly save = output<string>();
  readonly cancel = output<void>();

  readonly columnName = signal('');

  onSave(): void {
    const name = this.columnName().trim();
    if (name) {
      this.save.emit(name);
    }
  }

  onCancel(): void {
    this.cancel.emit();
  }
}
