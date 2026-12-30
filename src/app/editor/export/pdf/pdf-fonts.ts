import type { jsPDF } from 'jspdf';
import type { TextItem } from './page-items';

type Face = Pick<TextItem, 'family' | 'bold' | 'italic'>;

/** Начертание для jsPDF. У Manrope курсива нет — браузер наклоняет прямой. */
export function fontFace({ family, bold, italic }: Face) {
  const slanted = italic && family === 'Manrope';
  const real = italic && !slanted;
  return {
    file: `${family}-${bold ? (real ? 'BoldItalic' : 'Bold') : real ? 'Italic' : 'Regular'}.ttf`,
    style: bold ? (real ? 'bolditalic' : 'bold') : real ? 'italic' : 'normal',
    slanted,
  };
}

/** Встраивает нужные документу начертания; в файл попадают только их символы. */
export async function embedFonts(doc: jsPDF, texts: Face[]): Promise<void> {
  const files = new Map(texts.map((text) => [fontFace(text).file, text]));
  await Promise.all(
    Array.from(files, async ([file, text]) => {
      const response = await fetch(new URL(`fonts/${file}`, document.baseURI));
      if (!response.ok) {
        throw new Error(`Font ${file} is not available (${response.status})`);
      }
      doc.addFileToVFS(file, toBase64(new Uint8Array(await response.arrayBuffer())));
      doc.addFont(file, text.family, fontFace(text).style);
    })
  );
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}
