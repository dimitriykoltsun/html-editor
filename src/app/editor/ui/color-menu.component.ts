import { CdkConnectedOverlay, CdkOverlayOrigin } from '@angular/cdk/overlay';
import { Component, ElementRef, Injector, afterNextRender, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { DOCUMENT_COLORS, Hsv, NamedColor, colorName, hexToHsv, hsvToHex, parseHex } from './color';
import { isInText, rememberSelection } from './keep-selection';
import { IconComponent, IconName } from './icon.component';

interface EyeDropperApi {
  open(): Promise<{ sRGBHex: string }>;
}

/** Последние свои цвета — общие для всех меню редактора. */
const recentColors = signal<string[]>([]);

/**
 * Кнопка с выбором цвета: палитра документа, свой цвет и пипетка.
 * Пипетка есть только в браузерах с EyeDropper API (Chrome, Edge).
 */
@Component({
  selector: 'app-color-menu',
  imports: [CdkConnectedOverlay, CdkOverlayOrigin, IconComponent],
  templateUrl: './color-menu.component.html',
  styleUrl: './color-menu.component.scss',
})
export class ColorMenuComponent {
  label = input.required<string>();
  /** Значок кнопки; без него кнопка — сам образец цвета. */
  icon = input<IconName | null>(null);
  value = input('');
  /** text — сначала тёмные цвета, fill — сначала светлые. */
  tone = input<'text' | 'fill'>('fill');
  /** Подпись пункта без цвета; пустая — пункта нет. */
  none = input('No color');
  /** Пустая строка — без цвета. */
  picked = output<string>();

  protected readonly recent = recentColors;
  protected readonly canPickFromScreen = 'EyeDropper' in window;
  protected readonly positions = [
    { originX: 'start' as const, originY: 'bottom' as const, overlayX: 'start' as const, overlayY: 'top' as const, offsetY: 6 },
    { originX: 'start' as const, originY: 'top' as const, overlayX: 'start' as const, overlayY: 'bottom' as const, offsetY: -6 },
    { originX: 'end' as const, originY: 'bottom' as const, overlayX: 'end' as const, overlayY: 'top' as const, offsetY: 6 },
  ];
  protected open = signal(false);
  protected custom = signal(false);
  protected hsv = signal<Hsv>({ h: 170, s: 0.9, v: 0.42 });
  /** Текст в поле кода: может быть недописан. */
  protected code = signal('');
  protected draft = computed(() => hsvToHex(this.hsv()));
  protected rows = computed(() => {
    const { neutral, dark, base, light, pale } = DOCUMENT_COLORS;
    return this.tone() === 'text'
      ? [neutral, dark, base, light, pale]
      : [neutral, pale, light, base, dark];
  });
  protected title = computed(() => {
    const value = this.value();
    return `${this.label()}: ${value ? colorName(value) : this.none() || 'not set'}`;
  });
  private trigger = viewChild.required<ElementRef<HTMLElement>>('trigger');
  private panel = viewChild<ElementRef<HTMLElement>>('panel');
  private overlay = viewChild.required(CdkConnectedOverlay);
  private injector = inject(Injector);
  private restore: (() => void) | null = null;

  protected toggle() {
    if (this.open()) {
      this.hide();
      return;
    }
    this.restore = rememberSelection();
    this.custom.set(false);
    this.setDraft(this.value() || '#0b6b5e');
    this.open.set(true);
  }

  protected hide() {
    if (this.open()) {
      this.open.set(false);
      this.restore?.();
    }
  }

  /** Меню стало выше: сдвигаем его, чтобы оно не ушло за край экрана. */
  protected showCustom() {
    this.custom.set(true);
    afterNextRender(() => this.overlay().overlayRef?.updatePosition(), { injector: this.injector });
  }

  protected focusPanel() {
    this.panel()?.nativeElement.focus({ preventScroll: true });
  }

  protected onOutsideClick(event: Event) {
    if (!this.trigger().nativeElement.contains(event.target as Node)) {
      if (isInText(event.target)) {
        this.restore = null;
      }
      this.hide();
    }
  }

  protected pick(color: string) {
    this.hide();
    this.picked.emit(color);
  }

  /** Свой цвет запоминается, чтобы применить его ещё раз. */
  protected pickCustom(color: string) {
    if (!color) {
      return;
    }
    recentColors.update((list) => [color, ...list.filter((item) => item !== color)].slice(0, 8));
    this.pick(color);
  }

  protected async pickFromScreen() {
    const Dropper = (window as unknown as { EyeDropper: new () => EyeDropperApi }).EyeDropper;
    try {
      const { sRGBHex } = await new Dropper().open();
      this.pickCustom(parseHex(sRGBHex));
    } catch {
      // Пипетку отменили клавишей Escape — меню остаётся открытым.
    }
  }

  protected setDraft(hex: string) {
    this.hsv.set(hexToHsv(hex));
    this.code.set(hex);
  }

  protected setHue(event: Event) {
    this.updateHsv({ h: +(event.target as HTMLInputElement).value });
  }

  protected typeCode(event: Event) {
    const text = (event.target as HTMLInputElement).value;
    const hex = parseHex(text);
    this.code.set(text);
    if (hex) {
      this.hsv.set(hexToHsv(hex));
    }
  }

  protected applyCode() {
    this.pickCustom(parseHex(this.code()));
  }

  protected isCode(): boolean {
    return !!parseHex(this.code());
  }

  protected dragShade(event: PointerEvent) {
    const area = event.currentTarget as HTMLElement;
    const move = ({ clientX, clientY }: PointerEvent) => {
      const box = area.getBoundingClientRect();
      const part = (value: number) => Math.min(1, Math.max(0, value));
      this.updateHsv({
        s: part((clientX - box.left) / (box.width || 1)),
        v: 1 - part((clientY - box.top) / (box.height || 1)),
      });
    };
    const stop = () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', stop);
      document.removeEventListener('pointercancel', stop);
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', stop);
    document.addEventListener('pointercancel', stop);
    move(event);
  }

  protected moveShade(event: KeyboardEvent) {
    const step = event.shiftKey ? 0.1 : 0.02;
    const { s, v } = this.hsv();
    const part = (value: number) => Math.min(1, Math.max(0, value));
    const moves: Record<string, Partial<Hsv>> = {
      ArrowLeft: { s: part(s - step) },
      ArrowRight: { s: part(s + step) },
      ArrowUp: { v: part(v + step) },
      ArrowDown: { v: part(v - step) },
    };
    if (moves[event.key]) {
      event.preventDefault();
      this.updateHsv(moves[event.key]);
    }
  }

  /** Нажатие в меню не снимает выделение в документе. */
  protected keepCaret(event: Event) {
    if (!(event.target as Element).closest('input')) {
      event.preventDefault();
    }
  }

  protected isOn(color: NamedColor): boolean {
    return color.value === this.value();
  }

  private updateHsv(change: Partial<Hsv>) {
    this.hsv.update((hsv) => ({ ...hsv, ...change }));
    this.code.set(this.draft());
  }
}
