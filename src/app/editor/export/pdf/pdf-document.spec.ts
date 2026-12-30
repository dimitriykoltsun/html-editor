import { vi } from 'vitest';
import * as pageItems from './page-items';
import { createPdf, renderPdf } from './pdf-document';

const text = (value: string, extra: Partial<pageItems.TextItem> = {}): pageItems.TextItem => ({
  kind: 'text',
  text: value,
  x: 20,
  top: 20,
  baseline: 36,
  width: 80,
  height: 20,
  size: 16,
  color: '#000000',
  family: 'Roboto',
  bold: false,
  italic: false,
  ...extra,
});

// Шрифты читаются с диска; имя модуля собрано, чтобы проекту не нужны были типы Node.
const nodeFs: Promise<{ readFileSync(path: string): Uint8Array<ArrayBuffer> }> = import(
  /* @vite-ignore */ ['node', 'fs'].join(':')
);

const A4 = { width: 794, height: 1123 };

describe('renderPdf', () => {
  let requested: string[];
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    requested = [];
    globalThis.fetch = vi.fn(async (url: any) => {
      const name = String(url).split('/').pop()!;
      requested.push(name);
      return new Response(new Uint8Array((await nodeFs).readFileSync(`public/fonts/${name}`)));
    }) as any;
  });
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  const source = async (pages: pageItems.PageItem[][], size = A4) => {
    const { blob } = await renderPdf(pages.map((items) => ({ ...size, items })), { compress: false });
    expect(blob.type).toBe('application/pdf');
    return new TextDecoder('latin1').decode(await blob.arrayBuffer());
  };

  it('каждый лист превью — страница того же размера', async () => {
    const pdf = await source([[text('a')], [text('b')], [text('c')]]);
    expect(pdf.startsWith('%PDF-')).toBe(true);
    expect(pdf.match(/\/Type \/Page\b(?!s)/g)!.length).toBe(3);
    expect(pdf).toMatch(/\/MediaBox \[0 0 595\.5\d* 842\.25\d*\]/);
  });

  it('альбомный лист не поворачивается', async () => {
    const pdf = await source([[text('a')], [text('b')]], { width: 1123, height: 794 });
    expect(pdf.match(/\/MediaBox \[0 0 842\.25\d* 595\.5\d*\]/g)!.length).toBe(2);
  });

  it('загружает только нужные начертания', async () => {
    await source([[text('Кириллица'), text('b', { bold: true })]]);
    expect(requested.sort()).toEqual(['Roboto-Bold.ttf', 'Roboto-Regular.ttf']);
  });

  it('текст остаётся текстом: шрифт встроен вместе с таблицей символов', async () => {
    const pdf = await source([[text('Кириллица')]]);
    expect(pdf).toContain('/ToUnicode');
    expect(pdf).toContain('/FontFile2');
    expect(pdf).toMatch(/ Tz\n/);
  });

  it('добавляет ссылку', async () => {
    const pdf = await source([[{ kind: 'link', x: 0, y: 0, width: 10, height: 10, url: 'https://a.dev/' }]]);
    expect(pdf).toContain('https://a.dev/');
  });

  it('недоступная картинка не срывает экспорт', async () => {
    const element = document.createElement('img');
    element.src = 'https://other.dev/a.png';
    globalThis.fetch = vi.fn().mockRejectedValue(new TypeError('CORS')) as any;
    const result = await renderPdf([
      { ...A4, items: [{ kind: 'image', x: 0, y: 0, width: 10, height: 10, element }] },
    ]);
    expect(result.skippedImages).toBe(1);
    expect(result.blob.size).toBeGreaterThan(0);
  });

  it('без шрифта сообщает об ошибке, а не портит текст', async () => {
    globalThis.fetch = vi.fn(async () => new Response('', { status: 404 })) as any;
    await expect(renderPdf([{ ...A4, items: [text('a')] }])).rejects.toThrow(/Roboto-Regular/);
  });

  it('createPdf собирает листы из DOM', async () => {
    const page = document.createElement('div');
    page.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, width: 794, height: 1123 }) as DOMRect;
    const { blob } = await createPdf([page, page]);
    expect(await blob.text()).toContain('/Count 2');
  });
});
