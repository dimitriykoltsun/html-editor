/**
 * Запоминает фокус и выделение документа перед открытием меню. Возвращённая
 * функция ставит их обратно: ввод в поле меню сбивает выделение в тексте.
 */
export function rememberSelection(): () => void {
  const focused = document.activeElement as HTMLElement | null;
  const selection = document.getSelection();
  const range = selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
  return () => {
    if (focused?.isConnected && focused !== document.body) {
      focused.focus({ preventScroll: true });
    }
    if (range?.startContainer.isConnected) {
      selection!.removeAllRanges();
      selection!.addRange(range);
    }
  };
}

/** Нажали в текст документа: курсор уже там, куда показал человек. */
export const isInText = (target: EventTarget | null) =>
  !!(target as Element | null)?.closest?.('[contenteditable="true"]');
