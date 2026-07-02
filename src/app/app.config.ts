import { ApplicationConfig, provideBrowserGlobalErrorListeners, provideZoneChangeDetection } from '@angular/core';
import { provideRouter } from '@angular/router';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideZoneChangeDetection({ eventCoalescing: true }),
    // HtmlEditorComponent still injects ActivatedRoute (legacy code, unused);
    // without a router provider DI throws NG0201 at runtime. Router removal is Task 3.
    provideRouter([]),
  ]
};
