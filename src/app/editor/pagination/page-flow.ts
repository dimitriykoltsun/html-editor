/**
 * Где закончить лист. Чистая логика без DOM: на входе — измеренные блоки,
 * на выходе — что сдвинуть на следующий лист. Используется редактором и превью.
 */

export type FlowKind =
  /** Неделимый: картинка, линия, пустой блок. */
  | 'atom'
  /** Текст, делится между строками. */
  | 'lines'
  /** Блоки друг под другом. */
  | 'flow'
  /** Таблица: строки друг под другом, шапка может повторяться. */
  | 'rows'
  /** Блоки рядом: ячейки строки, колонки раскладки. */
  | 'columns'
  /** Ручной разрыв страницы. */
  | 'page-break';

export interface LineBox {
  top: number;
  bottom: number;
}

export interface FlowBox<R> extends LineBox {
  ref: R;
  kind: FlowKind;
  /** Не оставлять внизу листа без следующего блока (заголовки, шапка таблицы). */
  keepWithNext?: boolean;
  /** Высота шапки таблицы, повторяемой на каждом листе. */
  headerHeight?: number;
  lines?(): LineBox[];
  children?(): FlowBox<R>[];
}

export interface PageArea {
  /** Начало текста на листе. */
  start: number;
  /** Нижняя граница текста на листе. */
  limit: number;
  /** Начало текста на следующем листе. */
  next: number;
}

export interface FlowBreak<R> {
  box: FlowBox<R>;
  /** Строка, с которой начинается следующий лист; без неё переносится весь блок. */
  line?: LineBox;
  /** Новая координата верха. */
  to: number;
  /** Таблица, шапку которой надо повторить. */
  table?: FlowBox<R>;
}

/** Минимум строк абзаца, остающихся на листе и переходящих на следующий. */
const MIN_LINES = 2;
const EPSILON = 0.5;
/** Какую часть листа могут увести за собой заголовки, стоящие подряд. */
const MAX_KEEP = 0.25;

type Placement<R> = FlowBreak<R>[] | 'whole';

export function findBreaks<R>(root: FlowBox<R>, page: PageArea): FlowBreak<R>[] {
  const result = place(root, page, true);
  return result === 'whole' ? [] : result;
}

/** fresh — на листе перед блоком ничего нет, переносить его целиком нет смысла. */
function place<R>(box: FlowBox<R>, page: PageArea, fresh: boolean): Placement<R> {
  switch (box.kind) {
    case 'lines':
      return placeLines(box, page, fresh);
    case 'flow':
      return placeFlow(box, page, fresh);
    case 'rows':
      return placeRows(box, page, fresh);
    case 'columns':
      return placeColumns(box, page, fresh);
    default:
      return fresh ? [] : 'whole';
  }
}

function placeLines<R>(box: FlowBox<R>, page: PageArea, fresh: boolean): Placement<R> {
  const all = box.lines?.() ?? [];
  const lines = all.filter((line) => line.bottom > page.start + EPSILON);
  const continued = lines.length < all.length;
  const fit = lines.findIndex((line) => line.bottom > page.limit + EPSILON);
  if (fit === -1) {
    return [];
  }
  let index = Math.min(fit, lines.length - MIN_LINES);
  if (index < MIN_LINES && !continued) {
    if (!fresh) {
      return 'whole';
    }
    index = fit;
  }
  index = Math.max(index, 1);
  return index < lines.length ? [{ box, line: lines[index], to: page.next }] : [];
}

function placeFlow<R>(box: FlowBox<R>, page: PageArea, fresh: boolean): Placement<R> {
  const children = box.children?.() ?? [];
  const continued = box.top < page.start - EPSILON;
  let first = -1; // первый блок на этом листе
  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    if (child.bottom <= page.start + EPSILON) {
      continue;
    }
    if (child.top >= page.next - EPSILON) {
      return [];
    }
    if (first === -1) {
      first = i;
    }
    if (child.kind === 'page-break') {
      const next = children.slice(i).find((box) => box.kind !== 'page-break');
      return next ? [{ box: next, to: page.next }] : [];
    }
    if (child.bottom <= page.limit + EPSILON) {
      continue;
    }

    const alone = i === first && fresh;
    const result =
      child.top >= page.limit - EPSILON ? 'whole' : place(child, page, alone);
    if (result !== 'whole' && result.length) {
      return result;
    }
    const fitsNextPage = child.bottom - child.top <= page.limit - page.start;
    if (result !== 'whole' && (alone || !fitsNextPage)) {
      continue; // выше листа и не делится — остаётся на месте
    }

    let from = i;
    while (from > first && children[from - 1].keepWithNext) {
      from--;
    }
    if (child.top - children[from].top > (page.limit - page.start) * MAX_KEEP) {
      from = i - 1; // текст, набранный одними заголовками: уходит только ближайший
    }
    if (from === first) {
      if (!fresh && !continued) {
        return 'whole';
      }
      from = i; // первый блок листа переносить некуда
    }
    return [{ box: children[from], to: page.next }];
  }
  return [];
}

function placeRows<R>(box: FlowBox<R>, page: PageArea, fresh: boolean): Placement<R> {
  const header = box.headerHeight ?? 0;
  const result = placeFlow(box, page, fresh);
  if (result === 'whole' || !header) {
    return result;
  }
  return result.map((item) => ({ ...item, to: item.to + header, table: box }));
}

function placeColumns<R>(box: FlowBox<R>, page: PageArea, fresh: boolean): Placement<R> {
  const continued = box.top < page.start - EPSILON;
  if (!fresh && !continued && box.bottom - box.top <= page.limit - page.start) {
    return 'whole';
  }
  const columns = (box.children?.() ?? []).filter(
    (column) => column.bottom > page.limit + EPSILON
  );
  const results = columns.map((column) => place(column, page, fresh));
  if (!fresh && !continued && results.length && results.every((r) => r === 'whole')) {
    return 'whole';
  }
  return results.flatMap((result, i) =>
    result === 'whole' ? startOf(columns[i], page.next) : result
  );
}

/** Перенос всего содержимого колонки, когда сама колонка остаётся на месте. */
function startOf<R>(column: FlowBox<R>, to: number): FlowBreak<R>[] {
  if (column.kind === 'lines') {
    const line = column.lines?.()[0];
    return line ? [{ box: column, line, to }] : [];
  }
  const first = column.children?.()[0];
  if (!first) {
    return [];
  }
  return first.kind === 'lines' || first.kind === 'atom'
    ? [{ box: first, to }]
    : startOf(first, to);
}
