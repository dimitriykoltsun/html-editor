import { strFromU8, unzipSync } from 'fflate';
import { DocxOptions, createDocx } from './docx-document';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const A4 = { title: '', name: 'A4', portrait: 21, landscape: 29.7 };
const PIXEL = 'data:image/png;base64,iVBORw0KGgo=';

type Files = Record<string, string>;

/** Раскладки в jsdom нет: размеры берутся из data-rect="x,y,ширина,высота". */
const originalRect = Element.prototype.getBoundingClientRect;
beforeEach(() => {
  Element.prototype.getBoundingClientRect = function () {
    const [x, y, width, height] = (this.getAttribute('data-rect') ?? '0,0,0,0').split(',').map(Number);
    return { x, y, width, height, left: x, top: y, right: x + width, bottom: y + height } as DOMRect;
  };
});
afterEach(() => {
  Element.prototype.getBoundingClientRect = originalRect;
  document.body.innerHTML = '';
});

async function make(html: string, options: Partial<DocxOptions> & { header?: string; footer?: string } = {}) {
  const { header = '', footer = '', ...rest } = options;
  document.body.innerHTML =
    `<div class="preview-page" data-rect="0,0,794,1123">${header}` +
    `<div class="preview-page-content" data-rect="20,20,754,1083">${html}</div>${footer}</div>`;
  const result = await createDocx(document.querySelector<HTMLElement>('.preview-page')!, {
    format: A4,
    orientation: 'portrait',
    readImage: async () => ({ data: PIXEL, format: 'PNG' }),
    ...rest,
  });
  const files: Files = {};
  for (const [name, bytes] of Object.entries(unzipSync(new Uint8Array(await result.blob.arrayBuffer())))) {
    files[name] = strFromU8(bytes);
    if (/\.(xml|rels)$/.test(name)) {
      const parsed = new DOMParser().parseFromString(files[name], 'application/xml');
      expect(parsed.querySelector('parsererror'), name).toBeNull();
    }
  }
  return { ...result, files, doc: parse(files['word/document.xml']) };
}

const parse = (xml: string) => new DOMParser().parseFromString(xml, 'application/xml');
const all = (root: Document | Element, name: string) => Array.from(root.getElementsByTagNameNS(W, name));
const attr = (el: Element | undefined, name: string) => el?.getAttributeNS(W, name) ?? null;
const textOf = (el: Document | Element) => all(el, 't').map((t) => t.textContent).join('');
const paragraphs = (doc: Document) => all(doc, 'p').map(textOf);
const runWith = (doc: Document, text: string) => all(doc, 'r').find((r) => textOf(r) === text)!;

describe('createDocx: файл', () => {
  it('это пакет Word со всеми обязательными частями', async () => {
    const { blob, files } = await make('<p>Привет</p>');
    expect(blob.type).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    for (const name of ['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/styles.xml']) {
      expect(files[name], name).toBeTruthy();
    }
  });

  it('размер и ориентация листа', async () => {
    const size = all((await make('<p>a</p>', { orientation: 'landscape' })).doc, 'pgSz')[0];
    expect([attr(size, 'w'), attr(size, 'h'), attr(size, 'orient')]).toEqual(['16838', '11906', 'landscape']);
  });
});

describe('createDocx: текст', () => {
  it('абзацы и заголовки', async () => {
    const { doc, files } = await make('<h2>Глава</h2><p>Первый</p><div>Второй</div>');
    expect(paragraphs(doc)).toEqual(['Глава', 'Первый', 'Второй']);
    expect(attr(all(doc, 'pStyle')[0], 'val')).toBe('Heading2');
    expect(files['word/styles.xml']).toContain('w:styleId="Heading2"');
  });

  it('пробелы схлопываются как в браузере, спецсимволы экранируются', async () => {
    const { doc } = await make('<p>\n  a &lt;b&gt; &amp; <span> c</span>\n </p>\n<p>d\u000be</p>');
    expect(paragraphs(doc)).toEqual(['a <b> & c', 'de']);
  });

  it('пустая строка сохраняется, а конечный <br> лишней строки не даёт', async () => {
    const { doc } = await make('<p>a<br></p><p><br></p><p>b<br>c</p><div></div>');
    expect(paragraphs(doc)).toEqual(['a', '', 'bc']);
    expect(all(doc, 'br').length).toBe(1);
  });

  it('оформление символов', async () => {
    const { doc } = await make(
      '<p><i style="font: italic bold 16px Manrope; color: rgb(255, 0, 0); background-color: rgb(255, 255, 0)">x</i>' +
        '<u>line</u><s>cut</s><sup style="vertical-align: super">2</sup></p>'
    );
    const run = runWith(doc, 'x');
    expect(all(run, 'b').length).toBe(1);
    expect(all(run, 'i').length).toBe(1);
    expect(attr(all(run, 'color')[0], 'val')).toBe('FF0000');
    expect(attr(all(run, 'sz')[0], 'val')).toBe('24');
    expect(attr(all(run, 'shd')[0], 'fill')).toBe('FFFF00');
    expect(attr(all(run, 'rFonts')[0], 'ascii')).toBe('Manrope');
    expect(all(runWith(doc, 'line'), 'u').length).toBe(1);
    expect(all(runWith(doc, 'cut'), 'strike').length).toBe(1);
    expect(attr(all(runWith(doc, '2'), 'vertAlign')[0], 'val')).toBe('superscript');
  });

  it('выравнивание, отступы и схлопывание полей', async () => {
    const { doc } = await make(
      '<p style="text-align: justify; margin: 10px 0 20px">a</p><p style="margin: 12px 0 0 40px; text-align: center">b</p>'
    );
    expect(all(doc, 'jc').map((jc) => attr(jc, 'val'))).toEqual(['both', 'center']);
    const spacing = all(doc, 'spacing').map((s) => [attr(s, 'before'), attr(s, 'after')]);
    // Поле первого абзаца листа не нужно; между абзацами — большее из двух.
    expect(spacing[0]).toEqual(['0', '300']);
    expect(spacing[1][0]).toBe('0');
    expect(attr(all(doc, 'ind')[0], 'left')).toBe('600');
  });

  it('ссылки: безопасные работают, остальные — обычный текст', async () => {
    const { doc, files } = await make('<p><a href="https://a.dev/?a=1&amp;b=2">ok</a> <a href="javascript:x">bad</a></p>');
    expect(all(doc, 'hyperlink').map(textOf)).toEqual(['ok']);
    expect(files['word/_rels/document.xml.rels']).toContain('Target="https://a.dev/?a=1&amp;b=2" TargetMode="External"');
    expect(paragraphs(doc)).toEqual(['ok bad']);
  });

  it('ручной разрыв начинает новую страницу без пустой строки', async () => {
    const { doc } = await make('<p>a</p><hr class="break-page-line" style="visibility: hidden"><p>b</p>');
    expect(paragraphs(doc)).toEqual(['a', 'b']);
    expect(all(all(doc, 'p')[1], 'pageBreakBefore').length).toBe(1);
  });

  it('скрытое и служебное не попадает', async () => {
    const { doc } = await make(
      '<p>a</p><p style="display: none">b</p><div style="position: absolute">c</div><p style="visibility: hidden">d</p>'
    );
    expect(paragraphs(doc)).toEqual(['a']);
  });
});

describe('createDocx: списки', () => {
  const li = (type: string, content: string) => `<li style="list-style-type: ${type}">${content}</li>`;
  const levels = (doc: Document) =>
    all(doc, 'p').map((p) => [textOf(p), attr(all(p, 'ilvl')[0], 'val'), attr(all(p, 'numId')[0], 'val')]);

  it('вложенный список — следующий уровень, каждый нумерованный начинается заново', async () => {
    const { doc, files } = await make(
      `<ol>${li('decimal', `a<ol>${li('decimal', 'b')}</ol>`)}</ol><ol start="4">${li('decimal', 'c')}</ol><ul>${li('disc', 'd')}</ul>`
    );
    const rows = levels(doc);
    expect(rows.map((row) => row.slice(0, 2))).toEqual([['a', '0'], ['b', '1'], ['c', '0'], ['d', '0']]);
    expect(new Set(rows.map((row) => row[2])).size).toBe(4);
    const numbering = parse(files['word/numbering.xml']);
    const num = all(numbering, 'num').find((n) => attr(n, 'numId') === rows[2][2])!;
    expect(attr(all(num, 'startOverride')[0], 'val')).toBe('4');
  });

  it('второй абзац пункта — без номера, с тем же отступом', async () => {
    const { doc } = await make(`<ul>${li('disc', '<p>a</p><p>b</p>')}</ul>`);
    expect(levels(doc)[1]).toEqual(['b', null, null]);
    expect(Number(attr(all(all(doc, 'p')[1], 'ind')[0], 'left'))).toBeGreaterThan(0);
  });
});

describe('createDocx: таблицы и колонки', () => {
  const td = (text: string, extra = '', style = '') =>
    `<td ${extra} style="padding: 0; border: 1px solid rgb(200, 200, 200); ${style}"><div class="table-cell" style="padding: 8px"><div>${text}</div></div></td>`;

  it('строки, ширины, рамки и отступы ячеек', async () => {
    const { doc } = await make(
      `<table><tbody><tr>${td('a', 'data-rect="0,0,100,20"')}${td('b', 'data-rect="100,0,300,20"', 'background-color: rgb(255, 0, 0)')}</tr></tbody></table>`
    );
    expect(all(doc, 'gridCol').map((col) => attr(col, 'w'))).toEqual(['1500', '4500']);
    const [a, b] = all(doc, 'tc');
    expect([textOf(a), textOf(b)]).toEqual(['a', 'b']);
    expect(attr(all(b, 'shd')[0], 'fill')).toBe('FF0000');
    const top = all(all(a, 'tcBorders')[0], 'top')[0];
    expect([attr(top, 'val'), attr(top, 'color')]).toEqual(['single', 'C8C8C8']);
    expect(attr(all(all(a, 'tcMar')[0], 'left')[0], 'w')).toBe('120');
  });

  it('объединённые ячейки: по горизонтали и по вертикали', async () => {
    const hidden = td('x', '', 'display: none');
    const { doc } = await make(
      `<table><tbody><tr>${td('wide', 'colspan="2"')}${hidden}${td('c')}</tr>` +
        `<tr>${td('tall', 'rowspan="2"')}${td('e')}${td('f')}</tr><tr>${hidden}${td('h')}${td('i')}</tr></tbody></table>`
    );
    const rows = all(doc, 'tr').map((tr) => all(tr, 'tc').map(textOf));
    expect(rows).toEqual([['wide', 'c'], ['tall', 'e', 'f'], ['', 'h', 'i']]);
    expect(attr(all(doc, 'gridSpan')[0], 'val')).toBe('2');
    expect(all(doc, 'vMerge').map((merge) => attr(merge, 'val'))).toEqual(['restart', 'continue']);
    // Продолжение объединения рисует нижнюю часть рамки.
    const continued = all(all(doc, 'tr')[2], 'tc')[0];
    expect(attr(all(all(continued, 'tcBorders')[0], 'bottom')[0], 'val')).toBe('single');
  });

  it('шапка повторяется на каждой странице', async () => {
    const { doc } = await make('<table><thead><tr><th>h</th></tr></thead><tbody><tr><td>a</td></tr></tbody></table>');
    expect(all(doc, 'tblHeader').length).toBe(1);
    expect(all(all(doc, 'tr')[0], 'tblHeader').length).toBe(1);
  });

  it('каждая ячейка и документ заканчиваются абзацем, соседние таблицы не слипаются', async () => {
    const table = '<table><tbody><tr><td></td></tr></tbody></table>';
    const { doc } = await make(table + table);
    expect(all(doc, 'tc').every((tc) => tc.lastElementChild!.localName === 'p')).toBe(true);
    expect(Array.from(all(doc, 'body')[0].children).map((el) => el.localName)).toEqual(['tbl', 'p', 'tbl', 'p', 'sectPr']);
  });

  it('колонки становятся таблицей с промежутком', async () => {
    const col = (text: string, x: number) =>
      `<div class="layout-col" data-rect="${x},0,300,50" style="border: 2px solid transparent; padding: 15px"><div class="marker" style="position: absolute"></div><div><p>${text}</p></div></div>`;
    const { doc } = await make(`<div class="html-editor--row" style="display: flex">${col('L', 0)}${col('R', 320)}</div>`);
    expect(all(doc, 'gridCol').map((c) => attr(c, 'w'))).toEqual(['4500', '300', '4500']);
    expect(all(doc, 'tc').map(textOf)).toEqual(['L', '', 'R']);
    expect(attr(all(all(doc, 'tcBorders')[0], 'top')[0], 'val')).toBe('nil');
  });
});

describe('createDocx: картинки, видео, колонтитулы', () => {
  it('картинка встраивается с размером из документа', async () => {
    const { files, doc } = await make('<p>a<img src="a.png" alt="Схема" data-rect="0,0,100,50">b</p>');
    expect(files['word/media/image1.png']).toBeTruthy();
    expect(files['word/document.xml']).toContain('cx="952500" cy="476250"');
    expect(files['word/document.xml']).toContain('descr="Схема"');
    expect(files['[Content_Types].xml']).toContain('Extension="png"');
    expect(paragraphs(doc)).toEqual(['ab']);
  });

  it('недоступная картинка пропускается и считается', async () => {
    const result = await make('<p>a<img src="a.png" data-rect="0,0,9,9"></p>', { readImage: async () => null });
    expect(result.skippedImages).toBe(1);
    expect(paragraphs(result.doc)).toEqual(['a']);
  });

  it('видео — ссылка', async () => {
    const { doc } = await make('<div><iframe src="https://www.youtube.com/embed/abc"></iframe></div>');
    expect(all(doc, 'hyperlink').map(textOf)).toEqual(['https://www.youtube.com/embed/abc']);
  });

  it('колонтитулы настоящие, номера страниц — поля', async () => {
    const { files, doc } = await make('<p>text</p>', {
      header: '<div class="html-editor--header-block"><div><b>Шапка</b></div></div>',
      footer:
        '<div class="html-editor--footer-block"><div>Стр. <span data-page-number>1 / 1</span></div>' +
        '<div class="pageNumber-wrap"><span class="pageNumber">1</span>/<span class="totalPages">1</span></div></div>',
    });
    expect(paragraphs(doc)).toEqual(['text']);
    expect(textOf(parse(files['word/header1.xml']))).toBe('Шапка');
    const fields = all(parse(files['word/footer1.xml']), 'fldSimple').map((f) => attr(f, 'instr')!.trim());
    expect(fields).toEqual(['PAGE', 'NUMPAGES', 'PAGE', 'NUMPAGES']);
    expect(all(doc, 'headerReference').length).toBe(1);
    expect(all(doc, 'footerReference').length).toBe(1);
  });

  it('без колонтитулов лишних частей нет', async () => {
    const { files } = await make('<p>a</p>');
    expect(Object.keys(files).filter((name) => /header|footer/.test(name))).toEqual([]);
  });
});
