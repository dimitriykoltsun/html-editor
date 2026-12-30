import { PAGE_BREAK_CLASS } from '../pagination/page-layout';

/** Оформление абзацев, для которого нет команды execCommand. */
export type BlockProperty = 'lineHeight' | 'marginBottom';

const HEADINGS = 'h1, h2, h3, h4, h5, h6';
const BLOCKS = `p, ${HEADINGS}, li`;

/** Абзацы, которых касается выделение внутри root. */
export function selectedBlocks(root: HTMLElement): HTMLElement[] {
  const selection = window.getSelection();
  const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
  if (!range || !root.contains(range.commonAncestorContainer)) {
    return [];
  }
  const node = range.startContainer;
  const own = (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>(BLOCKS);
  if (range.collapsed) {
    return own && root.contains(own) ? [own] : [];
  }
  return Array.from(root.querySelectorAll<HTMLElement>(BLOCKS)).filter((el) =>
    range.intersectsNode(el)
  );
}

/** Пустое значение возвращает оформление по умолчанию. */
export function formatBlocks(blocks: HTMLElement[], property: BlockProperty, value: string): void {
  for (const block of blocks) {
    block.style[property] = value;
    if (!block.getAttribute('style')) {
      block.removeAttribute('style');
    }
  }
}

/** Блок верхнего уровня: разрывы страниц действуют только между такими. */
function topBlock(block: HTMLElement, root: HTMLElement): HTMLElement | null {
  let node: HTMLElement | null = block;
  while (node && node.parentElement !== root) {
    node = node.parentElement;
  }
  return node;
}

/** Пункт самого внешнего списка: внутри вложенного список не делится. */
export function listItem(block: HTMLElement, root: HTMLElement): HTMLElement | null {
  let item: HTMLElement | null = null;
  for (let el: HTMLElement | null = block; el && el !== root; el = el.parentElement) {
    if (el.localName === 'li') {
      item = el;
    }
  }
  return item;
}

function breakLine(block: HTMLElement, root: HTMLElement): Element | null {
  if (listItem(block, root)?.previousElementSibling) {
    return null; // разрыв стоит перед списком, а не перед этим пунктом
  }
  const previous = topBlock(block, root)?.previousElementSibling;
  return previous?.classList.contains(PAGE_BREAK_CLASS) ? previous : null;
}

export function breaksBefore(block: HTMLElement, root: HTMLElement): boolean {
  return !!breakLine(block, root);
}

/** Возвращает новую линию разрыва, если она появилась. */
export function setBreakBefore(
  block: HTMLElement,
  root: HTMLElement,
  on: boolean
): HTMLElement | null {
  const line = breakLine(block, root);
  if (!on) {
    line?.remove();
    return null;
  }
  const top = topBlock(block, root);
  if (line || !top) {
    return null;
  }
  const item = listItem(block, root);
  if (item?.previousElementSibling) {
    // Разрыв действует между блоками, поэтому список делится на два.
    const list = item.parentElement!;
    const tail = list.cloneNode(false) as HTMLElement;
    tail.removeAttribute('id');
    if (list instanceof HTMLOListElement) {
      (tail as HTMLOListElement).start = list.start + Array.from(list.children).indexOf(item);
    }
    while (item.nextSibling) {
      tail.append(item.nextSibling);
    }
    tail.prepend(item);
    top.after(tail);
    return insertLine(tail);
  }
  return insertLine(top);
}

function insertLine(next: HTMLElement): HTMLElement {
  const created = document.createElement('hr');
  created.id = `break-${(~~(Math.random() * 1e8)).toString(16)}`;
  created.className = PAGE_BREAK_CLASS;
  next.before(created);
  return created;
}

/**
 * Готовит место для вставки. В пустой заголовок (и на место выделенного)
 * Chrome вкладывает абзацы целиком: получается <h1><p>…</p></h1>. Поэтому
 * пустой заголовок сначала становится абзацем. Сама вставка остаётся браузеру.
 */
export function leaveHeading(html: string): void {
  const selection = window.getSelection();
  const pasted = new DOMParser().parseFromString(html, 'text/html');
  if (!selection?.rangeCount || !pasted.querySelector(`${BLOCKS}, pre, blockquote, table`)) {
    return;
  }
  const range = selection.getRangeAt(0);
  const heading = () => {
    const node = selection.anchorNode;
    return (node instanceof Element ? node : node?.parentElement)?.closest(HEADINGS);
  };
  if (!range.collapsed && (heading() || range.cloneContents().querySelector(HEADINGS))) {
    document.execCommand('delete');
  }
  const empty = heading();
  if (empty && !empty.textContent!.trim() && !empty.querySelector('img, iframe')) {
    document.execCommand('formatBlock', false, 'p');
  }
}
