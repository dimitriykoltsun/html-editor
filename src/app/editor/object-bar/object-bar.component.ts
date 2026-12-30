import { Component, ViewEncapsulation, input, output } from '@angular/core';
import { TableAction, TableState } from '../settings-panel/settings-panel.component';
import { ColorMenuComponent } from '../ui/color-menu.component';
import { IconComponent, IconName } from '../ui/icon.component';
import { SelectComponent, SelectOption } from '../ui/select.component';
import { ObjectState, StyleName } from './document-object';

const pixels = (values: number[]): SelectOption[] =>
  values.map((value) => ({ value: `${value}px`, label: `${value} px` }));

/**
 * Полоса кнопок у выбранного элемента: таблицы, колонок, картинки, линии, поля.
 * Лежит рядом с документом, а не в нём, поэтому в текст и модель не попадает.
 */
@Component({
  selector: 'app-object-bar',
  templateUrl: './object-bar.component.html',
  styleUrl: './object-bar.component.scss',
  encapsulation: ViewEncapsulation.None,
  imports: [ColorMenuComponent, IconComponent, SelectComponent],
  host: {
    class: 'html-editor--object-bar',
    role: 'toolbar',
    '[attr.aria-label]': 'names[state().kind]',
    '(mousedown)': 'keepCaret($event)',
  },
})
export class ObjectBarComponent {
  state = input.required<ObjectState>();
  table = input<TableState | null>(null);

  tableAction = output<TableAction>();
  tableFill = output<string>();
  /** Открыть панель с остальными настройками. */
  more = output<void>();
  layoutChange = output<string>();
  borderToggle = output<void>();
  styleChange = output<{ name: StyleName; value: string }>();
  remove = output<void>();
  /** Курсор над «Удалить»: показать, что именно исчезнет. */
  removeHint = output<boolean>();

  protected readonly names = {
    table: 'Table',
    columns: 'Columns',
    media: 'Image',
    line: 'Horizontal line',
    break: 'Page break',
    field: 'Field',
  };
  protected readonly layouts: { type: string; name: string; icon: IconName }[] = [
    { type: '1:1', name: 'Two equal columns', icon: 'columns' },
    { type: '1:1:1', name: 'Three equal columns', icon: 'columns-3' },
    { type: '3:1', name: 'Wide left column', icon: 'columns-wide-left' },
    { type: '1:3', name: 'Wide right column', icon: 'columns-wide-right' },
    { type: '1:2:1', name: 'Wide middle column', icon: 'columns-wide-center' },
  ];
  protected readonly fieldSizes = pixels([10, 12, 14, 16, 20, 24, 32]);
  protected readonly lineSizes = pixels([1, 2, 3, 4, 5, 6, 8, 10]);
  protected readonly fonts: SelectOption[] = ['Manrope', 'Roboto'].map((name) => ({
    value: name,
    label: name,
    font: `500 14px/20px ${name}, sans-serif`,
  }));

  protected style(name: StyleName, value: string) {
    this.styleChange.emit({ name, value });
  }

  protected keepCaret(event: Event) {
    event.preventDefault();
  }
}
