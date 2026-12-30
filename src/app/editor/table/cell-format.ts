import { CellRange } from './cell-merge';

/** Оформление ячеек и таблицы. Имена классов синхронизированы с SCSS. */
export type BorderSide = 'top' | 'right' | 'bottom' | 'left';
export type TableStyle = 'plain' | 'gray' | 'blue';

export const BORDER_SIDES: BorderSide[] = ['top', 'right', 'bottom', 'left'];

/** Сосед по ту сторону границы: линия видна, пока её рисует хотя бы один из двух. */
const NEIGHBOUR: Record<BorderSide, { row: number; col: number; side: BorderSide }> = {
  top: { row: -1, col: 0, side: 'bottom' },
  bottom: { row: 1, col: 0, side: 'top' },
  left: { row: 0, col: -1, side: 'right' },
  right: { row: 0, col: 1, side: 'left' },
};

const STYLE_CLASS: Record<Exclude<TableStyle, 'plain'>, string> = {
  gray: 'table-template-1',
  blue: 'table-template-2',
};

const hideClass = (side: BorderSide) => `html-editor--hide-${side}`;

interface CellPosition {
  row: number;
  col: number;
  cell: HTMLTableCellElement;
}

function cellsIn(table: HTMLTableElement, range: CellRange): CellPosition[] {
  const cells: CellPosition[] = [];
  for (let row = range.minRow; row <= range.maxRow; row++) {
    for (let col = range.minCol; col <= range.maxCol; col++) {
      const cell = table.rows[row]?.cells[col];
      if (cell) {
        cells.push({ row, col, cell });
      }
    }
  }
  return cells;
}

/** Ячейки вдоль одной стороны выделения. */
function edge(table: HTMLTableElement, range: CellRange, side: BorderSide): CellPosition[] {
  return cellsIn(table, {
    minRow: side === 'bottom' ? range.maxRow : range.minRow,
    maxRow: side === 'top' ? range.minRow : range.maxRow,
    minCol: side === 'right' ? range.maxCol : range.minCol,
    maxCol: side === 'left' ? range.minCol : range.maxCol,
  });
}

/** Пустой цвет убирает заливку. */
export function fillCells(table: HTMLTableElement, range: CellRange, color: string): void {
  for (const { cell } of cellsIn(table, range)) {
    cell.style.background = color;
    if (!cell.getAttribute('style')) {
      cell.removeAttribute('style');
    }
  }
}

/** Стороны выделения, на которых граница полностью скрыта. */
export function hiddenBorders(table: HTMLTableElement, range: CellRange): BorderSide[] {
  return BORDER_SIDES.filter((side) => {
    const cells = edge(table, range, side);
    return cells.length > 0 && cells.every(({ cell }) => cell.classList.contains(hideClass(side)));
  });
}

export function toggleBorder(table: HTMLTableElement, range: CellRange, side: BorderSide): void {
  const hide = !hiddenBorders(table, range).includes(side);
  const other = NEIGHBOUR[side];
  for (const { row, col, cell } of edge(table, range, side)) {
    cell.classList.toggle(hideClass(side), hide);
    table.rows[row + other.row]?.cells[col + other.col]?.classList.toggle(
      hideClass(other.side),
      hide
    );
  }
}

export function tableStyle(table: HTMLTableElement): TableStyle {
  if (table.classList.contains(STYLE_CLASS.gray)) {
    return 'gray';
  }
  return table.classList.contains(STYLE_CLASS.blue) ? 'blue' : 'plain';
}

export function setTableStyle(table: HTMLTableElement, style: TableStyle): void {
  table.classList.remove(...Object.values(STYLE_CLASS));
  if (style !== 'plain') {
    table.classList.add(STYLE_CLASS[style]);
  }
}

/** Ширину столбцов задают ячейки первой строки. */
export function equalizeColumns(table: HTMLTableElement): void {
  const cells = Array.from(table.rows[0]?.cells ?? []);
  cells.forEach((cell) => (cell.style.width = `${100 / cells.length}%`));
}
