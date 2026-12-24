/**
 * Ignores input for a moment after a screen opens where another one was: a step of the flow, or the
 * main screen after it. Without it, the second tap of a double tap would act on the new screen too.
 */

export interface TapGuard {
  /** Whether the screen takes input now. Reactive. */
  readonly ready: boolean;
  /** Ignores input from now until the wait is over. */
  start(): void;
}

/** @param wait - How long the screen ignores input, in milliseconds. */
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

/** The browser clicks a button on each repeated keydown of Enter. Space clicks on release. */
export function ignoreHeldEnter(event: KeyboardEvent): void {
  if (event.repeat && event.key === 'Enter') event.preventDefault();
}
