import { Component } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HtmlEditorComponent } from './editor/html-editor/html-editor.component';
import { DEMO_CONTENT } from './demo-content';

@Component({
  selector: 'app-root',
  imports: [FormsModule, HtmlEditorComponent],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  content = DEMO_CONTENT;
}
