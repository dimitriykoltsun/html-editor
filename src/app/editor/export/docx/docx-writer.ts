import type { ExportImage } from '../export-images';
import { TextStyle, textDecorations, textStyle, toHex } from '../text-style';
import { DocxPackage, DocxPart, LIST_INDENT, RunExtra, runStyle, shading } from './docx-package';
import { emu, escapeXml, tag, twips, val, wordColor } from './docx-xml';

/**
 * Разложенный DOM → абзацы и таблицы Word. Оформление берётся из вычисленных
 * стилей, поэтому не важно, задано оно тегом, атрибутом или классом.
 */

/** Где находится текст: чьи свойства у абзаца и сколько места по ширине. */
interface Context {
  block: Element;
  width: number;
  indent: number;
  list?: ListItem;
  link?: string;
}

interface ListItem {
  numId: number;
  level: number;
  /** Номер ставится только первому абзацу пункта. */
  used: boolean;
}

interface Run {
  /** null — готовая разметка, иначе текст, в котором ещё схлопываются пробелы. */
  text: string | null;
  xml: string;
  link?: string;
}

interface Paragraph {
  context: Context;
  runs: Run[];
}

interface Block {
  table?: string;
  paragraph?: { properties: ParagraphProperties; content: string; before: number; after: number };
}

type Spacing = Record<string, number | string>;
/** Интервалы известны только после следующего блока, остальное — сразу. */
type ParagraphProperties = (spacing: Spacing) => string;

/** Собираемая последовательность блоков: текст листа или одной ячейки. */
interface Flow {
  blocks: Block[];
  current: Paragraph | null;
  /** Схлопнутое вертикальное поле перед следующим блоком, px. */
  margin: number;
  pageBreak: boolean;
}

interface Cell {
  /** null — промежуток между колонками. */
  element: Element | null;
  width: number;
  span?: number;
  merge?: 'restart' | 'continue';
}

interface CellRow {
  cells: Cell[];
  header?: boolean;
}

const SIDES = ['top', 'left', 'bottom', 'right'] as const;
const SPACES = /[ \t\r\n]+/g;
/** Абзац, который нужен Word, но не должен занимать место. */
const SPACER = tag('w:p', {}, tag('w:pPr', {},
  tag('w:spacing', { 'w:before': 0, 'w:after': 0, 'w:line': 20, 'w:lineRule': 'exact' }) +
    tag('w:rPr', {}, val('w:sz', 2))));

export class DocxWriter {
  constructor(
    private readonly file: DocxPackage,
    private readonly part: DocxPart,
    private readonly base: TextStyle,
    private readonly images: Map<HTMLImageElement, ExportImage | null>
  ) {}

  /** Содержимое элемента; последним всегда идёт абзац — этого требует Word. */
  write(root: Element, width: number): string {
    const flow: Flow = { blocks: [], current: null, margin: 0, pageBreak: false };
    this.children(root, { block: root, width, indent: 0 }, flow);
    this.flush(flow);
    if (flow.pageBreak) {
      this.emptyPage(flow);
    }
    return this.join(flow.blocks);
  }

  private join(blocks: Block[]): string {
    let xml = '';
    blocks.forEach(({ table, paragraph }, i) => {
      if (table) {
        xml += table;
        if (!blocks[i + 1]?.paragraph) {
          xml += SPACER;
        }
      } else if (paragraph) {
        const spacing = { 'w:before': twips(paragraph.before), 'w:after': twips(paragraph.after) };
        xml += tag('w:p', {}, paragraph.properties(spacing) + paragraph.content);
      }
    });
    return xml || SPACER;
  }

  private children(el: Element, context: Context, flow: Flow): void {
    for (const node of Array.from(el.childNodes)) {
      if (node instanceof Text) {
        this.text(node, context, flow);
      } else if (node instanceof HTMLElement) {
        this.element(node, context, flow);
      }
    }
  }

  private element(el: HTMLElement, context: Context, flow: Flow): void {
    const style = getComputedStyle(el);
    if (style.display === 'none' || /absolute|fixed/.test(style.position)) {
      return;
    }
    // Линия ручного разрыва в превью скрыта, но разрыв действует.
    if (el.classList.contains('break-page-line')) {
      this.flush(flow);
      if (flow.pageBreak) {
        this.emptyPage(flow);
      }
      flow.pageBreak = true;
      flow.margin = 0;
      return;
    }
    if (style.visibility === 'hidden') {
      return;
    }
    if (el.hasAttribute('data-page-number')) {
      this.field('PAGE', el, context, flow);
      this.push(flow, context, { text: ' / ', xml: this.runProperties(el) });
      this.field('NUMPAGES', el, context, flow);
      return;
    }
    if (el.classList.contains('pageNumber') || el.classList.contains('totalPages')) {
      this.field(el.classList.contains('pageNumber') ? 'PAGE' : 'NUMPAGES', el, context, flow);
      return;
    }
    if (el.tagName === 'BR') {
      this.push(flow, context, { text: null, xml: tag('w:br') });
      return;
    }
    if (el instanceof HTMLAnchorElement && /^(https?|mailto|tel):$/.test(el.protocol)) {
      context = { ...context, link: this.part.relate('hyperlink', el.getAttribute('href')!, true) };
    }
    if (style.display.startsWith('inline') && !this.isVideo(el)) {
      if (el instanceof HTMLImageElement) {
        this.image(el, context, flow);
      } else {
        this.children(el, context, flow);
      }
      return;
    }

    this.flush(flow);
    flow.margin = Math.max(flow.margin, px(style.marginTop));
    this.block(el, style, context, flow);
    this.flush(flow);
    flow.margin = Math.max(flow.margin, px(style.marginBottom));
  }

  private block(el: HTMLElement, style: CSSStyleDeclaration, context: Context, flow: Flow): void {
    if (el instanceof HTMLImageElement) {
      this.image(el, context, flow);
      return;
    }
    if (this.isVideo(el)) {
      if (/^https?:/.test(el.src)) {
        const link = this.part.relate('hyperlink', el.src, true);
        const properties = runStyle({ ...this.base, color: '#0000ee' }, this.base, { underline: '#0000ee' });
        this.push(flow, { ...context, link }, { text: el.src, xml: properties });
      }
      return;
    }
    if (el instanceof HTMLTableElement) {
      this.addTable(this.table(el, context.width - context.indent), flow);
      return;
    }
    if (el.tagName === 'HR') {
      this.rule(style, flow);
      return;
    }
    if (el instanceof HTMLUListElement || el instanceof HTMLOListElement) {
      this.list(el, context, flow);
      return;
    }
    if (style.display === 'flex') {
      const columns = Array.from(el.children).filter((child) => this.isVisible(child));
      if (columns.length > 1) {
        this.addTable(this.columns(columns, context.width - context.indent), flow);
        return;
      }
    }
    const indent = context.indent + px(style.marginLeft) + px(style.paddingLeft);
    this.children(el, { ...context, block: el, indent }, flow);
  }

  private list(list: HTMLUListElement | HTMLOListElement, context: Context, flow: Flow): void {
    const level = Math.min(8, context.list ? context.list.level + 1 : 0);
    const ordered = list instanceof HTMLOListElement;
    const numId = ordered ? this.file.addNumbering(level, list.start) : this.file.bullets;
    for (const item of Array.from(list.children)) {
      if (!(item instanceof HTMLLIElement)) {
        if (item instanceof HTMLElement) {
          // Chrome кладёт вложенный список рядом с <li>, а не внутрь.
          this.element(item, { ...context, list: { numId, level, used: true } }, flow);
        }
        continue;
      }
      const style = getComputedStyle(item);
      if (style.display === 'none') {
        continue;
      }
      this.flush(flow);
      flow.margin = Math.max(flow.margin, px(style.marginTop));
      const used = style.listStyleType === 'none';
      this.children(item, { ...context, block: item, list: { numId, level, used } }, flow);
      this.flush(flow);
      flow.margin = Math.max(flow.margin, px(style.marginBottom));
    }
  }

  private isVideo(el: Element): el is HTMLIFrameElement | HTMLVideoElement {
    return el instanceof HTMLIFrameElement || el instanceof HTMLVideoElement;
  }

  private isVisible(el: Element): boolean {
    const style = getComputedStyle(el);
    return style.display !== 'none' && !/absolute|fixed/.test(style.position) && !!el.childNodes.length;
  }

  // ----- Абзацы -----

  private text(node: Text, context: Context, flow: Flow): void {
    const parent = node.parentElement!;
    const style = getComputedStyle(parent);
    if (style.visibility === 'hidden') {
      return;
    }
    const xml = this.runProperties(parent);
    if (/^(pre|break-spaces)/.test(style.whiteSpace)) {
      node.data.split(/\r?\n/).forEach((line, i) => {
        if (i) {
          this.push(flow, context, { text: null, xml: tag('w:br') });
        }
        if (line) {
          this.push(flow, context, { text: null, xml: textRun(line, xml) });
        }
      });
      return;
    }
    let text = node.data.replace(SPACES, ' ');
    const last = flow.current?.runs[flow.current.runs.length - 1];
    if (!last || last.text?.endsWith(' ') || last.xml === tag('w:br')) {
      text = text.replace(/^ /, '');
    }
    if (text) {
      this.push(flow, context, { text, xml });
    }
  }

  private push(flow: Flow, context: Context, run: Run): void {
    flow.current ??= { context, runs: [] };
    flow.current.runs.push({ ...run, link: context.link });
  }

  private runProperties(el: Element): string {
    let source = el;
    const extra: RunExtra = {};
    for (let node: Element | null = el; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (!style.display.startsWith('inline')) {
        break;
      }
      extra.background ??= toHex(style.backgroundColor);
      if (/^(super|sub)$/.test(style.verticalAlign)) {
        // Word сам уменьшает индекс, поэтому размер — как у текста вокруг.
        extra.shift = style.verticalAlign === 'super' ? 'superscript' : 'subscript';
        source = node.parentElement ?? node;
      }
    }
    const decorations = textDecorations(el);
    extra.strike = decorations.has('line-through');
    extra.underline = decorations.get('underline');
    if (extra.background === '#ffffff') {
      extra.background = null;
    }
    const own = textStyle(el, getComputedStyle(el));
    const { size } = textStyle(source, getComputedStyle(source));
    return runStyle({ ...own, size }, this.paragraphStyle(el), extra);
  }

  /** Стиль, от которого отсчитываются отличия: обычный текст или заголовок. */
  private paragraphStyle(el: Element): TextStyle {
    const heading = el.closest('h1, h2, h3, h4, h5, h6');
    return heading
      ? this.file.heading(+heading.tagName[1], textStyle(heading, getComputedStyle(heading)))
      : this.base;
  }

  private field(name: string, el: Element, context: Context, flow: Flow): void {
    const run = textRun('1', this.runProperties(el));
    this.push(flow, context, { text: null, xml: tag('w:fldSimple', { 'w:instr': ` ${name} ` }, run) });
  }

  private flush(flow: Flow): void {
    const paragraph = flow.current;
    flow.current = null;
    if (!paragraph) {
      return;
    }
    const { runs, context } = paragraph;
    const last = runs[runs.length - 1];
    if (last.text !== null) {
      last.text = last.text.replace(/ $/, '');
    } else if (last.xml === tag('w:br')) {
      runs.pop(); // последний <br> строки не добавляет
    }
    let content = '';
    for (let i = 0; i < runs.length; ) {
      const { link } = runs[i];
      let group = '';
      for (; i < runs.length && runs[i].link === link; i++) {
        const { text, xml } = runs[i];
        group += text === null ? (xml === tag('w:br') ? tag('w:r', {}, xml) : xml) : text && textRun(text, xml);
      }
      content += link && group ? tag('w:hyperlink', { 'r:id': link }, group) : group;
    }
    this.addParagraph(flow, content, this.paragraphProperties(context, flow.pageBreak, !content));
  }

  private paragraphProperties(context: Context, pageBreak: boolean, empty: boolean): ParagraphProperties {
    const { block, list } = context;
    const style = getComputedStyle(block);
    const heading = block.closest('h1, h2, h3, h4, h5, h6');
    if (heading) {
      this.paragraphStyle(heading);
    }
    let numbering = '';
    let indent = twips(context.indent);
    if (list && !list.used) {
      list.used = true;
      numbering = tag('w:numPr', {}, val('w:ilvl', list.level) + val('w:numId', list.numId));
    } else if (list) {
      indent += twips(LIST_INDENT * (list.level + 1));
    }
    const lineHeight = px(style.lineHeight);
    const line: Spacing = lineHeight ? { 'w:line': twips(lineHeight), 'w:lineRule': 'atLeast' } : {};
    const align = { center: 'center', right: 'right', end: 'right', justify: 'both' }[
      style.textAlign.replace('-webkit-', '')
    ];
    const mark = empty ? tag('w:rPr', {}, runStyle(textStyle(block, style), this.paragraphStyle(block))) : '';
    return (spacing) =>
      tag('w:pPr', {}, [
        heading ? val('w:pStyle', `Heading${heading.tagName[1]}`) : '',
        pageBreak ? tag('w:pageBreakBefore') : '',
        numbering,
        tag('w:spacing', { ...spacing, ...line }),
        indent && !numbering ? tag('w:ind', { 'w:left': indent }) : '',
        align ? val('w:jc', align) : '',
        mark === '<w:rPr/>' ? '' : mark,
      ].join(''));
  }

  private addParagraph(flow: Flow, content: string, properties: ParagraphProperties): void {
    const previous = flow.blocks[flow.blocks.length - 1];
    let before = 0;
    if (previous?.paragraph && !flow.pageBreak) {
      previous.paragraph.after = flow.margin;
    } else if (previous && !flow.pageBreak) {
      before = flow.margin; // у таблицы своего поля снизу нет
    }
    flow.blocks.push({ paragraph: { properties, content, before, after: 0 } });
    flow.margin = 0;
    flow.pageBreak = false;
  }

  /** Разрыв перед таблицей, другим разрывом или в конце текста. */
  private emptyPage(flow: Flow): void {
    this.addParagraph(flow, '', () =>
      tag('w:pPr', {},
        tag('w:pageBreakBefore') +
          tag('w:spacing', { 'w:before': 0, 'w:after': 0, 'w:line': 20, 'w:lineRule': 'exact' }) +
          tag('w:rPr', {}, val('w:sz', 2)))
    );
  }

  private rule(style: CSSStyleDeclaration, flow: Flow): void {
    const line = border('w:bottom', style, 'top') || border('w:bottom', style, 'bottom');
    this.addParagraph(flow, '', (spacing) =>
      tag('w:pPr', {},
        tag('w:pBdr', {}, line || tag('w:bottom', { 'w:val': 'single', 'w:sz': 6, 'w:space': 0, 'w:color': '808080' })) +
          tag('w:spacing', { ...spacing, 'w:line': 20, 'w:lineRule': 'exact' }))
    );
  }

  private image(el: HTMLImageElement, context: Context, flow: Flow): void {
    const image = this.images.get(el);
    if (!image) {
      return;
    }
    const rect = el.getBoundingClientRect();
    const scale = Math.min(1, (context.width - context.indent) / rect.width);
    const size = { cx: emu(rect.width * scale), cy: emu(rect.height * scale) };
    const id = this.file.nextDrawingId();
    const properties = { id, name: `Image ${id}`, descr: el.alt };
    const relation = this.part.relate('image', this.file.addImage(image));
    const picture = tag('pic:pic', {},
      tag('pic:nvPicPr', {}, tag('pic:cNvPr', properties) + tag('pic:cNvPicPr')) +
        tag('pic:blipFill', {}, tag('a:blip', { 'r:embed': relation }) + tag('a:stretch', {}, tag('a:fillRect'))) +
        tag('pic:spPr', {},
          tag('a:xfrm', {}, tag('a:off', { x: 0, y: 0 }) + tag('a:ext', size)) +
            tag('a:prstGeom', { prst: 'rect' }, tag('a:avLst'))));
    const drawing = tag('w:drawing', {},
      tag('wp:inline', { distT: 0, distB: 0, distL: 0, distR: 0 },
        tag('wp:extent', size) +
          tag('wp:docPr', properties) +
          tag('a:graphic', {},
            tag('a:graphicData', { uri: 'http://schemas.openxmlformats.org/drawingml/2006/picture' }, picture))));
    this.push(flow, context, { text: null, xml: tag('w:r', {}, drawing) });
  }

  // ----- Таблицы -----

  private addTable(table: string, flow: Flow): void {
    const previous = flow.blocks[flow.blocks.length - 1];
    if (flow.pageBreak) {
      this.emptyPage(flow);
    } else if (previous?.paragraph) {
      previous.paragraph.after = flow.margin;
    }
    flow.blocks.push({ table });
    flow.margin = 0;
  }

  private table(table: HTMLTableElement, available: number): string {
    // Скрытые ячейки объединённых областей место не занимают: сетка строится
    // так же, как её строит браузер.
    const grid: { cell: HTMLTableCellElement; row: number; column: number }[][] = [];
    const rows = Array.from(table.rows).filter((row) => getComputedStyle(row).display !== 'none');
    rows.forEach((row, r) => {
      let column = 0;
      for (const cell of Array.from(row.cells)) {
        if (getComputedStyle(cell).display === 'none') {
          continue;
        }
        while (grid[r]?.[column]) {
          column++;
        }
        for (let y = r; y < Math.min(rows.length, r + (cell.rowSpan || 1)); y++) {
          for (let x = column; x < column + cell.colSpan; x++) {
            (grid[y] ??= [])[x] = { cell, row: r, column };
          }
        }
      }
    });
    const count = Math.max(0, ...grid.map((row) => row?.length ?? 0));
    if (!count) {
      return '';
    }
    const widths = Array.from({ length: count }, (_, column) => {
      const single = grid.map((row) => row?.[column]).find((slot) => slot?.cell.colSpan === 1);
      return single?.cell.getBoundingClientRect().width || 0;
    });
    const known = widths.reduce((sum, width) => sum + width, 0);
    const missing = widths.filter((width) => !width).length;
    const total = table.getBoundingClientRect().width || available;
    const fallback = missing ? Math.max(20, (total - known) / missing) : 0;
    const columns = widths.map((width) => width || fallback);

    return this.tableXml(
      columns,
      rows.map((row, r) => {
        const cells: Cell[] = [];
        for (let column = 0; column < count; ) {
          const slot = grid[r]?.[column];
          const span = slot ? slot.cell.colSpan : 1;
          const tall = !!slot && slot.cell.rowSpan > 1;
          cells.push({
            element: slot?.cell ?? null,
            width: columns.slice(column, column + span).reduce((sum, width) => sum + width, 0),
            span,
            merge: tall ? (slot.row === r ? 'restart' : 'continue') : undefined,
          });
          column += span;
        }
        const header =
          row.parentElement?.tagName === 'THEAD' ||
          (row.cells.length > 0 && Array.from(row.cells).every((cell) => cell.tagName === 'TH'));
        return { cells, header };
      })
    );
  }

  /** Колонки раскладки: одна строка, промежутки — пустые ячейки без рамок. */
  private columns(items: Element[], available: number): string {
    const rects = items.map((item) => item.getBoundingClientRect());
    const cells: Cell[] = [];
    items.forEach((element, i) => {
      const gap = i ? rects[i].left - rects[i - 1].right : 0;
      if (gap >= 1) {
        cells.push({ element: null, width: gap });
      }
      cells.push({ element, width: rects[i].width || available / items.length });
    });
    return this.tableXml(cells.map((cell) => cell.width), [{ cells }]);
  }

  private tableXml(columns: number[], rows: CellRow[]): string {
    // Шапка повторяется, только если идёт подряд с первой строки.
    const headers = rows.findIndex((row) => !row.header);
    const body = rows.map((row, i) => {
      const repeated = row.header && (headers < 0 ? rows.length > 1 && i === 0 : i < headers);
      const properties = tag('w:cantSplit') + (repeated ? tag('w:tblHeader') : '');
      return tag('w:tr', {}, tag('w:trPr', {}, properties) + row.cells.map((cell) => this.cell(cell)).join(''));
    });
    const width = columns.reduce((sum, value) => sum + twips(value), 0);
    return tag('w:tbl', {},
      tag('w:tblPr', {},
        tag('w:tblW', { 'w:w': width, 'w:type': 'dxa' }) +
          tag('w:tblLayout', { 'w:type': 'fixed' }) +
          tag('w:tblCellMar', {},
            SIDES.map((side) => tag(`w:${side}`, { 'w:w': 0, 'w:type': 'dxa' })).join(''))) +
        tag('w:tblGrid', {}, columns.map((value) => tag('w:gridCol', { 'w:w': twips(value) })).join('')) +
        body.join(''));
  }

  private cell({ element, width, span = 1, merge }: Cell): string {
    const box = element && this.cellBox(element);
    const inner = box ? width - box.padding.left - box.padding.right : width;
    const vertical = element && { middle: 'center', bottom: 'bottom' }[getComputedStyle(element).verticalAlign];
    const properties = [
      tag('w:tcW', { 'w:w': twips(width), 'w:type': 'dxa' }),
      span > 1 ? val('w:gridSpan', span) : '',
      merge ? val('w:vMerge', merge) : '',
      box ? tag('w:tcBorders', {}, box.borders) : '',
      box?.background ? shading(box.background) : '',
      box
        ? tag('w:tcMar', {}, SIDES.map((side) =>
            tag(`w:${side}`, { 'w:w': twips(box.padding[side]), 'w:type': 'dxa' })).join(''))
        : '',
      vertical ? val('w:vAlign', vertical) : '',
    ].join('');
    return tag('w:tc', {}, tag('w:tcPr', {}, properties) +
      (box && merge !== 'continue' ? this.write(box.content, inner) : SPACER));
  }

  /** Рамка, фон и отступы ячейки вместе с её обёртками. */
  private cellBox(cell: Element) {
    const padding = { top: 0, left: 0, bottom: 0, right: 0 };
    let background: string | null = null;
    let borders = '';
    let content = cell;
    for (let el: Element | undefined = cell; el; ) {
      const style = getComputedStyle(el);
      content = el;
      background = toHex(style.backgroundColor) ?? background;
      for (const side of SIDES) {
        padding[side] += px(style.getPropertyValue(`padding-${side}`));
      }
      borders ||= SIDES.map((side) => border(`w:${side}`, style, side)).join('');
      const children: ChildNode[] = Array.from(el.childNodes).filter((node) =>
        node instanceof Element ? this.isVisible(node) : !!node.textContent?.trim()
      );
      const [only] = children;
      el = children.length === 1 && only instanceof HTMLDivElement && !px(getComputedStyle(only).marginTop) &&
        getComputedStyle(only).display === 'block'
        ? only
        : undefined;
    }
    borders ||= SIDES.map((side) => val(`w:${side}`, 'nil')).join('');
    return { content, padding, background, borders };
  }
}

function textRun(text: string, properties: string): string {
  return tag('w:r', {},
    (properties ? tag('w:rPr', {}, properties) : '') +
      `<w:t xml:space="preserve">${escapeXml(text)}</w:t>`);
}

/** Граница Word или '' — если линии нет или она прозрачная. */
export function border(name: string, style: CSSStyleDeclaration, side: string): string {
  const line = style.getPropertyValue(`border-${side}-style`);
  const width = px(style.getPropertyValue(`border-${side}-width`));
  const color = toHex(style.getPropertyValue(`border-${side}-color`));
  if (!width || !color || !line || /none|hidden/.test(line)) {
    return '';
  }
  return tag(name, {
    'w:val': { dashed: 'dashed', dotted: 'dotted', double: 'double' }[line] ?? 'single',
    'w:sz': Math.min(96, Math.max(2, Math.round(width * 6))), // восьмые доли пункта
    'w:space': 0,
    'w:color': wordColor(color),
  });
}

const px = (value: string): number => parseFloat(value) || 0;
