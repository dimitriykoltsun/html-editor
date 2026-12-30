import { downloadBlob, exportFilename, safeFilename } from './download';

describe('exportFilename', () => {
  it('строит имя файла с датой и ведущими нулями', () => {
    expect(exportFilename(new Date(2026, 6, 5), 'docx')).toBe('document-2026-07-05.docx');
  });
});

describe('downloadBlob', () => {
  it('создаёт object URL, кликает по ссылке и освобождает URL', () => {
    const originalCreate = URL.createObjectURL;
    const originalRevoke = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:fake');
    URL.revokeObjectURL = vi.fn();
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});
    try {
      downloadBlob(new Blob(['x']), 'document-2026-07-05.docx');
      expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:fake');
    } finally {
      URL.createObjectURL = originalCreate;
      URL.revokeObjectURL = originalRevoke;
      clickSpy.mockRestore();
    }
  });
});

describe('safeFilename', () => {
  it('добавляет расширение и убирает символы, запрещённые в именах', () => {
    expect(safeFilename(' Plan: v1/2? ', 'pdf')).toBe('Plan v1 2.pdf');
    expect(safeFilename('план.PDF', 'pdf')).toBe('план.pdf');
  });

  it('пустое имя заменяет именем с датой', () => {
    expect(safeFilename(' / ', 'docx', new Date(2026, 6, 5))).toBe('document-2026-07-05.docx');
  });
});
