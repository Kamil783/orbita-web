import { Component, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DatePickerComponent } from '../../../../shared/ui/date-picker/date-picker.component';
import { SelectComponent, SelectOption } from '../../../../shared/ui/select/select.component';
import {
  CalendarEventType,
  CalendarEventColor,
  EventCreatePayload,
} from '../../models/calendar-event.models';

@Component({
  selector: 'app-event-create-panel',
  standalone: true,
  imports: [FormsModule, DatePickerComponent, SelectComponent],
  templateUrl: './event-create-panel.component.html',
  styleUrl: './event-create-panel.component.scss',
})
export class EventCreatePanelComponent {
  readonly save = output<EventCreatePayload>();
  readonly cancel = output<void>();

  title = '';
  eventType = signal<CalendarEventType>('personal');
  color = signal<CalendarEventColor>('blue');
  startDate = '';
  endDate = '';
  startTime = '';
  endTime = '';
  location = '';

  readonly eventTypes: { value: CalendarEventType; label: string }[] = [
    { value: 'personal', label: 'Личное' },
    { value: 'task', label: 'Задача' },
  ];

  readonly colors: { value: CalendarEventColor; label: string; hex: string }[] = [
    { value: 'blue', label: 'Синий', hex: '#258cf4' },
    { value: 'green', label: 'Зелёный', hex: '#10b981' },
    { value: 'amber', label: 'Жёлтый', hex: '#f59e0b' },
    { value: 'purple', label: 'Фиолетовый', hex: '#8b5cf6' },
    { value: 'rose', label: 'Розовый', hex: '#f43f5e' },
  ];

  readonly timeOptions: SelectOption[] = (() => {
    const opts: SelectOption[] = [];
    for (let h = 0; h < 24; h++) {
      for (const m of [0, 30]) {
        const val = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
        opts.push({ value: val, label: val });
      }
    }
    return opts;
  })();

  selectType(value: CalendarEventType): void {
    this.eventType.set(value);
  }

  selectColor(value: CalendarEventColor): void {
    this.color.set(value);
  }

  onStartDateChange(date: string): void {
    this.startDate = date;
    if (!this.endDate || this.endDate < date) {
      this.endDate = date;
    }
  }

  onSave(): void {
    if (!this.title.trim()) return;
    if (!this.startDate || !this.startTime || !this.endTime) return;

    this.save.emit({
      title: this.title.trim(),
      type: this.eventType(),
      color: this.color(),
      date: this.startDate,
      endDate: this.endDate || this.startDate,
      startTime: this.startTime,
      endTime: this.endTime,
      location: this.location.trim(),
    });
  }

  onCancel(): void {
    this.cancel.emit();
  }

  /**
   * Only the backdrop itself closes the panel. The panel used to swallow
   * clicks with `stopPropagation()`, which also kept them from reaching
   * `document`, so the selects and date pickers inside it never closed on a
   * click beside them.
   */
  onOverlayClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) this.cancel.emit();
  }
}
