/**
 * Makes answer buttons ignore input for a moment after an answer. The next item opens where the last
 * one was, so the second tap of a double tap would answer it too.
 */

export interface TapGuard {
  /** Whether the buttons take input now. Reactive. */
  readonly ready: boolean;
  /** Ignores input from now until the wait is over. */
  start(): void;
}

/** @param wait - How long the buttons ignore input, in milliseconds. */
export function createTapGuard(wait = 200): TapGuard {
  let ready = $state(true);
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    get ready() {
      return ready;
    },
    start() {
      ready = false;
      clearTimeout(timer);
      timer = setTimeout(() => {
        ready = true;
      }, wait);
    },
  };
}
