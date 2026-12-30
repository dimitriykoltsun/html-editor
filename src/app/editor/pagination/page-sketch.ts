import { measureText } from './page-layout';

export type SketchKind = 'text' | 'box' | 'cell';

/** Прямоугольник документа; координаты — от начала текста первого листа. */
export interface SketchBox {
  kind: SketchKind;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Фигура миниатюры в процентах от области текста листа. */
export interface SketchShape {
  kind: SketchKind;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SketchGeometry {
  pages: number;
  pitch: number;
  contentHeight: number;
  width: number;
}

/** Миниатюры листов: строки, картинки и ячейки там, где они стоят на самом деле. */
export function sketchPages(boxes: SketchBox[], geometry: SketchGeometry): SketchShape[][] {
  const { pages, pitch, contentHeight, width } = geometry;
  const sheets: SketchShape[][] = Array.from({ length: pages }, () => []);
  for (const box of boxes) {
    if (box.right - box.left < 1 || box.bottom - box.top < 1) {
      continue;
    }
    const first = Math.max(0, Math.floor(box.top / pitch));
    const last = Math.min(pages - 1, Math.floor(box.bottom / pitch));
    for (let page = first; page <= last; page++) {
      const top = Math.max(0, box.top - page * pitch);
      const bottom = Math.min(contentHeight, box.bottom - page * pitch);
      if (bottom <= top) {
        continue;
      }
      sheets[page].push({
        kind: box.kind,
        x: (box.left / width) * 100,
        y: (top / contentHeight) * 100,
        width: ((box.right - box.left) / width) * 100,
        height: ((bottom - top) / contentHeight) * 100,
      });
    }
  }
  return sheets;
}

/** Читает прямоугольники строк, картинок и ячеек из разложенного документа. */
export function measureSketch(root: HTMLElement): SketchBox[] {
  const origin = root.getBoundingClientRect();
  const boxes: SketchBox[] = [];
  const add = (kind: SketchKind, rect: DOMRect) =>
    boxes.push({
      kind,
      left: rect.left - origin.left,
      top: rect.top - origin.top,
      right: rect.right - origin.left,
      bottom: rect.bottom - origin.top,
    });
  root.querySelectorAll('td').forEach((el) => add('cell', el.getBoundingClientRect()));
  root.querySelectorAll('img, iframe').forEach((el) => add('box', el.getBoundingClientRect()));

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const text = walker.currentNode as Text;
    if (text.data.trim() && !text.parentElement?.closest('button, .html-editor--chips-drb')) {
      measureText(text, 0, text.length, (range) =>
        Array.from(range.getClientRects?.() ?? []).forEach((rect) => add('text', rect))
      );
    }
  }
  return boxes;
}
