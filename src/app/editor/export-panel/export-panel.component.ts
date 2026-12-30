import { AfterViewInit, Component, ElementRef, inject, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { exportFilename } from '../export/download';
import { IconComponent } from '../ui/icon.component';

export type ExportKind = 'pdf' | 'docx';

export interface ExportRequest {
  kind: ExportKind;
  name: string;
}

@Component({
  selector: 'app-export-panel',
  templateUrl: './export-panel.component.html',
  styleUrl: './export-panel.component.scss',
  imports: [FormsModule, IconComponent],
})
export class ExportPanelComponent implements AfterViewInit {
  private host: ElementRef<HTMLElement> = inject(ElementRef);

  download = output<ExportRequest>();
  print = output<void>();
  closed = output<void>();

  protected readonly formats: { kind: ExportKind; name: string; hint: string }[] = [
    { kind: 'pdf', name: 'PDF', hint: 'The same pages you see here, with selectable text' },
    { kind: 'docx', name: 'Word', hint: 'Editable, with real headers, footers and tables' },
  ];
  protected kind = signal<ExportKind>('pdf');
  protected name = signal(exportFilename(new Date(), 'pdf').replace(/\.pdf$/, ''));

  ngAfterViewInit() {
    this.host.nativeElement.querySelector('input')?.focus();
  }

  protected submit() {
    this.download.emit({ kind: this.kind(), name: this.name() });
  }
}
