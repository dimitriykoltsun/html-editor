import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HtmlEditorComponent } from './html-editor.component';

/** Документ не должен терять данные: модель формы, повторное открытие, опции. */

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const column = (id: string, n: number, size: number, text: string) =>
  `<div id="${id}-column-${n}" class="layout-col html-editor--col-${size}" contenteditable="false">` +
  '<div class="marker-l row-marker"></div>' +
  `<div contenteditable="true" class="html-editor--content"><p>${text}</p></div></div>`;
const THREE_COLUMNS =
  '<div class="html-editor--row pos-r" id="row-1" type="1:1:1">' +
  column('row-1', 1, 4, 'one') +
  column('row-1', 2, 4, 'two') +
  column('row-1', 3, 4, 'three') +
  '</div>';
const HEADER =
  '<div class="html-editor--header-block pos-r" type="header" id="html-editor--header-block">' +
  '<div id="html-editor--header-block-column-1" class="layout-col" contenteditable="false">' +
  '<div contenteditable="true" class="html-editor--content">Title</div></div>' +
  '<div class="marker-b header-marker" contenteditable="false"></div></div>';

describe('HtmlEditorComponent: сохранность документа', () => {
  let fixture: ComponentFixture<HtmlEditorComponent>;
  let component: HtmlEditorComponent;
  let emitted: string[];

  const root = (): HTMLElement => fixture.nativeElement;
  const host = () => root().querySelector<HTMLElement>('#edit-wrap')!;
  const inside = () => host().querySelector<HTMLElement>('.html-editor--inside-container')!;
  /** Ждёт, пока модель перестанет обновляться (таймеры редактора — до 200 мс). */
  const settle = async () => {
    let count: number;
    do {
      count = emitted.length;
      await wait(400);
    } while (emitted.length !== count);
  };
  const click = (el: Element) => el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  const model = () => emitted[emitted.length - 1];

  beforeEach(async () => {
    // jsdom не поддерживает execCommand: вставляем HTML в конец текста.
    (document as any).execCommand = (command: string, _ui: boolean, html: string) => {
      if (command === 'insertHTML') {
        inside().insertAdjacentHTML('beforeend', html);
      }
      return true;
    };
    await TestBed.configureTestingModule({ imports: [HtmlEditorComponent] }).compileComponents();
    fixture = TestBed.createComponent(HtmlEditorComponent);
    component = fixture.componentInstance;
    emitted = [];
    component.registerOnChange((value: string) => emitted.push(value));
    fixture.detectChanges();
  });

  afterEach(() => {
    delete (document as any).execCommand;
  });

  async function insertTable(): Promise<HTMLTableElement> {
    component.generateTable({ stopPropagation() {}, srcElement: { id: 'x-2-2' } });
    await vi.waitFor(
      () => expect(inside().querySelector('.resize-element')).toBeTruthy(),
      { timeout: 4000 }
    );
    await settle();
    return inside().querySelector('table')!;
  }

  async function insertColumn(table: HTMLTableElement) {
    click(table.rows[0].cells[0].querySelector('.table-cell')!);
    fixture.detectChanges();
    const right = Array.from(root().querySelectorAll('.html-editor--panel button')).find(
      (el) => el.textContent!.trim() === 'Column right'
    )!;
    click(right);
    await settle();
  }

  const modelTable = (html: string) => {
    const el = document.createElement('div');
    el.innerHTML = html;
    return el.querySelector('table')!;
  };

  describe('вставленная таблица', () => {
    it('сразу принимает набор в первую ячейку', () => {
      component.generateTable({ stopPropagation() {}, srcElement: { id: 'x-2-2' } });
      const cell = inside().querySelector('table')!.rows[0].cells[0];
      expect(cell.contains(document.getSelection()!.anchorNode)).toBe(true);
      expect(cell.classList).toContain('active');
    });

    it('помечает заголовки таблицы, пока её меняют', async () => {
      const table = await insertTable();
      const roles = () =>
        Array.from(table.rows, (row) => Array.from(row.cells, (cell) => cell.getAttribute('role')));
      expect(roles()).toEqual([['columnheader', 'columnheader'], [null, null]]);

      component.runTableAction('header-row');
      component.runTableAction('header-column');
      component.runTableAction('row-below');
      await settle();
      expect(roles()).toEqual([['rowheader', null], ['rowheader', null], ['rowheader', null]]);
      expect(model().match(/role="rowheader"/g)).toHaveLength(3);
    });

    it('меняет ручки столбцов в следующем кадре, а не внутри ResizeObserver', async () => {
      const original = globalThis.ResizeObserver;
      const observed: { callback: ResizeObserverCallback; target: Element }[] = [];
      globalThis.ResizeObserver = class {
        constructor(private callback: ResizeObserverCallback) {}
        observe(target: Element) {
          observed.push({ callback: this.callback, target });
        }
        unobserve() {}
        disconnect() {}
      } as unknown as typeof ResizeObserver;
      try {
        const table = await insertTable();
        const grip = table.querySelector('.resize-element')!;
        const { callback } = observed.find(({ target }) => target === table)!;
        callback([{ target: table } as unknown as ResizeObserverEntry], null!);
        expect(grip.isConnected).toBe(true);
        await vi.waitFor(() => expect(grip.isConnected).toBe(false));
        expect(table.querySelectorAll('.resize-element').length).toBe(1);
      } finally {
        globalThis.ResizeObserver = original;
      }
    });
  });

  describe('модель формы', () => {
    it('получает вставленную таблицу без служебных кнопок', async () => {
      await insertTable();
      expect(modelTable(model()).rows.length).toBe(2);
      expect(modelTable(model()).textContent!.trim()).toBe('');
    });

    it('новая таблица сразу открывает свои настройки', async () => {
      const table = await insertTable();
      fixture.detectChanges();
      expect(component.panel()).toBe('table');
      expect(table.rows[0].cells[0].classList).toContain('active');
    });

    it('получает новый столбец без ввода текста', async () => {
      await insertColumn(await insertTable());
      expect(modelTable(model()).rows[0].cells.length).toBe(3);
    });

    it('не меняется, когда открывают меню ячейки', async () => {
      const table = await insertTable();
      const count = emitted.length;
      click(table.rows[0].cells[0].querySelector('.table-cell')!);
      await settle();
      expect(table.rows[0].cells[0].classList).toContain('active');
      expect(emitted.length).toBe(count);
    });

    it('получает добавленный колонтитул', async () => {
      component.generateHeaderFooter('header');
      await settle();
      expect(model()).toContain('Your Document Title');
    });
  });

  describe('повторное открытие', () => {
    it('само по себе не меняет модель', async () => {
      await insertColumn(await insertTable());
      const saved = HEADER + THREE_COLUMNS + model();
      emitted.length = 0;
      component.writeValue(saved);
      await settle();
      expect(emitted).toEqual([]);
    });

    it('оставляет таблицу рабочей: меню открывается, столбец добавляется', async () => {
      await insertTable();
      component.writeValue(model());
      await settle();
      const table = inside().querySelector('table')!;
      expect(table.querySelectorAll('.html-editor--table-edit-rows').length).toBe(2);
      expect(table.querySelectorAll('.html-editor--table-edit-columns').length).toBe(2);
      await insertColumn(table);
      expect(modelTable(model()).rows[1].cells.length).toBe(3);
    });

    it('сохраняет ширину столбцов', async () => {
      const table = await insertTable();
      table.rows[0].cells[0].style.width = '321px';
      await settle();
      component.writeValue(model());
      await settle();
      expect(inside().querySelector('table')!.rows[0].cells[0].style.width).toBe('321px');
    });

    it('оставляет рабочим меню колонок', () => {
      component.writeValue(THREE_COLUMNS);
      click(inside().querySelector('#row-1')!);
      TestBed.tick();
      expect(fixture.nativeElement.querySelector('app-object-bar [aria-label="Three equal columns"]')).toBeTruthy();
    });

    it('возвращает колонтитул вместе с его меню', () => {
      component.writeValue(HEADER + '<p>a</p>');
      const header = host().querySelector(':scope > #html-editor--header-block')!;
      expect(inside().innerHTML).toBe('<p>a</p>');
      click(header);
      fixture.detectChanges();
      expect(root().querySelector('.html-editor--panel h2')!.textContent).toBe('Header');
      expect(component.hasHeader()).toBe(true);
    });

    it('убирает колонтитул прошлого документа', () => {
      component.writeValue(HEADER + '<p>a</p>');
      component.writeValue('<p>b</p>');
      expect(host().querySelector('#html-editor--header-block')).toBeNull();
      expect(component.hasHeader()).toBe(false);
    });

    it('возвращает чипу его меню и настройки', () => {
      component.writeValue(
        '<p><span class="html-editor--chips-wrap" template-var="f__company" id="c1" ' +
          'contenteditable="false" style="font-weight: 700;">' +
          '<span class="html-editor--chips" style="font-size: 20px;">Company</span></span></p>'
      );
      const chip = inside().querySelector('#c1')!;
      click(chip);
      TestBed.tick();
      const bar = fixture.nativeElement.querySelector('app-object-bar') as HTMLElement;
      expect(bar.querySelector('[aria-label="Bold field"]')!.getAttribute('aria-pressed')).toBe('true');
      expect(bar.querySelector('[aria-label^="Field font size"]')!.textContent).toContain('20 px');
    });

    it('пересчитывает страницы под новый документ', async () => {
      await settle(); // расчёт страниц после создания редактора
      host().style.minHeight = '5000px';
      component.writeValue('<p>short</p>');
      await settle();
      expect(parseFloat(host().style.minHeight)).toBeCloseTo(1122.5, 0);
    });
  });

  describe('смена раскладки колонок', () => {
    const switchTo = (type: string) => {
      click(inside().querySelector('#row-1')!);
      TestBed.tick();
      const name = { '1:1': 'Two equal columns', '1:1:1': 'Three equal columns', '1:2:1': 'Wide middle column' }[type];
      click(fixture.nativeElement.querySelector(`app-object-bar [aria-label="${name}"]`)!);
    };

    it('переносит текст третьей колонки во вторую', async () => {
      component.writeValue(THREE_COLUMNS);
      switchTo('1:1');
      expect(inside().querySelector('#row-1-column-3')).toBeNull();
      expect(inside().querySelector('#row-1-column-2')!.textContent).toBe('twothree');
      await settle();
      expect(model()).toContain('three');
    });

    it('сохраняет третью колонку в раскладке из трёх', () => {
      component.writeValue(THREE_COLUMNS);
      switchTo('1:2:1');
      expect(inside().querySelector('#row-1-column-3')!.textContent).toBe('three');
      expect(inside().querySelector('#row-1-column-3')!.classList).toContain('html-editor--col-3');
    });

    it('не пересоздаёт содержимое колонок', () => {
      component.writeValue(THREE_COLUMNS);
      switchTo('1:1');
      const paragraph = inside().querySelector('#row-1-column-2 p');
      switchTo('1:1:1');
      expect(inside().querySelector('#row-1-column-2 p')).toBe(paragraph);
      expect(inside().querySelector('#row-1-column-3')).toBeTruthy();
    });
  });

  describe('чип даты в колонтитуле', () => {
    const chipsIn = (el: Element) => el.querySelectorAll('[header-var="header_date"]').length;
    const master = () => host().querySelector('#html-editor--header-block')!;
    const caretIn = (el: Node) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
      getSelection()!.removeAllRanges();
      getSelection()!.addRange(range);
    };
    const addDate = () => {
      fixture.detectChanges();
      const date = Array.from(root().querySelectorAll('.html-editor--panel .he-pair button')).find(
        (el) => el.textContent!.trim() === 'Date'
      )!;
      click(date);
    };

    it('из меню на второй странице попадает в основной колонтитул и в модель', async () => {
      component.writeValue(HEADER + '<p>a</p>');
      await settle();
      inside().insertAdjacentHTML(
        'beforeend',
        '<div class="html-editor--page-boundary" contenteditable="false">' +
          '<div data-hf-clone="header" type="header">' +
          '<div contenteditable="true" class="html-editor--content">Title</div></div></div>'
      );
      const clone = inside().querySelector('[data-hf-clone="header"]')!;
      caretIn(clone.querySelector('.html-editor--content')!);
      click(clone);
      addDate();
      expect(chipsIn(master())).toBe(1);
      await settle();
      expect(chipsIn(master())).toBe(1);
      expect(model()).toContain('header-var="header_date"');
    });

    it('попадает в колонтитул, даже если курсор стоит в тексте', () => {
      component.writeValue(HEADER + '<p>a</p>');
      caretIn(inside().querySelector('p')!);
      click(master());
      addDate();
      expect(chipsIn(master())).toBe(1);
      expect(chipsIn(inside())).toBe(0);
    });
  });

  describe('превью', () => {
    it('получает документ без служебных надписей и не портит модель', async () => {
      const table = await insertTable();
      click(table.rows[0].cells[0].querySelector('.table-cell')!);
      const before = component.content;
      component.showPreview();
      expect(component.previewContent).toContain('<table');
      expect(component.previewContent).not.toContain('Insert Row');
      expect(component.previewContent).not.toContain('Table Options');
      expect(component.content).toBe(before);
    });
  });
});
