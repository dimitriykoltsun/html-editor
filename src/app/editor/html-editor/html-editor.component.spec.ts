import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HtmlEditorComponent } from './html-editor.component';

describe('HtmlEditorComponent', () => {
  let fixture: ComponentFixture<HtmlEditorComponent>;
  let component: HtmlEditorComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HtmlEditorComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(HtmlEditorComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('creates the editor', () => {
    expect(component).toBeTruthy();
  });

  it('writeValue stores the value without emitting', () => {
    let emitted: unknown;
    component.registerOnChange((v: unknown) => (emitted = v));
    component.writeValue('<p>Hi</p>');
    expect(component.content).toBe('<p>Hi</p>');
    expect(emitted).toBeUndefined();
  });

  it('writeValue(null) resets to empty string', () => {
    component.writeValue(null);
    expect(component.content).toBe('');
  });

  it('typing propagates content to the registered onChange', () => {
    let emitted: unknown;
    component.registerOnChange((v: unknown) => (emitted = v));
    const inside: HTMLElement = fixture.nativeElement.querySelector(
      '.html-editor--inside-container'
    );
    inside.innerHTML = '<p>typed</p>';
    inside.dispatchEvent(new Event('input', { bubbles: true }));
    expect(emitted).toBe('<p>typed</p>');
  });
});
