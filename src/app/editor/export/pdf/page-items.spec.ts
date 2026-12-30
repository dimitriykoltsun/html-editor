import { PageItem, collectPage } from './page-items';

/**
 * В jsdom нет раскладки, поэтому она задана простыми правилами: символ 10×20 px,
 * BREAK — место переноса строки, блоки получают размеры из data-rect.
 * Наследования list-style и шрифта в jsdom тоже нет — стили заданы на самих элементах.
 */
const CHAR = 10;
const LINE = 20;
/** Пробел нулевой ширины: настоящий символ, по которому браузер переносит слово. */
const BREAK = '\u200b';

function rect(x: number, y: number, width: number, height: number): DOMRect {
  return { x, y, width, height, left: x, top: y, right: x + width, bottom: y + height } as DOMRect;
}

function boxOf(el: Element): DOMRect {
  const [x, y, w, h] = (el.getAttribute('data-rect') ?? '0,0,0,0').split(',').map(Number);
  return rect(x, y, w, h);
}

describe('collectPage', () => {
  const original = {
    box: Element.prototype.getBoundingClientRect,
    rects: Element.prototype.getClientRects,
    range: Range.prototype.getClientRects,
  };

  beforeEach(() => {
    Element.prototype.getBoundingClientRect = function () {
      return boxOf(this);
    };
    Element.prototype.getClientRects = function () {
      return [boxOf(this)] as unknown as DOMRectList;
    };
    Range.prototype.getClientRects = function () {
      const node = this.startContainer as Text;
      const origin = boxOf(node.parentElement!.closest('[data-rect]')!);
      const rects: DOMRect[] = [];
      for (let i = this.startOffset; i < this.endOffset; i++) {
        const before = node.data.slice(0, i).split(BREAK);
        const x = origin.x + before[before.length - 1].length * CHAR;
        const y = origin.y + (before.length - 1) * LINE;
        const last = rects[rects.length - 1];
        const width = node.data[i] === BREAK ? 0 : CHAR;
        if (last?.y === y) {
          rects[rects.length - 1] = rect(last.x, y, last.width + width, LINE);
        } else {
          rects.push(rect(x, y, width, LINE));
        }
      }
      return rects as unknown as DOMRectList;
    };
  });

  afterEach(() => {
    Element.prototype.getBoundingClientRect = original.box;
    Element.prototype.getClientRects = original.rects;
    Range.prototype.getClientRects = original.range;
    document.body.innerHTML = '';
  });

  const collect = (html: string, origin = '0,0,800,1000') => {
    document.body.innerHTML = `<div class="page" data-rect="${origin}">${html}</div>`;
    return collectPage(document.querySelector<HTMLElement>('.page')!) as any[];
  };
  const texts = (items: PageItem[]) => items.filter((item) => item.kind === 'text') as any[];

  it('строка абзаца — один кусок с координатами от угла листа', () => {
    const [first, second] = texts(
      collect(`<p data-rect="120,240,500,40">Привет мир ${BREAK}вторая</p>`, '100,200,800,1000')
    );
    expect(first).toMatchObject({ text: 'Привет мир ', x: 20, top: 40, width: 110 });
    expect(second).toMatchObject({ text: 'вторая', x: 20, top: 60, width: 60 });
    expect(first.baseline).toBeGreaterThan(first.top);
    expect(first.baseline).toBeLessThan(first.top + LINE);
  });

  it('слово, разорванное между строками, делится', () => {
    expect(texts(collect(`<p data-rect="0,0,50,40">длин${BREAK}ное</p>`)).map((t) => t.text)).toEqual(['длин', 'ное']);
  });

  it('эмодзи и иероглифы отделяются: соседние слова остаются текстом', () => {
    const items = texts(collect('<p data-rect="0,0,300,20">старт 🚀 и中文, конец</p>'));
    expect(items.map((item) => item.text)).toEqual(['старт ', '🚀', ' и', '中文', ', конец']);
    expect(items[4].x).toBe(120);
  });

  it('передаёт начертание, цвет, подчёркивание и ссылку', () => {
    const items = collect(
      '<p data-rect="0,0,500,20">' +
        '<u><i style="font: italic bold 16px Manrope; color: rgb(255, 0, 0)">a</i></u><a href="https://a.dev/">link</a><a href="javascript:x">bad</a></p>'
    );
    expect(texts(items)[0]).toMatchObject({
      size: 16,
      color: '#ff0000',
      family: 'Manrope',
      bold: true,
      italic: true,
    });
    expect(items.some((item) => item.kind === 'line')).toBe(true);
    expect(items.filter((item) => item.kind === 'link').map((item) => item.url)).toEqual(['https://a.dev/']);
  });

  it('незнакомый шрифт заменяется на Roboto', () => {
    expect(texts(collect('<p data-rect="0,0,9,9" style="font-family: Arial">a</p>'))[0].family).toBe('Roboto');
  });

  it('пропускает скрытое', () => {
    expect(
      collect(
        '<p data-rect="0,0,9,9" style="visibility: hidden; background: red">a</p>' +
          '<div style="display: none"><p data-rect="0,0,9,9">b</p></div>'
      )
    ).toEqual([]);
  });

  it('фон и рамка блока рисуются под текстом', () => {
    const items = collect(
      '<div data-rect="10,10,100,50" style="background: rgb(0, 128, 0); border: 2px dotted rgb(0, 0, 255)"><p data-rect="12,12,96,20">a</p></div>'
    );
    expect(items[0]).toMatchObject({ kind: 'rect', x: 10, y: 10, width: 100, height: 50, color: '#008000' });
    const lines = items.filter((item) => item.kind === 'line');
    expect(lines.length).toBe(4);
    expect(lines[0]).toMatchObject({ x1: 10, y1: 11, x2: 110, y2: 11, width: 2, color: '#0000ff' });
    expect(lines[0].dash).toBeTruthy();
    expect(items[items.length - 1].kind).toBe('text');
  });

  it('полупрозрачный цвет смешивается с белым, прозрачный не рисуется', () => {
    const items = collect(
      '<div data-rect="0,0,9,9" style="background: rgba(0, 0, 0, 0.5)"></div>' +
        '<div data-rect="0,0,9,9" style="background: rgba(0, 0, 0, 0); border: 2px solid transparent"></div>'
    );
    expect(items).toEqual([expect.objectContaining({ kind: 'rect', color: '#808080' })]);
  });

  it('общая граница ячеек рисуется по одной линии', () => {
    const cell = (x: number) =>
      `<td data-rect="${x},0,50,20" style="border: 1px solid rgb(0, 0, 0); padding: 0"></td>`;
    const lines = collect(
      `<table data-rect="0,0,100,20" style="border-collapse: collapse"><tbody data-rect="0,0,100,20"><tr data-rect="0,0,100,20">${cell(0)}${cell(50)}</tr></tbody></table>`
    ).filter((item) => item.kind === 'line' && item.x1 === item.x2);
    expect(lines.map((line) => line.x1).sort((a, b) => a - b)).toEqual([0, 50, 100]);
  });

  it('нумерует список, а продолжение пункта оставляет без номера', () => {
    const items = texts(
      collect(
        '<ol start="4" data-rect="0,0,200,60">' +
          '<li data-rect="40,0,160,20" data-continues style="list-style-type: none">x</li>' +
          '<li data-rect="40,20,160,20" style="list-style-type: decimal">y</li><li value="9" data-rect="40,40,160,20" style="list-style-type: decimal">z</li></ol>'
      )
    );
    expect(items.map((item) => item.text)).toEqual(['x', '5.', 'y', '9.', 'z']);
    const marker = items[1];
    expect(marker.x + marker.width).toBeLessThan(40);
    expect(marker.top).toBe(20);
  });

  it('у маркированного списка рисует точку', () => {
    const items = collect(
      '<ul data-rect="0,0,200,20"><li data-rect="40,0,160,20" style="list-style-type: disc">x</li></ul>'
    );
    expect(items[0].kind).toBe('rect');
    expect(items[0].radius * 2).toBe(items[0].width);
    expect(items[0].x).toBeLessThan(40);
  });

  it('вместо видео — рамка со ссылкой на него', () => {
    const items = collect('<iframe src="https://www.youtube.com/embed/abc" style="border: 0" data-rect="10,20,300,200"></iframe>');
    expect(items.map((item) => item.kind)).toEqual(['rect', 'text', 'link']);
    expect(items[0]).toMatchObject({ x: 10, y: 20, width: 300, height: 200 });
    expect(items[1].text).toBe('https://www.youtube.com/embed/abc');
    expect(items[2].url).toBe('https://www.youtube.com/embed/abc');
  });

  it('картинка попадает целиком с размерами на листе', () => {
    const items = collect('<img src="a.png" data-rect="10,20,30,40">');
    expect(items).toEqual([expect.objectContaining({ kind: 'image', x: 10, y: 20, width: 30, height: 40 })]);
  });
});
