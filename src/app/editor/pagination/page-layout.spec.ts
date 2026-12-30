import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { PageLayout } from './page-layout';

/** jsdom ничего не раскладывает: положение блоков задаёт data-y="верх,низ". */
const place = (el: HTMLElement) => {
  const [top, bottom] = (el.dataset['y'] ?? '0,0').split(',').map(Number);
  el.getBoundingClientRect = () => ({ top, bottom, height: bottom - top }) as DOMRect;
};

describe('PageLayout', () => {
  const root = document.createElement('div');
  const layout = new PageLayout('#root');
  afterEach(() => root.remove());
  // Файлы тестов делят один документ: оставленный <style> находили бы другие.
  afterAll(() => layout.destroy());

  it('разрыв действует и в тексте после таблицы, который лежит во вложенном блоке', () => {
    root.innerHTML =
      '<p data-y="0,20"></p><div class="html-editor--inside-container" data-y="20,60">' +
      '<p data-y="20,40"></p><hr class="break-page-line" data-y="40,40"><p id="next" data-y="40,60"></p></div>';
    document.body.append(root);
    root.querySelectorAll<HTMLElement>('*').forEach(place);
    const { pages, starts } = layout.update(root, { contentHeight: 100, pitch: 120 });
    expect(pages).toBe(2);
    expect(starts.get(root.querySelector('#next')!)).toBe(1);
  });
});
