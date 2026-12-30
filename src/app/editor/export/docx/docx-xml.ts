/** Мелочи для сборки WordprocessingML строками. */

type Attributes = Record<string, string | number>;

/** Экранирует текст и убирает символы, запрещённые в XML: с ними Word файл не откроет. */
export function escapeXml(text: string): string {
  return text
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function tag(name: string, attributes: Attributes = {}, content = ''): string {
  const list = Object.entries(attributes)
    .map(([key, value]) => ` ${key}="${escapeXml(String(value))}"`)
    .join('');
  return content ? `<${name}${list}>${content}</${name}>` : `<${name}${list}/>`;
}

/** Тег с единственным атрибутом w:val — таких в Word большинство. */
export const val = (name: string, value: string | number): string => tag(name, { 'w:val': value });

/** CSS px (1/96 дюйма) → twips (1/1440). */
export const twips = (px: number): number => Math.round(px * 15);
/** CSS px → полупункты: в них Word хранит размер шрифта. */
export const halfPoints = (px: number): number => Math.round(px * 1.5);
/** CSS px → EMU: в них Word хранит размер картинки. */
export const emu = (px: number): number => Math.round(px * 9525);
/** #rrggbb → RRGGBB. */
export const wordColor = (hex: string): string => hex.slice(1).toUpperCase();
