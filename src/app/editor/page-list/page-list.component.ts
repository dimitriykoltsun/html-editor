import { Component, input, output } from '@angular/core';
import { SketchShape } from '../pagination/page-sketch';

/** Миниатюры листов слева от документа. */
@Component({
  selector: 'app-page-list',
  template: `
    <nav aria-label="Pages">
      @for (shapes of pages(); track $index) {
        <button
          type="button"
          [attr.aria-label]="'Page ' + ($index + 1)"
          [attr.aria-current]="$index === current() ? 'page' : null"
          (click)="picked.emit($index)"
        >
          <span class="sheet" [style.aspect-ratio]="ratio()">
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              @for (shape of shapes; track $index) {
                <rect
                  [attr.class]="shape.kind"
                  [attr.x]="shape.x"
                  [attr.y]="shape.kind === 'text' ? shape.y + shape.height * 0.25 : shape.y"
                  [attr.width]="shape.width"
                  [attr.height]="shape.kind === 'text' ? shape.height * 0.5 : shape.height"
                />
              }
            </svg>
          </span>
          {{ $index + 1 }}
        </button>
      }
    </nav>
  `,
  styleUrl: './page-list.component.scss',
})
export class PageListComponent {
  pages = input.required<SketchShape[][]>();
  current = input(0);
  /** Ширина листа к высоте. */
  ratio = input(21 / 29.7);
  picked = output<number>();
}
