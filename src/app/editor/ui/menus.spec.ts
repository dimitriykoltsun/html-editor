import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ColorMenuComponent } from './color-menu.component';
import { SelectComponent } from './select.component';

@Component({
  imports: [ColorMenuComponent, SelectComponent],
  template: `
    <p contenteditable="true">some text</p>
    <app-select label="Size" [options]="options" [value]="size()" (picked)="size.set($event)" />
    <app-color-menu label="Fill" none="No fill" [value]="color()" (picked)="color.set($event)" />
  `,
})
class HostComponent {
  options = ['Small', 'Medium', 'Large', 'Largest'].map((label) => ({ value: label.toLowerCase(), label }));
  size = signal('medium');
  color = signal('');
}

describe('меню интерфейса', () => {
  let fixture: ComponentFixture<HostComponent>;
  const find = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
  const click = (el: Element) => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    fixture.detectChanges();
  };
  const key = (name: string) => {
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
    fixture.detectChanges();
  };

  beforeEach(() => {
    fixture = TestBed.createComponent(HostComponent);
    document.body.append(fixture.nativeElement);
    fixture.detectChanges();
  });

  describe('список', () => {
    const active = () => find('[role="option"].on').textContent!.trim();

    it('открывается на текущем значении и управляется с клавиатуры', () => {
      click(find('app-select button'));
      expect(document.activeElement).toBe(find('[role="listbox"]'));
      expect(active()).toBe('Medium');
      key('ArrowDown');
      expect(active()).toBe('Large');
      key('l');
      expect(active()).toBe('Largest');
      key('Enter');
      expect(fixture.componentInstance.size()).toBe('largest');
      expect(find('[role="listbox"]')).toBeNull();
      expect(find('app-select button').textContent).toContain('Largest');
    });

    it('Escape закрывает его без изменений', () => {
      click(find('app-select button'));
      key('End');
      key('Escape');
      expect(find('[role="listbox"]')).toBeNull();
      expect(fixture.componentInstance.size()).toBe('medium');
    });
  });

  describe('цвет', () => {
    const open = () => click(find('app-color-menu button'));
    const named = (name: string) => find(`[role="dialog"] button[aria-label="${name}"]`);
    const text = (label: string) =>
      Array.from(document.querySelectorAll('[role="dialog"] button')).find((el) => el.textContent!.trim() === label)!;

    it('выбирает цвет палитры и убирает его', () => {
      open();
      click(named('Pale blue'));
      expect(fixture.componentInstance.color()).toBe('#e1eefe');
      expect(find('app-color-menu button').getAttribute('aria-label')).toBe('Fill: Pale blue');
      open();
      click(text('No fill'));
      expect(fixture.componentInstance.color()).toBe('');
    });

    it('свой цвет вводится кодом, запоминается и не сбивает выделение в тексте', () => {
      const node = find('p').firstChild!;
      getSelection()!.setBaseAndExtent(node, 0, node, 4);
      open();
      click(text('Custom color'));
      const input = find<HTMLInputElement>('[aria-label="Color code"]');
      const type = (value: string) => {
        input.value = value;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
      };
      input.focus();
      getSelection()!.removeAllRanges();
      type('12');
      expect((text('Apply') as HTMLButtonElement).disabled).toBe(true);
      type('0b6b5e');
      click(text('Apply'));
      expect(fixture.componentInstance.color()).toBe('#0b6b5e');
      expect(getSelection()!.toString()).toBe('some');
      open();
      expect(named('Recent #0b6b5e')).toBeTruthy();
    });

    it('пипетка есть только там, где её умеет браузер', async () => {
      open();
      expect(text('Pick from screen')).toBeUndefined();
      fixture.destroy();

      (window as any).EyeDropper = class {
        open = () => Promise.resolve({ sRGBHex: '#A24E04' });
      };
      try {
        fixture = TestBed.createComponent(HostComponent);
        document.body.append(fixture.nativeElement);
        fixture.detectChanges();
        open();
        click(text('Pick from screen'));
        await fixture.whenStable();
        expect(fixture.componentInstance.color()).toBe('#a24e04');
      } finally {
        delete (window as any).EyeDropper;
      }
    });
  });
});
