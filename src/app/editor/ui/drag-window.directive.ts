import { Directive, ElementRef, inject, input, output } from '@angular/core';

const EDGE = 8;
/** Столько от окна всегда остаётся на экране снизу, чтобы его можно было схватить. */
const REACH = 160;

/**
 * Заголовок, за который окно перетаскивают. Значение — селектор окна.
 * Окно получает position: fixed и не выходит за край экрана.
 */
@Directive({
  selector: '[appDragWindow]',
  host: {
    class: 'he-drag-handle',
    '(pointerdown)': 'start($event)',
    '(window:resize)': 'keepInside()',
  },
})
export class DragWindowDirective {
  appDragWindow = input.required<string>();
  dragDisabled = input(false);
  /** Окно сдвинули с его места. */
  detached = output<void>();

  private readonly handle: HTMLElement = inject(ElementRef).nativeElement;

  protected start(event: PointerEvent) {
    const target = this.target();
    if (!target || this.dragDisabled() || event.button || (event.target as Element).closest('button, input, a')) {
      return;
    }
    const box = target.getBoundingClientRect();
    let moving = false;
    const move = ({ clientX, clientY }: PointerEvent) => {
      // Дрожание руки при нажатии — ещё не перетаскивание.
      if (!moving && Math.hypot(clientX - event.clientX, clientY - event.clientY) < 4) {
        return;
      }
      if (!moving) {
        moving = true;
        target.style.width = box.width ? `${box.width}px` : '';
        this.detached.emit();
      }
      this.place(target, box.left + clientX - event.clientX, box.top + clientY - event.clientY);
    };
    const stop = () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', stop);
      document.removeEventListener('pointercancel', stop);
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', stop);
    document.addEventListener('pointercancel', stop);
  }

  protected keepInside() {
    const target = this.target();
    if (target?.style.position === 'fixed') {
      this.place(target, parseFloat(target.style.left), parseFloat(target.style.top));
    }
  }

  private target(): HTMLElement | null {
    return this.handle.closest<HTMLElement>(this.appDragWindow());
  }

  private place(target: HTMLElement, left: number, top: number) {
    const width = parseFloat(target.style.width) || 0;
    const clamp = (value: number, max: number) => Math.max(EDGE, Math.min(value, max));
    target.style.position = 'fixed';
    target.style.margin = '0';
    target.style.right = target.style.bottom = 'auto';
    target.style.left = `${clamp(left, window.innerWidth - width - EDGE)}px`;
    target.style.top = `${clamp(top, window.innerHeight - REACH)}px`;
    target.style.setProperty('--window-top', target.style.top);
  }
}

/** Возвращает окно туда, где его держит разметка. */
export function resetWindow(target: HTMLElement) {
  for (const name of ['position', 'margin', 'left', 'top', 'right', 'bottom', 'width', '--window-top']) {
    target.style.removeProperty(name);
  }
}
