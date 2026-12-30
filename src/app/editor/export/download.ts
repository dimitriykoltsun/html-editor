/** Имя скачиваемого файла: document-YYYY-MM-DD.<расширение>. */
export function exportFilename(date: Date, extension: string): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `document-${y}-${m}-${d}.${extension}`;
}

/** Скачивает blob через временную ссылку. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

/** Имя файла из введённого текста; пустое заменяется именем с датой. */
export function safeFilename(name: string, extension: string, date = new Date()): string {
  const clean = name
    .replace(new RegExp(`\\.${extension}\\s*$`, 'i'), '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return clean ? `${clean}.${extension}` : exportFilename(date, extension);
}
