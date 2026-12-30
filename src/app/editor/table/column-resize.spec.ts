import { startColumnDrag } from './column-resize';

/** Таблица 400px, раскладка как у браузера: сначала минимумы, остаток — у последнего столбца. */
function table(minimums: number[], hidden: number[] = []) {
  const element = document.createElement('table');
  const row = element.insertRow();
  minimums.forEach((_, i) => {
    const cell = row.insertCell();
    if (hidden.includes(i)) {
      cell.style.display = 'none';
    }
  });
  const cells = Array.from(row.cells);
  const shown = cells.filter((_, i) => !hidden.includes(i));
  const widths = () => {
    const mins = minimums.filter((_, i) => !hidden.includes(i));
    const written = (cell: HTMLElement) =>
      (parseFloat(cell.style.width) || 0) * (cell.style.width.endsWith('%') ? 4 : 1);
    const result = shown.map((cell, i) => Math.max(mins[i], written(cell)));
    const last = shown.length - 1;
    const rest = 400 - result.slice(0, last).reduce((sum, width) => sum + width, 0);
    if (!shown[last].style.width) {
      result[last] = Math.max(mins[last], rest);
    }
    return result;
  };
  element.getBoundingClientRect = () => ({ width: 400 }) as DOMRect;
  shown.forEach((cell, i) => (cell.getBoundingClientRect = () => ({ width: widths()[i] }) as DOMRect));
  shown.slice(0, -1).forEach((cell) => (cell.style.width = `${400 / shown.length}px`));
  return { cells, widths };
}

describe('startColumnDrag', () => {
  it('двигает только границу двух соседних столбцов', () => {
    const { cells, widths } = table([20, 20, 20, 20]);
    startColumnDrag(cells[0])!.move(30);
    expect(widths()).toEqual([130, 70, 100, 100]);
  });

  it('останавливается у содержимого соседа и не трогает дальние столбцы', () => {
    const { cells, widths } = table([20, 60, 20, 20]);
    const drag = startColumnDrag(cells[0])!;
    drag.move(90);
    expect(widths()).toEqual([140, 60, 100, 100]);
    drag.move(-90);
    expect(widths()).toEqual([24, 176, 100, 100]);
  });

  it('последний столбец сжимается до своего содержимого', () => {
    const { cells, widths } = table([20, 20, 20, 50]);
    startColumnDrag(cells[2])!.move(300);
    expect(widths()).toEqual([100, 100, 150, 50]);
    expect(cells[3].style.width).toBe('');
  });

  it('после объединённой ячейки соседом считается следующая видимая', () => {
    const { cells, widths } = table([20, 20, 20, 20], [1]);
    startColumnDrag(cells[0])!.move(50);
    expect(widths()[2]).toBeCloseTo(400 / 3, 0);
    expect(cells[1].style.width).toBe('');
  });

  it('на узком экране пишет доли, а не пиксели', () => {
    const { cells } = table([20, 20, 20, 20]);
    const drag = startColumnDrag(cells[0], true)!;
    drag.move(0);
    expect(cells[0].style.width).toBe('25%');
  });

  it('у последнего столбца границы нет', () => {
    const { cells } = table([20, 20]);
    expect(startColumnDrag(cells[1])).toBeNull();
  });
});
