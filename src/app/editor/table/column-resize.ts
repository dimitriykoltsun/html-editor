/** Уже этого столбец не сделать, даже если в нём пусто. */
const MIN_WIDTH = 24;

export interface ColumnDrag {
  /** Смещение границы от места, где её взяли. */
  move(dx: number): void;
}

const widthOf = (cell: HTMLElement) => cell.getBoundingClientRect().width;

/**
 * Перетаскивание правой границы столбца. Ширину делят только два соседа: если
 * сосед сжат до содержимого, граница останавливается. Без этого браузер забирает
 * недостающее место у остальных столбцов таблицы.
 *
 * Последнему столбцу ширина не пишется: он занимает остаток строки.
 */
export function startColumnDrag(cell: HTMLTableCellElement, asShare = false): ColumnDrag | null {
  const row = cell.parentElement as HTMLTableRowElement;
  // Ячейки, закрытые объединением, остаются в DOM скрытыми.
  const cells = Array.from(row.cells).filter((el) => el.style.display !== 'none');
  const next = cells[cells.indexOf(cell) + 1];
  if (!next) {
    return null;
  }
  const last = cells[cells.length - 1];
  const tableWidth = widthOf(row.closest('table')!);
  const write = (el: HTMLElement, width: number) => {
    if (el !== last) {
      el.style.width = asShare ? `${(width / tableWidth) * 100}%` : `${width}px`;
    }
  };

  // Записанные ширины могли разойтись с видимыми: закрепляем то, что на экране.
  const widths = cells.map(widthOf);
  last.style.width = '';
  cells.forEach((el, i) => write(el, widths[i]));
  // Рамка и отступы, которые браузер прибавляет к записанной ширине.
  const extra = new Map(cells.map((el, i) => [el, el === last ? 0 : widthOf(el) - widths[i]]));
  const setWidth = (el: HTMLElement, width: number) => write(el, Math.max(1, width - extra.get(el as HTMLTableCellElement)!));
  cells.forEach((el, i) => setWidth(el, widths[i]));

  const start = widths[cells.indexOf(cell)];
  const total = start + widths[cells.indexOf(next)];
  const split = (width: number) => {
    setWidth(cell, width);
    setWidth(next, total - width);
  };
  // Минимум по содержимому знает только браузер: просим 1px и смотрим, что вышло.
  split(1);
  const min = Math.max(MIN_WIDTH, Math.ceil(widthOf(cell)));
  split(total - 1);
  const max = total - Math.max(MIN_WIDTH, Math.ceil(widthOf(next)));
  split(start);

  return {
    move: (dx) => split(Math.max(Math.min(min, start), Math.min(Math.max(max, start), start + dx))),
  };
}
