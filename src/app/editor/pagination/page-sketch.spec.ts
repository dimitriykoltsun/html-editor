import { sketchPages } from './page-sketch';

const geometry = { pages: 2, pitch: 1000, contentHeight: 900, width: 600 };

describe('sketchPages', () => {
  it('раскладывает строки по листам в долях листа', () => {
    const pages = sketchPages(
      [
        { kind: 'text', left: 0, top: 0, right: 300, bottom: 20 },
        { kind: 'text', left: 0, top: 1090, right: 600, bottom: 1110 },
      ],
      geometry
    );
    expect(pages.length).toBe(2);
    expect(pages[0]).toEqual([{ kind: 'text', x: 0, y: 0, width: 50, height: expect.closeTo(2.22, 1) }]);
    expect(pages[1][0].y).toBeCloseTo(10, 5);
  });

  it('делит высокий блок между листами', () => {
    const pages = sketchPages([{ kind: 'box', left: 0, top: 800, right: 600, bottom: 1200 }], geometry);
    expect(pages[0][0].y + pages[0][0].height).toBeCloseTo(100, 5);
    expect(pages[1][0]).toMatchObject({ y: 0 });
    expect(pages[1][0].height).toBeCloseTo(22.2, 1);
  });

  it('пропускает пустые прямоугольники и то, что лежит ниже последнего листа', () => {
    const pages = sketchPages(
      [
        { kind: 'text', left: 0, top: 10, right: 0, bottom: 20 },
        { kind: 'text', left: 0, top: 5000, right: 100, bottom: 5020 },
      ],
      geometry
    );
    expect(pages).toEqual([[], []]);
  });
});
