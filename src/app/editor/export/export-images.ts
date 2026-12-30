/** Пикселей картинки на пиксель листа: хватает для печати 300 dpi. */
export const DENSITY = 3;

export interface ExportImage {
  data: string;
  format: 'JPEG' | 'PNG';
}

/** null — картинку прочитать нельзя: чужой сайт не разрешил или файл битый. */
export async function readImage(
  element: HTMLImageElement,
  width: number,
  height: number
): Promise<ExportImage | null> {
  let url: string | undefined;
  try {
    // Через fetch, а не с готового <img>: чужая картинка «пачкает» canvas.
    const response = await fetch(element.currentSrc || element.src);
    if (!response.ok) {
      return null;
    }
    const blob = await response.blob();
    url = URL.createObjectURL(blob);
    const image = new Image();
    image.src = url;
    await image.decode();

    const vector = blob.type.includes('svg');
    const scale = vector ? DENSITY : Math.min(DENSITY, image.naturalWidth / width);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
    // Фото в PNG раздуло бы файл, а у остальных форматов важна прозрачность.
    return blob.type === 'image/jpeg'
      ? { data: canvas.toDataURL('image/jpeg', 0.92), format: 'JPEG' }
      : { data: canvas.toDataURL('image/png'), format: 'PNG' };
  } catch {
    return null;
  } finally {
    if (url) {
      URL.revokeObjectURL(url);
    }
  }
}
