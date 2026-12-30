import { toHex } from '../ui/color';

/** Вставленный элемент, у которого есть своя полоса кнопок. */
export type ObjectKind = 'table' | 'columns' | 'media' | 'line' | 'break' | 'field';

export interface DocumentObject {
  kind: ObjectKind;
  element: HTMLElement;
}

/** То, что показывает полоса: значения читаются из самого элемента. */
export interface ObjectState {
  kind: ObjectKind;
  name: string;
  layout: string;
  border: boolean;
  bold: boolean;
  color: string;
  fill: string;
  size: string;
  font: string;
}

const KINDS: [ObjectKind, string][] = [
  ['field', '.html-editor--chips-wrap'],
  ['media', '.img-wrap'],
  ['break', 'hr.break-page-line'],
  ['line', 'hr'],
  ['table', '.table-container'],
  ['columns', '.html-editor--row'],
];

/** Ближайший к узлу элемент с полосой: поле в ячейке — поле, а не таблица. */
export function findObject(node: Element): DocumentObject | null {
  const element = node.closest<HTMLElement>(KINDS.map(([, selector]) => selector).join(', '));
  const kind = element && KINDS.find(([, selector]) => element.matches(selector))?.[0];
  return kind ? { kind, element } : null;
}

/** Таблица и колонки остаются выбранными, пока в них курсор; остальное — по нажатию. */
export const holdsCaret = (kind: ObjectKind) => kind === 'table' || kind === 'columns';

const label = (chip: HTMLElement) => chip.querySelector<HTMLElement>('.html-editor--chips');

export function readObject({ kind, element }: DocumentObject): ObjectState {
  const text = label(element);
  return {
    kind,
    name: text?.textContent?.trim() ?? '',
    layout: element.getAttribute('type') ?? '',
    border: !element.querySelector('.layout-col.toogle-layout-border'),
    bold: +element.style.fontWeight >= 600,
    color: toHex(kind === 'line' ? getComputedStyle(element).borderTopColor : element.style.color),
    fill: toHex(element.style.backgroundColor),
    size: kind === 'line' ? element.style.borderTopWidth || '1px' : text?.style.fontSize || '14px',
    font: text?.style.fontFamily.split(',')[0].replace(/["']/g, '').trim() || 'Manrope',
  };
}

export type StyleName = 'bold' | 'color' | 'fill' | 'size' | 'font';

/** Меняет оформление поля или линии. Пустое значение возвращает вид по умолчанию. */
export function styleObject({ kind, element }: DocumentObject, name: StyleName, value: string): void {
  if (kind === 'line') {
    element.style[name === 'color' ? 'borderTopColor' : 'borderTopWidth'] = value;
    return;
  }
  const text = label(element);
  switch (name) {
    case 'bold':
      element.style.fontWeight = value;
      break;
    case 'color':
      element.style.color = value;
      break;
    case 'fill':
      element.style.background = value;
      break;
    case 'size':
      text?.style.setProperty('font-size', value);
      break;
    case 'font':
      text?.style.setProperty('font-family', value, 'important');
      break;
  }
}
