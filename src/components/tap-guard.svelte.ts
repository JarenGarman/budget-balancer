/**
 * Ignores input for a moment after a press changes what is under the finger: a step of the flow opens,
 * the main screen comes back, or a question opens or closes. Without it, the second tap of a double tap
 * would act on what is there now. `App.svelte` also starts one after each press, for the links only.
 */

export interface TapGuard {
  /** Whether the guarded part takes input now. Reactive. */
  readonly ready: boolean;
  /** Ignores input from now until the wait is over. */
  start(): void;
}

/** @param wait - How long the guarded part ignores input, in milliseconds. */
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
