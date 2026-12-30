import type { jsPDF } from 'jspdf';
import { readImage } from '../export-images';
import { PageItem, TextItem, collectPage } from './page-items';
import { embedFonts, fontFace } from './pdf-fonts';
import { drawText } from './pdf-text-image';

export interface PdfResult {
  blob: Blob;
  /** Картинки, которые не удалось прочитать: на их месте в PDF пусто. */
  skippedImages: number;
}

export interface PdfPage {
  width: number;
  height: number;
  items: PageItem[];
}

/** CSS px (1/96 дюйма) → пункты PDF (1/72). */
const PT = 0.75;
/** Наклон, которым браузер заменяет отсутствующий курсив. */
const SLANT = Math.tan((14 * Math.PI) / 180);

/** PDF из листов превью. Листы должны быть в документе и иметь размеры. */
export function createPdf(pages: HTMLElement[]): Promise<PdfResult> {
  return renderPdf(
    pages.map((page) => {
      const { width, height } = page.getBoundingClientRect();
      return { width, height, items: collectPage(page) };
    })
  );
}

export async function renderPdf(pages: PdfPage[], { compress = true } = {}): Promise<PdfResult> {
  const { jsPDF } = await import('jspdf');
  const sheet = ({ width, height }: PdfPage) =>
    [[width * PT, height * PT], width > height ? 'l' : 'p'] as [number[], 'l' | 'p'];
  const [format, orientation] = sheet(pages[0]);
  const doc = new jsPDF({ unit: 'pt', format, orientation, compress });
  await embedFonts(
    doc,
    pages.flatMap((page) => page.items.filter((item) => item.kind === 'text'))
  );

  let skippedImages = 0;
  for (const [index, page] of pages.entries()) {
    if (index) {
      doc.addPage(...sheet(page));
    }
    for (const item of page.items) {
      if (item.kind === 'image') {
        const image =
          item.width && item.height
            ? await readImage(item.element, item.width, item.height)
            : null;
        if (image) {
          doc.addImage(
            image.data, image.format, item.x * PT, item.y * PT, item.width * PT, item.height * PT
          );
        } else {
          skippedImages++;
        }
      } else {
        draw(doc, item, page.height * PT);
      }
    }
  }
  return { blob: doc.output('blob'), skippedImages };
}

function draw(doc: jsPDF, item: Exclude<PageItem, { kind: 'image' }>, pageHeight: number): void {
  switch (item.kind) {
    case 'text':
      writeText(doc, item, pageHeight);
      break;
    case 'rect':
      doc.setFillColor(item.color);
      doc.roundedRect(
        item.x * PT, item.y * PT, item.width * PT, item.height * PT, item.radius * PT, item.radius * PT, 'F'
      );
      break;
    case 'outline':
      setStroke(doc, item.stroke, item.color, item.dash);
      doc.roundedRect(
        item.x * PT, item.y * PT, item.width * PT, item.height * PT, item.radius * PT, item.radius * PT, 'S'
      );
      break;
    case 'line':
      setStroke(doc, item.width, item.color, item.dash);
      doc.line(item.x1 * PT, item.y1 * PT, item.x2 * PT, item.y2 * PT);
      break;
    case 'link':
      doc.link(item.x * PT, item.y * PT, item.width * PT, item.height * PT, { url: item.url });
      break;
  }
}

function setStroke(doc: jsPDF, width: number, color: string, dash: number[] = []): void {
  doc.setLineWidth(width * PT);
  doc.setDrawColor(color);
  doc.setLineDashPattern(dash.map((value) => value * PT), 0);
}

function writeText(doc: jsPDF, item: TextItem, pageHeight: number): void {
  const face = fontFace(item);
  doc.setFont(item.family, face.style);
  doc.setFontSize(item.size * PT);
  if (!hasGlyphs(doc, item.text)) {
    const image = drawText(item);
    if (image) {
      doc.addImage(
        image.data, image.format, item.x * PT, item.top * PT, item.width * PT, item.height * PT
      );
    }
    return;
  }
  doc.setTextColor(item.color);
  const x = item.x * PT;
  const y = item.baseline * PT;
  // Кернинг и округления браузера: строка занимает ту же ширину, что на экране.
  const natural = doc.getTextWidth(item.text);
  const horizontalScale = natural && item.width ? (item.width * PT) / natural : 1;
  if (face.slanted) {
    // Матрица сдвигает текст вместе с наклоном — возвращаем начало на место.
    doc.text(item.text, x - SLANT * (pageHeight - y), y, {
      horizontalScale,
      angle: doc.Matrix(1, 0, SLANT, 1, 0, 0),
    });
  } else {
    doc.text(item.text, x, y, { horizontalScale });
  }
}

function hasGlyphs(doc: jsPDF, text: string): boolean {
  const { metadata } = doc.getFont() as unknown as {
    metadata: { characterToGlyph(code: number): number };
  };
  for (let i = 0; i < text.length; i++) {
    if (!metadata.characterToGlyph(text.charCodeAt(i))) {
      return false;
    }
  }
  return true;
}
