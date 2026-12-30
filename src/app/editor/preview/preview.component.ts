import {
  Component,
  DestroyRef,
  ElementRef,
  effect,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';
import { splitIntoPages } from '../pagination/page-fragments';
import { PageLayout, wrapLooseText } from '../pagination/page-layout';
import {
  PAGE_GAP_PX,
  PAGE_PADDING_PX,
  PageOrientation,
  PaperFormat,
  computePageMetrics,
} from '../pagination/page-metrics';

/** Дольше картинку не ждём: превью важнее одной незагрузившейся. */
const IMAGE_TIMEOUT_MS = 5000;

function unsplit(root: HTMLElement): DocumentFragment {
  const content = document.createDocumentFragment();
  content.append(...Array.from(root.childNodes));
  return content;
}

@Component({
  selector: 'app-preview',
  templateUrl: './preview.component.html',
  styleUrls: ['./preview.component.scss'],
})
export class PreviewComponent {
  content = input<string>('');
  paperFormat = input.required<PaperFormat>();
  orientation = input<PageOrientation>('portrait');
  /** false — весь текст одним листом: на страницы его поделит Word. */
  paged = input(true);
  closePrev = output<void>();
  /** Эмитится после каждой успешной раскладки страниц (для авто-печати). */
  rendered = output<void>();

  private measureHost = viewChild<ElementRef<HTMLElement>>('measureHost');
  private pagesHost = viewChild<ElementRef<HTMLElement>>('pagesHost');

  private readonly pageLayout = new PageLayout('.preview-measure [data-page-flow]');
  private build = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.build++;
      this.pageLayout.destroy();
    });
    effect(() => {
      // Зависимости: контент, формат, ориентация и появление view.
      this.content();
      this.paperFormat();
      this.orientation();
      this.paged();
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
    const build = ++this.build;

    // 1. Отрендерить контент в скрытом измерителе шириной с контентную область.
    const { pageWidthPx } = computePageMetrics(this.paperFormat(), this.orientation(), 0, 0);
    measure.style.width = `${pageWidthPx - 2 * PAGE_PADDING_PX}px`;
    measure.innerHTML = this.content();

    // 2. Высота картинок известна только после загрузки.
    const loading = Array.from(measure.querySelectorAll('img')).filter(
      (img) => img.getAttribute('src') && !img.complete
    );
    if (!loading.length) {
      this.renderPages(measure, pagesHost);
      return;
    }
    const settled = loading.map(
      (img) =>
        new Promise<void>((resolve) => {
          img.onload = img.onerror = () => resolve();
        })
    );
    const timeout = new Promise<void>((resolve) => setTimeout(resolve, IMAGE_TIMEOUT_MS));
    Promise.race([Promise.all(settled), timeout]).then(() => {
      if (build === this.build) {
        this.renderPages(measure, pagesHost);
      }
    });
  }

  private renderPages(measure: HTMLElement, pagesHost: HTMLElement) {
    // 3. Извлечь мастера header/footer: их высота уменьшает место под текст.
    const header = measure.querySelector<HTMLElement>('#html-editor--header-block');
    const footer = measure.querySelector<HTMLElement>('#html-editor--footer-block');
    const metrics = computePageMetrics(
      this.paperFormat(),
      this.orientation(),
      header?.offsetHeight ?? 0,
      footer?.offsetHeight ?? 0
    );
    header?.remove();
    footer?.remove();

    // 4. Разложить текст по листам так же, как редактор, и разрезать по стыкам.
    // Контент редактора может быть обёрнут в .html-editor--inside-container.
    const root =
      measure.querySelector<HTMLElement>('.html-editor--inside-container') ??
      measure.appendChild(document.createElement('div'));
    if (root.parentElement === measure && !root.classList.length) {
      root.append(...Array.from(measure.childNodes).filter((node) => node !== root));
    }
    root.querySelectorAll(':scope > [type="break"]').forEach((el) => el.remove());
    wrapLooseText(root);
    root.setAttribute('data-page-flow', '');
    const geometry = {
      contentHeight: metrics.contentHeightPx,
      pitch: metrics.pageHeightPx + PAGE_GAP_PX,
    };
    const contents = this.paged()
      ? splitIntoPages(root, this.pageLayout.update(root, geometry), geometry)
      : [unsplit(root)];

    pagesHost.innerHTML = '';
    for (const content of contents) {
      const page = document.createElement('div');
      page.className = 'preview-page';
      page.style.width = `${metrics.pageWidthPx}px`;
      if (this.paged()) {
        page.style.height = `${metrics.pageHeightPx}px`;
      }
      if (header) {
        page.appendChild(this.cloneStatic(header));
      }
      const body = document.createElement('div');
      body.className = 'preview-page-content';
      body.appendChild(content);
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

    this.rendered.emit();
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
