import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PaperFormat } from '../pagination/page-metrics';
import { PreviewComponent } from './preview.component';

const A4: PaperFormat = { title: 'Format A4', name: 'A4', portrait: 21, landscape: 29.7 };

describe('PreviewComponent', () => {
  let fixture: ComponentFixture<PreviewComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PreviewComponent],
    }).compileComponents();
    fixture = TestBed.createComponent(PreviewComponent);
    fixture.componentRef.setInput('paperFormat', A4);
  });

  function render(content: string): HTMLElement {
    fixture.componentRef.setInput('content', content);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('раскладывает контент по листам (jsdom: высоты 0 → один лист)', () => {
    const el = render('<p>a</p><p>b</p>');
    const pages = el.querySelectorAll('.preview-page');
    expect(pages.length).toBe(1);
    expect(pages[0].querySelector('.preview-page-content')?.textContent).toContain('a');
    expect(pages[0].querySelector('.preview-page-content')?.textContent).toContain('b');
  });

  it('клонирует header и footer на лист и снимает id', () => {
    const el = render(
      '<div class="html-editor--header-block" id="html-editor--header-block">H</div>' +
        '<p>body</p>' +
        '<div class="html-editor--footer-block" id="html-editor--footer-block">F</div>'
    );
    const page = el.querySelector('.preview-page')!;
    expect(page.querySelector('.html-editor--header-block')).toBeTruthy();
    expect(page.querySelector('.preview-page-footer')).toBeTruthy();
    expect(page.querySelector('#html-editor--header-block')).toBeNull();
    expect(page.querySelector('#html-editor--footer-block')).toBeNull();
  });

  it('заполняет маркеры [data-page-number] значением "N / M"', () => {
    const el = render(
      '<div class="html-editor--footer-block" id="html-editor--footer-block">' +
        '<span data-page-number>1</span></div><p>body</p>'
    );
    expect(el.querySelector('[data-page-number]')?.textContent).toBe('1 / 1');
  });

  it('заполняет legacy-блок .pageNumber/.totalPages реальными числами', () => {
    const el = render(
      '<div class="html-editor--footer-block" id="html-editor--footer-block">' +
        '<div class="pageNumber-wrap"><span class="pageNumber">1</span>/' +
        '<span class="totalPages">-</span></div></div><p>body</p>'
    );
    expect(el.querySelector('.pageNumber')?.textContent).toBe('1');
    expect(el.querySelector('.totalPages')?.textContent).toBe('1');
  });

  it('разворачивает контент из .html-editor--inside-container и игнорирует служебный break-div', () => {
    const el = render(
      '<div type="break" contenteditable="false"></div>' +
        '<div class="html-editor--inside-container"><p>wrapped</p></div>'
    );
    expect(
      el.querySelector('.preview-page-content')?.textContent
    ).toContain('wrapped');
  });

  it('эмитит rendered после построения страниц', () => {
    let count = 0;
    fixture.componentInstance.rendered.subscribe(() => count++);
    render('<p>a</p>');
    expect(count).toBe(1);
  });
});
