// jsdom не знает queryCommandValue, а тулбар читает его при каждой смене выделения.
(document as any).queryCommandValue ??= () => '';

// jsdom (used by the Vitest-based unit-test runner) does not implement
// ResizeObserver. HtmlEditorComponent's ngAfterViewInit() creates one
// unconditionally, so without this polyfill every test that renders the
// component throws `ReferenceError: ResizeObserver is not defined`.
if (typeof globalThis.ResizeObserver === 'undefined') {
  class ResizeObserverPolyfill {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  }

  (globalThis as any).ResizeObserver = ResizeObserverPolyfill;
}
