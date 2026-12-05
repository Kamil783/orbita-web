import { Component, input, model } from '@angular/core';

/**
 * A compact search box that sits in the toolbar of the list it filters.
 *
 * It belongs next to its data: the page-wide box in the topbar left you
 * typing in one corner and watching rows change in another.
 */
@Component({
  selector: 'app-search-field',
  standalone: true,
  template: `
    <div class="sf">
      <span class="material-symbols-outlined sf__icon">search</span>
      <input
        class="sf__input"
        type="search"
        [placeholder]="placeholder()"
        [value]="value()"
        (input)="onInput($event)"
        (keydown.escape)="clear()"
      />
      @if (value()) {
        <button class="sf__clear" type="button" (click)="clear()" aria-label="Очистить поиск">
          <span class="material-symbols-outlined">close</span>
        </button>
      }
    </div>
  `,
  styleUrl: './search-field.component.scss',
})
export class SearchFieldComponent {
  readonly value = model('');
  readonly placeholder = input('Поиск...');

  onInput(event: Event): void {
    this.value.set((event.target as HTMLInputElement).value);
  }

  clear(): void {
    this.value.set('');
  }
}
