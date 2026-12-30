import { PAGE_PADDING_PX, PageOrientation, PaperFormat } from '../../pagination/page-metrics';
import { ExportImage, readImage } from '../export-images';
import { textStyle } from '../text-style';
import { DocxPackage, DocxPart } from './docx-package';
import { DocxWriter, border } from './docx-writer';
import { tag, twips } from './docx-xml';

export interface DocxResult {
  blob: Blob;
  /** Картинки, которые не удалось прочитать: в файл они не попали. */
  skippedImages: number;
}

export interface DocxOptions {
  format: PaperFormat;
  orientation: PageOrientation;
  readImage?: (el: HTMLImageElement, width: number, height: number) => Promise<ExportImage | null>;
}

const TWIPS_PER_CM = 1440 / 2.54;

/**
 * .docx из одного неразрезанного листа превью (`paged = false`): на страницы
 * его делит сам Word, поэтому текст остаётся удобным для правки.
 */
export async function createDocx(page: HTMLElement, options: DocxOptions): Promise<DocxResult> {
  const content = page.querySelector<HTMLElement>('.preview-page-content')!;
  const header = page.querySelector<HTMLElement>('.html-editor--header-block');
  const footer = page.querySelector<HTMLElement>('.html-editor--footer-block');

  const images = new Map<HTMLImageElement, ExportImage | null>();
  const read = options.readImage ?? readImage;
  await Promise.all(
    Array.from(page.querySelectorAll('img'), async (img) => {
      const { width, height } = img.getBoundingClientRect();
      images.set(img, width && height ? await read(img, width, height) : null);
    })
  );

  const base = textStyle(content, getComputedStyle(content));
  const file = new DocxPackage(base);
  const width = options.format[options.orientation];
  const height = options.format[options.orientation === 'portrait' ? 'landscape' : 'portrait'];
  const textWidth = (width * TWIPS_PER_CM) / 15 - 2 * PAGE_PADDING_PX;

  const main = new DocxPart();
  for (const name of ['styles', 'numbering', 'settings', 'fontTable']) {
    main.relate(name, `${name}.xml`);
  }
  const body = new DocxWriter(file, main, base, images).write(content, textWidth);

  let references = '';
  for (const [kind, block] of [['header', header], ['footer', footer]] as const) {
    if (!block) {
      continue;
    }
    const part = new DocxPart();
    const xml = new DocxWriter(file, part, base, images).write(block, textWidth);
    file.addPart(`${kind}1`, kind === 'header' ? 'w:hdr' : 'w:ftr', withLine(xml, kind, block), part);
    references += tag(`w:${kind}Reference`, {
      'w:type': 'default',
      'r:id': main.relate(kind, `${kind}1.xml`),
    });
  }

  const top = page.getBoundingClientRect().top;
  const section = tag('w:sectPr', {},
    references +
      tag('w:pgSz', {
        'w:w': Math.round(width * TWIPS_PER_CM),
        'w:h': Math.round(height * TWIPS_PER_CM),
        'w:orient': options.orientation,
      }) +
      tag('w:pgMar', {
        'w:top': twips(header ? content.getBoundingClientRect().top - top : PAGE_PADDING_PX),
        'w:right': twips(PAGE_PADDING_PX),
        'w:bottom': twips(footer ? footer.getBoundingClientRect().height + 5 : PAGE_PADDING_PX),
        'w:left': twips(PAGE_PADDING_PX),
        'w:header': twips(PAGE_PADDING_PX),
        'w:footer': twips(PAGE_PADDING_PX / 2),
        'w:gutter': 0,
      }));
  file.addPart('document', 'w:document', tag('w:body', {}, body + section), main);
  return {
    blob: file.build(),
    skippedImages: Array.from(images.values()).filter((image) => !image).length,
  };
}

/** Линия между колонтитулом и текстом: у Word это рамка абзаца. */
function withLine(xml: string, kind: 'header' | 'footer', block: Element): string {
  const side = kind === 'header' ? 'bottom' : 'top';
  const line = border(`w:${side}`, getComputedStyle(block), side);
  if (!line) {
    return xml;
  }
  const paragraph = tag('w:p', {}, tag('w:pPr', {},
    tag('w:pBdr', {}, line) +
      tag('w:spacing', { 'w:before': 0, 'w:after': 0, 'w:line': 120, 'w:lineRule': 'exact' })));
  return kind === 'header' ? xml + paragraph : paragraph + xml;
}
