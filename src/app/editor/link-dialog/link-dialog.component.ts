import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { DragWindowDirective } from '../ui/drag-window.directive';
import { IconComponent } from '../ui/icon.component';

export interface LinkDialogData {
  text: string;
  url: string;
  /** Правится существующая ссылка: её можно удалить. */
  editing: boolean;
}

export type LinkDialogResult = { text: string; url: string } | 'remove' | undefined;

/** Адрес для `href`; null — пустой или с небезопасной схемой. */
export function normalizeUrl(value: string): string | null {
  // Браузер выбрасывает управляющие символы: «java\nscript:» стало бы схемой.
  const url = value.replace(/[\u0000-\u001f]/g, '').trim();
  if (!url) {
    return null;
  }
  if (/^(https?:|mailto:|tel:|#|\/)/i.test(url)) {
    return url;
  }
  if (/^[^\s/:@]+@[^\s/:@]+$/.test(url)) {
    return `mailto:${url}`;
  }
  // «host:8080» — порт, а не схема.
  return /^[a-z][a-z\d+.-]*:(?!\d)/i.test(url) ? null : `https://${url}`;
}

@Component({
  selector: 'app-link-dialog',
  templateUrl: './link-dialog.component.html',
  imports: [DragWindowDirective, FormsModule, IconComponent, MatDialogModule],
})
export class LinkDialogComponent {
  protected readonly data = inject<LinkDialogData>(MAT_DIALOG_DATA);
  private readonly dialogRef =
    inject<MatDialogRef<LinkDialogComponent, LinkDialogResult>>(MatDialogRef);

  readonly text = signal(this.data.text);
  readonly url = signal(this.data.url);
  protected readonly href = computed(() => normalizeUrl(this.url()));

  save(): void {
    const url = this.href();
    if (url) {
      this.dialogRef.close({ text: this.text().trim() || this.url().trim(), url });
    }
  }

  protected remove(): void {
    this.dialogRef.close('remove');
  }
}
