import { ComponentFixture, TestBed } from '@angular/core/testing';
import { serializeDocument } from '../document/document-html';
import { HtmlEditorComponent } from './html-editor.component';

/** Вставка полей и разрывов туда, куда смотрит человек. */

const block = (type: 'header' | 'footer') =>
  `<div class="html-editor--${type}-block pos-r" type="${type}" id="html-editor--${type}-block">` +
  `<div id="html-editor--${type}-block-column-1" class="layout-col" contenteditable="false">` +
  '<div contenteditable="true" class="html-editor--content">Title</div></div>' +
  `<div class="marker ${type}-marker" contenteditable="false"></div></div>`;
const chip = (key: string) =>
  `<span class="html-editor--chips-wrap" template-var="${key}" contenteditable="false">` +
  `<span class="html-editor--chips">${key}</span></span>`;
const FIELD = { key: 'f__user', name: 'User' } as any;

describe('HtmlEditorComponent: место вставки', () => {
  let fixture: ComponentFixture<HtmlEditorComponent>;
  let component: HtmlEditorComponent;
  let dropAt: [Node, number] | null;

  const root = (): HTMLElement => fixture.nativeElement;
  const host = () => root().querySelector<HTMLElement>('#edit-wrap')!;
  const inside = () => host().querySelector<HTMLElement>('.html-editor--inside-container')!;
  const one = (selector: string) => host().querySelector<HTMLElement>(selector)!;
  const pageBreakButton = () => root().querySelector<HTMLButtonElement>('.html-editor--head button[aria-label="Page break"]')!;
  const model = () => serializeDocument(host());
  const caret = async (node: Node, offset = 0) => {
    getSelection()!.collapse(node, offset);
    document.dispatchEvent(new Event('selectionchange'));
    await new Promise((resolve) => setTimeout(resolve, 80));
    fixture.detectChanges();
  };
  const drop = (node: Node, offset = 0) => {
    component.dragField(FIELD);
    dropAt = [node, offset];
    const target = node instanceof Element ? node : node.parentElement!;
    const event = new Event('drop', { bubbles: true, cancelable: true });
    Object.assign(event, { clientX: 1, clientY: 1, dataTransfer: {} });
    target.dispatchEvent(event);
    component.dragField(null);
  };
  /** Второй лист: у колонтитулов появляются копии. */
  const twoPages = () => {
    (component as any).pageLayout.update = () => ({ pages: 2, joints: [{}], starts: new Map() });
    (component as any).headerFooterDirty = true;
    component.renderPageBoundaries();
  };

  beforeEach(async () => {
    // Как в браузере: вставка у курсора и событие input сразу, внутри команды.
    (document as any).execCommand = (command: string, _ui: boolean, html: string) => {
      const range = getSelection()!.getRangeAt(0);
      const node = range.startContainer;
      const element = node instanceof Element ? node : node.parentElement!;
      if (command !== 'insertHTML' || element.closest('[contenteditable]')?.getAttribute('contenteditable') === 'false') {
        return false;
      }
      range.insertNode(range.createContextualFragment(html));
      element.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    };
    (document as any).caretRangeFromPoint = () => {
      const range = document.createRange();
      range.setStart(...dropAt!);
      return range;
    };
    await TestBed.configureTestingModule({ imports: [HtmlEditorComponent] }).compileComponents();
    fixture = TestBed.createComponent(HtmlEditorComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    component.writeValue(block('header') + '<p>text</p>' + block('footer'));
  });

  afterEach(() => {
    delete (document as any).execCommand;
    delete (document as any).caretRangeFromPoint;
  });

  for (const type of ['header', 'footer']) {
    it(`${type}: поле, брошенное на ручку высоты или край, встаёт в текст`, () => {
      drop(one(`.${type}-marker`));
      drop(one(`#html-editor--${type}-block .layout-col`));
      expect(one(`.${type}-marker`).childNodes.length).toBe(0);
      expect(host().querySelectorAll('[template-var]').length).toBe(2);
      expect(one(`#html-editor--${type}-block .html-editor--content`).querySelectorAll('[template-var]').length).toBe(2);
    });

    it(`${type}: на копии второго листа вставляется поле, а не простой текст`, () => {
      twoPages();
      const copy = one(`[data-hf-clone="${type}"] .html-editor--content`);
      drop(copy.firstChild!, 5);
      expect(copy.querySelectorAll('[template-var="f__user"]').length).toBe(1);
      expect(
        one(`#html-editor--${type}-block .html-editor--content`).querySelectorAll('[template-var="f__user"]').length
      ).toBe(1);
    });
  }

  it('поле, брошенное на другое поле, встаёт рядом, а не внутрь', () => {
    component.writeValue(`<p>a${chip('f__email')}</p>`);
    drop(one('.html-editor--chips').firstChild!, 2);
    expect(Array.from(inside().querySelectorAll('p > [template-var]')).map((el) => el.getAttribute('template-var'))).toEqual([
      'f__email',
      'f__user',
    ]);
  });

  it('перетаскивание без вставки не меняет документ и забывает поле', () => {
    const before = model();
    component.dragField(FIELD);
    expect(model()).toBe(before);
    component.dragField(null);
    dropAt = [inside().querySelector('p')!.firstChild!, 0];
    inside().querySelector('p')!.dispatchEvent(new Event('drop', { bubbles: true, cancelable: true }));
    expect(model()).toBe(before);
  });

  it('спрятанное в ручке поле из старого документа убирается при открытии', () => {
    component.writeValue(
      block('header').replace('contenteditable="false"></div></div>', `contenteditable="false">${chip('f__user')}</div></div>`) + '<p>a</p>'
    );
    expect(host().querySelector('[template-var]')).toBeNull();
  });

  describe('разрыв страницы', () => {
    it('в начале абзаца не добавляет пустую строку, курсор остаётся в абзаце', async () => {
      component.writeValue('<p>one</p><p>two</p>');
      const two = inside().children[1];
      // В jsdom вставка идёт внутрь абзаца, поэтому проверяется только разметка.
      await caret(two.firstChild!);
      component.insertPageBreak();
      expect(inside().querySelectorAll('hr.break-page-line').length).toBe(1);
      expect(inside().querySelectorAll('p').length).toBe(2);
    });

    it('после последнего абзаца добавляет строку для текста', async () => {
      component.writeValue('<p>one</p>');
      await caret(inside().querySelector('p')!.firstChild!, 3);
      component.insertPageBreak();
      expect(inside().querySelectorAll('p').length).toBe(2);
    });

    it('в списке делит его: пункт с курсором начинает новый лист', async () => {
      component.writeValue('<ol><li>a</li><li>b</li><li>c</li></ol>');
      await caret(inside().querySelectorAll('li')[1].firstChild!, 0);
      component.insertPageBreak();
      expect(Array.from(inside().children).map((el) => el.tagName)).toEqual(['OL', 'HR', 'OL']);
      expect(inside().children[0].textContent).toBe('a');
      expect(inside().children[2].textContent).toBe('bc');
      expect((inside().children[2] as HTMLOListElement).start).toBe(2);
    });

    it('в конце пункта на новый лист уходит следующий, а не этот', async () => {
      component.writeValue('<ul><li>a</li><li>b</li></ul><p>x</p>');
      await caret(inside().querySelectorAll('li')[0].firstChild!, 1);
      component.insertPageBreak();
      expect(Array.from(inside().children).map((el) => el.textContent)).toEqual(['a', '', 'b', 'x']);

      component.writeValue('<ul><li>a</li><li>b</li></ul><p>x</p>');
      await caret(inside().querySelectorAll('li')[1].firstChild!, 1);
      component.insertPageBreak();
      expect(Array.from(inside().children).map((el) => el.textContent)).toEqual(['ab', '', 'x']);
    });

    it('второй разрыв на том же месте не ставится', async () => {
      const breaks = () => inside().querySelectorAll('hr.break-page-line').length;
      component.writeValue('<p>one</p><hr class="break-page-line"><p>two</p>');
      const [one_, , two] = Array.from(inside().children);
      await caret(two.firstChild!, 0);
      component.insertPageBreak();
      expect(breaks()).toBe(1);
      expect(component.notice()).toContain('already');
      await caret(one_.firstChild!, 3);
      component.insertPageBreak();
      expect(breaks()).toBe(1);
      expect(two.contains(getSelection()!.anchorNode)).toBe(true);
      await caret(two.firstChild!, 3);
      component.insertPageBreak();
      expect(breaks()).toBe(2);
    });

    it('в тексте после таблицы список делится внутри своего блока', async () => {
      component.writeValue('<p>a</p><div class="html-editor--inside-container" contenteditable="true"><ul><li>b</li><li>c</li></ul></div>');
      const nested = one('.html-editor--inside-container .html-editor--inside-container');
      await caret(nested.querySelectorAll('li')[1].firstChild!, 0);
      component.insertPageBreak();
      expect(Array.from(nested.children).map((el) => el.tagName)).toEqual(['UL', 'HR', 'UL']);
    });

    it('в таблице и колонтитуле кнопка недоступна', async () => {
      await caret(inside().querySelector('p')!.firstChild!);
      expect(pageBreakButton().disabled).toBe(false);
      one('#html-editor--header-block .html-editor--content').dispatchEvent(new MouseEvent('click', { bubbles: true }));
      fixture.detectChanges();
      expect(pageBreakButton().disabled).toBe(true);
    });

    it('нажатие на пустое место под разрывом ставит курсор перед ним', async () => {
      component.writeValue('<p>one</p><hr class="break-page-line"><p>two</p>');
      await new Promise((resolve) => setTimeout(resolve, 80)); // пересчёт страниц закончился
      const [one_, , two] = Array.from(inside().children);
      const rect = (top: number, bottom: number) => () => ({ top, bottom }) as DOMRect;
      one_.getBoundingClientRect = rect(0, 20);
      two.getBoundingClientRect = rect(1000, 1020);
      (component as any).pageStarts = [two];
      const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientY: 400 });
      inside().dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
      expect(one_.contains(getSelection()!.anchorNode)).toBe(true);
    });
  });
});
