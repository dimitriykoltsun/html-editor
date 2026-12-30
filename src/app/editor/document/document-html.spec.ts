import { describe, expect, it } from 'vitest';
import { cleanDocumentHtml, serializeDocument, splitDocument } from './document-html';

const HEADER =
  '<div class="html-editor--header-block pos-r" type="header" id="html-editor--header-block">' +
  '<div contenteditable="true" class="html-editor--content">Title</div></div>';
const FOOTER =
  '<div class="html-editor--footer-block" type="footer" id="html-editor--footer-block">' +
  '<div contenteditable="true" class="html-editor--content">Bottom</div></div>';

function host(body: string, header = '', footer = ''): HTMLElement {
  const el = document.createElement('div');
  el.innerHTML =
    `${header}<div type="break"></div>` +
    `<div class="html-editor--inside-container" contenteditable="true">${body}</div>${footer}`;
  return el;
}

describe('serializeDocument', () => {
  it('возвращает содержимое документа без обёртки редактора', () => {
    expect(serializeDocument(host('<p>a</p><p>b</p>'))).toBe('<p>a</p><p>b</p>');
  });

  it('включает колонтитулы: header до текста, footer после', () => {
    expect(serializeDocument(host('<p>a</p>', HEADER, FOOTER))).toBe(
      `${HEADER}<p>a</p>${FOOTER}`
    );
  });

  it('не меняет живой DOM редактора', () => {
    const el = host('<p>a</p><div class="html-editor--page-boundary">x</div>', HEADER);
    const before = el.innerHTML;
    serializeDocument(el);
    expect(el.innerHTML).toBe(before);
  });

  it('не зависит от числа страниц: номера в колонтитуле сбрасываются', () => {
    const header = HEADER.replace(
      'Title</div>',
      'Title</div><div class="pageNumber-wrap"><span class="pageNumber">1</span>/<span class="totalPages">7</span></div>'
    );
    expect(serializeDocument(host('', header))).toContain('<span class="totalPages">-</span>');
  });

  it('снимает рамку выделения с колонтитула, но сохраняет его высоту', () => {
    const el = host('', HEADER);
    const block = el.querySelector<HTMLElement>('#html-editor--header-block')!;
    block.style.minHeight = '90px';
    block.style.setProperty('border', 'dashed 1px #c0c0c0');
    const html = serializeDocument(el);
    expect(html).not.toContain('dashed');
    expect(html).toContain('min-height: 90px');
  });
});

describe('cleanDocumentHtml', () => {
  it.each([
    'html-editor--page-boundary',
    'html-editor--table-edit',
    'html-editor--table-edit-rows',
    'html-editor--table-edit-columns',
    'html-editor--cell-info-wrap',
    'table-options-wrap',
    'table-options-wrap-break',
    'image-options-wrap',
    'html-editor--row-actions',
    'html-editor--header-actions',
    'html-editor--footer-actions',
    'html-editor--chips-icon',
    'html-editor--chips-drb',
    'resize-element',
  ])('удаляет служебный элемент .%s', (cls) => {
    expect(cleanDocumentHtml(`<p>a</p><div class="${cls}">menu</div>`)).toBe('<p>a</p>');
  });

  it('снимает классы выделения и оставляет остальные', () => {
    const html =
      '<table class="table header-row"><tbody><tr>' +
      '<td class="active to_remove html-editor--hide-top">1</td><td class="active">2</td>' +
      '</tr></tbody></table>';
    expect(cleanDocumentHtml(html)).toBe(
      '<table class="table header-row"><tbody><tr>' +
        '<td class="html-editor--hide-top" role="columnheader">1</td><td role="columnheader">2</td>' +
        '</tr></tbody></table>'
    );
  });

  it('не оставляет пробелы от закрытого меню ячейки', () => {
    const cell = (inner: string) =>
      `<div class="table-container"><table><tbody><tr><td>${inner}</td></tr></tbody></table></div>`;
    const content = '<div class="table-cell"><div contenteditable="true">a <b>b</b> <i>c</i></div></div>';
    expect(cleanDocumentHtml(cell(`${content}\n   \n`))).toBe(cell(content));
  });

  it('сохраняет пробелы между словами в обычной таблице', () => {
    const html = '<table><tbody><tr><td><b>a</b> <i>b</i></td></tr></tbody></table>';
    expect(cleanDocumentHtml(html)).toBe(html);
  });

  it('не трогает слово active в тексте', () => {
    expect(cleanDocumentHtml('<p>active</p>')).toBe('<p>active</p>');
  });
});

describe('заголовки таблиц для программ чтения с экрана', () => {
  const roles = (cls: string, attrs = '') => {
    const template = document.createElement('template');
    template.innerHTML = cleanDocumentHtml(
      `<table class="${cls}"><tbody><tr><td${attrs}>a</td><td>b</td></tr><tr><td>c</td><td${attrs}>d</td></tr></tbody></table>`
    );
    return Array.from(template.content.querySelectorAll('td'), (cell) => cell.getAttribute('role'));
  };

  it('строка заголовков', () => {
    expect(roles('table header-row')).toEqual(['columnheader', 'columnheader', null, null]);
  });

  it('столбец заголовков', () => {
    expect(roles('table header-column')).toEqual(['rowheader', null, 'rowheader', null]);
  });

  it('строка и столбец вместе', () => {
    expect(roles('table header-row header-column')).toEqual(['columnheader', 'columnheader', 'rowheader', null]);
  });

  it('снимает устаревшую разметку', () => {
    expect(roles('table', ' role="columnheader"')).toEqual([null, null, null, null]);
  });
});

describe('списки', () => {
  it('из разрывов, стоящих подряд, остаётся один', () => {
    const line = '<hr class="break-page-line">';
    expect(cleanDocumentHtml(`<p>a</p>${line}${line} ${line}<p>b</p>`)).toBe(`<p>a</p>${line} <p>b</p>`);
  });

  it('выносит список из абзаца: иначе при открытии появятся пустые абзацы', () => {
    const host = document.createElement('div');
    const body = document.createElement('div');
    body.className = 'html-editor--inside-container';
    const p = document.createElement('p');
    p.className = 'note';
    p.innerHTML = 'a<b>b</b>';
    const list = document.createElement('ol');
    list.innerHTML = '<li>1</li>';
    p.append(list, 'c');
    const only = document.createElement('p');
    only.append(list.cloneNode(true));
    body.append(p, only);
    host.append(body);
    expect(serializeDocument(host)).toBe(
      '<p class="note">a<b>b</b></p><ol><li>1</li></ol><p class="note">c</p><ol><li>1</li></ol>'
    );
    expect(p.querySelector('ol')).toBe(list);
  });
});

describe('splitDocument', () => {
  it('разделяет сохранённый документ на колонтитулы и текст', () => {
    expect(splitDocument(`${HEADER}<p>a</p>${FOOTER}`)).toEqual({
      header: HEADER,
      body: '<p>a</p>',
      footer: FOOTER,
    });
  });

  it('документ без колонтитулов — только текст', () => {
    expect(splitDocument('<p>a</p>')).toEqual({ header: '', body: '<p>a</p>', footer: '' });
  });
});
