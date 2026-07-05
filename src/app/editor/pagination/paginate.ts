import { PageMetrics } from './page-metrics';

/** Измеренный верхнеуровневый блок контента (координаты сплошного потока, px). */
export interface BlockBox {
  top: number;
  height: number;
}

export interface PageSlice {
  /** Индекс первого блока страницы. */
  startIndex: number;
  /** Индекс последнего блока страницы (включительно); -1 у пустой страницы. */
  endIndex: number;
  /** Смещение конца страницы в координатах сплошного контента, px. */
  endOffsetPx: number;
}

/**
 * Раскладывает блоки по страницам. Блок, не влезающий в остаток контентной
 * области, целиком уходит на следующую страницу; блок выше целой страницы
 * остаётся на ней в одиночку (первый блок страницы никогда не переносится —
 * это исключает бесконечный цикл).
 */
export function computePages(
  blocks: BlockBox[],
  metrics: PageMetrics
): PageSlice[] {
  if (!blocks.length) {
    return [{ startIndex: 0, endIndex: -1, endOffsetPx: metrics.contentHeightPx }];
  }
  const pages: PageSlice[] = [];
  let start = 0;
  let pageTop = blocks[0].top;
  for (let i = 1; i < blocks.length; i++) {
    const bottom = blocks[i].top + blocks[i].height;
    if (bottom - pageTop <= metrics.contentHeightPx) {
      continue;
    }
    pages.push({ startIndex: start, endIndex: i - 1, endOffsetPx: blocks[i].top });
    start = i;
    pageTop = blocks[i].top;
  }
  const last = blocks[blocks.length - 1];
  pages.push({
    startIndex: start,
    endIndex: blocks.length - 1,
    endOffsetPx: last.top + last.height,
  });
  return pages;
}
