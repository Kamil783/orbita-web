import {
  Component, DestroyRef, ElementRef, HostListener,
  computed, forwardRef, inject, input, signal,
} from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';

export interface SelectOption {
  value: string;
  label: string;
}

@Component({
  selector: 'app-select',
  standalone: true,
  templateUrl: './select.component.html',
  styleUrl: './select.component.scss',
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => SelectComponent),
      multi: true,
    },
  ],
})
export class SelectComponent implements ControlValueAccessor {
  readonly options = input<SelectOption[]>([]);
  readonly placeholder = input('Выбрать');
  readonly icon = input('person');

  private readonly elementRef = inject(ElementRef);

  readonly isOpen = signal(false);
  readonly selectedValue = signal('');

  private onChange: (val: string) => void = () => {};
  private onTouched: () => void = () => {};

  /**
   * Whether to add the built-in "no value" row. Several callers pass an empty
   * option of their own with a label that fits their filter («Все категории»),
   * and two identical rows in one dropdown is worse than none.
   */
  readonly showEmptyOption = computed(() => !this.options().some(o => !o.value));

  readonly displayValue = computed(() => {
    const val = this.selectedValue();
    if (!val) return '';
    const opt = this.options().find(o => o.value === val);
    return opt ? opt.label : '';
  });

  constructor() {
    // Capture phase: a dialog underneath also closes on Escape, and the open
    // dropdown is what sits on top, so it takes the key and stops there.
    document.addEventListener('keydown', this.onEscape, true);
    inject(DestroyRef).onDestroy(() =>
      document.removeEventListener('keydown', this.onEscape, true));
  }

  private readonly onEscape = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || !this.isOpen()) return;
    event.stopPropagation();
    this.isOpen.set(false);
  };

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    if (!this.elementRef.nativeElement.contains(event.target as Node)) {
      this.isOpen.set(false);
    }
  }

  toggle(): void {
    this.isOpen.update(v => !v);
    this.onTouched();
  }

  select(opt: SelectOption): void {
    this.commit(opt.value);
    this.isOpen.set(false);
  }

  /**
   * Pick "no value". Every select offers it as the first option, so going back
   * to «все …» never depends on spotting the small clear button.
   */
  selectEmpty(): void {
    this.commit('');
    this.isOpen.set(false);
  }

  clear(event: MouseEvent): void {
    event.stopPropagation();
    this.commit('');
  }

  private commit(value: string): void {
    this.selectedValue.set(value);
    this.onChange(value);
  }

  // ControlValueAccessor
  writeValue(val: string): void {
    this.selectedValue.set(val || '');
  }

  registerOnChange(fn: (val: string) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }
}
