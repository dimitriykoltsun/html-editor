import { Component, ViewEncapsulation, computed, input, output } from '@angular/core';
import { BorderSide, TableStyle } from '../table/cell-format';
import { ColorMenuComponent } from '../ui/color-menu.component';
import { DragWindowDirective } from '../ui/drag-window.directive';
import { IconComponent, IconName } from '../ui/icon.component';
import { SelectComponent, SelectOption } from '../ui/select.component';

/** К чему относятся настройки: к тому, где стоит курсор. */
export type PanelContext = 'text' | 'table' | 'header' | 'footer';
export type HeaderFooterPart = 'page' | 'date' | 'time' | 'line';
export type TableAction =
  | 'row-above'
  | 'row-below'
  | 'column-left'
  | 'column-right'
  | 'equal-columns'
  | 'header-row'
  | 'header-column'
  | 'merge'
  | 'split'
  | 'delete';

export interface ParagraphState {
  name: string;
  count: number;
  lineHeight: string;
  spaceAfter: string;
  startsPage: boolean;
  /** Внутри таблиц, колонок и колонтитулов разрыв страницы не действует. */
  canStartPage: boolean;
}

export interface TableState {
  columns: number;
  rows: number;
  headerRow: boolean;
  headerColumn: boolean;
  style: TableStyle;
  canMerge: boolean;
  canSplit: boolean;
  fill: string;
  hiddenBorders: BorderSide[];
}

export interface HeaderFooterState {
  page: boolean;
  date: boolean;
  time: boolean;
  line: boolean;
  background: string;
}

export interface EditorField {
  name: string;
  type: string;
  icon: string;
  key: string;
  id: number;
}

const withCurrent = (choices: SelectOption[], value: string): SelectOption[] =>
  choices.some((choice) => choice.value === value)
    ? choices
    : [...choices, { value, label: value }];

@Component({
  selector: 'app-settings-panel',
  templateUrl: './settings-panel.component.html',
  styleUrl: './settings-panel.component.scss',
  encapsulation: ViewEncapsulation.None,
  imports: [ColorMenuComponent, DragWindowDirective, IconComponent, SelectComponent],
})
export class SettingsPanelComponent {
  context = input.required<PanelContext>();
  paragraph = input<ParagraphState | null>(null);
  table = input<TableState | null>(null);
  headerFooter = input<HeaderFooterState | null>(null);
  fields = input<EditorField[]>([]);
  paper = input('A4');
  papers = input<string[]>([]);
  orientation = input<'portrait' | 'landscape'>('portrait');
  hasHeader = input(false);
  hasFooter = input(false);
  rulers = input(true);
  /** Панель оторвана от края и стоит там, где её оставили. */
  floating = input(false);
  /** Телефон: панель выезжает снизу и не перетаскивается. */
  sheet = input(false);

  lineHeightChange = output<string>();
  spaceAfterChange = output<string>();
  startsPageChange = output<boolean>();
  paperChange = output<string>();
  orientationChange = output<'portrait' | 'landscape'>();
  headerFooterToggle = output<{ type: 'header' | 'footer'; on: boolean }>();
  headerFooterEdit = output<'header' | 'footer'>();
  tableAction = output<TableAction>();
  tableStyleChange = output<TableStyle>();
  fillChange = output<string>();
  borderToggle = output<BorderSide>();
  partToggle = output<HeaderFooterPart>();
  backgroundChange = output<string>();
  removeHeaderFooter = output<void>();
  insertField = output<EditorField>();
  fieldDrag = output<EditorField | null>();
  rulersChange = output<boolean>();
  minimized = output<void>();
  closed = output<void>();
  undocked = output<void>();
  docked = output<void>();

  protected readonly tableStyles: { value: TableStyle; name: string }[] = [
    { value: 'plain', name: 'Plain' },
    { value: 'gray', name: 'Gray' },
    { value: 'blue', name: 'Blue' },
  ];
  protected readonly insertions: { action: TableAction; name: string }[] = [
    { action: 'row-above', name: 'Row above' },
    { action: 'row-below', name: 'Row below' },
    { action: 'column-left', name: 'Column left' },
    { action: 'column-right', name: 'Column right' },
  ];
  protected readonly borders: { side: BorderSide; name: string; icon: IconName }[] = [
    { side: 'top', name: 'Top border', icon: 'top' },
    { side: 'right', name: 'Right border', icon: 'side-right' },
    { side: 'bottom', name: 'Bottom border', icon: 'bottom' },
    { side: 'left', name: 'Left border', icon: 'side-left' },
  ];
  protected readonly parts: { part: HeaderFooterPart; name: string }[] = [
    { part: 'page', name: 'Page number' },
    { part: 'date', name: 'Date' },
    { part: 'time', name: 'Time' },
  ];
  protected readonly orientations: SelectOption[] = [
    { value: 'portrait', label: 'Portrait' },
    { value: 'landscape', label: 'Landscape' },
  ];
  protected paperOptions = computed(() => this.papers().map((name) => ({ value: name, label: name })));
  protected lineHeights = computed(() =>
    withCurrent(
      [
        { value: '', label: 'Default' },
        { value: '1', label: '1' },
        { value: '1.15', label: '1.15' },
        { value: '1.5', label: '1.5' },
        { value: '2', label: '2' },
      ],
      this.paragraph()?.lineHeight ?? ''
    )
  );
  protected spaces = computed(() =>
    withCurrent(
      [
        { value: '', label: 'Default' },
        { value: '0px', label: '0 px' },
        { value: '8px', label: '8 px' },
        { value: '16px', label: '16 px' },
        { value: '24px', label: '24 px' },
        { value: '40px', label: '40 px' },
      ],
      this.paragraph()?.spaceAfter ?? ''
    )
  );
  protected title = computed(() => {
    const names = { table: 'Table', header: 'Header', footer: 'Footer', text: 'Document' };
    return names[this.context()];
  });
  protected hint = computed(() => {
    const table = this.table();
    if (this.context() === 'table') {
      const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
      return table ? `${count(table.columns, 'column')}, ${count(table.rows, 'row')}` : '';
    }
    if (this.context() !== 'text') {
      return 'The same on all pages. Edit it on any page.';
    }
    return this.paragraph() ? 'Text, page and fields' : 'Click in the text to set its spacing';
  });

  protected checked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }

  /** Нажатие кнопки не должно уводить курсор из документа. */
  protected keepCaret(event: Event) {
    const target = event.target as Element;
    if (!target.closest('input, [draggable="true"]')) {
      event.preventDefault();
    }
  }
}
