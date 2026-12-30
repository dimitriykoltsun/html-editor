/** Оформление текста из вычисленных стилей: общее для PDF и Word. */
export type FontFamily = 'Roboto' | 'Manrope';

export type TextDecoration = 'underline' | 'line-through';

export interface TextStyle {
  size: number;
  color: string;
  family: FontFamily;
  bold: boolean;
  italic: boolean;
}

export function textStyle(el: Element, style: CSSStyleDeclaration): TextStyle {
  const family = style.fontFamily.split(',')[0].replace(/["']/g, '').trim().toLowerCase();
  const weight = style.fontWeight === 'bold' ? 700 : parseInt(style.fontWeight, 10) || 400;
  return {
    size: parseFloat(style.fontSize) || 14,
    color: toHex(style.color) ?? '#000000',
    family: (family === 'manrope' ? 'Manrope' : 'Roboto') as FontFamily,
    bold: weight >= 600 || (weight === 400 && !style.fontWeight && !!el.closest('b, strong')),
    italic: /italic|oblique/.test(style.fontStyle),
  };
}

/** text-decoration не наследуется, но рисуется под всеми потомками. */
export function textDecorations(el: Element): Map<TextDecoration, string> {
  const lines = new Map<TextDecoration, string>();
  for (let node: Element | null = el; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    const value = style.textDecorationLine || style.textDecoration || '';
    for (const line of ['underline', 'line-through'] as const) {
      if (value.includes(line) && !lines.has(line)) {
        lines.set(line, toHex(style.textDecorationColor) ?? toHex(style.color) ?? '#000000');
      }
    }
    if (!style.display.startsWith('inline')) {
      break;
    }
  }
  return lines;
}

/** Вычисленный цвет → #rrggbb; прозрачность смешивается с белым листом. */
export function toHex(color: string): string | null {
  const parts = color.match(/^rgba?\(([^)]+)\)$/)?.[1].split(/[\s,/]+/).map(parseFloat);
  if (!parts || parts.length < 3) {
    return null;
  }
  const [r, g, b, alpha = 1] = parts;
  if (!alpha) {
    return null;
  }
  return `#${[r, g, b]
    .map((value) => Math.round(value * alpha + 255 * (1 - alpha)).toString(16).padStart(2, '0'))
    .join('')}`;
}
