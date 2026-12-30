import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { vi } from 'vitest';
import { LinkDialogComponent, LinkDialogData, normalizeUrl } from './link-dialog.component';

describe('normalizeUrl', () => {
  it.each([
    ['example.com', 'https://example.com'],
    [' https://example.com/a?b=1 ', 'https://example.com/a?b=1'],
    ['localhost:4200/x', 'https://localhost:4200/x'],
    ['mail@example.com', 'mailto:mail@example.com'],
    ['tel:+100', 'tel:+100'],
    ['#part', '#part'],
    ['/page', '/page'],
  ])('%s → %s', (value, expected) => expect(normalizeUrl(value)).toBe(expected));

  it.each(['', '  ', 'javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'java\nscript:alert(1)', 'data:text/html,x'])(
    'отклоняет %j',
    (value) => expect(normalizeUrl(value)).toBeNull()
  );
});

describe('LinkDialogComponent', () => {
  const close = vi.fn();
  const create = (data: LinkDialogData) => {
    close.mockClear();
    TestBed.configureTestingModule({
      imports: [LinkDialogComponent],
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: MatDialogRef, useValue: { close } },
      ],
    });
    const fixture = TestBed.createComponent(LinkDialogComponent);
    fixture.detectChanges();
    return fixture;
  };

  it('без текста подставляет адрес', () => {
    const { componentInstance } = create({ text: '', url: '', editing: false });
    componentInstance.url.set('example.com');
    componentInstance.save();
    expect(close).toHaveBeenCalledWith({ text: 'example.com', url: 'https://example.com' });
  });

  it('не закрывается с недопустимым адресом', () => {
    const { componentInstance } = create({ text: 'a', url: '', editing: false });
    componentInstance.url.set('javascript:alert(1)');
    componentInstance.save();
    expect(close).not.toHaveBeenCalled();
  });

  it('кнопка удаления есть только у существующей ссылки', () => {
    expect(create({ text: 'a', url: '', editing: false }).nativeElement.textContent).not.toContain('Remove');
    TestBed.resetTestingModule();
    expect(create({ text: 'a', url: 'https://a.b', editing: true }).nativeElement.textContent).toContain('Remove');
  });
});
