import {
  equalizeColumns,
  fillCells,
  hiddenBorders,
  setTableStyle,
  tableStyle,
  toggleBorder,
} from './cell-format';

const range = (minRow: number, minCol: number, maxRow = minRow, maxCol = minCol) => ({
  minRow,
  minCol,
  maxRow,
  maxCol,
});

describe('cell-format', () => {
  let table: HTMLTableElement;
  const cell = (row: number, col: number) => table.rows[row].cells[col];

  beforeEach(() => {
    const host = document.createElement('div');
    host.innerHTML = `<table class="table">${'<tr><td></td><td></td><td></td></tr>'.repeat(3)}</table>`;
    table = host.querySelector('table')!;
  });

  it('заливает только выделение, пустой цвет убирает заливку без следов', () => {
    fillCells(table, range(0, 0, 1, 1), '#ff0000');
    expect(cell(1, 1).style.background).toBe('rgb(255, 0, 0)');
    expect(cell(2, 2).style.background).toBe('');
    fillCells(table, range(0, 0, 2, 2), '');
    expect(cell(0, 0).hasAttribute('style')).toBe(false);
  });

  it('прячет внешнюю границу выделения вместе с границей соседа', () => {
    toggleBorder(table, range(1, 0, 1, 1), 'bottom');
    expect(cell(1, 0).classList).toContain('html-editor--hide-bottom');
    expect(cell(1, 1).classList).toContain('html-editor--hide-bottom');
    expect(cell(2, 0).classList).toContain('html-editor--hide-top');
    expect(cell(1, 2).classList).not.toContain('html-editor--hide-bottom');
    expect(hiddenBorders(table, range(1, 0, 1, 1))).toEqual(['bottom']);
  });

  it('второе нажатие возвращает границу у всех ячеек, даже если они отличались', () => {
    toggleBorder(table, range(0, 1), 'left');
    toggleBorder(table, range(0, 1, 2, 1), 'left');
    expect(hiddenBorders(table, range(0, 1, 2, 1))).toEqual(['left']);
    toggleBorder(table, range(0, 1, 2, 1), 'left');
    expect(table.querySelector('.html-editor--hide-left, .html-editor--hide-right')).toBeNull();
  });

  it('у таблицы один стиль', () => {
    expect(tableStyle(table)).toBe('plain');
    setTableStyle(table, 'gray');
    setTableStyle(table, 'blue');
    expect(tableStyle(table)).toBe('blue');
    expect(table.classList).not.toContain('table-template-1');
    setTableStyle(table, 'plain');
    expect(table.className).toBe('table');
  });

  it('выравнивает ширину столбцов', () => {
    cell(0, 0).style.width = '300px';
    cell(0, 1).style.width = '50px';
    equalizeColumns(table);
    const widths = Array.from(table.rows[0].cells).map((td) => td.style.width);
    expect(new Set(widths).size).toBe(1);
    expect(parseFloat(widths[0])).toBeCloseTo(33.33, 1);
  });
});
