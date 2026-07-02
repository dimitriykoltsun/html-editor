import { Component } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HtmlEditorModule } from './editor/html-editor.module';

@Component({
  selector: 'app-root',
  imports: [FormsModule, HtmlEditorModule],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  content = '<p>Hello from the ported editor</p>';
}
