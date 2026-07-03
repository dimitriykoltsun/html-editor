import { Component, input, output } from '@angular/core';
import { SafeHtmlPipe } from '../safe-html.pipe';

@Component({
  selector: 'app-preview',
  templateUrl: './preview.component.html',
  styleUrls: ['./preview.component.scss'],
  imports: [SafeHtmlPipe],
})
export class PreviewComponent {
  content = input<string>('');
  closePrev = output<void>();

  back() {
    this.closePrev.emit();
  }
}
