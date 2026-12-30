import { describe, expect, it } from 'vitest';
import { FlowBox, PageArea, findBreaks } from './page-flow';

/** Лист: 100px текста, следующий лист начинается через 120px. */
const page = (n = 0): PageArea => ({
  start: n * 120,
  limit: n * 120 + 100,
  next: (n + 1) * 120,
});

type Box = FlowBox<string>;

const lines = (ref: string, top: number, count: number, height = 10): Box => ({
  ref,
  kind: 'lines',
  top,
  bottom: top + count * height,
  lines: () =>
    Array.from({ length: count }, (_, i) => ({
      top: top + i * height,
      bottom: top + (i + 1) * height,
    })),
});
const atom = (ref: string, top: number, height: number, extra: Partial<Box> = {}): Box => ({
  ref,
  kind: 'atom',
  top,
  bottom: top + height,
  ...extra,
});
const group = (kind: Box['kind'], ref: string, children: Box[], extra: Partial<Box> = {}): Box => ({
  ref,
  kind,
  top: Math.min(...children.map((c) => c.top)),
  bottom: Math.max(...children.map((c) => c.bottom)),
  children: () => children,
  ...extra,
});
const flow = (...children: Box[]) => group('flow', 'root', children);
const table = (rows: Box[], headerHeight = 0) => group('rows', 'table', rows, { headerHeight });
const row = (ref: string, top: number, height: number) =>
  group('columns', ref, [atom(`${ref}-cell`, top, height)]);
const summary = (root: Box, area = page()) =>
  findBreaks(root, area).map(({ box, line, to }) => [box.ref, line?.top ?? null, to]);

describe('findBreaks', () => {
  it('ничего не переносит, если всё помещается', () => {
    expect(summary(flow(lines('a', 0, 5), lines('b', 50, 5)))).toEqual([]);
  });

  it('целиком переносит блок, который нельзя разделить', () => {
    expect(summary(flow(atom('a', 0, 60), atom('b', 60, 60)))).toEqual([['b', null, 120]]);
  });

  it('делит абзац по строкам', () => {
    expect(summary(flow(lines('a', 0, 5), lines('b', 50, 12)))).toEqual([['b', 100, 120]]);
  });

  it('не оставляет внизу листа одну строку абзаца', () => {
    expect(summary(flow(lines('a', 0, 9), lines('b', 90, 5)))).toEqual([['b', null, 120]]);
  });

  it('не переносит на новый лист одну последнюю строку', () => {
    expect(summary(flow(lines('a', 0, 5), lines('b', 50, 6)))).toEqual([['b', 90, 120]]);
  });

  it('продолжает делить абзац, начатый на прошлом листе', () => {
    const long: Box = {
      ...lines('a', 0, 0),
      bottom: 260,
      lines: () => [
        ...lines('', 0, 10).lines!(),
        ...lines('', 120, 14).lines!(),
      ],
    };
    expect(summary(flow(long), page(1))).toEqual([['a', 220, 240]]);
  });

  it('разрывы, стоящие подряд, не создают пустых листов', () => {
    const line = (ref: string) => atom(ref, 20, 0, { kind: 'page-break' });
    expect(summary(flow(lines('a', 0, 2), line('x'), line('y'), lines('b', 20, 2)))).toEqual([['b', null, 120]]);
  });

  it('заголовок уходит вместе со следующим блоком', () => {
    const heading = lines('h', 80, 1);
    heading.keepWithNext = true;
    expect(summary(flow(atom('a', 0, 80), heading, atom('b', 90, 40)))).toEqual([
      ['h', null, 120],
    ]);
  });

  it('длинная цепочка заголовков не уводит на новый лист весь текст', () => {
    const titles = [20, 40, 60].map((top) => ({ ...lines(`h${top}`, top, 2), keepWithNext: true }));
    expect(summary(flow(atom('a', 0, 20), ...titles, atom('b', 80, 40)))).toEqual([['h60', null, 120]]);
    // Уходит ближайший заголовок, а не часть цепочки: иначе обрыв придётся на её середину.
    const short = [20, 60, 70, 80].map((top) => ({ ...lines(`h${top}`, top, 1), keepWithNext: true }));
    expect(summary(flow(atom('a', 0, 20), ...short, atom('b', 90, 40)))).toEqual([['h80', null, 120]]);
  });

  it('заголовок в начале листа не переносится, даже если следующий блок не влез', () => {
    const heading = { ...lines('h', 120, 1), keepWithNext: true };
    const root = flow(atom('a', 0, 90), heading, atom('b', 130, 95));
    expect(summary(root, page(1))).toEqual([['b', null, 240]]);
  });

  it('список делится между пунктами', () => {
    const list = group('flow', 'ul', [lines('li1', 0, 5), lines('li2', 50, 4), lines('li3', 90, 3)]);
    expect(summary(flow(list))).toEqual([['li3', null, 120]]);
  });

  it('вложенный блок, не поместившийся с первой строки, переносится целиком', () => {
    const list = group('flow', 'ul', [lines('li1', 95, 3)]);
    expect(summary(flow(atom('a', 0, 95), list))).toEqual([['ul', null, 120]]);
  });

  it('ручной разрыв переносит следующий блок, даже если место есть', () => {
    expect(
      summary(flow(lines('a', 0, 2), atom('hr', 20, 1, { kind: 'page-break' }), lines('b', 21, 2)))
    ).toEqual([['b', null, 120]]);
  });

  it('таблица делится по строкам, под повтор шапки остаётся место', () => {
    const rows = [row('head', 0, 20), row('r1', 20, 50), row('r2', 70, 50)];
    rows[0].keepWithNext = true;
    expect(summary(flow(table(rows, 20)))).toEqual([['r2', null, 140]]);
    expect(findBreaks(flow(table(rows, 20)), page())[0].table?.ref).toBe('table');
  });

  it('шапка не остаётся внизу листа одна', () => {
    const rows = [row('head', 70, 20), row('r1', 90, 50)];
    rows[0].keepWithNext = true;
    expect(summary(flow(atom('a', 0, 70), table(rows, 20)))).toEqual([['table', null, 120]]);
  });

  it('строка таблицы выше листа делится по тексту в каждой ячейке', () => {
    const tall = group('columns', 'r', [lines('c1', 0, 30), lines('c2', 0, 3), lines('c3', 0, 12)]);
    expect(summary(flow(table([tall])))).toEqual([
      ['c1', 100, 120],
      ['c3', 100, 120],
    ]);
  });

  it('колонки, которые помещаются на лист, не делятся', () => {
    const columns = group('columns', 'cols', [lines('c1', 50, 8), lines('c2', 50, 2)]);
    expect(summary(flow(lines('a', 0, 5), columns))).toEqual([['cols', null, 120]]);
  });

  it('элемент выше листа остаётся на месте, следующий идёт за ним', () => {
    const root = flow(atom('img', 0, 110), lines('b', 110, 3));
    expect(summary(root)).toEqual([['b', null, 120]]);
    const huge = flow(atom('img', 0, 150), lines('b', 150, 3));
    expect(summary(huge)).toEqual([]);
  });
});
