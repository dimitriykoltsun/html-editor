import { describe, expect, it } from 'vitest';
import {
  CM_TO_PX,
  PAGE_PADDING_PX,
  PaperFormat,
  computePageMetrics,
} from './page-metrics';

const A4: PaperFormat = { title: 'Format A4', name: 'A4', portrait: 21, landscape: 29.7 };
const A3: PaperFormat = { title: 'Format A3', name: 'A3', portrait: 29.7, landscape: 42 };

describe('computePageMetrics', () => {
  it('A4 портрет: ширина 21см, высота 29.7см (≈1122.5px — старая захардкоженная константа)', () => {
    const m = computePageMetrics(A4, 'portrait', 0, 0);
    expect(m.pageWidthPx).toBeCloseTo(21 * CM_TO_PX, 5);
    expect(m.pageHeightPx).toBeCloseTo(29.7 * CM_TO_PX, 5);
    expect(m.pageHeightPx).toBeCloseTo(1122.5, 0);
  });

  it('A4 альбом: ширина и высота меняются местами', () => {
    const m = computePageMetrics(A4, 'landscape', 0, 0);
    expect(m.pageWidthPx).toBeCloseTo(29.7 * CM_TO_PX, 5);
    expect(m.pageHeightPx).toBeCloseTo(21 * CM_TO_PX, 5);
  });

  it('A3 портрет: 29.7 × 42 см', () => {
    const m = computePageMetrics(A3, 'portrait', 0, 0);
    expect(m.pageWidthPx).toBeCloseTo(29.7 * CM_TO_PX, 5);
    expect(m.pageHeightPx).toBeCloseTo(42 * CM_TO_PX, 5);
  });

  it('контентная область = лист − header − footer − 2×padding', () => {
    const m = computePageMetrics(A4, 'portrait', 100, 50);
    expect(m.headerHeightPx).toBe(100);
    expect(m.footerHeightPx).toBe(50);
    expect(m.contentHeightPx).toBeCloseTo(
      29.7 * CM_TO_PX - 100 - 50 - 2 * PAGE_PADDING_PX,
      5
    );
  });
});
