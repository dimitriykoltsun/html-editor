import { measureText } from '../../pagination/page-layout';
import { FontFamily, textDecorations, textStyle, toHex } from '../text-style';

/**
 * Лист превью → список того, что на нём нарисовано. Координаты в px от угла
 * листа. PDF повторяет раскладку браузера, а не строит свою, поэтому разрывы
 * страниц и строк совпадают с превью.
 */
export interface TextItem {
  kind: 'text';
  text: string;
  x: number;
  top: number;
  baseline: number;
  /** Ширина на экране: по ней подгоняется текст в PDF. */
  width: number;
  height: number;
  size: number;
  color: string;
  family: FontFamily;
  bold: boolean;
  italic: boolean;
}

export type PageItem =
  | TextItem
  | { kind: 'rect'; x: number; y: number; width: number; height: number; radius: number; color: string }
  | {
      kind: 'outline';
      x: number;
      y: number;
      width: number;
      height: number;
      radius: number;
      stroke: number;
      color: string;
      dash?: number[];
    }
  | {
      kind: 'line';
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      width: number;
      color: string;
      dash?: number[];
    }
  | { kind: 'image'; x: number; y: number; width: number; height: number; element: HTMLImageElement }
  | { kind: 'link'; x: number; y: number; width: number; height: number; url: string };

const SIDES = ['top', 'right', 'bottom', 'left'] as const;
/** Без этих символов PDF выглядит так же, а шрифт их не содержит. */
const INVISIBLE = /[\u00ad\u200b-\u200d\u2060\ufeff]/g;
/**
 * Пробелы | знаки, которые есть в шрифтах (латиница, греческий, кириллица,
 * пунктуация, валюты, №, ™) | остальное: его PDF рисует картинкой, поэтому оно
 * не должно утянуть за собой соседние слова.
 */
const KNOWN = '\\u0021-\\u052f\\u1e00-\\u1fff\\u200b\\u2010-\\u203a\\u2044\\u20a0-\\u20bf\\u2116\\u2122';
const TOKENS = new RegExp(`[ \\t\\r\\n]+|[${KNOWN}]+|[^ \\t\\r\\n${KNOWN}]+`, 'g');
const STARTS_KNOWN = new RegExp(`^[${KNOWN}]`);

interface Context {
  items: PageItem[];
  origin: DOMRect;
  /** Уже нарисованные границы ячеек: у соседних ячеек граница общая. */
  cellEdges: Set<string>;
}

export function collectPage(page: HTMLElement): PageItem[] {
  const context: Context = {
    items: [],
    origin: page.getBoundingClientRect(),
    cellEdges: new Set(),
  };
  collectChildren(page, context);
  return context.items;
}

function collectChildren(el: Element, context: Context): void {
  for (const node of Array.from(el.childNodes)) {
    if (node instanceof Text) {
      collectText(node, context);
    } else if (node instanceof HTMLElement) {
      collectElement(node, context);
    }
  }
}

function collectElement(el: HTMLElement, context: Context): void {
  const style = getComputedStyle(el);
  if (style.display === 'none') {
    return;
  }
  if (style.visibility !== 'hidden') {
    for (const rect of style.display === 'inline' ? el.getClientRects() : [el.getBoundingClientRect()]) {
      collectBox(el, style, rect, context);
    }
    if (el instanceof HTMLImageElement) {
      context.items.push({ kind: 'image', ...place(el.getBoundingClientRect(), context), element: el });
    }
    if (el instanceof HTMLIFrameElement || el instanceof HTMLVideoElement) {
      collectVideo(el, context);
    }
    if (el instanceof HTMLLIElement) {
      collectMarker(el, style, context);
    }
    if (el instanceof HTMLAnchorElement && /^(https?|mailto|tel):$/.test(el.protocol)) {
      for (const rect of el.getClientRects()) {
        context.items.push({ kind: 'link', ...place(rect, context), url: el.href });
      }
    }
  }
  collectChildren(el, context);
}

function place(rect: DOMRect, { origin }: Context) {
  return {
    x: rect.left - origin.left,
    y: rect.top - origin.top,
    width: rect.width,
    height: rect.height,
  };
}

function collectBox(el: HTMLElement, style: CSSStyleDeclaration, rect: DOMRect, context: Context): void {
  const { items } = context;
  const box = place(rect, context);
  const radius = Math.min(
    parseFloat(style.borderTopLeftRadius) || 0,
    box.width / 2,
    box.height / 2
  );
  const background = toHex(style.backgroundColor);
  if (background && box.width && box.height) {
    items.push({ kind: 'rect', ...box, radius, color: background });
  }

  const borders = SIDES.map((side) => {
    const line = style.getPropertyValue(`border-${side}-style`);
    const width = parseFloat(style.getPropertyValue(`border-${side}-width`)) || 0;
    const color = toHex(style.getPropertyValue(`border-${side}-color`));
    if (!width || !color || !line || line === 'none' || line === 'hidden') {
      return null;
    }
    const dash = { dotted: [width, width], dashed: [width * 3, width * 2] }[line];
    return { width, color, dash };
  });
  const [first] = borders;
  if (radius && first && borders.every((b) => b?.width === first.width && b.color === first.color)) {
    const inset = first.width / 2;
    items.push({
      kind: 'outline',
      x: box.x + inset,
      y: box.y + inset,
      width: box.width - first.width,
      height: box.height - first.width,
      radius: Math.max(0, radius - inset),
      stroke: first.width,
      color: first.color,
      dash: first.dash,
    });
    return;
  }
  // Граница соседних ячеек общая и лежит ровно на стыке, а не внутри ячейки.
  const shared =
    /^T[DH]$/.test(el.tagName) &&
    !!el.closest('table') &&
    getComputedStyle(el.closest('table')!).borderCollapse === 'collapse';
  borders.forEach((border, i) => {
    if (!border) {
      return;
    }
    const inset = shared ? 0 : border.width / 2;
    const left = box.x + inset;
    const top = box.y + inset;
    const right = box.x + box.width - inset;
    const bottom = box.y + box.height - inset;
    const [x1, y1, x2, y2] = [
      [box.x, top, box.x + box.width, top],
      [right, box.y, right, box.y + box.height],
      [box.x, bottom, box.x + box.width, bottom],
      [left, box.y, left, box.y + box.height],
    ][i];
    if (shared) {
      const edge = [x1, y1, x2, y2].map(Math.round).join();
      if (context.cellEdges.has(edge)) {
        return;
      }
      context.cellEdges.add(edge);
    }
    items.push({ kind: 'line', x1, y1, x2, y2, ...border });
  });
}

/** Видео в PDF не проиграть: на его месте адрес, по которому можно перейти. */
function collectVideo(el: HTMLIFrameElement | HTMLVideoElement, context: Context): void {
  const url = el.src;
  const box = place(el.getBoundingClientRect(), context);
  if (!/^https?:/.test(url) || !box.width || !box.height) {
    return;
  }
  const size = 12;
  const style = getComputedStyle(el);
  const width = Math.min(url.length * size * 0.5, box.width - size * 2);
  const baseline = box.y + box.height / 2 + size * 0.35;
  context.items.push(
    { kind: 'rect', ...box, radius: 0, color: '#eeeeee' },
    {
      ...textStyle(el, style),
      kind: 'text',
      text: url,
      x: box.x + (box.width - width) / 2,
      top: baseline - size,
      baseline,
      width,
      height: size * 1.4,
      size,
      color: '#0000ee',
    },
    { kind: 'link', ...box, url }
  );
}

/** Номер или точка пункта: в DOM их нет, браузер рисует маркер сам. */
function collectMarker(li: HTMLLIElement, style: CSSStyleDeclaration, context: Context): void {
  const type = style.listStyleType;
  if (type === 'none' || !type) {
    return;
  }
  const line = firstLine(li);
  if (!line) {
    return;
  }
  const base = textStyle(li, style);
  const x = li.getBoundingClientRect().left - context.origin.left;
  const top = line.top - context.origin.top;
  const baseline = top + ascent(style, base.size, line.height);
  if (type === 'decimal') {
    const text = `${itemNumber(li)}.`;
    const width = textWidth(text, style, base.size);
    context.items.push({
      kind: 'text', text, x: x - width - base.size * 0.28, top, baseline, width, height: line.height, ...base,
    });
    return;
  }
  const size = base.size * 0.36;
  context.items.push({
    kind: 'rect',
    x: x - size - base.size * 0.55,
    y: baseline - base.size * 0.35 - size / 2,
    width: size,
    height: size,
    radius: size / 2,
    color: base.color,
  });
}

function itemNumber(li: HTMLLIElement): number {
  const list = li.parentElement;
  let number = list instanceof HTMLOListElement ? list.start : 1;
  for (const item of Array.from(list?.children ?? [])) {
    if (item instanceof HTMLLIElement) {
      if (item.hasAttribute('value')) {
        number = item.value;
      }
      if (item === li) {
        break;
      }
      number++;
    }
  }
  return number;
}

function firstLine(el: Element): DOMRect | null {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const rect = node.data.trim() && rectsOf(node, 0, node.length)[0];
    if (rect) {
      return rect;
    }
  }
  return null;
}

function collectText(node: Text, context: Context): void {
  const parent = node.parentElement;
  if (!parent || !node.data.trim()) {
    return;
  }
  const style = getComputedStyle(parent);
  if (style.visibility === 'hidden') {
    return;
  }
  const base = textStyle(parent, style);
  // В строке по ширине меняются только пробелы: каждое слово — отдельный кусок.
  const byWord = style.textAlign === 'justify';
  let run: TextItem | null = null;
  let runForeign = false;
  const add = (text: string, rect: DOMRect, foreign = false) => {
    const { x, y: top, width, height } = place(rect, context);
    if (run && foreign === runForeign && Math.abs(run.top - top) < 1 && !(byWord && /\s$/.test(run.text))) {
      run.text += text;
      run.width = x + width - run.x;
      return;
    }
    run = { kind: 'text', text, x, top, baseline: top + ascent(style, base.size, height), width, height, ...base };
    runForeign = foreign;
    runs.push(run);
  };
  const runs: TextItem[] = [];
  for (const token of node.data.matchAll(TOKENS)) {
    const space = !token[0].trim() && !token[0].includes('\u00a0');
    const foreign = !space && !STARTS_KNOWN.test(token[0]);
    const rects = rectsOf(node, token.index, token.index + token[0].length);
    if (space) {
      const rect = rects.find((r) => r.width > 0);
      if (rect) {
        add(' ', rect);
      }
    } else if (rects.length === 1) {
      add(token[0], rects[0], foreign);
    } else {
      // Слово перенесено посередине: ищем, какой символ на какой строке.
      let offset = token.index;
      for (const char of token[0]) {
        const [rect] = rectsOf(node, offset, offset + char.length);
        if (rect) {
          add(char, rect, foreign);
        }
        offset += char.length;
      }
    }
  }
  for (const item of runs) {
    item.text = transformCase(item.text.replace(INVISIBLE, ''), style.textTransform);
    if (item.text.trim()) {
      context.items.push(item);
      collectDecoration(parent, item, context);
    }
  }
}

function rectsOf(node: Text, from: number, to: number): DOMRect[] {
  return measureText(node, from, to, (range) =>
    Array.from(range.getClientRects?.() ?? []).filter((rect) => rect.height > 0)
  );
}

function transformCase(text: string, transform: string): string {
  return transform === 'uppercase' ? text.toUpperCase() : transform === 'lowercase' ? text.toLowerCase() : text;
}

function collectDecoration(el: Element, text: TextItem, context: Context): void {
  const width = Math.max(1, text.size / 16);
  for (const [line, color] of textDecorations(el)) {
    const y = text.baseline + text.size * (line === 'underline' ? 0.11 : -0.27);
    context.items.push({ kind: 'line', x1: text.x, y1: y, x2: text.x + text.width, y2: y, width, color });
  }
}

let canvas: CanvasRenderingContext2D | null | undefined;

function measure(text: string, style: CSSStyleDeclaration): TextMetrics | null {
  canvas ??= document.createElement('canvas').getContext('2d');
  if (!canvas) {
    return null;
  }
  canvas.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  return canvas.measureText(text);
}

/** От верха строки до базовой линии: Chrome округляет подъём шрифта до пикселя. */
function ascent(style: CSSStyleDeclaration, size: number, height: number): number {
  const value = measure('x', style)?.fontBoundingBoxAscent;
  return value ? Math.round(value) : Math.min(height * 0.8, size);
}

function textWidth(text: string, style: CSSStyleDeclaration, size: number): number {
  return measure(text, style)?.width ?? text.length * size * 0.5;
}
