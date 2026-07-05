import {
  Component,
  ElementRef,
  effect,
  input,
  output,
  viewChild,
} from '@angular/core';
import {
  PAGE_PADDING_PX,
  PageOrientation,
  PaperFormat,
  computePageMetrics,
} from '../pagination/page-metrics';
import { BlockBox, computePages } from '../pagination/paginate';

@Component({
  selector: 'app-preview',
  templateUrl: './preview.component.html',
  styleUrls: ['./preview.component.scss'],
})
export class PreviewComponent {
  content = input<string>('');
  paperFormat = input.required<PaperFormat>();
  orientation = input<PageOrientation>('portrait');
  closePrev = output<void>();

  private measureHost = viewChild<ElementRef<HTMLElement>>('measureHost');
  private pagesHost = viewChild<ElementRef<HTMLElement>>('pagesHost');

  constructor() {
    effect(() => {
      // Зависимости: контент, формат, ориентация и появление view.
      this.content();
      this.paperFormat();
      this.orientation();
      this.buildPages();
    });
  }

  back() {
    this.closePrev.emit();
  }

  private buildPages() {
    const measure = this.measureHost()?.nativeElement;
    const pagesHost = this.pagesHost()?.nativeElement;
    if (!measure || !pagesHost) {
      return;
    }

    // 1. Отрендерить контент в скрытом измерителе шириной с контентную область.
    let metrics = computePageMetrics(this.paperFormat(), this.orientation(), 0, 0);
    measure.style.width = `${metrics.pageWidthPx - 2 * PAGE_PADDING_PX}px`;
    measure.innerHTML = this.content();

    // 2. Извлечь мастера header/footer и пересчитать метрики с их высотами.
    const header = measure.querySelector<HTMLElement>('#html-editor--header-block');
    const footer = measure.querySelector<HTMLElement>('#html-editor--footer-block');
    metrics = computePageMetrics(
      this.paperFormat(),
      this.orientation(),
      header?.getBoundingClientRect().height ?? 0,
      footer?.getBoundingClientRect().height ?? 0
    );
    header?.remove();
    footer?.remove();

    // 3. Контент редактора может быть обёрнут в .html-editor--inside-container.
    const root =
      measure.querySelector<HTMLElement>('.html-editor--inside-container') ??
      measure;
    const children = (Array.from(root.children) as HTMLElement[]).filter(
      (el) => el.getAttribute('type') !== 'break'
    );
    const rootTop = root.getBoundingClientRect().top;
    const blocks: BlockBox[] = children.map((el) => {
      const rect = el.getBoundingClientRect();
      // margin-top включается в бокс: первый блок листа рендерит его целиком
      // (page-content — BFC), в отличие от схлопнутого сплошного потока.
      const marginTop = parseFloat(getComputedStyle(el).marginTop) || 0;
      return { top: rect.top - rootTop - marginTop, height: rect.height + marginTop };
    });

    // 4. Разложить блоки по листам.
    const pages = computePages(blocks, metrics);
    pagesHost.innerHTML = '';
    for (const slice of pages) {
      const page = document.createElement('div');
      page.className = 'preview-page';
      page.style.width = `${metrics.pageWidthPx}px`;
      page.style.height = `${metrics.pageHeightPx}px`;
      if (header) {
        page.appendChild(this.cloneStatic(header));
      }
      const body = document.createElement('div');
      body.className = 'preview-page-content';
      for (let i = slice.startIndex; i <= slice.endIndex; i++) {
        body.appendChild(children[i]); // перемещает узел из измерителя
      }
      page.appendChild(body);
      if (footer) {
        const footerClone = this.cloneStatic(footer);
        footerClone.classList.add('preview-page-footer');
        page.appendChild(footerClone);
      }
      pagesHost.appendChild(page);
    }
    measure.innerHTML = '';

    // 5. Номера страниц: маркеры чипа f__page и legacy-блок «N/M»
    // (.pageNumber-wrap из панели колонтитула).
    const pageEls = Array.from(pagesHost.querySelectorAll('.preview-page'));
    pageEls.forEach((pageEl, index) => {
      pageEl.querySelectorAll('[data-page-number]').forEach((marker) => {
        marker.textContent = `${index + 1} / ${pageEls.length}`;
      });
      pageEl.querySelectorAll('.pageNumber').forEach((marker) => {
        marker.textContent = String(index + 1);
      });
      pageEl.querySelectorAll('.totalPages').forEach((marker) => {
        marker.textContent = String(pageEls.length);
      });
    });
  }

  private cloneStatic(master: HTMLElement): HTMLElement {
    const clone = master.cloneNode(true) as HTMLElement;
    clone.removeAttribute('id');
    clone.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
    clone
      .querySelectorAll('[contenteditable]')
      .forEach((el) => el.setAttribute('contenteditable', 'false'));
    clone
      .querySelectorAll('.header-marker, .footer-marker')
      .forEach((el) => el.remove());
    return clone;
  }
}
