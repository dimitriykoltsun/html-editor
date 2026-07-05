import { describe, expect, it } from 'vitest';
import { PAGE_BOUNDARY_CLASS, stripPaginationArtifacts } from './strip-pagination';

describe('stripPaginationArtifacts', () => {
  it('удаляет разделители вместе со всем содержимым (клоны, зазор)', () => {
    const html =
      '<p>a</p>' +
      `<div class="${PAGE_BOUNDARY_CLASS}" contenteditable="false">` +
      '<div class="html-editor--footer-block">F</div>' +
      '<div class="html-editor--page-gap"></div>' +
      '<div class="html-editor--header-block">H</div>' +
      '</div>' +
      '<p>b</p>';
    expect(stripPaginationArtifacts(html)).toBe('<p>a</p><p>b</p>');
  });

  it('удаляет несколько разделителей', () => {
    const boundary = `<div class="${PAGE_BOUNDARY_CLASS}"></div>`;
    expect(stripPaginationArtifacts(`<p>1</p>${boundary}<p>2</p>${boundary}<p>3</p>`)).toBe(
      '<p>1</p><p>2</p><p>3</p>'
    );
  });

  it('возвращает HTML без изменений, если разделителей нет', () => {
    expect(stripPaginationArtifacts('<p>plain</p>')).toBe('<p>plain</p>');
  });

  it('пустая строка — пустая строка', () => {
    expect(stripPaginationArtifacts('')).toBe('');
  });
});
