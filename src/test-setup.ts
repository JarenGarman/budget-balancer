/**
 * Vitest setup. jsdom has no layout, so it has no `ResizeObserver`; Svelte's size bindings
 * (`bind:offsetHeight`) need one. This stand-in never reports a size, which is all jsdom could
 * measure anyway. Layout is checked in the Playwright tests.
 */
class NoLayoutResizeObserver implements ResizeObserver {
  observe(): void {
    // jsdom has no layout to observe.
  }
  unobserve(): void {
    // Nothing is observed.
  }
  disconnect(): void {
    // Nothing is observed.
  }
}

// The DOM types declare it always present, so check at run time.
if (!('ResizeObserver' in globalThis)) globalThis.ResizeObserver = NoLayoutResizeObserver;
