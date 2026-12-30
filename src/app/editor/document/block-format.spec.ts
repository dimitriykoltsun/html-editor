import { breaksBefore, formatBlocks, selectedBlocks, setBreakBefore } from './block-format';

describe('block-format', () => {
  let root: HTMLElement;
  const p = (n: number) => root.querySelectorAll('p')[n];
  const select = (from: Node, to: Node = from) =>
    getSelection()!.setBaseAndExtent(from, 0, to, to.childNodes.length || (to as Text).length || 0);

  beforeEach(() => {
    root = document.createElement('div');
    root.innerHTML = '<p>one</p><p>two</p><p>three</p><ul><li>item</li></ul>';
    document.body.append(root);
  });
  afterEach(() => root.remove());

  it('находит абзац с курсором и все абзацы выделения', () => {
    getSelection()!.collapse(p(1).firstChild!, 1);
    expect(selectedBlocks(root).map((el) => el.textContent)).toEqual(['two']);
    select(p(0).firstChild!, p(1).firstChild!);
    expect(selectedBlocks(root).map((el) => el.textContent)).toEqual(['one', 'two']);
    getSelection()!.collapse(root.querySelector('li')!.firstChild!, 0);
    expect(selectedBlocks(root).map((el) => el.tagName)).toEqual(['LI']);
  });

  it('вне документа ничего не находит', () => {
    getSelection()!.removeAllRanges();
    expect(selectedBlocks(root)).toEqual([]);
  });

  it('меняет оформление, а значение по умолчанию не оставляет следов', () => {
    formatBlocks([p(0), p(1)], 'lineHeight', '1.5');
    formatBlocks([p(0)], 'marginBottom', '24px');
    expect(p(0).style.lineHeight).toBe('1.5');
    expect(p(1).style.lineHeight).toBe('1.5');
    formatBlocks([p(1)], 'lineHeight', '');
    expect(p(1).hasAttribute('style')).toBe(false);
  });

  it('ставит разрыв перед блоком документа и убирает его', () => {
    const line = setBreakBefore(p(1), root, true)!;
    expect(line.className).toBe('break-page-line');
    expect(line.id).toBeTruthy();
    expect(line.nextElementSibling).toBe(p(1));
    expect(breaksBefore(p(1), root)).toBe(true);
    expect(setBreakBefore(p(1), root, true)).toBeNull();
    setBreakBefore(p(1), root, false);
    expect(root.querySelector('hr')).toBeNull();
    expect(breaksBefore(p(1), root)).toBe(false);
  });

  it('пункт списка начинает страницу вместе со своим списком', () => {
    setBreakBefore(root.querySelector('li')!, root, true);
    expect(root.querySelector('ul')!.previousElementSibling!.tagName).toBe('HR');
    expect(breaksBefore(root.querySelector('li')!, root)).toBe(true);
  });
});
