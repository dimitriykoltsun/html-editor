import {
  extendMergedColumns,
  extendMergedRows,
  hasMergedCells,
  mergeCells,
  mergedRange,
  splitCells,
} from './cell-merge';

const range = (minRow: number, minCol: number, maxRow = minRow, maxCol = minCol) => ({
  minRow,
  minCol,
  maxRow,
  maxCol,
});

function grid(rows: number, cols: number, text = true): HTMLTableElement {
  const table = document.createElement('table');
  for (let r = 0; r < rows; r++) {
    const row = table.insertRow();
    for (let c = 0; c < cols; c++) {
      row.insertCell().innerHTML =
        `<div class="table-cell"><div contenteditable="true">${text ? `${r}${c}` : ''}</div></div>`;
    }
  }
  return table;
}

const cell = (table: HTMLTableElement, r: number, c: number) => table.rows[r].cells[c];
const content = (table: HTMLTableElement, r: number, c: number) =>
  cell(table, r, c).querySelector('.table-cell > div')!;
const hidden = (table: HTMLTableElement) =>
  Array.from(table.rows).map((row) =>
    Array.from(row.cells)
      .map((td) => (td.style.display === 'none' ? 'x' : '.'))
      .join('')
  );

describe('объединение ячеек', () => {
  it('собирает текст всех ячеек в первой', () => {
    const table = grid(2, 2);
    mergeCells(table, range(0, 0, 1, 1));
    expect(content(table, 0, 0).innerHTML).toBe('00<div>01</div><div>10</div><div>11</div>');
    expect(content(table, 1, 1).innerHTML).toBe('');
    expect([cell(table, 0, 0).rowSpan, cell(table, 0, 0).colSpan]).toEqual([2, 2]);
    expect(hidden(table)).toEqual(['.x', 'xx']);
  });

  it('не добавляет пустых строк от пустых ячеек', () => {
    const table = grid(1, 3, false);
    content(table, 0, 1).innerHTML = '<br>';
    content(table, 0, 2).innerHTML = 'text';
    mergeCells(table, range(0, 0, 0, 2));
    expect(content(table, 0, 0).innerHTML).toBe('<div>text</div>');
  });

  it('переносит картинку, даже если текста в ячейке нет', () => {
    const table = grid(1, 2);
    content(table, 0, 1).innerHTML = '<img src="a.png">';
    mergeCells(table, range(0, 0, 0, 1));
    expect(content(table, 0, 0).querySelector('img')).toBeTruthy();
  });

  it('захватывает целиком уже объединённую область, если выделена её часть', () => {
    const table = grid(3, 3);
    mergeCells(table, range(0, 1, 1, 2));
    mergeCells(table, range(1, 0, 1, 1));
    expect(hidden(table)).toEqual(['.xx', 'xxx', '...']);
    expect(content(table, 0, 0).textContent).toBe('0001021112' + '10');
  });

  it('одну ячейку не меняет', () => {
    const table = grid(2, 2);
    const before = table.outerHTML;
    expect(mergeCells(table, range(1, 1))).toBeNull();
    expect(table.outerHTML).toBe(before);
  });
});

describe('разделение ячеек', () => {
  it('у правого нижнего края не падает и не трогает стили', () => {
    const table = grid(2, 2);
    cell(table, 0, 0).style.width = '120px';
    cell(table, 1, 1).style.background = 'red';
    mergeCells(table, range(0, 0, 1, 1));
    expect(splitCells(table, range(0, 0))).toBe(true);
    expect(hidden(table)).toEqual(['..', '..']);
    expect(cell(table, 0, 0).hasAttribute('colspan')).toBe(false);
    expect(cell(table, 0, 0).hasAttribute('rowspan')).toBe(false);
    expect(cell(table, 0, 0).style.width).toBe('120px');
    expect(cell(table, 1, 1).style.background).toBe('red');
  });

  it('не задевает соседние ячейки', () => {
    const table = grid(1, 3);
    cell(table, 0, 2).style.background = 'red';
    cell(table, 0, 2).className = 'html-editor--hide-top';
    mergeCells(table, range(0, 0, 0, 1));
    splitCells(table, range(0, 0));
    expect(cell(table, 0, 2).style.background).toBe('red');
    expect(cell(table, 0, 2).className).toBe('html-editor--hide-top');
  });

  it('обычную ячейку не меняет', () => {
    const table = grid(1, 2);
    expect(hasMergedCells(table, range(0, 1))).toBe(false);
    expect(splitCells(table, range(0, 1))).toBe(false);
  });
});

describe('вставка внутрь объединённой области', () => {
  it('новая строка расширяет область', () => {
    const table = grid(3, 2);
    mergeCells(table, range(0, 0, 1, 0));
    const row = table.insertRow(1);
    row.insertCell();
    row.insertCell();
    extendMergedRows(table, 1);
    expect(cell(table, 0, 0).rowSpan).toBe(3);
    expect(hidden(table)).toEqual(['..', 'x.', 'x.', '..']);
  });

  it('новый столбец расширяет область', () => {
    const table = grid(2, 3);
    mergeCells(table, range(0, 0, 0, 1));
    Array.from(table.rows).forEach((row) => row.insertCell(1));
    extendMergedColumns(table, 1);
    expect(cell(table, 0, 0).colSpan).toBe(3);
    expect(hidden(table)).toEqual(['.xx.', '....']);
  });

  it('строка после области её не меняет', () => {
    const table = grid(2, 2);
    mergeCells(table, range(0, 0, 1, 0));
    expect(mergedRange(table, range(0, 0)).maxRow).toBe(1);
    const row = table.insertRow(2);
    row.insertCell();
    row.insertCell();
    extendMergedRows(table, 2);
    expect(cell(table, 0, 0).rowSpan).toBe(2);
    expect(hidden(table)[2]).toBe('..');
  });
});
