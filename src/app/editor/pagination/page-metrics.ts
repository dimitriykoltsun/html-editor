/** Формат бумаги. portrait/landscape — ширина листа в см для данной ориентации. */
export interface PaperFormat {
  title: string;
  name: string;
  portrait: number;
  landscape: number;
}

export type PageOrientation = 'portrait' | 'landscape';

export interface PageMetrics {
  pageWidthPx: number;
  pageHeightPx: number;
  headerHeightPx: number;
  footerHeightPx: number;
  contentHeightPx: number;
}

export const CM_TO_PX = 96 / 2.54;

/** Внутренний отступ листа: padding у .html-editor--edit-wrap и .preview-page. */
export const PAGE_PADDING_PX = 20;

/** Высота межстраничного зазора в редакторе: height у .html-editor--page-gap. */
export const PAGE_GAP_PX = 40;

export function computePageMetrics(
  format: PaperFormat,
  orientation: PageOrientation,
  headerHeightPx: number,
  footerHeightPx: number
): PageMetrics {
  const widthCm = format[orientation];
  const heightCm = format[orientation === 'portrait' ? 'landscape' : 'portrait'];
  const pageWidthPx = widthCm * CM_TO_PX;
  const pageHeightPx = heightCm * CM_TO_PX;
  return {
    pageWidthPx,
    pageHeightPx,
    headerHeightPx,
    footerHeightPx,
    contentHeightPx:
      pageHeightPx - headerHeightPx - footerHeightPx - 2 * PAGE_PADDING_PX,
  };
}
