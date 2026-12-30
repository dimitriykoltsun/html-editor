/** Класс in-flow разделителя страниц в редакторе. Синхронизирован с SCSS. */
export const PAGE_BOUNDARY_CLASS = 'html-editor--page-boundary';
export const HEADER_BLOCK_ID = 'html-editor--header-block';
export const FOOTER_BLOCK_ID = 'html-editor--footer-block';

/**
 * Интерфейс редактора, который живёт внутри документа: разделители страниц,
 * меню и ручки таблиц, панели действий, выпадающие списки чипов. В модель и
 * экспорт не попадает; при открытии документа его заново строит редактор.
 * Пустые маркеры ресайза (.row-marker, .img-marker, .header-marker) остаются.
 */
const SERVICE_SELECTOR = [
  PAGE_BOUNDARY_CLASS,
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
]
  .map((name) => `.${name}`)
  .join(', ');

/** Классы временного состояния: выделение, наведение, открытое меню. */
const STATE_CLASSES = [
  'active',
  'to_remove',
  'over-index',
  'active-border-horizontal',
  'active-border-vertical',
  'html-editor--hide-actions',
  'html-editor--selected',
];

/** Обёртки, чьи прямые дети — только элементы: текст в них не бывает. */
const WRAPPER_SELECTOR = [
  'table-container',
  'html-editor--row',
  'html-editor--chips-wrap',
  'img-wrap',
  'html-editor--header-block',
  'html-editor--footer-block',
]
  .map((name) => `.${name}`)
  .join(', ');

export interface DocumentParts {
  header: string;
  body: string;
  footer: string;
}

/** HTML документа из живого DOM редактора: header + текст + footer. */
export function serializeDocument(host: HTMLElement): string {
  // Копия создаётся в отдельном документе, чтобы картинки не грузились заново.
  const copy = document.implementation
    .createHTMLDocument('')
    .importNode(host, true);
  const header = copy.querySelector<HTMLElement>(`#${HEADER_BLOCK_ID}`);
  const footer = copy.querySelector<HTMLElement>(`#${FOOTER_BLOCK_ID}`);
  const body = copy.querySelector('.html-editor--inside-container');

  for (const block of [header, footer]) {
    if (!block) {
      continue;
    }
    block.style.border = ''; // рамка выделения
    if (!block.getAttribute('style')) {
      block.removeAttribute('style');
    }
    // Номера страниц зависят от раскладки, а не от документа.
    block.querySelectorAll('.pageNumber').forEach((el) => (el.textContent = '1'));
    block.querySelectorAll('.totalPages').forEach((el) => (el.textContent = '-'));
  }

  cleanNodes(copy);
  return (
    (header?.outerHTML ?? '') + (body?.innerHTML ?? '') + (footer?.outerHTML ?? '')
  );
}

/** Убирает интерфейс редактора из HTML (входящее значение формы). */
export function cleanDocumentHtml(html: string): string {
  const template = document.createElement('template');
  template.innerHTML = html;
  cleanNodes(template.content);
  return template.innerHTML;
}

/** Делит сохранённый документ на колонтитулы и текст. */
export function splitDocument(html: string): DocumentParts {
  const template = document.createElement('template');
  template.innerHTML = html;
  const take = (id: string): string => {
    const block = Array.from(template.content.children).find((el) => el.id === id);
    block?.remove();
    return block?.outerHTML ?? '';
  };
  const header = take(HEADER_BLOCK_ID);
  const footer = take(FOOTER_BLOCK_ID);
  return { header, body: template.innerHTML, footer };
}

/**
 * Chrome создаёт список внутри <p>. Такой HTML при открытии превращается в
 * лишние пустые абзацы, поэтому список выносится, а текст вокруг остаётся в <p>.
 */
function unwrapLists(root: ParentNode): void {
  for (const paragraph of Array.from(root.querySelectorAll('p:has(> ul, > ol)'))) {
    const parts: Element[] = [];
    let text: Element | null = null;
    for (const node of Array.from(paragraph.childNodes)) {
      if (/^[OU]L$/.test(node.nodeName)) {
        parts.push(node as Element);
        text = null;
        continue;
      }
      if (!text) {
        text = paragraph.cloneNode(false) as Element;
        parts.push(text);
      }
      text.append(node);
    }
    paragraph.replaceWith(...parts);
  }
}

/** Строку и столбец заголовков видно по цвету, а программам чтения с экрана нужна роль ячейки. */
export function markHeaderCells(root: ParentNode): void {
  root.querySelectorAll('table').forEach((table) => {
    const headerRow = table.classList.contains('header-row');
    const headerColumn = table.classList.contains('header-column');
    Array.from(table.rows).forEach((row, r) =>
      Array.from(row.cells).forEach((cell, c) => {
        const role =
          headerRow && r === 0 ? 'columnheader' : headerColumn && c === 0 ? 'rowheader' : null;
        if (cell.getAttribute('role') === role) {
          return;
        }
        if (role) {
          cell.setAttribute('role', role);
        } else {
          cell.removeAttribute('role');
        }
      })
    );
  });
}

function cleanNodes(root: ParentNode): void {
  root.querySelectorAll(SERVICE_SELECTOR).forEach((el) => el.remove());
  // Раньше поле можно было уронить на ручку высоты: оно пряталось внутри неё.
  root.querySelectorAll('.header-marker, .footer-marker').forEach((el) => el.replaceChildren());
  unwrapLists(root);
  markHeaderCells(root);
  root.querySelectorAll('hr.break-page-line + hr.break-page-line').forEach((el) => el.remove());
  // Меню оставляют после себя пробельные узлы — без этого открытое и закрытое
  // меню выглядело бы правкой документа.
  const wrappers = new Set<Node | null>(root.querySelectorAll(WRAPPER_SELECTOR));
  root
    .querySelectorAll('.table-cell')
    .forEach((el) => wrappers.add(el.parentNode));
  wrappers.forEach((wrapper) =>
    Array.from(wrapper?.childNodes ?? []).forEach((node) => {
      if (node.nodeType === Node.TEXT_NODE && !node.textContent?.trim()) {
        node.remove();
      }
    })
  );
  root
    .querySelectorAll(STATE_CLASSES.map((name) => `.${name}`).join(', '))
    .forEach((el) => {
      el.classList.remove(...STATE_CLASSES);
      if (!el.classList.length) {
        el.removeAttribute('class');
      }
    });
}
