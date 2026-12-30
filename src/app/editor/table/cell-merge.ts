/**
 * Объединение ячеек. Сетка таблицы всегда полная: закрытые ячейки остаются в
 * DOM с `display: none`, поэтому `rows[r].cells[c]` — это и есть координаты.
 */
export interface CellRange {
  minRow: number;
  minCol: number;
  maxRow: number;
  maxCol: number;
}

const MEDIA = 'img, iframe, table, hr, [template-var]';

/** Объединённые области таблицы. */
function mergedRanges(table: HTMLTableElement): CellRange[] {
  return Array.from(table.rows).flatMap((row, minRow) =>
    Array.from(row.cells)
      .map((cell, minCol) => ({
        minRow,
        minCol,
        maxRow: Math.min(minRow + cell.rowSpan, table.rows.length) - 1,
        maxCol: Math.min(minCol + cell.colSpan, row.cells.length) - 1,
      }))
      .filter((r) => r.maxRow > r.minRow || r.maxCol > r.minCol)
  );
}

const intersects = (a: CellRange, b: CellRange) =>
  a.minRow <= b.maxRow && b.minRow <= a.maxRow && a.minCol <= b.maxCol && b.minCol <= a.maxCol;

function cellsIn(table: HTMLTableElement, range: CellRange): HTMLTableCellElement[] {
  return Array.from(table.rows)
    .slice(range.minRow, range.maxRow + 1)
    .flatMap((row) => Array.from(row.cells).slice(range.minCol, range.maxCol + 1));
}

/** Расширяет выделение так, чтобы оно не резало объединённые области. */
export function mergedRange(table: HTMLTableElement, range: CellRange): CellRange {
  const areas = mergedRanges(table);
  let result = range;
  let grown: boolean;
  do {
    const previous = result;
    for (const area of areas.filter((r) => intersects(r, previous))) {
      result = {
        minRow: Math.min(result.minRow, area.minRow),
        minCol: Math.min(result.minCol, area.minCol),
        maxRow: Math.max(result.maxRow, area.maxRow),
        maxCol: Math.max(result.maxCol, area.maxCol),
      };
    }
    grown =
      result.minRow < previous.minRow ||
      result.minCol < previous.minCol ||
      result.maxRow > previous.maxRow ||
      result.maxCol > previous.maxCol;
  } while (grown);
  return result;
}

export function hasMergedCells(table: HTMLTableElement, range: CellRange): boolean {
  return mergedRanges(table).some((area) => intersects(area, range));
}

/** Разделяет все объединённые области выделения; текст остаётся в первой ячейке. */
export function splitCells(table: HTMLTableElement, range: CellRange): boolean {
  const areas = mergedRanges(table).filter((area) => intersects(area, range));
  for (const area of areas) {
    const [first, ...covered] = cellsIn(table, area);
    first.removeAttribute('colspan');
    first.removeAttribute('rowspan');
    covered.forEach((cell) => {
      cell.style.removeProperty('display');
      if (!cell.getAttribute('style')) {
        cell.removeAttribute('style');
      }
    });
  }
  return areas.length > 0;
}

/** Объединяет выделение и собирает содержимое в первой ячейке. */
export function mergeCells(
  table: HTMLTableElement,
  range: CellRange
): HTMLTableCellElement | null {
  const area = mergedRange(table, range);
  const cells = cellsIn(table, area);
  if (cells.length < 2) {
    return null;
  }
  splitCells(table, area);
  const [first, ...covered] = cells;
  covered.forEach((cell) => {
    moveContent(cell, first);
    cell.style.display = 'none';
  });
  setSpan(first, area.maxRow - area.minRow + 1, area.maxCol - area.minCol + 1);
  return first;
}

/** Строка `index` только что вставлена: область, внутрь которой она попала, растёт. */
export function extendMergedRows(table: HTMLTableElement, index: number): void {
  for (const area of mergedRanges(table)) {
    if (area.minRow < index && index <= area.maxRow) {
      const first = table.rows[area.minRow].cells[area.minCol];
      setSpan(first, first.rowSpan + 1, first.colSpan);
      hide(table, { ...area, minRow: index, maxRow: index });
    }
  }
}

/** То же для столбца: он уже вставлен во все строки. */
export function extendMergedColumns(table: HTMLTableElement, index: number): void {
  for (const area of mergedRanges(table)) {
    if (area.minCol < index && index <= area.maxCol) {
      const first = table.rows[area.minRow].cells[area.minCol];
      setSpan(first, first.rowSpan, first.colSpan + 1);
      hide(table, { ...area, minCol: index, maxCol: index });
    }
  }
}

function hide(table: HTMLTableElement, range: CellRange): void {
  cellsIn(table, range).forEach((cell) => (cell.style.display = 'none'));
}

function setSpan(cell: HTMLTableCellElement, rows: number, cols: number): void {
  for (const [name, value] of [['rowspan', rows], ['colspan', cols]] as const) {
    if (value > 1) {
      cell.setAttribute(name, String(value));
    } else {
      cell.removeAttribute(name);
    }
  }
}

function moveContent(from: HTMLTableCellElement, to: HTMLTableCellElement): void {
  const source = from.querySelector('.table-cell > div');
  const target = to.querySelector('.table-cell > div');
  if (!source || !target || isEmpty(source)) {
    return;
  }
  if (isEmpty(target)) {
    target.replaceChildren();
  }
  const line = document.createElement('div');
  line.append(...Array.from(source.childNodes));
  target.append(line);
}

const isEmpty = (el: Element) => !el.textContent?.trim() && !el.querySelector(MEDIA);
