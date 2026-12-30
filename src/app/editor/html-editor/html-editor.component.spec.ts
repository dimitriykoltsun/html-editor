import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HtmlEditorComponent } from './html-editor.component';

function fakeRect(el: HTMLElement, top: number, height: number) {
  el.getBoundingClientRect = () =>
    ({
      top,
      height,
      bottom: top + height,
      left: 0,
      right: 0,
      width: 0,
      x: 0,
      y: top,
      toJSON: () => ({}),
    }) as DOMRect;
}

describe('HtmlEditorComponent', () => {
  let fixture: ComponentFixture<HtmlEditorComponent>;
  let component: HtmlEditorComponent;

  const originalPrint = window.print;

  afterEach(() => {
    window.print = originalPrint;
  });

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HtmlEditorComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(HtmlEditorComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('creates the editor', () => {
    expect(component).toBeTruthy();
  });

  it('writeValue stores the value without emitting', () => {
    let emitted: unknown;
    component.registerOnChange((v: unknown) => (emitted = v));
    component.writeValue('<p>Hi</p>');
    expect(component.content).toBe('<p>Hi</p>');
    expect(emitted).toBeUndefined();
  });

  it('writeValue(null) resets to empty string', () => {
    component.writeValue(null);
    expect(component.content).toBe('');
  });

  it('typing propagates content to the registered onChange', () => {
    let emitted: unknown;
    component.registerOnChange((v: unknown) => (emitted = v));
    const inside: HTMLElement = fixture.nativeElement.querySelector(
      '.html-editor--inside-container'
    );
    inside.innerHTML = '<p>typed</p>';
    inside.dispatchEvent(new Event('input', { bubbles: true }));
    expect(emitted).toBe('<p>typed</p>');
  });

  it('input не пропускает разделители страниц в эмитируемый контент', () => {
    let emitted: unknown;
    component.registerOnChange((v: unknown) => (emitted = v));
    const inside: HTMLElement = fixture.nativeElement.querySelector(
      '.html-editor--inside-container'
    );
    inside.innerHTML =
      '<p>a</p>' +
      '<div class="html-editor--page-boundary" contenteditable="false">' +
      '<div class="html-editor--page-gap"></div></div>' +
      '<p>b</p>';
    inside.dispatchEvent(new Event('input', { bubbles: true }));
    expect(emitted).toBe('<p>a</p><p>b</p>');
  });

  it('writeValue вычищает разделители из входящего значения', () => {
    component.writeValue('<p>a</p><div class="html-editor--page-boundary"></div>');
    expect(component.content).toBe('<p>a</p>');
  });

  it('renderPageBoundaries ставит разделитель вне текста, когда блоки не влезают на страницу', () => {
    const inside: HTMLElement = fixture.nativeElement.querySelector(
      '.html-editor--inside-container'
    );
    inside.innerHTML = '<p id="b1">1</p><p id="b2">2</p>';
    const b1 = inside.querySelector('#b1') as HTMLElement;
    const b2 = inside.querySelector('#b2') as HTMLElement;
    // A4 портрет: contentHeightPx ≈ 1082.5; два блока по 700 не влезают вместе
    fakeRect(inside, 0, 1400);
    fakeRect(b1, 0, 700);
    fakeRect(b2, 700, 700);
    component.renderPageBoundaries();
    const boundaries = fixture.nativeElement.querySelectorAll(
      '.html-editor--page-layer > .html-editor--page-boundary'
    );
    expect(boundaries.length).toBe(1);
    // Текст остаётся сплошным: разделитель нельзя удалить клавишами.
    expect(b1.nextElementSibling).toBe(b2);
    expect(boundaries[0].querySelector('.html-editor--page-gap')).toBeTruthy();
  });

  it('повторный renderPageBoundaries с той же геометрией не дублирует разделители', () => {
    const inside: HTMLElement = fixture.nativeElement.querySelector(
      '.html-editor--inside-container'
    );
    inside.innerHTML = '<p id="b1">1</p><p id="b2">2</p>';
    fakeRect(inside, 0, 1400);
    fakeRect(inside.querySelector('#b1') as HTMLElement, 0, 700);
    fakeRect(inside.querySelector('#b2') as HTMLElement, 700, 700);
    component.renderPageBoundaries();
    component.renderPageBoundaries();
    expect(
      fixture.nativeElement.querySelectorAll('.html-editor--page-boundary').length
    ).toBe(1);
  });

  it('renderPageBoundaries на пустом/невысоком контенте не вставляет разделителей', () => {
    component.renderPageBoundaries(); // jsdom: все высоты 0 → одна страница
    expect(
      fixture.nativeElement.querySelectorAll('.html-editor--page-boundary').length
    ).toBe(0);
  });

  it('renderPageBoundaries удаляет вложенный (вставленный из буфера) разделитель', () => {
    const inside: HTMLElement = fixture.nativeElement.querySelector(
      '.html-editor--inside-container'
    );
    inside.innerHTML =
      '<p id="b1">1<span class="html-editor--page-boundary">ghost</span></p>';
    component.renderPageBoundaries();
    expect(inside.querySelectorAll('.html-editor--page-boundary').length).toBe(0);
  });

  it('renderPageBoundaries растягивает полотно до целого числа листов', () => {
    const inside: HTMLElement = fixture.nativeElement.querySelector(
      '.html-editor--inside-container'
    );
    inside.innerHTML = '<p id="b1">1</p><p id="b2">2</p>';
    fakeRect(inside, 0, 1400);
    fakeRect(inside.querySelector('#b1') as HTMLElement, 0, 700);
    fakeRect(inside.querySelector('#b2') as HTMLElement, 700, 700);
    component.renderPageBoundaries();
    const editWrap: HTMLElement =
      fixture.nativeElement.querySelector('#edit-wrap');
    // 2 листа A4 (~1122.52px) + 1 зазор 40px ≈ 2285px
    expect(parseFloat(editWrap.style.minHeight)).toBeCloseTo(2285, 0);
  });

  it('правка в копии колонтитула зеркалится в мастер', () => {
    const editWrap: HTMLElement =
      fixture.nativeElement.querySelector('#edit-wrap');
    editWrap.insertAdjacentHTML(
      'afterbegin',
      '<div id="html-editor--header-block" type="header">' +
        '<div contenteditable="true" class="html-editor--content">master text</div>' +
        '</div>'
    );
    const inside: HTMLElement = fixture.nativeElement.querySelector(
      '.html-editor--inside-container'
    );
    inside.innerHTML =
      '<div class="html-editor--page-boundary" contenteditable="false">' +
      '<div data-hf-clone="header" type="header">' +
      '<div contenteditable="true" class="html-editor--content">master text</div>' +
      '</div></div>';
    const cloneRegion = inside.querySelector(
      '[data-hf-clone="header"] .html-editor--content'
    ) as HTMLElement;
    cloneRegion.innerHTML = 'edited in clone';
    cloneRegion.dispatchEvent(new Event('input', { bubbles: true }));
    const masterRegion = editWrap.querySelector(
      '#html-editor--header-block .html-editor--content'
    ) as HTMLElement;
    expect(masterRegion.innerHTML).toBe('edited in clone');
  });

  it('fillPageNumbers проставляет реальные номера в мастера и клоны', () => {
    const editWrap: HTMLElement =
      fixture.nativeElement.querySelector('#edit-wrap');
    editWrap.insertAdjacentHTML(
      'afterbegin',
      '<div id="html-editor--header-block" type="header">' +
        '<span class="pageNumber">1</span>/<span class="totalPages">-</span>' +
        '</div>'
    );
    const inside: HTMLElement = fixture.nativeElement.querySelector(
      '.html-editor--inside-container'
    );
    inside.innerHTML = '<p id="b1">1</p><p id="b2">2</p>';
    fakeRect(inside, 0, 1400);
    fakeRect(inside.querySelector('#b1') as HTMLElement, 0, 700);
    fakeRect(inside.querySelector('#b2') as HTMLElement, 700, 700);
    component.renderPageBoundaries();
    // мастер-header — страница 1 из 2
    expect(
      editWrap.querySelector('#html-editor--header-block .totalPages')
        ?.textContent
    ).toBe('2');
    // клон header на стыке — страница 2
    const cloneNumber = editWrap.querySelector(
      '[data-hf-clone="header"] .pageNumber'
    );
    expect(cloneNumber?.textContent).toBe('2');
  });

  it('клоны колонтитулов сохраняют маркеры-грипы', () => {
    const editWrap: HTMLElement =
      fixture.nativeElement.querySelector('#edit-wrap');
    editWrap.insertAdjacentHTML(
      'afterbegin',
      '<div id="html-editor--header-block" type="header">' +
        '<div contenteditable="true" class="html-editor--content">h</div>' +
        '<div class="marker-b header-marker" contenteditable="false"></div>' +
        '</div>'
    );
    const inside: HTMLElement = fixture.nativeElement.querySelector(
      '.html-editor--inside-container'
    );
    inside.innerHTML = '<p id="b1">1</p><p id="b2">2</p>';
    fakeRect(inside, 0, 1400);
    fakeRect(inside.querySelector('#b1') as HTMLElement, 0, 700);
    fakeRect(inside.querySelector('#b2') as HTMLElement, 700, 700);
    component.renderPageBoundaries();
    const clone = editWrap.querySelector('[data-hf-clone="header"]')!;
    expect(clone.querySelector('.header-marker')).toBeTruthy();
  });

  it('setInfoInChips резолвит f__page в маркер номера страницы', () => {
    const host = document.createElement('div');
    host.innerHTML =
      '<span template-var="f__page"><span class="html-editor--chips">Page number</span></span>';
    component.setInfoInChips(host.querySelectorAll('[template-var]'), 'template-var');
    expect(host.querySelector('[data-page-number]')).toBeTruthy();
    expect(host.querySelector('[template-var]')).toBeNull();
  });

  it('printDocument: включает превью, печатает после rendered и возвращается по afterprint', () => {
    const printSpy = vi.fn();
    (window as { print: () => void }).print = printSpy;

    const inside: HTMLElement = fixture.nativeElement.querySelector(
      '.html-editor--inside-container'
    );
    inside.innerHTML = '<p>doc</p>';

    component.printDocument();
    expect(component.previewState()).toBe(true);
    expect(printSpy).not.toHaveBeenCalled();

    // detectChanges рендерит app-preview; его effect синхронно строит
    // страницы и эмитит rendered → onPreviewRendered → window.print().
    fixture.detectChanges();
    expect(printSpy).toHaveBeenCalledTimes(1);

    // Временный @page-стиль вставлен на время печати.
    const pageStyle = document.head.querySelector('style[data-print-page-size]');
    expect(pageStyle?.textContent).toContain('size: A4 portrait;');

    window.dispatchEvent(new Event('afterprint'));
    expect(component.previewState()).toBe(false);
    expect(document.head.querySelector('style[data-print-page-size]')).toBeNull();
  });

  it('showPreview без printDocument не вызывает печать', () => {
    const printSpy = vi.fn();
    (window as { print: () => void }).print = printSpy;
    component.showPreview();
    fixture.detectChanges();
    expect(printSpy).not.toHaveBeenCalled();
  });
});

describe('HtmlEditorComponent: листы', () => {
  let fixture: ComponentFixture<HtmlEditorComponent>;
  let component: HtmlEditorComponent;
  let inside: HTMLElement;

  const boundaries = () =>
    fixture.nativeElement.querySelectorAll('.html-editor--page-boundary').length;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [HtmlEditorComponent] }).compileComponents();
    fixture = TestBed.createComponent(HtmlEditorComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    inside = fixture.nativeElement.querySelector('.html-editor--inside-container');
  });

  it('убирает лишние листы, когда документ стал короче', () => {
    inside.innerHTML = '<p>1</p><p>2</p>';
    // Контейнер растянут на весь лист, судить о длине текста по нему нельзя.
    fakeRect(inside, 0, 5000);
    fakeRect(inside.children[0] as HTMLElement, 0, 700);
    fakeRect(inside.children[1] as HTMLElement, 700, 700);
    component.renderPageBoundaries();
    expect(boundaries()).toBe(1);

    inside.children[1].remove();
    component.renderPageBoundaries();
    expect(boundaries()).toBe(0);
  });

  it('новый колонтитул сразу появляется на всех листах', async () => {
    inside.innerHTML = '<p>1</p><p>2</p>';
    fakeRect(inside.children[0] as HTMLElement, 0, 700);
    fakeRect(inside.children[1] as HTMLElement, 700, 700);
    component.renderPageBoundaries();
    component.generateHeaderFooter('header');
    // Пересчёт из-за другой правки может случиться раньше, чем сработает
    // наблюдатель за колонтитулами.
    component.renderPageBoundaries();
    expect(fixture.nativeElement.querySelectorAll('[data-hf-clone="header"]').length).toBe(1);
  });

  it('разметка листов не попадает в модель', async () => {
    let emitted: unknown;
    component.registerOnChange((value: unknown) => (emitted = value));
    inside.innerHTML = '<p>1</p><p>2</p>';
    fakeRect(inside.children[0] as HTMLElement, 0, 700);
    fakeRect(inside.children[1] as HTMLElement, 700, 700);
    component.renderPageBoundaries();
    inside.dispatchEvent(new Event('input', { bubbles: true }));
    expect(emitted).toBe('<p>1</p><p>2</p>');
  });

  it('клик под таблицей добавляет абзац, под текстом — нет', () => {
    // jsdom не поддерживает команды редактирования.
    (document as any).queryCommandValue = () => '';
    const click = () =>
      inside.dispatchEvent(new MouseEvent('click', { bubbles: true, clientY: 900 }));
    inside.innerHTML = '<div class="table-container"></div>';
    click();
    expect(inside.lastElementChild!.tagName).toBe('P');
    click();
    expect(inside.children.length).toBe(2);
    delete (document as any).queryCommandValue;
  });

  it('оборачивает текст без абзаца при открытии документа', () => {
    component.writeValue('loose <b>text</b><p>next</p>');
    expect(inside.innerHTML).toBe('<p>loose <b>text</b></p><p>next</p>');
  });

  it('при копировании отступы стыка не уходят в буфер обмена', async () => {
    const style = document.querySelector<HTMLStyleElement>('style[data-page-layout]')!;
    component.renderPageBoundaries();
    let duringCopy: boolean | undefined;
    inside.addEventListener('copy', () => (duringCopy = style.disabled));
    inside.dispatchEvent(new Event('copy', { bubbles: true }));
    expect(duringCopy).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(style.disabled).toBe(false);
  });

  it('убирает свои стили при уничтожении', () => {
    const count = () => document.querySelectorAll('style[data-page-layout]').length;
    const before = count();
    fixture.destroy();
    expect(count()).toBe(before - 1);
  });
});
