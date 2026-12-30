import { DENSITY, ExportImage } from '../export-images';
import type { TextItem } from './page-items';

/** Эмодзи и письменности, которых нет в шрифте, рисует браузер. */
export function drawText(item: TextItem): ExportImage | null {
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(item.width * DENSITY);
  canvas.height = Math.ceil(item.height * DENSITY);
  const context = canvas.getContext('2d');
  if (!context || !canvas.width || !canvas.height) {
    return null;
  }
  context.scale(DENSITY, DENSITY);
  context.font = `${item.italic ? 'italic' : 'normal'} ${item.bold ? 700 : 400} ${item.size}px ${item.family}, sans-serif`;
  context.fillStyle = item.color;
  context.fillText(item.text, 0, item.baseline - item.top);
  return { data: canvas.toDataURL('image/png'), format: 'PNG' };
}
