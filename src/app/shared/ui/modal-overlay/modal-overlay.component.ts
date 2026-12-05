import { Component, ElementRef, HostListener, computed, inject, input, output } from '@angular/core';

@Component({
  selector: 'app-modal-overlay',
  standalone: true,
  template: `
    <div
      class="overlay"
      [class.overlay--panel]="mode() === 'panel'"
      (click)="onOverlayClick($event)"
    >
      <div
        [class]="containerClass()"
        [class.dialog__scroll]="mode() === 'dialog'"
      >
        <ng-content />
      </div>
    </div>
  `,
  styleUrl: './modal-overlay.component.scss',
})
export class ModalOverlayComponent {
  readonly mode = input<'dialog' | 'panel'>('dialog');
  readonly size = input<'sm' | 'md' | 'lg'>('sm');
  readonly close = output<void>();

  private readonly host = inject(ElementRef<HTMLElement>);

  /**
   * Only the backdrop itself closes the dialog.
   *
   * The content used to swallow clicks with `stopPropagation()`, which also
   * kept them from reaching `document` — and every dropdown in the app closes
   * on a document-level click, so a date picker or select inside a dialog
   * could never be dismissed by clicking beside it.
   */
  onOverlayClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) this.close.emit();
  }

  /**
   * Escape closes the dialog, the same as clicking the backdrop.
   *
   * With two overlays open — a confirmation on top of a form — only the
   * topmost one, which is the last in the DOM, takes the key. A dropdown
   * inside the dialog consumes Escape before it ever reaches here.
   */
  @HostListener('document:keydown.escape')
  onEscape(): void {
    const overlays = document.querySelectorAll('app-modal-overlay');
    if (overlays[overlays.length - 1] !== this.host.nativeElement) return;
    this.close.emit();
  }

  readonly containerClass = computed(() => {
    if (this.mode() === 'panel') return 'panel';
    const sizeClass = this.size() !== 'sm' ? ` dialog--${this.size()}` : '';
    return `dialog${sizeClass}`;
  });
}
