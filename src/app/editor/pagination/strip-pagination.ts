/** Класс in-flow разделителя страниц в редакторе. Синхронизирован с SCSS. */
export const PAGE_BOUNDARY_CLASS = 'html-editor--page-boundary';

/**
 * Вычищает визуальные разделители страниц из HTML. Вызывается везде, где HTML
 * покидает редактор (CVA-эмиссия, превью) или входит в него (writeValue).
 */
export function stripPaginationArtifacts(html: string): string {
  if (!html || !html.includes(PAGE_BOUNDARY_CLASS)) {
    return html;
  }
  const container = document.createElement('div');
  container.innerHTML = html;
  container
    .querySelectorAll(`.${PAGE_BOUNDARY_CLASS}`)
    .forEach((el) => el.remove());
  return container.innerHTML;
}
