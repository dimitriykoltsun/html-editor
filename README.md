# HTML Editor

[![CI](https://github.com/dimitriykoltsun/html-editor/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/dimitriykoltsun/html-editor/actions/workflows/ci.yml)

A document editor for the browser, built by hand with Angular 21. It shows real A4 and A3
pages while you type and saves the result as PDF or Word. No editor library is used.

**[Open the live demo](https://dimitriykoltsun.github.io/html-editor/)**

![The editor with a two-page document: page thumbnails, a table being edited and the settings panel](docs/screenshots/editor.png)

## Features

- **Text:** paragraph styles, fonts, sizes, text and highlight colors, alignment, lists, links
- **Tables:** column resizing with the mouse, merged and split cells, fills, borders, header row
- **Columns:** five layouts, from two equal columns to a wide middle one
- **Images:** from a file up to 5 MB or a web address, drag to resize
- **Pages:** A4 or A3, portrait or landscape, headers, footers, page numbers, manual page breaks
- **Fields:** placeholders such as date, user or page number that the preview fills in
- **Forms:** works with `[(ngModel)]` and reactive forms through `ControlValueAccessor`

### Pages while you type

Long paragraphs, lists and tables continue on the next sheet, and a table repeats its header
row there. The preview uses the same page layout code, so its pages break in the same places.

![The joint between two pages, with a footer above it and a header below](docs/screenshots/pages.png)

### PDF and Word export

The PDF repeats the preview page by page and keeps the text selectable. The Word file is a
real `.docx` with editable tables, headers and footers. Both are created in the browser, and
the export code loads only when it is needed.

![The export window with a choice of PDF or Word and a file name](docs/screenshots/export.png)

### Phone

On a narrow screen the page becomes plain flowing text, the toolbar moves to the bottom and
the settings open as a sheet.

<img src="docs/screenshots/phone.png" width="300" alt="The editor on a phone with a table selected">

## Run it

```bash
npm install
npm start                      # http://localhost:4200
npm test -- --watch=false      # unit tests
npm run build
```

Use the editor in a template:

```html
<app-html-editor [(ngModel)]="content" />
```

## How it works

**The DOM is the source of truth.** The page is a tree of `contenteditable` elements, and
formatting goes through `document.execCommand`. That API is deprecated, but browsers still
support it, and it keeps the native undo history. Angular signals hold only the interface
state: menus, panels and active buttons.

**One way in, one way out.** HTML enters and leaves the editor through
[`document-html.ts`](src/app/editor/document/document-html.ts), which removes handles, menus
and page separators. A `MutationObserver` updates the form value after any change.

**Page breaks are not in the text.** The editor measures lines, list items and table rows,
decides where each page ends, and makes room with generated CSS. The separators are drawn in a
layer beside the text, so Backspace and undo never touch them.

**Exports read the rendered page.** The PDF writer takes the position of every line from the
browser and draws it with jsPDF. The Word writer builds the document XML itself and packs it
with fflate.

| Folder in `src/app/editor` | What is inside |
|---|---|
| `html-editor/` | The editor component and its styles |
| `document/` | Cleaning, saving and opening documents |
| `pagination/` | Page sizes, page breaks and thumbnails |
| `export/` | PDF and Word writers |
| `table/` | Merging cells, resizing columns, cell formatting |
| `settings-panel/`, `object-bar/`, `ui/` | Panels, menus and shared controls |

## Limitations

- HTML is not sanitized. Clean it on the server before you open documents from other people.
- Fields show sample values, because the demo has no data source.
- In a PDF, characters missing from Roboto and Manrope, such as emoji, become images.
- Paper size and orientation are not saved with the document yet.

## Built with

Angular 21, Angular Material (dialogs), interactjs (dragging and resizing), jsPDF, fflate and
Vitest. The Roboto and Manrope fonts come with their licenses in [`public/fonts`](public/fonts).
