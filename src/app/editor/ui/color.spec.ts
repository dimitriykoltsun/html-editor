import { DOCUMENT_COLORS, colorName, hexToHsv, hsvToHex, parseHex, toHex } from './color';

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

describe('color', () => {
  it('приводит цвет из стилей к #rrggbb, прозрачный — к пустой строке', () => {
    expect(toHex('rgb(11, 107, 94)')).toBe('#0b6b5e');
    expect(toHex('#ABC')).toBe('#aabbcc');
    expect(toHex('rgba(0, 0, 0, 0)')).toBe('');
    expect(toHex('transparent')).toBe('');
    expect(toHex('')).toBe('');
  });

  it('понимает код цвета, набранный вручную', () => {
    expect(parseHex(' 0B6B5E ')).toBe('#0b6b5e');
    expect(parseHex('#fff')).toBe('#ffffff');
    expect(parseHex('#12')).toBe('');
    expect(parseHex('green')).toBe('');
  });

  it('переводит цвет в тон, насыщенность, яркость и обратно без потерь', () => {
    for (const hex of ['#000000', '#ffffff', '#0b6b5e', '#b33736', '#7250ba', '#e1eefe']) {
      expect(hsvToHex(hexToHsv(hex))).toBe(hex);
    }
  });

  it('тёмные и основные цвета палитры читаются на белой бумаге', () => {
    for (const color of [...DOCUMENT_COLORS.dark, ...DOCUMENT_COLORS.base]) {
      expect(1.05 / (luminance(color.value) + 0.05)).toBeGreaterThan(4.5);
    }
  });

  it('называет цвет палитры, а незнакомый — его кодом', () => {
    expect(colorName('#046abe')).toBe('Blue');
    expect(colorName('#123456')).toBe('#123456');
  });
});
