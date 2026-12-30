import { PageGeometry, PageLayoutResult, measureText } from './page-layout';

/** Где проходит разрез внутри элемента. Составляется до любых изменений DOM. */
interface Cut {
  el: HTMLElement;
  /** Ячейки строки и колонки режутся каждая отдельно. */
  columns?: { el: HTMLElement; cut: Cut | null }[];
  /** Ребёнок, через который проходит разрез. */
  through?: Cut | { text: Text; offset: number };
  /** Первый ребёнок, целиком уходящий на следующий лист. */
  from?: Node;
  justified: boolean;
}

/**
 * Режет разложенный PageLayout документ на листы. Блоки, пересекающие стык,
 * делятся: абзац — между строками, список и таблица — между пунктами и
 * строками. root опустошается.
 */
export function splitIntoPages(
  root: HTMLElement,
  { pages, joints, starts }: PageLayoutResult,
  { pitch }: PageGeometry
): DocumentFragment[] {
  // Все замеры — до первого изменения, иначе каждый разрез вызывал бы
  // раскладку всего документа заново.
  const top = root.getBoundingClientRect().top;
  const cuts: (Cut | null)[] = [];
  for (let page = 1; page < pages; page++) {
    cuts.push(findCut(root, { page, y: top + page * pitch - 1, starts }));
  }
  freezeColumns(root);

  const result: DocumentFragment[] = [];
  // С конца: начало каждого блока остаётся на месте, и ранние разрезы верны.
  for (let i = cuts.length - 1; i >= 0; i--) {
    const cut = cuts[i];
    const tail = cut && applyCut(cut);
    const table = joints[i].table;
    if (tail) {
      if (table) {
        repeatHeader(table, tail);
      }
      dropTopMargin(tail.firstElementChild);
    }
    result.unshift(toFragment(tail));
  }
  result.unshift(toFragment(root));
  return result;
}

const CONTINUES = 'data-continues';

interface Line {
  page: number;
  y: number;
  starts: Map<Element, number>;
}

function findCut(el: HTMLElement, line: Line): Cut | null {
  const style = getComputedStyle(el);
  const cut: Cut = { el, justified: style.textAlign === 'justify' };
  if (el instanceof HTMLTableRowElement || style.display.includes('flex')) {
    cut.columns = (Array.from(el.children) as HTMLElement[]).map((child) => ({
      el: child,
      cut: findCut(child, line),
    }));
    return cut;
  }
  for (const node of Array.from(el.childNodes)) {
    if (node instanceof Text) {
      if (!node.data.trim()) {
        continue; // пробелы между блоками хвост не начинают
      }
      const rect = textRect(node, 0, node.length);
      if (!rect || rect.bottom <= line.y) {
        continue;
      }
      const offset = rect.top >= line.y ? 0 : findOffset(node, line.y);
      if (offset === 0) {
        cut.from = node;
        return cut;
      }
      if (offset < node.length) {
        cut.through = { text: node, offset };
        cut.from = node.nextSibling ?? undefined;
        return cut;
      }
      continue;
    }
    if (!(node instanceof HTMLElement)) {
      continue;
    }
    const rects = Array.from(node.getClientRects());
    if (line.starts.get(node) === line.page || (rects.length && rects[0].top >= line.y)) {
      cut.from = node;
      return cut;
    }
    if (rects.some((rect) => rect.bottom > line.y)) {
      const inner = findCut(node, line);
      if (inner) {
        cut.through = inner;
        cut.from = node.nextSibling ?? undefined;
        return cut;
      }
    }
  }
  return null;
}

/** Первый символ, стоящий ниже линии. */
function findOffset(node: Text, y: number): number {
  let low = 0;
  let high = node.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    // У схлопнутых пробелов прямоугольника нет — смотрим следующий символ.
    let at = middle;
    let rect = textRect(node, at, at + 1);
    while (!rect && ++at < high) {
      rect = textRect(node, at, at + 1);
    }
    if (rect && rect.top < y) {
      low = at + 1;
    } else {
      high = middle;
    }
  }
  return low;
}

function textRect(node: Text, from: number, to: number): DOMRect | null {
  const rect = measureText(node, from, to, (range) => range.getBoundingClientRect?.());
  return rect?.height ? rect : null;
}

/** Отделяет от элемента часть, уходящую на следующий лист. */
function applyCut({ el, columns, through, from, justified }: Cut): HTMLElement {
  const tail = el.cloneNode(false) as HTMLElement;
  tail.removeAttribute('id');
  if (columns) {
    for (const column of columns) {
      tail.appendChild(column.cut ? applyCut(column.cut) : column.el.cloneNode(false));
    }
  } else {
    if (through) {
      tail.appendChild(
        'text' in through ? through.text.splitText(through.offset) : applyCut(through)
      );
    }
    for (let node = from?.parentNode === el ? from : null; node; ) {
      const next: Node | null = node.nextSibling;
      tail.appendChild(node);
      node = next;
    }
  }

  if (el instanceof HTMLOListElement && tail instanceof HTMLOListElement) {
    // Продолжение разрезанного пункта своего номера не получает.
    const continued = through ? 1 : 0;
    tail.start = el.start + el.querySelectorAll(':scope > li').length - continued;
  }
  if (el instanceof HTMLLIElement && el.childNodes.length) {
    tail.style.setProperty('list-style-type', 'none', 'important');
  }
  if (justified) {
    el.style.textAlignLast = 'justify'; // строка перед стыком — не последняя
  }
  if (el instanceof HTMLTableCellElement) {
    el.style.verticalAlign = tail.style.verticalAlign = 'top';
  }
  tail.style.setProperty('margin-top', '0', 'important');
  if (!/^(TABLE|TBODY|THEAD|TR)$/.test(el.tagName)) {
    // На стыке блок открыт: ни рамки, ни отступа, как в редакторе.
    openEdge(el, 'bottom');
    openEdge(tail, 'top');
  }
  tail.setAttribute(CONTINUES, '');
  return tail;
}

function openEdge(el: HTMLElement, side: 'top' | 'bottom') {
  el.style.setProperty(`padding-${side}`, '0', 'important');
  if (!(el instanceof HTMLTableCellElement)) {
    el.style.setProperty(`border-${side}`, '0', 'important');
  }
}

function toFragment(el: HTMLElement | null): DocumentFragment {
  const fragment = document.createDocumentFragment();
  fragment.append(...Array.from(el?.childNodes ?? []));
  return fragment;
}

/** Верх листа начинается с текста, как и в редакторе. */
function dropTopMargin(first: Element | null) {
  for (let el = first; el instanceof HTMLElement; el = el.firstElementChild) {
    if (getComputedStyle(el).display.startsWith('inline')) {
      return;
    }
    el.style.setProperty('margin-top', '0', 'important');
    if (el instanceof HTMLTableElement) {
      return;
    }
  }
}

/** Ширины столбцов не должны зависеть от того, какие строки попали на лист. */
function freezeColumns(root: HTMLElement) {
  const tables = Array.from(root.querySelectorAll('table'));
  const cells = tables.flatMap((table) =>
    Array.from(table.rows).flatMap((row) => Array.from(row.cells))
  );
  const widths = cells.map((cell) => cell.getBoundingClientRect().width);
  cells.forEach((cell, i) => {
    if (widths[i]) {
      cell.style.boxSizing = 'border-box';
      cell.style.width = `${widths[i]}px`;
    }
  });
  tables.forEach((table) => (table.style.tableLayout = 'fixed'));
}

function repeatHeader(table: HTMLTableElement, tail: HTMLElement) {
  const continued = Array.from(
    tail.querySelectorAll<HTMLTableElement>(`table[${CONTINUES}]`)
  )[0];
  const header = table.rows[0]?.cloneNode(true) as HTMLElement | undefined;
  if (continued && header) {
    header.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
    (continued.tBodies[0] ?? continued).prepend(header);
  }
}
