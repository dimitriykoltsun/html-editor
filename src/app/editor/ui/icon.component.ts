import { Component, computed, input } from '@angular/core';

/** Контурные значки интерфейса: одна сетка 24×24, одна толщина линии. */
const ICONS = {
  undo: 'M9 5L4 10l5 5M4 10h10a5 5 0 0 1 0 10h-2',
  redo: 'M15 5l5 5-5 5M20 10H10a5 5 0 0 0 0 10h2',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5',
  download: 'M12 4v11M7 11l5 5 5-5M5 20h14',
  close: 'M6 6l12 12M18 6L6 18',
  chevron: 'M7 10l5 5 5-5',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  minimize: 'M6 18h12',
  dock: 'M4 5h16v14H4zM15 5v14M8 9l3 3-3 3',
  eyedropper: 'M13 7l4 4M11 9l6 6M14.5 5.5l1.5-1.5a2.1 2.1 0 0 1 4 4l-1.5 1.5M12 10l-7 7v2h2l7-7',
  bold: 'M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z',
  italic: 'M10 5h7M7 19h7M14 5l-4 14',
  underline: 'M7 5v6a5 5 0 0 0 10 0V5M6 20h12',
  strike: 'M5 12h14M16 8c0-2-2-3-4-3s-4 1-4 3M8 16c0 2 2 3 4 3s4-1 4-3',
  color: 'M7 15l5-11 5 11M9 11h6',
  highlight: 'M14 4l6 6-8 8H7l-2-2v-2zM11 7l6 6',
  left: 'M4 6h16M4 10h10M4 14h16M4 18h10',
  center: 'M4 6h16M7 10h10M4 14h16M7 18h10',
  right: 'M4 6h16M10 10h10M4 14h16M10 18h10',
  ordered: 'M10 6h10M10 12h10M10 18h10M4 5l1.5-1v5M4 14h2.5L4 17.5h2.5',
  unordered: 'M10 6h10M10 12h10M10 18h10M5 6h.01M5 12h.01M5 18h.01',
  table: 'M4 5h16v14H4zM4 10h16M10 5v14',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01',
  columns: 'M4 5h7v14H4zM13 5h7v14h-7z',
  'columns-3': 'M4 5h4v14H4zM10 5h4v14h-4zM16 5h4v14h-4z',
  'columns-wide-left': 'M4 5h10v14H4zM16 5h4v14h-4z',
  'columns-wide-right': 'M4 5h4v14H4zM10 5h10v14H10z',
  'columns-wide-center': 'M3 5h3v14H3zM8 5h8v14H8zM18 5h3v14h-3z',
  frame: 'M5 5h14v14H5z',
  'row-below': 'M4 4h16v8H4zM12 15v6M9 18h6',
  'column-right': 'M4 4h8v16H4zM15 12h6M18 9v6',
  merge: 'M4 5h16v14H4zM7 12h3M14 12h3M9 10l2 2-2 2M15 10l-2 2 2 2',
  split: 'M4 5h16v14H4zM12 5v14M9 12H6.5M15 12h2.5',
  fill: 'M5 12l6-6 6 6-6 6zM11 6L8.5 3.5M19.5 15s1.5 2 1.5 3a1.5 1.5 0 0 1-3 0c0-1 1.5-3 1.5-3z',
  link: 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1',
  rule: 'M4 12h16M7 7h10M7 17h10',
  'page-break': 'M6 3v5h12V3M6 21v-5h12v5M3 12h3M9 12h2M13 12h2M18 12h3',
  plus: 'M12 5v14M5 12h14',
  trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
  print: 'M7 9V4h10v5M7 17H4V9h16v8h-3M7 14h10v6H7z',
  keyboard: 'M3 7h18v11H3zM7 15h10M7 11h.01M11 11h.01M15 11h.01',
  back: 'M11 6l-6 6 6 6M5 12h14',
  top: 'M4 5h16M8 12h.01M12 12h.01M16 12h.01M8 18h.01M12 18h.01M16 18h.01',
  bottom: 'M4 19h16M8 12h.01M12 12h.01M16 12h.01M8 6h.01M12 6h.01M16 6h.01',
  'side-left': 'M5 4v16M12 8h.01M12 12h.01M12 16h.01M18 8h.01M18 12h.01M18 16h.01',
  'side-right': 'M19 4v16M12 8h.01M12 12h.01M12 16h.01M6 8h.01M6 12h.01M6 16h.01',
} as const;

export type IconName = keyof typeof ICONS;

@Component({
  selector: 'app-icon',
  host: { 'aria-hidden': 'true', style: 'display: inline-flex; flex: none' },
  template: `
    <svg
      [attr.width]="size()"
      [attr.height]="size()"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.75"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <path [attr.d]="path()" />
    </svg>
  `,
})
export class IconComponent {
  name = input.required<IconName>();
  size = input(20);
  protected path = computed(() => ICONS[this.name()]);
}
