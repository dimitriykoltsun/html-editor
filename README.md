# HTML Editor

A hand-built WYSIWYG document editor on Angular 21 — no editor libraries under the hood.
Originally written for a production CRM (Angular 14), then extracted and modernized
(standalone components, signals, new control flow) as a portfolio project.

![screenshot](docs/screenshot.png)

## Features

- Rich text formatting: paragraph styles, fonts, sizes, colors, alignment, lists
- Table constructor with mouse-resizable columns
- Multi-column page layouts, headers and footers
- Image and video embedding with drag-resize (interactjs)
- Draggable data chips (company, date/time, user, ...) resolved on render
- A4 page emulation, live preview
- Integrates with Angular forms via `ControlValueAccessor` (`[(ngModel)]`)

## Tech notes

- The editing core is intentionally DOM-first: `contenteditable` +
  `document.execCommand`. The API is deprecated but still supported by every
  browser; replacing it with Selection/Range is out of scope of this port.
- Editor content is rendered without sanitization (`SafeHtmlPipe`) — fine for a
  demo without server-provided user data, not for production input.

## Run

```bash
npm install
npm start   # http://localhost:4200
```
