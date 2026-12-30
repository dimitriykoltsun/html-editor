import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { vi } from 'vitest';
import { HtmlEditorDialogComponent } from './html-editor-dialog.component';

function makeImageFile(name = 'pic.png', type = 'image/png'): File {
  return new File([new Uint8Array([137, 80, 78, 71])], name, { type });
}

function selectEvent(file: File): Event {
  return { target: { files: [file], value: '' } } as unknown as Event;
}

describe('HtmlEditorDialogComponent', () => {
  let fixture: ComponentFixture<HtmlEditorDialogComponent>;
  let component: HtmlEditorDialogComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HtmlEditorDialogComponent],
    }).compileComponents();
    fixture = TestBed.createComponent(HtmlEditorDialogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('выбор валидного файла даёт data:image-URL, Save эмитит его', async () => {
    component.onFileSelected(selectEvent(makeImageFile()));
    await vi.waitFor(() => {
      if (!component.selectedFile()) throw new Error('file not read yet');
    });
    expect(component.selectedFile()!.name).toBe('pic.png');
    expect(component.selectedFile()!.dataUrl.startsWith('data:image/png')).toBe(true);

    let emitted = '';
    component.buttonClick.subscribe((v) => (emitted = v));
    component.imgURL = 'https://example.com/ignored.png';
    component.onButtonSave();
    expect(emitted).toBe(component.selectedFile()!.dataUrl); // файл приоритетнее URL
  });

  it('не-изображение отклоняется с ошибкой', () => {
    const pdf = new File([new Uint8Array([1])], 'doc.pdf', { type: 'application/pdf' });
    component.onFileSelected(selectEvent(pdf));
    expect(component.fileError()).toBe('Only image files are allowed');
    expect(component.selectedFile()).toBeNull();
  });

  it('файл больше 5 МБ отклоняется с ошибкой', () => {
    const big = makeImageFile('big.png');
    Object.defineProperty(big, 'size', { value: 5 * 1024 * 1024 + 1 });
    component.onFileSelected(selectEvent(big));
    expect(component.fileError()).toBe('File is too large (max 5 MB)');
    expect(component.selectedFile()).toBeNull();
  });

  it('drop берёт первый файл', async () => {
    const drop = {
      preventDefault: () => {},
      dataTransfer: { files: [makeImageFile('a.png'), makeImageFile('b.png')] },
    } as unknown as DragEvent;
    component.onDrop(drop);
    await vi.waitFor(() => {
      if (!component.selectedFile()) throw new Error('file not read yet');
    });
    expect(component.selectedFile()!.name).toBe('a.png');
    expect(component.isDragOver()).toBe(false);
  });

  it('onDragLeave в дочерний элемент дропзоны не гасит isDragOver', () => {
    const zone = document.createElement('div');
    const child = document.createElement('span');
    zone.appendChild(child);
    component.isDragOver.set(true);
    component.onDragLeave({ currentTarget: zone, relatedTarget: child } as unknown as DragEvent);
    expect(component.isDragOver()).toBe(true);
  });

  it('onDragLeave за пределы дропзоны гасит isDragOver', () => {
    const zone = document.createElement('div');
    const outside = document.createElement('span');
    component.isDragOver.set(true);
    component.onDragLeave({ currentTarget: zone, relatedTarget: outside } as unknown as DragEvent);
    expect(component.isDragOver()).toBe(false);
  });

  it('clearFile возвращает приоритет URL', async () => {
    component.onFileSelected(selectEvent(makeImageFile()));
    await vi.waitFor(() => {
      if (!component.selectedFile()) throw new Error('file not read yet');
    });
    component.clearFile();
    expect(component.selectedFile()).toBeNull();
    expect(component.fileError()).toBe('');

    let emitted = '';
    component.buttonClick.subscribe((v) => (emitted = v));
    component.imgURL = 'https://example.com/x.png';
    component.onButtonSave();
    expect(emitted).toBe('https://example.com/x.png');
  });

  it('клик по пустой области дропзоны (не по label "browse") открывает выбор файла', () => {
    const dropzone: HTMLElement = fixture.nativeElement.querySelector('.upload-dropzone');
    const input: HTMLInputElement = fixture.nativeElement.querySelector('.upload-input');
    const clickSpy = vi.spyOn(input, 'click').mockImplementation(() => {});
    dropzone.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });

  it('клик по label "browse" не открывает выбор файла дважды', () => {
    const label: HTMLElement = fixture.nativeElement.querySelector('.upload-browse');
    const input: HTMLInputElement = fixture.nativeElement.querySelector('.upload-input');
    const clickSpy = vi.spyOn(input, 'click').mockImplementation(() => {});
    label.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(clickSpy).not.toHaveBeenCalled(); // клик перехвачен до всплытия к дропзоне
  });

  it('клик по кнопке очистки не открывает выбор файла повторно', async () => {
    component.onFileSelected(selectEvent(makeImageFile()));
    await vi.waitFor(() => {
      if (!component.selectedFile()) throw new Error('file not read yet');
    });
    fixture.detectChanges();

    const input: HTMLInputElement = fixture.nativeElement.querySelector('.upload-input');
    const clickSpy = vi.spyOn(input, 'click').mockImplementation(() => {});
    const clearBtn: HTMLElement = fixture.nativeElement.querySelector('.upload-clear');
    clearBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(component.selectedFile()).toBeNull();
    expect(clickSpy).not.toHaveBeenCalled();
  });

  it('URL-путь без файла работает как раньше', () => {
    let emitted = '';
    component.buttonClick.subscribe((v) => (emitted = v));
    component.imgURL = 'https://example.com/img.png';
    component.onButtonSave();
    expect(emitted).toBe('https://example.com/img.png');
  });

  it('без адреса и файла Save недоступен и ничего не отправляет', () => {
    const emitted: string[] = [];
    const ref = TestBed.inject(MatDialog).open(HtmlEditorDialogComponent);
    ref.componentInstance.buttonClick.subscribe((v) => emitted.push(v));
    ref.componentInstance.imgURL = '  ';
    ref.componentInstance.onButtonSave();
    ref.componentRef!.changeDetectorRef.detectChanges();
    const buttons = document.querySelectorAll<HTMLButtonElement>(
      'mat-dialog-container footer button'
    );
    expect(buttons[0].disabled).toBe(true);
    buttons[1].click();
    expect(emitted).toEqual([]);
  });
});
