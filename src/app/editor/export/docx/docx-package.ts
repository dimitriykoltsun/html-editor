import { strToU8, zipSync } from 'fflate';
import type { ExportImage } from '../export-images';
import type { TextStyle } from '../text-style';
import { halfPoints, tag, val, wordColor } from './docx-xml';

/** Части файла .docx, общие для текста и колонтитулов, и сборка архива. */

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006';
const WORD_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml';
const NAMESPACES = {
  'xmlns:w': 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  'xmlns:r': OFFICE,
  'xmlns:wp': 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing',
  'xmlns:a': 'http://schemas.openxmlformats.org/drawingml/2006/main',
  'xmlns:pic': 'http://schemas.openxmlformats.org/drawingml/2006/picture',
};

/** Отступ уровня списка в px: столько же, сколько в редакторе (40 + 10). */
export const LIST_INDENT = 50;
const LIST_LEVELS = 9;
const BULLET_NUM = 1;

/** Часть документа (текст, верхний или нижний колонтитул) со своими связями. */
export class DocxPart {
  private readonly links = new Map<string, string>();

  /** Возвращает rId ссылки, картинки или другой части. */
  relate(type: string, target: string, external = false): string {
    const key = tag('Relationship', {
      Type: `${OFFICE}/${type}`,
      Target: target,
      ...(external ? { TargetMode: 'External' } : {}),
    });
    const id = this.links.get(key) ?? `rId${this.links.size + 1}`;
    this.links.set(key, id);
    return id;
  }

  relationships(): string {
    const items = Array.from(this.links, ([xml, id]) =>
      xml.replace('<Relationship', `<Relationship Id="${id}"`)
    );
    return HEAD + tag('Relationships', { xmlns: `${PACKAGE}/relationships` }, items.join(''));
  }
}

export class DocxPackage {
  private readonly files: Record<string, Uint8Array> = {};
  private readonly media = new Map<string, string>();
  private readonly numbers: string[] = [
    tag('w:num', { 'w:numId': BULLET_NUM }, val('w:abstractNumId', 1)),
  ];
  private readonly headings = new Map<number, TextStyle>();
  private drawings = 0;

  readonly bullets = BULLET_NUM;

  constructor(private readonly base: TextStyle) {}

  /** Новый нумерованный список: Word продолжает счёт, если его не разделить. */
  addNumbering(level: number, start: number): number {
    const id = this.numbers.length + 1;
    this.numbers.push(
      tag(
        'w:num',
        { 'w:numId': id },
        val('w:abstractNumId', 2) +
          tag('w:lvlOverride', { 'w:ilvl': level }, val('w:startOverride', start))
      )
    );
    return id;
  }

  /** Стиль «Заголовок N» выглядит как первый такой заголовок документа. */
  heading(level: number, style: TextStyle): TextStyle {
    const known = this.headings.get(level);
    if (!known) {
      this.headings.set(level, style);
    }
    return known ?? style;
  }

  /** Кладёт картинку в архив один раз и возвращает путь внутри word/. */
  addImage({ data, format }: ExportImage): string {
    let path = this.media.get(data);
    if (!path) {
      path = `media/image${this.media.size + 1}.${format === 'JPEG' ? 'jpeg' : 'png'}`;
      this.media.set(data, path);
      const binary = atob(data.slice(data.indexOf(',') + 1));
      this.files[`word/${path}`] = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    }
    return path;
  }

  nextDrawingId(): number {
    return ++this.drawings;
  }

  addPart(name: string, root: string, content: string, part: DocxPart): void {
    this.write(`word/${name}.xml`, tag(root, NAMESPACES, content));
    this.files[`word/_rels/${name}.xml.rels`] = strToU8(part.relationships());
  }

  build(): Blob {
    this.write('word/styles.xml', this.styles());
    this.write('word/numbering.xml', this.numbering());
    this.write('word/fontTable.xml', fontTable());
    this.write(
      'word/settings.xml',
      tag('w:settings', NAMESPACES,
        // 15 — современная раскладка; без отметки Word включает режим совместимости.
        tag('w:compat', {}, tag('w:compatSetting', {
          'w:name': 'compatibilityMode',
          'w:uri': 'http://schemas.microsoft.com/office/word',
          'w:val': 15,
        }))
      )
    );
    const root = new DocxPart();
    root.relate('officeDocument', 'word/document.xml');
    this.files['_rels/.rels'] = strToU8(root.relationships());
    this.write('[Content_Types].xml', this.contentTypes());
    return new Blob([zipSync(this.files)], { type: `${WORD_TYPE}.document` });
  }

  private write(path: string, xml: string): void {
    this.files[path] = strToU8(HEAD + xml);
  }

  private contentTypes(): string {
    const parts = Object.keys(this.files)
      .map((path) => path.match(/^word\/((\w+?)\d*)\.xml$/))
      .filter((match) => !!match)
      .map(([, file, kind]) =>
        tag('Override', {
          PartName: `/word/${file}.xml`,
          ContentType: `${WORD_TYPE}.${kind === 'document' ? 'document.main' : kind}+xml`,
        })
      );
    const extensions = {
      rels: 'application/vnd.openxmlformats-package.relationships+xml',
      xml: 'application/xml',
      png: 'image/png',
      jpeg: 'image/jpeg',
    };
    const defaults = Object.entries(extensions).map(([Extension, ContentType]) =>
      tag('Default', { Extension, ContentType })
    );
    return tag('Types', { xmlns: `${PACKAGE}/content-types` }, defaults.concat(parts).join(''));
  }

  private styles(): string {
    const headings = Array.from(this.headings)
      .sort(([a], [b]) => a - b)
      .map(([level, style]) =>
        tag('w:style', { 'w:type': 'paragraph', 'w:styleId': `Heading${level}` },
          val('w:name', `heading ${level}`) +
            val('w:basedOn', 'Normal') +
            val('w:next', 'Normal') +
            tag('w:qFormat') +
            tag('w:pPr', {}, tag('w:keepNext') + val('w:outlineLvl', level - 1)) +
            tag('w:rPr', {}, runStyle(style, this.base))
        )
      );
    return tag('w:styles', NAMESPACES,
      tag('w:docDefaults', {},
        tag('w:rPrDefault', {}, tag('w:rPr', {}, runStyle(this.base))) + tag('w:pPrDefault')
      ) +
        tag('w:style', { 'w:type': 'paragraph', 'w:default': 1, 'w:styleId': 'Normal' },
          val('w:name', 'Normal') + tag('w:qFormat')
        ) +
        headings.join('')
    );
  }

  private numbering(): string {
    const levels = (format: string, text: (level: number) => string) =>
      Array.from({ length: LIST_LEVELS }, (_, level) =>
        tag('w:lvl', { 'w:ilvl': level },
          val('w:start', 1) +
            val('w:numFmt', format) +
            val('w:lvlText', text(level)) +
            val('w:lvlJc', 'left') +
            tag('w:pPr', {}, tag('w:ind', { 'w:left': LIST_INDENT * 15 * (level + 1), 'w:hanging': 300 }))
        )
      ).join('');
    const abstract = (id: number, content: string) =>
      tag('w:abstractNum', { 'w:abstractNumId': id }, val('w:multiLevelType', 'hybridMultilevel') + content);
    return tag('w:numbering', NAMESPACES,
      abstract(1, levels('bullet', () => '•')) +
        abstract(2, levels('decimal', (level) => `%${level + 1}.`)) +
        this.numbers.join('')
    );
  }
}

/** Оформление символов; с base — только отличия от него. */
export function runStyle(style: TextStyle, base?: TextStyle, extra: RunExtra = {}): string {
  const font = style.family;
  const flag = (name: string, on: boolean, before = false) =>
    on === before ? '' : on ? tag(name) : val(name, 0);
  // Порядок элементов задан схемой Word.
  return [
    font === base?.family ? '' : tag('w:rFonts', { 'w:ascii': font, 'w:hAnsi': font, 'w:cs': font }),
    flag('w:b', style.bold, base?.bold),
    flag('w:i', style.italic, base?.italic),
    extra.strike ? tag('w:strike') : '',
    style.color === base?.color ? '' : val('w:color', wordColor(style.color)),
    style.size === base?.size ? '' : val('w:sz', halfPoints(style.size)) + val('w:szCs', halfPoints(style.size)),
    extra.underline
      ? tag('w:u', { 'w:val': 'single', 'w:color': wordColor(extra.underline) })
      : '',
    extra.background ? shading(extra.background) : '',
    extra.shift ? val('w:vertAlign', extra.shift) : '',
  ].join('');
}

export interface RunExtra {
  strike?: boolean;
  underline?: string;
  background?: string | null;
  shift?: 'superscript' | 'subscript' | null;
}

export const shading = (color: string): string =>
  tag('w:shd', { 'w:val': 'clear', 'w:color': 'auto', 'w:fill': wordColor(color) });

/** Если шрифта нет на компьютере, Word подберёт похожий без засечек. */
function fontTable(): string {
  return tag('w:fonts', NAMESPACES,
    ['Roboto', 'Manrope']
      .map((name) =>
        tag('w:font', { 'w:name': name },
          val('w:altName', 'Arial') + val('w:family', 'swiss') + val('w:pitch', 'variable')
        )
      )
      .join('')
  );
}
