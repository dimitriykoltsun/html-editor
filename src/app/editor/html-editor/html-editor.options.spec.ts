import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { Subject } from 'rxjs';
import { vi } from 'vitest';
import { serializeDocument } from '../document/document-html';
import { HtmlEditorComponent } from './html-editor.component';

/** Опции тулбара и меню: даты, таблицы, картинки, ссылки, списки, колонки. */

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const TABLE =
  '<div class="table-container" contenteditable="false" id="table-container-t1">' +
  '<table id="table_resize_t1" contenteditable="false" class="table"><tbody>' +
  ['a', 'b']
    .map(
      (row) =>
        '<tr>' +
        [1, 2]
          .map((n) => `<td><div class="table-cell"><div contenteditable="true">${row}${n}</div></div></td>`)
          .join('') +
        '</tr>'
    )
    .join('') +
  '</tbody></table></div>';
const COLUMNS =
  '<div class="html-editor--row pos-r" id="row-1" type="1:1">' +
  [1, 2]
    .map(
      (n) =>
        `<div id="row-1-column-${n}" class="layout-col html-editor--col-6 toogle-layout-border" contenteditable="false">` +
        `<div contenteditable="true" class="html-editor--content"><p>${n}</p></div></div>`
    )
    .join('') +
  '</div>';

describe('HtmlEditorComponent: опции', () => {
  let fixture: ComponentFixture<HtmlEditorComponent>;
  let component: HtmlEditorComponent;
  let commands: [string, string?][];
  let state: Record<string, string>;
  const originalQuery = (document as any).queryCommandValue;

  const root = (): HTMLElement => fixture.nativeElement;
  const inside = () => root().querySelector<HTMLElement>('#edit-wrap .html-editor--inside-container')!;
  const click = (el: Element, init: MouseEventInit = {}) =>
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, ...init }));
  const button = (label: string) => root().querySelector<HTMLButtonElement>(`.html-editor--head button[aria-label="${label}"]`)!;
  const select = (node: Node, start: number, end = start) =>
    getSelection()!.setBaseAndExtent(node, start, node, end);
  const caret = async (node: Node, offset = 0) => {
    select(node, offset);
    document.dispatchEvent(new Event('selectionchange'));
    await wait(80);
    fixture.detectChanges();
  };
  const panel = () => root().querySelector<HTMLElement>('.html-editor--panel')!;
  const bar = () => root().querySelector<HTMLElement>('app-object-bar');
  const barButton = (name: string) => bar()!.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!;
  const panelTitle = () => panel().querySelector('h2')!.textContent!.trim();
  const tool = (name: string) =>
    Array.from(panel().querySelectorAll('button')).find(
      (el) => (el.getAttribute('aria-label') ?? el.textContent!).trim() === name
    )!;
  const press = (name: string) => {
    fixture.detectChanges();
    click(tool(name));
    fixture.detectChanges();
  };
  const exportButton = () => root().querySelector<HTMLButtonElement>('.html-editor--export-btn')!;
  const exportPanel = () => root().querySelector<HTMLElement>('app-export-panel');
  const startExport = (format: string, name?: string) => {
    click(exportButton());
    fixture.detectChanges();
    const radio = exportPanel()!.querySelector<HTMLInputElement>(`input[value="${format}"]`)!;
    radio.checked = true;
    radio.dispatchEvent(new Event('change', { bubbles: true }));
    if (name !== undefined) {
      const input = exportPanel()!.querySelector<HTMLInputElement>('input[type="text"]')!;
      input.value = name;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    fixture.detectChanges();
    click(exportPanel()!.querySelector('button[type="submit"]')!);
    fixture.detectChanges();
  };

  beforeEach(async () => {
    commands = [];
    state = {};
    (document as any).execCommand = (command: string, _ui: boolean, value?: string) => {
      commands.push([command, value]);
      return true;
    };
    (document as any).queryCommandValue = (command: string) => state[command] ?? '';
    await TestBed.configureTestingModule({ imports: [HtmlEditorComponent] }).compileComponents();
    fixture = TestBed.createComponent(HtmlEditorComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    delete (document as any).execCommand;
    (document as any).queryCommandValue = originalQuery;
  });

  it('чип Date показывает дату, чип Time — время', () => {
    const host = document.createElement('div');
    host.innerHTML = ['header_date', 'header_dateTime']
      .map((key) => `<span header-var="${key}"><span class="html-editor--chips">x</span></span>`)
      .join('');
    component.setInfoInChips(Array.from(host.children), 'header-var');
    expect(host.children[0].textContent).toMatch(/^\d\d\.\d\d\.\d{4}$/);
    expect(host.children[1].textContent).toMatch(/^\d\d:\d\d$/);
  });

  describe('таблица', () => {
    const cells = () => Array.from(inside().querySelectorAll('td'));
    const pick = (n: number, shiftKey = false) => {
      const event = new MouseEvent('click', { bubbles: true, shiftKey });
      cells()[n].querySelector('.table-cell')!.dispatchEvent(event);
    };
    const rows = () => Array.from(inside().querySelector('table')!.rows);

    beforeEach(() => component.writeValue(TABLE));

    it('панель показывает настройки таблицы, а в тексте — абзаца', async () => {
      pick(0);
      fixture.detectChanges();
      expect(panelTitle()).toBe('Table');
      expect(panel().textContent).toContain('2 columns');
      component.writeValue('<p>text</p>');
      await caret(inside().querySelector('p')!.firstChild!);
      expect(panelTitle()).toBe('Document');
    });

    it('нажатие в поля ячейки переносит туда курсор, и панель показывает таблицу', async () => {
      component.writeValue('<p>text</p>' + TABLE);
      const shows = (title: string) =>
        vi.waitFor(() => {
          fixture.detectChanges();
          expect(panelTitle()).toBe(title);
        });
      for (const target of [cells()[3].querySelector('.table-cell')!, cells()[3]]) {
        await caret(inside().querySelector('p')!.firstChild!);
        await shows('Document');
        const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
        target.dispatchEvent(event);
        click(target);
        document.dispatchEvent(new Event('selectionchange'));
        expect(event.defaultPrevented).toBe(true);
        expect(cells()[3].contains(getSelection()!.anchorNode)).toBe(true);
        await wait(80);
        await shows('Table');
        expect(bar()!.textContent).toContain('Table settings');
      }
    });

    it('курсор, пришедший в ячейку с клавиатуры, открывает её настройки', async () => {
      await caret(cells()[3].querySelector('[contenteditable]')!.firstChild!);
      expect(panelTitle()).toBe('Table');
      press('Row below');
      expect(rows().length).toBe(3);
      expect(rows()[1].textContent).toContain('b2');
    });

    it('Merge и Split работают из панели', () => {
      pick(0);
      pick(3, true);
      press('Merge');
      expect(cells()[0].textContent).toContain('b2');
      expect(tool('Merge').disabled).toBe(true);
      press('Split');
      expect(cells().every((td) => td.style.display !== 'none')).toBe(true);
      expect(tool('Split').disabled).toBe(true);
    });

    it('Merge не использует прошлое выделение', () => {
      pick(0);
      pick(3, true);
      pick(1);
      fixture.detectChanges();
      expect(tool('Merge').disabled).toBe(true);
    });

    it('Row below у объединённой ячейки добавляет строку под ней', () => {
      pick(0);
      pick(2, true);
      press('Merge');
      press('Row below');
      expect(rows().length).toBe(3);
      expect(rows()[0].cells[0].rowSpan).toBe(2);
      expect(rows()[2].cells[0].style.display).toBe('');
    });

    it('строка сверху и столбец слева забирают ручки таблицы', () => {
      pick(0);
      press('Row above');
      press('Column left');
      expect(rows().length).toBe(3);
      expect(rows()[1].cells[1].textContent).toContain('a1');
      expect(rows()[0].querySelectorAll('.html-editor--table-edit-columns').length).toBe(3);
      expect(inside().querySelectorAll('.html-editor--table-edit-columns').length).toBe(3);
      expect(rows().map((row) => row.cells[0].querySelectorAll('.html-editor--table-edit-rows').length)).toEqual([1, 1, 1]);
      expect(inside().querySelectorAll('.html-editor--table-edit-rows').length).toBe(3);
      expect(inside().querySelector('td td')).toBeNull();
    });

    it('заливка, границы и стиль меняют таблицу и видны в панели', () => {
      pick(0);
      press('Cell fill: No fill');
      click(document.querySelector('[role="dialog"] [aria-label="Pale blue"]')!);
      fixture.detectChanges();
      expect(cells()[0].style.background).toBeTruthy();
      expect(tool('Cell fill: Pale blue')).toBeTruthy();
      press('Top border');
      expect(cells()[0].classList).toContain('html-editor--hide-top');
      expect(tool('Top border').getAttribute('aria-pressed')).toBe('false');
      press('Gray');
      expect(inside().querySelector('table')!.classList).toContain('table-template-1');
    });

    it('кнопки шапки и тулбара не снимают выделение ячеек', () => {
      pick(0);
      pick(3, true);
      click(root().querySelector('.html-editor--bar button[aria-label="Settings"]')!);
      click(button('Bold'));
      fixture.detectChanges();
      expect(panelTitle()).toBe('Table');
      expect(inside().querySelectorAll('td.active').length).toBe(4);
    });

    it('Delete table удаляет таблицу и возвращает настройки абзаца', () => {
      pick(0);
      press('Delete table');
      expect(inside().querySelector('table')).toBeNull();
      expect(panelTitle()).toBe('Document');
    });

    it('Backspace в ячейке не удаляет таблицу, выделенную раньше целиком', () => {
      click(inside().querySelector('.select-all')!);
      pick(0);
      inside().dispatchEvent(new KeyboardEvent('keyup', { keyCode: 8, bubbles: true } as KeyboardEventInit));
      expect(inside().querySelector('table')).toBeTruthy();
    });
  });

  describe('панель текста', () => {
    const field = (name: string) =>
      Array.from(panel().querySelectorAll('label'))
        .find((el) => el.textContent!.trim().startsWith(name))!
        .querySelector<HTMLInputElement>('input')!;
    const choose = (name: string, value: string) => {
      click(panel().querySelector(`button[aria-label^="${name}:"]`)!);
      fixture.detectChanges();
      click(document.querySelector(`[role="option"][data-value="${value}"]`)!);
      fixture.detectChanges();
    };
    const toggle = (name: string) => {
      click(field(name));
      fixture.detectChanges();
    };
    const p = (n: number) => inside().querySelectorAll('p')[n];

    it('называется Document, а раздел абзаца — по тому, где курсор', async () => {
      component.writeValue('<h1>one</h1><p>two</p><p>three</p>');
      const sections = () => Array.from(panel().querySelectorAll('h3')).map((el) => el.textContent!.trim());
      fixture.detectChanges();
      expect(panelTitle()).toBe('Document');
      expect(sections()).toEqual(['Page', 'Fields']);
      await caret(inside().querySelector('h1')!.firstChild!);
      expect(panelTitle()).toBe('Document');
      expect(sections()).toEqual(['Heading 1', 'Page', 'Fields']);
      getSelection()!.setBaseAndExtent(p(0).firstChild!, 0, p(1).firstChild!, 2);
      document.dispatchEvent(new Event('selectionchange'));
      await wait(80);
      fixture.detectChanges();
      expect(sections()[0]).toBe('2 paragraphs');
    });

    it('поле Page number есть только у хедера и футера', async () => {
      const fields = () => Array.from(panel().querySelectorAll('.he-chip')).map((el) => el.textContent!.trim());
      component.writeValue('<p>one</p>');
      toggle('Header');
      toggle('Footer');
      expect(fields()).not.toContain('Page number');
      for (const type of ['header', 'footer']) {
        await caret(root().querySelector(`#html-editor--${type}-block .html-editor--content`)!.firstChild!, 1);
        expect(fields()).toContain('Page number');
      }
      await caret(p(0).firstChild!);
      expect(fields()).toEqual(expect.arrayContaining(['Company', 'Reference']));
      expect(fields()).not.toContain('Page number');
    });

    for (const [type, title, line] of [
      ['header', 'Header', 'Line below'],
      ['footer', 'Footer', 'Line above'],
    ]) {
      it(`${type}: Edit открывает настройки, а снятая галочка убирает линию без пунктира`, async () => {
        component.writeValue('<p>one</p>');
        fixture.detectChanges();
        expect(tool(`Edit ${type}`)).toBeUndefined();
        toggle(title);
        press(`Edit ${type}`);
        await caret(getSelection()!.anchorNode!, getSelection()!.anchorOffset);
        expect(panelTitle()).toBe(title);
        const block = root().querySelector(`#html-editor--${type}-block`)!;
        expect(block.contains(getSelection()!.anchorNode)).toBe(true);
        toggle(line);
        expect(block.classList).toContain('toogle-layout-border');
        expect(block.className).not.toContain('doted');
        toggle(line);
        expect(block.classList).not.toContain('toogle-layout-border');
      });
    }

    it('меняет интервал и отступ абзаца с курсором', async () => {
      component.writeValue('<p>one</p><p>two</p>');
      await caret(p(1).firstChild!);
      choose('Line height', '1.5');
      choose('Space after', '24px');
      expect(p(1).style.lineHeight).toBe('1.5');
      expect(p(1).style.marginBottom).toBe('24px');
      expect(p(0).hasAttribute('style')).toBe(false);
    });

    it('Start on a new page ставит разрыв и убирает его', async () => {
      component.writeValue('<p>one</p><p>two</p>');
      await caret(p(1).firstChild!);
      toggle('Start on a new page');
      expect(p(1).previousElementSibling!.className).toBe('break-page-line');
      toggle('Start on a new page');
      expect(inside().querySelector('hr')).toBeNull();
    });

    it('выбирает A3 и альбомную ориентацию', () => {
      choose('Paper', 'A3');
      choose('Orientation', 'landscape');
      expect(root().querySelector<HTMLElement>('#edit-wrap')!.style.width).toBe('42cm');
    });

    it('включает и убирает колонтитул', () => {
      toggle('Header');
      expect(root().querySelector('#html-editor--header-block')).toBeTruthy();
      expect(field('Header').checked).toBe(true);
      toggle('Header');
      expect(root().querySelector('#html-editor--header-block')).toBeNull();
    });

    it('поле вставляется у курсора нажатием', async () => {
      component.writeValue('<p>Hello</p>');
      await caret(p(0).firstChild!, 5);
      press('Company');
      expect(p(0).querySelector('[template-var="f__company"]')).toBeTruthy();
      expect(p(0).textContent!.startsWith('Hello')).toBe(true);
    });

    it('поле вставляется командой браузера: её можно отменить, абзац не рвётся', async () => {
      const record = (document as any).execCommand;
      (document as any).execCommand = (command: string, ui: boolean, value?: string) => {
        if (command === 'insertHTML') {
          const range = getSelection()!.getRangeAt(0);
          range.insertNode(range.createContextualFragment(value!));
        }
        return record(command, ui, value);
      };
      component.writeValue('<p>Hello</p>');
      await caret(p(0).firstChild!, 5);
      press('Company');

      // Нередактируемый элемент Chrome вынес бы из абзаца: он появляется после вставки.
      const [, html] = commands.find(([name]) => name === 'insertHTML')!;
      expect(html).not.toContain('contenteditable');
      const chips = p(0).querySelectorAll<HTMLElement>('[template-var="f__company"]');
      expect(chips.length).toBe(1);
      expect(chips[0].getAttribute('contenteditable')).toBe('false');
      expect(chips[0].querySelector('.html-editor--chips')!.textContent!.trim()).toBe('Company');
      click(chips[0]);
      fixture.detectChanges();
      expect(bar()!.textContent).toContain('Company');
    });

    it('без курсора поле встаёт в конец документа', () => {
      component.writeValue('<p>one</p><p>two</p>');
      getSelection()!.removeAllRanges();
      press('Email');
      expect(p(1).querySelector('[template-var="f__email"]')).toBeTruthy();
    });
  });

  describe('картинка', () => {
    let clicked: Subject<string>;
    beforeEach(() => {
      clicked = new Subject();
      vi.spyOn((component as any).dialog as MatDialog, 'open').mockReturnValue({
        componentInstance: { buttonClick: clicked },
        afterClosed: () => new Subject(),
      } as any);
      component.writeValue('<p>text</p>');
    });

    it('без адреса ничего не вставляется', () => {
      component.openDialog();
      clicked.next('');
      expect(commands.some(([name]) => name === 'insertHTML')).toBe(false);
    });

    it('вставляется без курсора в документе и не ломается на кавычке в адресе', () => {
      getSelection()!.removeAllRanges();
      component.openDialog();
      clicked.next(`a'b.png`);
      const box = document.createElement('div');
      box.innerHTML = commands.find(([name]) => name === 'insertHTML')![1]!;
      expect(box.querySelector('img')!.getAttribute('src')).toBe(`a'b.png`);
      expect(inside().contains(getSelection()!.anchorNode)).toBe(true);
    });
  });

  describe('ссылка', () => {
    let closed: Subject<unknown>;
    let open: ReturnType<typeof vi.spyOn>;
    const data = () => (open.mock.calls[0] as any[])[1].data;
    beforeEach(() => {
      closed = new Subject();
      open = vi
        .spyOn((component as any).dialog as MatDialog, 'open')
        .mockReturnValue({ afterClosed: () => closed } as any) as any;
      component.writeValue('<p>some text</p><p><a href="https://old.dev">old</a></p>');
    });

    it('берёт выделенный текст и сохраняет его оформление', () => {
      const text = inside().querySelector('p')!.firstChild!;
      select(text, 0, 4);
      component.createLink();
      expect(data()).toEqual({ text: 'some', url: '', editing: false });
      getSelection()!.removeAllRanges();
      closed.next({ text: 'some', url: 'https://a.dev' });
      expect(commands).toContainEqual(['createLink', 'https://a.dev']);
      expect(getSelection()!.toString()).toBe('some');
    });

    it('пробел, захваченный двойным щелчком, в ссылку не входит', () => {
      select(inside().querySelector('p')!.firstChild!, 0, 5);
      component.createLink();
      closed.next({ text: 'some', url: 'https://a.dev' });
      expect(getSelection()!.toString()).toBe('some');
    });

    it('новый текст вставляется с экранированием', () => {
      select(inside().querySelector('p')!.firstChild!, 4);
      component.createLink();
      closed.next({ text: '<b>&', url: 'https://a.dev/?q="1"' });
      expect(commands).toContainEqual([
        'insertHTML',
        '<a href="https://a.dev/?q=&quot;1&quot;">&lt;b&gt;&amp;</a>',
      ]);
    });

    it('курсор внутри ссылки открывает её на правку', () => {
      select(inside().querySelector('a')!.firstChild!, 1);
      component.createLink();
      expect(data()).toEqual({ text: 'old', url: 'https://old.dev', editing: true });
      closed.next('remove');
      expect(commands).toContainEqual(['unlink', undefined]);
    });

    it('отмена ничего не меняет', () => {
      select(inside().querySelector('p')!.firstChild!, 4);
      component.createLink();
      closed.next(undefined);
      expect(commands.some(([name]) => /link|html/i.test(name))).toBe(false);
    });
  });

  describe('PDF', () => {
    let finish: { resolve: (value: unknown) => void; reject: (error: unknown) => void };
    let saved: string[];
    let pages: HTMLElement[];
    const settle = async () => {
      await wait(0);
      fixture.detectChanges();
    };

    beforeEach(() => {
      saved = [];
      component.writeValue('<p>doc</p>');
      const internals = component as any;
      internals.createPdf = (value: HTMLElement[]) => {
        pages = value;
        return new Promise((resolve, reject) => (finish = { resolve, reject }));
      };
      internals.saveFile = (_blob: Blob, name: string) => saved.push(name);
    });

    it('скачивается файлом, редактор при этом остаётся на экране', async () => {
      startExport('pdf');
      await settle();
      expect(component.previewState()).toBe(false);
      expect(pages.map((page) => page.textContent)).toEqual(['doc']);
      expect(exportButton().disabled).toBe(true);
      finish.resolve({ blob: new Blob(['x']), skippedImages: 0 });
      await settle();
      expect(saved.length).toBe(1);
      expect(saved[0]).toMatch(/^document-\d{4}-\d\d-\d\d\.pdf$/);
      expect(exportButton().disabled).toBe(false);
      expect(root().querySelector('app-preview')).toBeNull();
      expect(root().querySelector('[role="status"]')!.textContent!.trim()).toBe('');
    });

    it('сообщает о пропущенных картинках', async () => {
      startExport('pdf');
      await settle();
      finish.resolve({ blob: new Blob(['x']), skippedImages: 2 });
      await settle();
      expect(saved.length).toBe(1);
      expect(root().querySelector('[role="status"]')!.textContent).toContain('2 images');
    });

    it('сообщает об ошибке и разрешает повторить', async () => {
      startExport('pdf');
      await settle();
      finish.reject(new Error('offline'));
      await settle();
      expect(saved).toEqual([]);
      expect(root().querySelector('[role="status"]')!.textContent).toContain('Could not create the PDF');
      expect(exportButton().disabled).toBe(false);
    });

    it('сохраняется под введённым именем', async () => {
      startExport('pdf', 'My plan');
      expect(exportPanel()).toBeNull();
      await settle();
      finish.resolve({ blob: new Blob(['x']), skippedImages: 0 });
      await settle();
      expect(saved).toEqual(['My plan.pdf']);
    });

    it('окно Export закрывает Escape, фокус возвращается на кнопку', () => {
      click(exportButton());
      fixture.detectChanges();
      expect(exportPanel()!.contains(document.activeElement)).toBe(true);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      fixture.detectChanges();
      expect(exportPanel()).toBeNull();
      expect(document.activeElement).toBe(exportButton());
    });

    it('печать доступна из окна Export', () => {
      const print = vi.spyOn(component, 'printDocument').mockImplementation(() => {});
      click(exportButton());
      fixture.detectChanges();
      click(exportPanel()!.querySelector('.he-link')!);
      expect(print).toHaveBeenCalled();
    });
  });

  describe('Word', () => {
    let saved: { blob: Blob; name: string }[];

    beforeEach(() => {
      saved = [];
      (component as any).saveFile = (blob: Blob, name: string) => saved.push({ blob, name });
    });

    const save = async () => {
      startExport('docx');
      expect(exportButton().disabled).toBe(true);
      for (let i = 0; i < 40 && !saved.length; i++) {
        await wait(50);
      }
      await wait(0);
      fixture.detectChanges();
    };

    it('скачивается .docx, а не HTML под видом .doc', async () => {
      component.writeValue('<p>Привет</p>');
      await save();
      expect(saved[0].name).toMatch(/^document-\d{4}-\d\d-\d\d\.docx$/);
      expect(new TextDecoder().decode((await saved[0].blob.arrayBuffer()).slice(0, 2))).toBe('PK');
      expect(component.previewState()).toBe(false);
      expect(root().querySelector('app-preview')).toBeNull();
      expect(exportButton().disabled).toBe(false);
    });

    it('документ передаётся одним неразрезанным листом, без разделителей страниц', async () => {
      let page: HTMLElement | undefined;
      (component as any).createDocx = async (element: HTMLElement) => {
        page = element;
        return { blob: new Blob(['x']), skippedImages: 1 };
      };
      component.writeValue('<p>a</p><hr class="break-page-line"><p>b</p>');
      await save();
      expect(page!.querySelectorAll('p').length).toBe(2);
      expect(page!.querySelector('.break-page-line')).toBeTruthy();
      expect(page!.querySelector('.html-editor--page-boundary')).toBeNull();
      expect(root().querySelector('[role="status"]')!.textContent).toContain('Word file saved without 1 image');
    });
  });

  it('список не меняет размер шрифта', () => {
    component.insertList('num');
    expect(commands.map(([name]) => name)).not.toContain('FontSize');
  });

  it('размер 48px не превращается в 32px', () => {
    component.writeValue('<p><font size="7">big</font></p>');
    select(inside().querySelector('font')!.firstChild!, 0, 3);
    component.setFontSize('8');
    expect(inside().querySelector('font')!.getAttribute('size')).toBe('8');
  });

  describe('колонки', () => {
    it('смена раскладки сохраняет скрытую рамку, полоса остаётся открытой', () => {
      component.writeValue(COLUMNS);
      click(inside().querySelector('#row-1')!);
      fixture.detectChanges();
      click(barButton('Wide middle column'));
      fixture.detectChanges();
      const cols = Array.from(inside().querySelectorAll('.layout-col'));
      expect(cols.length).toBe(3);
      expect(cols.every((col) => col.classList.contains('toogle-layout-border'))).toBe(true);
      expect(barButton('Wide middle column').getAttribute('aria-pressed')).toBe('true');
      click(barButton('Two equal columns'));
      fixture.detectChanges();
      expect(inside().querySelectorAll('.layout-col').length).toBe(2);
      expect(bar()).toBeTruthy();
    });

    it('рамка включается и выключается у всех колонок', () => {
      component.writeValue(COLUMNS);
      click(inside().querySelector('#row-1')!);
      fixture.detectChanges();
      expect(barButton('Column borders').getAttribute('aria-pressed')).toBe('false');
      click(barButton('Column borders'));
      fixture.detectChanges();
      expect(inside().querySelector('.toogle-layout-border')).toBeNull();
      expect(barButton('Column borders').getAttribute('aria-pressed')).toBe('true');
    });
  });

  describe('полоса выбранного элемента', () => {
    const FIELD =
      '<p>Hi <span class="html-editor--chips-wrap" template-var="f__user" id="c1" contenteditable="false">' +
      '<span class="html-editor--chips" style="font-size: 14px;">User</span></span></p>';
    const open = (html: string, selector: string) => {
      component.writeValue(html);
      click(inside().querySelector(selector)!);
      fixture.detectChanges();
    };

    it('в документ и модель не попадает', () => {
      open(FIELD, '#c1');
      expect(bar()).toBeTruthy();
      expect(root().querySelector('#edit-wrap app-object-bar')).toBeNull();
      expect(serializeDocument(root().querySelector('#edit-wrap')!)).toBe(FIELD);
    });

    it('поле в ячейке открывает настройки поля, а не таблицы', () => {
      open(TABLE.replace('a1', FIELD), '#c1');
      expect(barButton('Bold field')).toBeTruthy();
    });

    it('меняет поле, и значение получает то же оформление', () => {
      open(FIELD, '#c1');
      click(barButton('Bold field'));
      component.styleSelected({ name: 'color', value: '#046abe' });
      component.styleSelected({ name: 'size', value: '20px' });
      fixture.detectChanges();
      const chip = inside().querySelector<HTMLElement>('#c1')!;
      expect(chip.style.fontWeight).toBe('700');
      expect(barButton('Field text color: Blue')).toBeTruthy();
      component.setInfoInChips([chip], 'template-var');
      const value = inside().querySelector<HTMLElement>('p span')!;
      expect(value.textContent).toBe('Administrator');
      expect([value.style.fontWeight, value.style.fontSize]).toEqual(['700', '20px']);
    });

    it('линии меняет толщину и цвет, а потом удаляет её', () => {
      open('<p>a</p><hr id="l1"><p>b</p>', '#l1');
      component.styleSelected({ name: 'size', value: '4px' });
      component.styleSelected({ name: 'color', value: '#b33736' });
      expect(inside().querySelector('hr')!.style.borderTopWidth).toBe('4px');
      fixture.detectChanges();
      click(barButton('Delete horizontal line'));
      fixture.detectChanges();
      expect(inside().querySelector('hr')).toBeNull();
      expect(bar()).toBeNull();
    });

    it('у таблицы есть кнопки рядом и ведут в панель', () => {
      component.writeValue(TABLE);
      click(inside().querySelector('.table-cell')!);
      component.panelOpen.set(false);
      fixture.detectChanges();
      click(barButton('Add row below'));
      expect(inside().querySelectorAll('tr').length).toBe(3);
      click(Array.from(bar()!.querySelectorAll('button')).find((el) => el.textContent!.includes('Table settings'))!);
      fixture.detectChanges();
      expect(component.panelOpen()).toBe(true);
      expect(panelTitle()).toBe('Table');
    });

    it('закрывается нажатием в тексте, вне документа и набором', () => {
      const closed = () => {
        fixture.detectChanges();
        return !bar();
      };
      open(FIELD, '#c1');
      click(inside().querySelector('p')!);
      expect(closed()).toBe(true);
      open(FIELD, '#c1');
      click(document.body);
      expect(closed()).toBe(true);
      open(FIELD, '#c1');
      inside().dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
      expect(closed()).toBe(true);
    });
  });

  describe('вставка из буфера', () => {
    const paste = (html: string) => {
      commands = [];
      const event = new Event('paste', { bubbles: true, cancelable: true });
      Object.assign(event, { clipboardData: { getData: (type: string) => (type === 'text/html' ? html : 'x') } });
      inside().dispatchEvent(event);
      return commands;
    };
    const TEXT = '<h1>Title</h1><p>one</p><p>two</p>';

    it('абзацы не попадают внутрь пустого заголовка', () => {
      component.writeValue('<h1><br></h1>');
      select(inside().querySelector('h1')!, 0);
      expect(paste(TEXT)).toEqual([['formatBlock', 'p']]);
    });

    it('выделенный заголовок сначала удаляется', () => {
      component.writeValue('<h1>Old</h1><p>text</p>');
      getSelection()!.selectAllChildren(inside());
      expect(paste(TEXT)[0]).toEqual(['delete', undefined]);
    });

    it('часть строки и вставка в обычный текст идут как раньше', () => {
      component.writeValue('<h1><br></h1><p>text</p>');
      select(inside().querySelector('h1')!, 0);
      expect(paste('<span>word</span>')).toEqual([]);
      select(inside().querySelector('p')!.firstChild!, 0, 4);
      expect(paste(TEXT)).toEqual([]);
    });
  });

  describe('панель и линейки', () => {
    it('сворачивается в кнопку внизу и разворачивается обратно', () => {
      press('Minimize settings');
      expect(root().querySelector('app-settings-panel')!.classList).not.toContain('open');
      const tray = root().querySelector<HTMLElement>('.html-editor--tray button')!;
      expect(tray.textContent).toContain('Document settings');
      click(tray);
      fixture.detectChanges();
      expect(root().querySelector('app-settings-panel')!.classList).toContain('open');
      expect(root().querySelector('.html-editor--tray')).toBeNull();
    });

    it('закрывается совсем, а открывается кнопкой настроек', () => {
      const opened = () => root().querySelector('app-settings-panel')!.classList.contains('open');
      press('Close settings');
      expect(opened()).toBe(false);
      expect(root().querySelector('.html-editor--tray')).toBeNull();
      click(root().querySelector('button[aria-label="Settings"]')!);
      fixture.detectChanges();
      expect(opened()).toBe(true);
      press('Minimize settings');
      expect(root().querySelector('.html-editor--tray')).toBeTruthy();
    });

    it('отрывается перетаскиванием за заголовок и возвращается кнопкой', () => {
      const host = root().querySelector<HTMLElement>('app-settings-panel')!;
      const pointer = (type: string, target: EventTarget, x: number, y: number) =>
        target.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y }));
      pointer('pointerdown', panel().querySelector('h2')!, 10, 10);
      pointer('pointermove', document, 12, 11);
      expect(host.style.position).toBe('');
      pointer('pointermove', document, 110, 210);
      pointer('pointerup', document, 110, 210);
      pointer('pointermove', document, 300, 300);
      fixture.detectChanges();
      expect([host.style.position, host.style.left, host.style.top]).toEqual(['fixed', '100px', '200px']);
      press('Dock settings');
      expect(host.style.position).toBe('');
      expect(component.panelFloating()).toBe(false);
    });

    it('линейки отключаются', () => {
      expect(root().querySelector('.html-editor--ruler-x')).toBeTruthy();
      const box = Array.from(panel().querySelectorAll('label')).find((el) => el.textContent!.includes('Rulers'))!;
      click(box.querySelector('input')!);
      fixture.detectChanges();
      expect(root().querySelector('.html-editor--ruler-x, .html-editor--ruler-y')).toBeNull();
    });
  });

  describe('тулбар', () => {
    it('показывает формат текста под курсором', async () => {
      component.writeValue('<h1>Title</h1><p style="font-size: 18px">text</p>');
      state = { formatBlock: 'h1', fontName: '"Manrope", sans-serif' };
      select(inside().querySelector('h1')!.firstChild!, 1);
      document.dispatchEvent(new Event('selectionchange'));
      await wait(80);
      expect(component.selectedParagraphFormat().lable).toBe('Heading 1');
      state = { formatBlock: 'p', fontName: 'Roboto', bold: 'true' };
      select(inside().querySelector('p')!.firstChild!, 1);
      document.dispatchEvent(new Event('selectionchange'));
      await wait(80);
      expect(component.selectedParagraphFormat().lable).toBe('Normal');
      expect(component.selectedFontFamily().lable).toBe('Roboto');
      expect(component.selectedFontSize().lable).toBe('18px');
      expect(component.currentFontWeight()).toBe(true);
    });

    it('показывает размер заголовка, когда курсор стоит на границе документа', async () => {
      component.writeValue('\n<h1 style="font-size: 26px">Title</h1>\n<p style="font-size: 18px">text</p>\n');
      const sizeAt = async (offset: number) => {
        select(inside(), offset);
        document.dispatchEvent(new Event('selectionchange'));
        await wait(80);
        return component.selectedFontSize().lable;
      };
      expect(await sizeAt(0)).toBe('26px');
      expect(await sizeAt(2)).toBe('18px');
      expect(await sizeAt(inside().childNodes.length)).toBe('18px');
    });

    it('у каждой кнопки есть имя', () => {
      fixture.detectChanges();
      const nameless = Array.from(
        root().querySelectorAll('.html-editor--chrome button, .html-editor--panel button, .html-editor--phone-bar button')
      ).filter((el) => !(el.getAttribute('aria-label') ?? el.textContent)!.trim());
      expect(nameless.map((el) => el.outerHTML.slice(0, 80))).toEqual([]);
      expect(button('Columns')).toBeTruthy();
    });

    it('Escape закрывает меню', () => {
      component.showTableConstructor.set(true);
      component.writeValue(COLUMNS);
      click(inside().querySelector('#row-1')!);
      fixture.detectChanges();
      expect(bar()).toBeTruthy();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(component.showTableConstructor()).toBe(false);
      fixture.detectChanges();
      expect(bar()).toBeNull();
    });

    it('отменяет и повторяет правку', () => {
      const bar = (label: string) => root().querySelector(`.html-editor--bar button[aria-label="${label}"]`)!;
      click(bar('Undo'));
      click(bar('Redo'));
      expect(commands.map(([name]) => name)).toEqual(['undo', 'redo']);
    });
  });

  describe('стык листов', () => {
    const gap = () => root().querySelector<HTMLElement>('.html-editor--page-gap')!;
    const removeButton = () => gap().querySelector('button:not([hidden])');
    const layout = (starts: (el: HTMLElement) => boolean) => {
      (component as any).pageLayout.update = (host: HTMLElement) => ({
        pages: 2,
        joints: [{}],
        starts: new Map(Array.from(host.children).filter((el) => starts(el as HTMLElement)).map((el) => [el, 1])),
      });
      component.renderPageBoundaries();
    };

    it('у полного листа только подпись, без кнопки', () => {
      component.writeValue('<p>one</p><p>two</p>');
      layout((el) => el.textContent === 'two');
      expect(gap().textContent).toContain('Text continues on page 2');
      expect(removeButton()).toBeNull();
    });

    it('ручной разрыв можно убрать прямо на стыке', () => {
      component.writeValue('<p>one</p><hr class="break-page-line" id="b1"><p>two</p>');
      layout((el) => el.textContent === 'two');
      expect(gap().textContent).toContain('Page 2 starts here');
      expect(removeButton()!.textContent).toBe('Remove break');
      click(removeButton()!);
      expect(inside().querySelector('hr')).toBeNull();
    });

    it('подписи не попадают в модель', () => {
      component.writeValue('<p>one</p>');
      layout(() => false);
      expect(removeButton()).toBeNull();
      expect(serializeDocument(root().querySelector('#edit-wrap')!)).toBe('<p>one</p>');
    });
  });
});

describe('HtmlEditorComponent: телефон', () => {
  const original = window.matchMedia;
  afterEach(() => {
    window.matchMedia = original;
  });

  it('показывает текст без листов и сохраняет документ прежним', async () => {
    window.matchMedia = ((query: string) => ({
      matches: query.includes('767'),
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
    await TestBed.configureTestingModule({ imports: [HtmlEditorComponent] }).compileComponents();
    const fixture = TestBed.createComponent(HtmlEditorComponent);
    fixture.detectChanges();
    fixture.componentInstance.writeValue('<p>one</p><hr class="break-page-line" id="b1"><p>two</p>');
    fixture.componentInstance.renderPageBoundaries();
    fixture.detectChanges();
    const sheet = fixture.nativeElement.querySelector('#edit-wrap') as HTMLElement;
    expect(sheet.style.width).toBe('100%');
    expect(sheet.style.minHeight).toBe('');
    expect(sheet.querySelector('.html-editor--page-boundary')).toBeNull();
    expect(fixture.nativeElement.querySelector('app-page-list')).toBeNull();
    expect(serializeDocument(sheet)).toContain('two');

    // Ширина экрана не должна попасть в столбцы документа.
    const table = '<div class="table-container" id="table-container-t"><table class="table" id="table_resize_t"><tbody><tr>' +
      '<td><div class="table-cell"><div contenteditable="true">a</div></div></td>'.repeat(4) + '</tr></tbody></table></div>';
    fixture.componentInstance.writeValue(table);
    expect(sheet.querySelector('table')!.rows[0].cells[0].style.width).toBe('25%');
  });
});
