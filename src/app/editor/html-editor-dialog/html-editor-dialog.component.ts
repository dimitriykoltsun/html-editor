import { Component, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatDialogModule } from '@angular/material/dialog';
import { DragWindowDirective } from '../ui/drag-window.directive';
import { IconComponent } from '../ui/icon.component';

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024;

@Component({
  selector: 'app-html-editor-dialog',
  templateUrl: './html-editor-dialog.component.html',
  styleUrls: ['./html-editor-dialog.component.scss'],
  imports: [DragWindowDirective, FormsModule, IconComponent, MatDialogModule],
})
export class HtmlEditorDialogComponent {
  imgURL: string = '';
  selectedFile = signal<{ name: string; dataUrl: string } | null>(null);
  fileError = signal('');
  isDragOver = signal(false);

  buttonClick = output<string>();

  /** Загруженный файл приоритетнее URL. */
  get source(): string {
    return this.selectedFile()?.dataUrl || this.imgURL.trim();
  }

  onButtonSave() {
    if (this.source) {
      this.buttonClick.emit(this.source);
    }
  }

  onFileSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) {
      this.readFile(file);
    }
    // повторный выбор того же файла должен снова триггерить change
    input.value = '';
  }

  onDrop(event: DragEvent) {
    event.preventDefault();
    this.isDragOver.set(false);
    const file = event.dataTransfer?.files?.[0];
    if (file) {
      this.readFile(file);
    }
  }

  onDragOver(event: DragEvent) {
    event.preventDefault();
    this.isDragOver.set(true);
  }

  onDragLeave(event: DragEvent) {
    const zone = event.currentTarget as HTMLElement;
    const related = event.relatedTarget as Node | null;
    if (related && zone.contains(related)) {
      return;
    }
    this.isDragOver.set(false);
  }

  clearFile() {
    this.selectedFile.set(null);
    this.fileError.set('');
  }

  private readFile(file: File) {
    if (!file.type.startsWith('image/')) {
      this.fileError.set('Only image files are allowed');
      return;
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      this.fileError.set('File is too large (max 5 MB)');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      this.selectedFile.set({ name: file.name, dataUrl: reader.result as string });
      this.fileError.set('');
    };
    reader.onerror = () => {
      this.fileError.set('Could not read file');
    };
    reader.readAsDataURL(file);
  }
}
