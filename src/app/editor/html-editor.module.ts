import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { HtmlEditorComponent } from './html-editor/html-editor.component';
import { HtmlEditorDialogComponent } from './html-editor-dialog/html-editor-dialog.component';
import { PreviewComponent } from './preview/preview.component';
import { SafeHtmlPipe } from './safe-html.pipe';
import { ClickOutsideDirective } from './click-outside.directive';

@NgModule({
  declarations: [
    HtmlEditorComponent,
    HtmlEditorDialogComponent,
    PreviewComponent,
    SafeHtmlPipe,
  ],
  imports: [
    CommonModule,
    FormsModule,
    ClickOutsideDirective,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
  ],
  exports: [HtmlEditorComponent],
})
export class HtmlEditorModule {}
