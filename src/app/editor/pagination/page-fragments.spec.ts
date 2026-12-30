import { afterEach, describe, expect, it } from 'vitest';
import { splitIntoPages } from './page-fragments';
import { PageLayoutResult } from './page-layout';

/** jsdom ничего не раскладывает: координаты блоков задаются атрибутом data-y="верх,низ". */
const PITCH = 120;

function render(html: string): HTMLElement {
  const root = document.createElement('div');
  root.innerHTML = html;
  document.body.appendChild(root);
  root.querySelectorAll<HTMLElement>('[data-y]').forEach((el) => {
    const [top, bottom] = el.dataset['y']!.split(',').map(Number);
    const rect = { top, bottom, height: bottom - top, width: 50 } as DOMRect;
    el.getBoundingClientRect = () => rect;
    el.getClientRects = () => [rect] as unknown as DOMRectList;
  });
  return root;
}

function split(root: HTMLElement, result: Partial<PageLayoutResult> = {}): HTMLElement[] {
  const layout = { pages: 2, joints: [{}], starts: new Map(), ...result };
  return splitIntoPages(root, layout, { contentHeight: 100, pitch: PITCH }).map((page) => {
    const el = document.createElement('div');
    el.append(page);
    return el;
  });
}

const texts = (root: ParentNode, selector: string) =>
  Array.from(root.querySelectorAll(selector), (el) => el.textContent);

describe('splitIntoPages', () => {
  afterEach(() => (document.body.innerHTML = ''));

  it('раскладывает блоки по листам в исходном порядке', () => {
    const pages = split(
      render('<p data-y="0,50">a</p><p data-y="120,140">b</p><p data-y="240,260">c</p>'),
      { pages: 3, joints: [{}, {}] }
    );
    expect(pages.map((page) => page.textContent)).toEqual(['a', 'b', 'c']);
  });

  it('список продолжает нумерацию', () => {
    const [first, second] = split(
      render(
        '<ol data-y="0,160"><li data-y="0,50">1</li><li data-y="50,90">2</li>' +
          '<li data-y="120,160">3</li></ol>'
      )
    );
    expect(texts(first, 'li')).toEqual(['1', '2']);
    expect(texts(second, 'li')).toEqual(['3']);
    expect(second.querySelector('ol')!.start).toBe(3);
  });

  it('продолжение пункта не получает второй номер', () => {
    const [first, second] = split(
      render(
        '<ol data-y="0,200"><li data-y="0,150"><p data-y="0,90">x</p><p data-y="120,150">y</p></li>' +
          '<li data-y="150,200">2</li></ol>'
      )
    );
    expect(texts(first, 'li')).toEqual(['x']);
    expect(texts(second, 'li')).toEqual(['y', '2']);
    expect(second.querySelector('ol')!.start).toBe(1);
    expect(second.querySelector('li')!.style.listStyleType).toBe('none');
  });

  it('таблица делится по строкам и повторяет шапку', () => {
    const root = render(
      '<table class="header-row" data-y="0,200"><tbody data-y="0,200">' +
        '<tr data-y="0,20"><td data-y="0,20">head</td></tr>' +
        '<tr data-y="20,90"><td data-y="20,90">1</td></tr>' +
        // Перенесённая строка начинается на первом листе: место занимает отступ.
        '<tr data-y="90,200"><td data-y="90,200">2</td></tr></tbody></table>'
    );
    const table = root.querySelector('table')!;
    const row = table.rows[2];
    const [first, second] = split(root, {
      joints: [{ row, table }],
      starts: new Map([[row, 1]]),
    });
    expect(texts(first, 'td')).toEqual(['head', '1']);
    expect(texts(second, 'td')).toEqual(['head', '2']);
  });

  it('колонки делятся независимо друг от друга', () => {
    const [first, second] = split(
      render(
        '<div style="display:flex" data-y="0,200">' +
          '<div data-y="0,200"><p data-y="0,90">a1</p><p data-y="120,200">a2</p></div>' +
          '<div data-y="0,200"><p data-y="0,40">b1</p></div></div>'
      )
    );
    expect(texts(first, 'p')).toEqual(['a1', 'b1']);
    expect(texts(second, 'p')).toEqual(['a2']);
    // Пустая колонка остаётся, иначе соседняя займёт её место.
    expect(second.firstElementChild!.children.length).toBe(2);
  });

  it('на стыке у блока нет ни рамки, ни отступа', () => {
    const [first, second] = split(
      render(
        '<div style="border:2px solid; padding:15px" data-y="0,200">' +
          '<p data-y="0,90">a</p><p data-y="120,200">b</p></div>'
      )
    );
    const [head, tail] = [first, second].map((page) => page.firstElementChild as HTMLElement);
    expect([head.style.paddingTop, head.style.paddingBottom]).toEqual(['15px', '0px']);
    expect([tail.style.paddingTop, tail.style.paddingBottom]).toEqual(['0px', '15px']);
    expect(head.style.borderBottomWidth).toBe('0px');
    expect(tail.style.borderTopWidth).toBe('0px');
  });

  it('пробелы между блоками не создают пустых листов', () => {
    const [, second] = split(render('<p data-y="0,50">a</p>\n<p data-y="120,140">b</p>\n'));
    expect(second.children.length).toBe(1);
  });
});
