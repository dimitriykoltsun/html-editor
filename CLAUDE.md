# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

An Angular 21 portfolio demo around a hand-built WYSIWYG HTML editor (originally written for an Angular 14 CRM, then extracted and modernized). The editor lives in `src/app/editor/`; the demo shell (page header, prefilled document) lives in `src/app/`.

## Commands

- `npm start` — dev server at http://localhost:4200
- `npm run build` — production build (known warnings: initial bundle budget, editor SCSS budget, CJS `interactjs`, duplicate `case '7'` — all pre-existing/accepted)
- `npm test -- --watch=false` — unit tests (Vitest via `@angular/build:unit-test`, jsdom; `src/test-setup.ts` polyfills `ResizeObserver`)

## Structure

- `src/app/editor/html-editor/` — `HtmlEditorComponent` (`app-html-editor`), the ~5300-line core + 2100-line SCSS
- `src/app/editor/preview/` — `PreviewComponent`, renders current HTML via `SafeHtmlPipe`; `input content`, `output closePrev`
- `src/app/editor/html-editor-dialog/` — MatDialog dialog for the image-URL prompt
- `src/app/editor/click-outside.directive.ts` — own `ClickOutsideDirective` (`(clickOutside)`), replaces the old `ng-click-outside` dependency
- `src/app/editor/safe-html.pipe.ts` — `DomSanitizer.bypassSecurityTrustHtml`, **no sanitization** (acceptable in this demo: no server-provided user data; not production-safe input handling)
- `src/app/` — demo page: `app.ts` (+`app.html`/`app.scss`), `demo-content.ts` (`DEMO_CONTENT` prefill via `[(ngModel)]`)

All components are standalone; DI uses `inject()`.

## Architecture facts that shape any change

- **Editing model is DOM-first, not Angular-first — deliberately.** The editable area is a tree of nested `contenteditable` divs; formatting goes through `document.execCommand` (deprecated but universally supported; replacing it with Selection/Range is out of scope). Component state mirrors the DOM; the source of truth is the DOM itself.
- **`exec(command, value?)` is the single entry point for `execCommand` from the template.** No inline `onclick` attributes remain. When adding a toolbar action, call `exec()` — do not call `document.execCommand` from templates or add new call sites without reason.
- **Signals are used only for toolbar UI state** (24 fields: dropdown visibility, active bold/italic/…, selected font/size/format/paper format, `previewState`). The DOM-manipulating core (generated ids, selection bookkeeping, interactjs wiring) intentionally stays on plain class fields — do not convert it to signals mechanically.
- **Structural content is built from HTML template strings** in the TS (`generateTable`, `generatecol6`, `generateHeaderFooter`, image/video embeds) and inserted with `execCommand('insertHTML')`. Inserted elements get generated ids (`table_resize_<id>`, `imgContainerId-<id>`, `row-<id>-column-N`); later manipulation finds them via id lookups. Editing any generated HTML string usually requires updating the matching finder/handler methods **and** the SCSS class names.
- **`ViewEncapsulation.None`** on the editor: the 2100-line SCSS is global by design — it must style DOM created at runtime via `insertHTML`, which scoped styles wouldn't reach. Class names in TS template strings and in the SCSS must stay in sync.
- **CVA/forms**: `HtmlEditorComponent` implements `ControlValueAccessor` (`NG_VALUE_ACCESSOR`). `writeValue` both sets `content` and syncs it into the editable DOM — NgModel delivers the initial value *after* `ngAfterViewInit` has built the DOM, so skipping the DOM sync loses the prefill. Forms never echo view-originated changes back into `writeValue`, so this cannot loop.
- **interactjs** powers drag/resize of images, videos and layout columns; table column resize is hand-rolled (`resizableGrid`, `.resize-element` grips).
- **Template chips**: `fieldsList` defines draggable field chips (`f__company`, `f__time`, …) inserted as `<span template-var>`/`<span header-var>` markers and resolved by `setInfoInChips` on render/preview.
- **Page emulation**: `paperFormatList` (A4/A3, portrait/landscape) sizes `#edit-wrap` like a printed page (A4 portrait = 21cm), with header/footer regions marked by `.header-marker`/`.footer-marker`.
- **Toolbar positioning override**: in the editor's own SCSS the toolbar (`.html-editor--head`) is `position: fixed` (it filled the viewport in the original app). The demo overrides it to `position: sticky` in `src/styles.scss` — keep that override in mind when touching toolbar layout.
