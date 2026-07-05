import { describe, expect, it } from 'vitest';
import { PageMetrics } from './page-metrics';
import { BlockBox, computePages } from './paginate';

const metrics: PageMetrics = {
  pageWidthPx: 800,
  pageHeightPx: 1000,
  headerHeightPx: 0,
  footerHeightPx: 0,
  contentHeightPx: 500,
};

/** Блоки друг под другом с заданными высотами и зазором между ними. */
const stack = (heights: number[], gap = 0): BlockBox[] => {
  let top = 0;
  return heights.map((height) => {
    const box = { top, height };
    top += height + gap;
    return box;
  });
};

describe('computePages', () => {
  it('всё влезает — одна страница', () => {
    expect(computePages(stack([100, 100, 100]), metrics)).toEqual([
      { startIndex: 0, endIndex: 2, endOffsetPx: 300 },
    ]);
  });

  it('блок, не влезающий в остаток, целиком уходит на следующую страницу', () => {
    expect(computePages(stack([300, 300]), metrics)).toEqual([
      { startIndex: 0, endIndex: 0, endOffsetPx: 300 },
      { startIndex: 1, endIndex: 1, endOffsetPx: 600 },
    ]);
  });

  it('негабаритный блок занимает страницу в одиночку, без зацикливания', () => {
    expect(computePages(stack([100, 700, 100]), metrics)).toEqual([
      { startIndex: 0, endIndex: 0, endOffsetPx: 100 },
      { startIndex: 1, endIndex: 1, endOffsetPx: 800 },
      { startIndex: 2, endIndex: 2, endOffsetPx: 900 },
    ]);
  });

  it('учитывает реальные top (межблочные зазоры съедают место)', () => {
    // tops: 0 и 350; низ второго = 550 > 500 → две страницы
    expect(computePages(stack([200, 200], 150), metrics)).toEqual([
      { startIndex: 0, endIndex: 0, endOffsetPx: 350 },
      { startIndex: 1, endIndex: 1, endOffsetPx: 550 },
    ]);
  });

  it('пустой список — одна пустая страница', () => {
    expect(computePages([], metrics)).toEqual([
      { startIndex: 0, endIndex: -1, endOffsetPx: 500 },
    ]);
  });
});
