import { FlowBox, FlowBreak, LineBox, findBreaks } from './page-flow';

/** Ручной разрыв страницы (<hr>). Синхронизирован с SCSS. */
export const PAGE_BREAK_CLASS = 'break-page-line';
/** Текст документа, в том числе вложенный: его редактор добавляет после таблиц и картинок. */
export const TEXT_CLASS = 'html-editor--inside-container';
/** Таблица, первая строка которой — шапка. */
export const TABLE_HEADER_CLASS = 'header-row';

export interface PageGeometry {
  /** Высота текста на листе. */
  contentHeight: number;
  /** Расстояние между началами текста соседних листов. */
  pitch: number;
}

/** Стык листов k и k+1. */
export interface PageJoint {
  /** Строка таблицы, перенесённая целиком. */
  row?: HTMLTableRowElement;
  /** Таблица, шапка которой повторяется на следующем листе. */
  table?: HTMLTableElement;
}

export interface PageLayoutResult {
  pages: number;
  /** joints[k] — стык между листами k и k+1. */
  joints: PageJoint[];
  /** Блок → номер листа (с нуля), который он начинает. */
  starts: Map<Element, number>;
}

/** Чем представлен измеренный блок в DOM. */
interface FlowRef {
  el: HTMLElement;
  /** Текст, стоящий в одном блоке с другими блоками (li с вложенным списком). */
  run?: 'first' | 'later';
}

interface Shift {
  marginTop?: number;
  marginBottom?: number;
  /** Строка таблицы на нескольких листах: текст ячеек идёт сверху. */
  alignTop?: boolean;
  /** Сдвиг строки таблицы: padding-top ячеек. */
  cellPadding?: number;
  /** Полосы, которые обтекает текст: [верх, низ] от начала текста блока. */
  bars?: [number, number][];
}

type Box = FlowBox<FlowRef>;

const ATOMS = new Set(['IMG', 'VIDEO', 'IFRAME', 'HR', 'SVG', 'CANVAS', 'OBJECT']);
const HEADING = /^H[1-6]$/;
const MAX_PAGES = 1000;

/**
 * Раскладывает документ по листам, не меняя сам документ: место под стык
 * создают правила в отдельном <style>, адресующие блоки по положению. Поэтому
 * разметка страниц не попадает ни в модель, ни в историю отмены.
 *
 * Текст внутри блока раздвигает плавающий ::before с shape-outside: строки
 * обтекают полосу на месте стыка.
 */
export class PageLayout {
  private readonly style = document.createElement('style');
  private readonly shifts = new Map<HTMLElement, Shift>();
  private css = '';

  constructor(private readonly rootSelector: string) {
    this.style.setAttribute('data-page-layout', '');
    document.head.appendChild(this.style);
  }

  destroy() {
    this.style.remove();
  }

  /** Документ показывают без листов. */
  clear() {
    this.shifts.clear();
    this.css = '';
    this.style.textContent = '';
  }

  /**
   * Временно убирает сдвиги: при копировании браузер переносит в буфер правила
   * стилей, и отступ стыка вставился бы вместе с текстом.
   */
  suspend() {
    this.style.disabled = true;
  }

  resume() {
    this.style.disabled = false;
  }

  update(root: HTMLElement, geometry: PageGeometry): PageLayoutResult {
    const { contentHeight, pitch } = geometry;
    this.shifts.clear();
    this.write(root, contentHeight);

    const joints: PageJoint[] = [];
    const starts = new Map<Element, number>();
    for (let page = 0; page < MAX_PAGES; page++) {
      const origin = root.getBoundingClientRect().top;
      const start = page * pitch;
      const area = { start, limit: start + contentHeight, next: start + pitch };
      const box = measureRoot(root, origin);
      const breaks = findBreaks(box, area);
      if (!breaks.length && box.bottom <= area.next) {
        break;
      }
      if (this.alignSplitRows(root, contentHeight, breaks)) {
        page--; // текст в ячейках сдвинулся — этот лист считаем заново
        continue;
      }
      const joint: PageJoint = {};
      for (const item of breaks) {
        const { el, run } = item.box.ref;
        if (!item.line && !run) {
          starts.set(el, page + 1);
          if (el instanceof HTMLTableRowElement) {
            joint.row = el;
          }
        }
        joint.table ??= item.table?.ref.el as HTMLTableElement | undefined;
      }
      joints.push(joint);
      this.apply(root, contentHeight, breaks);
    }
    return { pages: joints.length + 1, joints, starts };
  }

  private alignSplitRows(
    root: HTMLElement,
    contentHeight: number,
    breaks: FlowBreak<FlowRef>[]
  ): boolean {
    let changed = false;
    for (const { box } of breaks) {
      const el = box.ref.el;
      const row = el instanceof HTMLTableRowElement ? null : el.closest('tr');
      if (row && root.contains(row) && !this.shifts.get(row)?.alignTop) {
        this.shifts.set(row, { ...this.shifts.get(row), alignTop: true });
        changed = true;
      }
    }
    if (changed) {
      this.write(root, contentHeight);
    }
    return changed;
  }

  private apply(root: HTMLElement, contentHeight: number, breaks: FlowBreak<FlowRef>[]) {
    if (!breaks.length) {
      return;
    }
    const origin = root.getBoundingClientRect().top;
    const moved: { shift: Shift; key: 'marginTop' | 'marginBottom'; top: () => number; to: number }[] = [];
    for (const { box, line, to } of breaks) {
      const { el, run } = box.ref;
      const shift = this.shifts.get(el) ?? {};
      this.shifts.set(el, shift);
      const target = line ?? (run === 'first' ? box.lines?.()[0] : undefined);
      if (target) {
        // Середина строки: предыдущая строка выше полосы, эта — задевает её.
        const text = contentTop(el) - origin;
        const middle = (target.top + target.bottom) / 2;
        (shift.bars ??= []).push([middle - text, to - text]);
      } else if (el instanceof HTMLTableRowElement) {
        shift.cellPadding = to - box.top;
      } else {
        const key = run === 'later' ? 'marginBottom' : 'marginTop';
        shift[key] = (parseFloat(getComputedStyle(el)[key]) || 0) + to - box.top;
        const top =
          run === 'later'
            ? () => el.getBoundingClientRect().bottom + shift.marginBottom!
            : () => el.getBoundingClientRect().top;
        moved.push({ shift, key, top, to: to + origin });
      }
    }
    this.write(root, contentHeight);
    // Отступы соседних блоков схлопываются, поэтому первый сдвиг может не дойти.
    let corrected = false;
    for (const { shift, key, top, to } of moved) {
      const error = key === 'marginTop' ? to - top() : 0;
      if (Math.abs(error) > 0.5) {
        shift[key]! += error;
        corrected = true;
      }
    }
    if (corrected) {
      this.write(root, contentHeight);
    }
  }

  private write(root: HTMLElement, contentHeight: number) {
    const base = this.rootSelector;
    const rules = [
      `${base} img { max-height: ${contentHeight}px; object-fit: contain; }`,
      `${base} .img-container { max-height: ${contentHeight}px; }`,
    ];
    this.shifts.forEach((shift, el) => {
      const selector = selectorOf(el, root, base);
      if (shift.marginTop !== undefined) {
        rules.push(`${selector} { margin-top: ${shift.marginTop}px !important; }`);
      }
      if (shift.marginBottom !== undefined) {
        rules.push(`${selector} { margin-bottom: ${shift.marginBottom}px !important; }`);
      }
      if (shift.alignTop) {
        rules.push(`${selector} > * { vertical-align: top !important; }`);
      }
      if (shift.cellPadding !== undefined) {
        rules.push(
          `${selector} > * { padding-top: ${shift.cellPadding}px !important; }`,
          `${selector} > * > .html-editor--cell-info-wrap { margin-top: ${shift.cellPadding}px; }`
        );
      }
      if (shift.bars) {
        const height = shift.bars[shift.bars.length - 1][1];
        const polygon = shift.bars
          .map(([from, to]) => `0 ${from}px, 100% ${from}px, 100% ${to}px, 0 ${to}px`)
          .join(', ');
        rules.push(
          `${selector}::before { content: ""; float: left; width: 100%; ` +
            `height: ${height}px; margin: 0; pointer-events: none; ` +
            `shape-outside: polygon(${polygon}); }`
        );
      }
    });
    const css = rules.join('\n');
    if (css !== this.css) {
      this.css = css;
      this.style.textContent = css;
    }
    this.style.disabled = false;
  }
}

/** Оборачивает текст, лежащий прямо в документе, в абзацы. */
export function wrapLooseText(root: HTMLElement): void {
  let paragraph: HTMLElement | null = null;
  for (const node of Array.from(root.childNodes)) {
    if (isBlockNode(node)) {
      paragraph = null;
      continue;
    }
    if (!paragraph) {
      if (!isInlineContent(node)) {
        continue;
      }
      paragraph = document.createElement('p');
      root.insertBefore(paragraph, node);
    }
    paragraph.appendChild(node);
  }
}

/** Низ текста. Сам контейнер в редакторе растянут на весь лист. */
export function contentBottom(root: HTMLElement): number {
  for (let el = root.lastElementChild; el; el = el.previousElementSibling) {
    if (inFlow(getComputedStyle(el))) {
      return el.getBoundingClientRect().bottom;
    }
  }
  return root.getBoundingClientRect().top;
}

function measureRoot(root: HTMLElement, origin: number): Box {
  return {
    ref: { el: root },
    kind: 'flow',
    top: 0,
    bottom: contentBottom(root) - origin,
    children: () =>
      childBoxes(root, origin).map((box) =>
        box.ref.el.classList.contains(PAGE_BREAK_CLASS) && !box.ref.run
          ? { ...box, kind: 'page-break' as const }
          : box
      ),
  };
}

function measure(el: HTMLElement, origin: number): Box | null {
  const style = getComputedStyle(el);
  if (!inFlow(style)) {
    return null;
  }
  const rect = el.getBoundingClientRect();
  const box: Box = {
    ref: { el },
    kind: 'atom',
    top: rect.top - origin,
    bottom: rect.bottom - origin,
    keepWithNext: HEADING.test(el.tagName),
  };
  if (ATOMS.has(el.tagName.toUpperCase())) {
    return box;
  }
  if (el instanceof HTMLTableElement) {
    return measureTable(el, box, origin);
  }
  if (style.display.includes('flex') && style.flexDirection.startsWith('row')) {
    return { ...box, kind: 'columns', children: () => elementBoxes(el, origin) };
  }
  return measureContent(el, box, origin);
}

function measureContent(el: HTMLElement, box: Box, origin: number): Box {
  const nodes = Array.from(el.childNodes);
  if (nodes.some(isBlockNode)) {
    // Заголовок с абзацами внутри — это уже текст, а не заголовок.
    return { ...box, kind: 'flow', keepWithNext: false, children: () => childBoxes(el, origin) };
  }
  if (nodes.some(isInlineContent)) {
    return { ...box, kind: 'lines', lines: () => lineBoxes(nodes, origin) };
  }
  return box;
}

function measureTable(table: HTMLTableElement, box: Box, origin: number): Box {
  const rows = Array.from(table.rows).filter((row) => inFlow(getComputedStyle(row)));
  const measureRow = (group: HTMLTableRowElement[]): Box => ({
    ref: { el: group[0] },
    kind: 'columns',
    top: group[0].getBoundingClientRect().top - origin,
    bottom: Math.max(...group.map((row) => row.getBoundingClientRect().bottom)) - origin,
    children: () =>
      group.flatMap((row) =>
        Array.from(row.cells)
          .filter((cell) => inFlow(getComputedStyle(cell)))
          .map((cell) => {
            const rect = cell.getBoundingClientRect();
            return measureContent(
              cell,
              {
                ref: { el: cell },
                kind: 'atom',
                top: rect.top - origin,
                bottom: rect.bottom - origin,
              },
              origin
            );
          })
      ),
  });
  return {
    ...box,
    kind: 'rows',
    headerHeight: headerHeight(table, rows),
    children: () => {
      const boxes = groupRows(rows).map(measureRow);
      if (boxes.length > 1 && table.classList.contains(TABLE_HEADER_CLASS)) {
        boxes[0].keepWithNext = true;
      }
      return boxes;
    },
  };
}

/** Строки, связанные объединёнными по вертикали ячейками, переносятся вместе. */
function groupRows(rows: HTMLTableRowElement[]): HTMLTableRowElement[][] {
  const groups: HTMLTableRowElement[][] = [];
  let end = 0;
  rows.forEach((row, i) => {
    if (i >= end) {
      groups.push([]);
      end = i + 1;
    }
    groups[groups.length - 1].push(row);
    for (const cell of Array.from(row.cells)) {
      if (getComputedStyle(cell).display !== 'none') {
        end = Math.max(end, i + cell.rowSpan);
      }
    }
  });
  return groups;
}

function headerHeight(table: HTMLTableElement, rows: HTMLTableRowElement[]): number {
  if (!table.classList.contains(TABLE_HEADER_CLASS) || rows.length < 2) {
    return 0;
  }
  const height = rows[0].getBoundingClientRect().height;
  return height <= 200 ? height : 0;
}

/** Блоки и участки текста внутри элемента, по порядку. */
function childBoxes(el: HTMLElement, origin: number): Box[] {
  const boxes: Box[] = [];
  let run: ChildNode[] = [];
  let previous: HTMLElement | null = null;
  const closeRun = () => {
    const nodes = run;
    run = [];
    if (!nodes.some(isInlineContent)) {
      return;
    }
    const lines = lineBoxes(nodes, origin);
    if (!lines.length) {
      return;
    }
    const bounds = { top: lines[0].top, bottom: lines[lines.length - 1].bottom };
    boxes.push(
      previous
        ? { ...bounds, ref: { el: previous, run: 'later' }, kind: 'atom' }
        : { ...bounds, ref: { el, run: 'first' }, kind: 'lines', lines: () => lines }
    );
  };
  for (const node of Array.from(el.childNodes)) {
    if (!isBlockNode(node)) {
      run.push(node);
      continue;
    }
    closeRun();
    const child = node as HTMLElement;
    const box = measure(child, origin);
    if (box) {
      // Вложенный текст — продолжение внешнего: разрывы действуют и в нём.
      const inner = child.classList.contains(TEXT_CLASS) ? childBoxes(child, origin) : [];
      boxes.push(...(inner.length ? inner : [box]));
      previous = child;
    }
  }
  closeRun();
  return boxes;
}

function elementBoxes(el: HTMLElement, origin: number): Box[] {
  return (Array.from(el.children) as HTMLElement[])
    .map((child) => measure(child, origin))
    .filter((box): box is Box => !!box);
}

/** Строки текста: прямоугольники символов, картинок и чипов, собранные по высоте. */
function lineBoxes(nodes: Node[], origin: number): LineBox[] {
  const lines: LineBox[] = [];
  for (const rect of nodes.flatMap(inlineRects)) {
    const line = lines[lines.length - 1];
    const top = rect.top - origin;
    const bottom = rect.bottom - origin;
    const overlap = line ? Math.min(line.bottom, bottom) - Math.max(line.top, top) : 0;
    if (line && overlap > Math.min(line.bottom - line.top, bottom - top) / 2) {
      line.top = Math.min(line.top, top);
      line.bottom = Math.max(line.bottom, bottom);
    } else {
      lines.push({ top, bottom });
    }
  }
  return lines;
}

function inlineRects(node: Node): DOMRect[] {
  if (node instanceof Text) {
    // В jsdom раскладки нет — список пуст.
    return measureText(node, 0, node.length, (range) =>
      Array.from(range.getClientRects?.() ?? []).filter((rect) => rect.height > 0)
    );
  }
  if (!(node instanceof HTMLElement)) {
    return [];
  }
  const style = getComputedStyle(node);
  if (!inFlow(style)) {
    return [];
  }
  if (node.tagName === 'BR' || ATOMS.has(node.tagName) || style.display.startsWith('inline-')) {
    return Array.from(node.getClientRects()).filter((rect) => rect.height > 0);
  }
  return Array.from(node.childNodes).flatMap(inlineRects);
}

let sharedRange: Range | undefined;

/**
 * Замер части текста. Range один на все замеры: браузер обновляет каждый
 * живой Range при любой правке DOM, и тысячи таких объектов тормозят ввод.
 */
export function measureText<T>(
  node: Text,
  from: number,
  to: number,
  read: (range: Range) => T
): T {
  const range = (sharedRange ??= document.createRange());
  range.setStart(node, from);
  range.setEnd(node, to);
  const result = read(range);
  range.setStart(document, 0);
  range.collapse(true);
  return result;
}

function inFlow(style: CSSStyleDeclaration): boolean {
  return (
    style.display !== 'none' &&
    style.position !== 'absolute' &&
    style.position !== 'fixed' &&
    (!style.cssFloat || style.cssFloat === 'none')
  );
}

function isBlockNode(node: Node): boolean {
  if (!(node instanceof HTMLElement)) {
    return false;
  }
  const style = getComputedStyle(node);
  return inFlow(style) && !/^(inline|contents)/.test(style.display) && node.tagName !== 'BR';
}

function isInlineContent(node: Node): boolean {
  return node instanceof Text
    ? !!node.data.trim()
    : node instanceof HTMLElement && inFlow(getComputedStyle(node)) && !isBlockNode(node);
}

function contentTop(el: HTMLElement): number {
  const style = getComputedStyle(el);
  return (
    el.getBoundingClientRect().top +
    (parseFloat(style.borderTopWidth) || 0) +
    (parseFloat(style.paddingTop) || 0)
  );
}

function selectorOf(el: HTMLElement, root: HTMLElement, base: string): string {
  const path: string[] = [];
  for (let node: Element = el; node !== root && node.parentElement; node = node.parentElement) {
    path.unshift(`:nth-child(${Array.from(node.parentElement.children).indexOf(node) + 1})`);
  }
  return [base, ...path].join(' > ');
}
