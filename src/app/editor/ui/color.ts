export interface NamedColor {
  value: string;
  name: string;
}

export interface Hsv {
  /** Тон, 0–360. */
  h: number;
  /** Насыщенность и яркость, 0–1. */
  s: number;
  v: number;
}

const HUES = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'violet', 'pink'];

const row = (prefix: string, values: string[]): NamedColor[] =>
  values.map((value, i) => {
    const name = `${prefix} ${HUES[i]}`.trim();
    return { value, name: name[0].toUpperCase() + name.slice(1) };
  });

/**
 * Палитра документа: у цветов одного ряда одинаковая светлота (OKLCH), поэтому
 * они не спорят друг с другом. dark и base — для текста, light и pale — фон.
 */
export const DOCUMENT_COLORS = {
  neutral: [
    { value: '#000000', name: 'Black' },
    { value: '#262626', name: 'Almost black' },
    { value: '#525252', name: 'Dark gray' },
    { value: '#737373', name: 'Gray' },
    { value: '#a3a3a3', name: 'Medium gray' },
    { value: '#d4d4d4', name: 'Light gray' },
    { value: '#f0f0f0', name: 'Pale gray' },
    { value: '#ffffff', name: 'White' },
  ] as NamedColor[],
  dark: row('dark', ['#6f2120', '#652e01', '#503d03', '#024e1b', '#034a44', '#014077', '#453073', '#682148']),
  base: row('', ['#b33736', '#a24e04', '#826401', '#017f31', '#087970', '#046abe', '#7250ba', '#a83876']),
  light: row('light', ['#f9aea7', '#f3b48e', '#dcc17f', '#9cd5a3', '#7cd7cc', '#9ac8fd', '#c8b9f9', '#f1accc']),
  pale: row('pale', ['#fee7e4', '#fee8db', '#f5ecd7', '#e0f3e2', '#d8f4ef', '#e1eefe', '#eeeafe', '#fee5f0']),
};

const ALL_COLORS = Object.values(DOCUMENT_COLORS).flat();

export const colorName = (hex: string): string =>
  ALL_COLORS.find((color) => color.value === hex)?.name ?? hex;

/** Код цвета, набранный человеком: с решёткой или без, 3 или 6 знаков. */
export function parseHex(text: string): string {
  const code = text.trim().replace(/^#/, '').toLowerCase();
  if (/^[\da-f]{6}$/.test(code)) {
    return `#${code}`;
  }
  return /^[\da-f]{3}$/.test(code) ? `#${code.replace(/./g, '$&$&')}` : '';
}

/** Цвет из стилей в виде #rrggbb; прозрачный и незаданный — пустая строка. */
export function toHex(color: string): string {
  const parts = color.match(/^rgba?\(([^)]+)\)/)?.[1].match(/[\d.]+/g)?.map(Number) ?? [];
  if (parts.length < 3) {
    return parseHex(color);
  }
  return parts[3] === 0 ? '' : rgbToHex(parts.slice(0, 3));
}

const rgbToHex = (rgb: number[]) =>
  `#${rgb.map((part) => Math.round(part).toString(16).padStart(2, '0')).join('')}`;

export function hexToHsv(hex: string): Hsv {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const delta = max - Math.min(r, g, b);
  const h = !delta
    ? 0
    : max === r
      ? ((g - b) / delta + 6) % 6
      : max === g
        ? (b - r) / delta + 2
        : (r - g) / delta + 4;
  return { h: h * 60, s: max ? delta / max : 0, v: max };
}

export function hsvToHex({ h, s, v }: Hsv): string {
  const channel = (n: number) => {
    const k = (n + h / 60) % 6;
    return 255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)));
  };
  return rgbToHex([channel(5), channel(3), channel(1)]);
}
