import { CdkConnectedOverlay, CdkOverlayOrigin } from '@angular/cdk/overlay';
import { Component, ElementRef, computed, input, output, signal, viewChild } from '@angular/core';
import { isInText, rememberSelection } from './keep-selection';
import { IconComponent } from './icon.component';

export interface SelectOption {
  value: string;
  label: string;
  /** CSS font: пункт показывает сам себя (стиль абзаца, шрифт). */
  font?: string;
}

/**
 * Выпадающий список интерфейса. Список лежит поверх страницы, поэтому его не
 * обрезает прокрутка панели. Выделение в документе он не трогает: фокус после
 * выбора возвращается туда, где был.
 */
@Component({
  selector: 'app-select',
  imports: [CdkConnectedOverlay, CdkOverlayOrigin, IconComponent],
  template: `
    <button
      #trigger
      #origin="cdkOverlayOrigin"
      cdkOverlayOrigin
      type="button"
      class="he-select"
      aria-haspopup="listbox"
      [attr.aria-label]="label() + ': ' + text()"
      [attr.aria-expanded]="open()"
      [title]="label()"
      (click)="toggle()"
      (keydown.arrowDown)="$event.preventDefault(); show()"
      (keydown.arrowUp)="$event.preventDefault(); show()"
    >
      <span>{{ text() }}</span>
      <app-icon name="chevron" [size]="16" />
    </button>
    <ng-template
      cdkConnectedOverlay
      [cdkConnectedOverlayOrigin]="origin"
      [cdkConnectedOverlayOpen]="open()"
      [cdkConnectedOverlayMinWidth]="trigger.offsetWidth"
      [cdkConnectedOverlayPositions]="positions"
      [cdkConnectedOverlayViewportMargin]="8"
      (attach)="focusList()"
      (detach)="hide()"
      (overlayOutsideClick)="onOutsideClick($event)"
    >
      <div
        #list
        class="he-list"
        role="listbox"
        tabindex="-1"
        [attr.aria-label]="label()"
        [attr.aria-activedescendant]="id + active()"
        (keydown)="onKey($event)"
        (mousedown)="$event.preventDefault()"
      >
        @for (option of options(); track option.value; let i = $index) {
          <div
            role="option"
            [id]="id + i"
            [class.on]="i === active()"
            [style.font]="option.font || null"
            [attr.data-value]="option.value"
            [attr.aria-selected]="option.value === value()"
            (mousemove)="active.set(i)"
            (click)="pick(option)"
          >
            {{ option.label }}
            @if (option.value === value()) {
              <app-icon name="check" [size]="16" />
            }
          </div>
        }
      </div>
    </ng-template>
  `,
  styles: `
    :host {
      display: inline-block;
      width: 148px;
    }

    .he-select {
      width: 100%;
    }

    .he-list {
      box-sizing: border-box;
      width: 100%;
      max-height: min(360px, calc(100vh - 32px));
      overflow-y: auto;
      padding: 4px;
      border: 1px solid var(--he-border);
      border-radius: 6px;
      outline: none;
      background: #fff;
      box-shadow: var(--he-shadow);
      color: var(--he-text);
      font: 500 14px/20px var(--he-ui-font);
    }

    [role='option'] {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      min-height: 34px;
      box-sizing: border-box;
      padding: 5px 8px 5px 10px;
      border-radius: 4px;
      white-space: nowrap;
      cursor: pointer;
    }

    .on {
      background: var(--he-hover);
    }

    [aria-selected='true'] {
      color: var(--he-accent);
    }

    @media (max-width: 767px) {
      [role='option'] {
        min-height: 44px;
      }
    }
  `,
})
export class SelectComponent {
  private static count = 0;

  label = input.required<string>();
  options = input.required<SelectOption[]>();
  value = input('');
  /** Подпись, если значения нет среди вариантов. */
  placeholder = input('');
  picked = output<string>();

  protected readonly id = `he-option-${SelectComponent.count++}-`;
  protected readonly positions = [
    { originX: 'start' as const, originY: 'bottom' as const, overlayX: 'start' as const, overlayY: 'top' as const, offsetY: 4 },
    { originX: 'start' as const, originY: 'top' as const, overlayX: 'start' as const, overlayY: 'bottom' as const, offsetY: -4 },
  ];
  protected open = signal(false);
  protected active = signal(0);
  protected text = computed(
    () => this.options().find((option) => option.value === this.value())?.label ?? this.placeholder()
  );
  private list = viewChild<ElementRef<HTMLElement>>('list');
  private trigger = viewChild.required<ElementRef<HTMLElement>>('trigger');
  private restore: (() => void) | null = null;

  protected toggle() {
    if (this.open()) {
      this.hide();
    } else {
      this.show();
    }
  }

  protected show() {
    this.restore = rememberSelection();
    this.active.set(Math.max(0, this.options().findIndex((option) => option.value === this.value())));
    this.open.set(true);
  }

  protected hide() {
    if (this.open()) {
      this.open.set(false);
      this.restore?.();
    }
  }

  protected focusList() {
    // Содержимое списка появляется вместе с наложением, к этому моменту оно уже есть.
    this.list()?.nativeElement.focus({ preventScroll: true });
    this.reveal();
  }

  protected onOutsideClick(event: Event) {
    if (!this.trigger().nativeElement.contains(event.target as Node)) {
      if (isInText(event.target)) {
        this.restore = null;
      }
      this.hide();
    }
  }

  protected pick(option: SelectOption | undefined) {
    this.hide();
    if (option) {
      this.picked.emit(option.value);
    }
  }

  protected onKey(event: KeyboardEvent) {
    const last = this.options().length - 1;
    const moves: Record<string, number> = {
      ArrowDown: Math.min(last, this.active() + 1),
      ArrowUp: Math.max(0, this.active() - 1),
      Home: 0,
      End: last,
    };
    if (event.key in moves) {
      this.active.set(moves[event.key]);
    } else if (event.key === 'Enter' || event.key === ' ') {
      this.pick(this.options()[this.active()]);
    } else if (event.key === 'Escape' || event.key === 'Tab') {
      this.hide();
    } else if (event.key.length === 1) {
      const next = this.findByLetter(event.key);
      if (next < 0) {
        return;
      }
      this.active.set(next);
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    this.reveal();
  }

  /** Следующий пункт на эту букву, по кругу. */
  private findByLetter(letter: string): number {
    const count = this.options().length;
    for (let step = 1; step <= count; step++) {
      const i = (this.active() + step) % count;
      if (this.options()[i].label.toLowerCase().startsWith(letter.toLowerCase())) {
        return i;
      }
    }
    return -1;
  }

  private reveal() {
    this.list()?.nativeElement.children[this.active()]?.scrollIntoView?.({ block: 'nearest' });
  }
}
