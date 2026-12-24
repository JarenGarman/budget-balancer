/** Keeps a focused control clear of the parts that stay in view while the page scrolls. */

/** Gap kept between such a part and a control that is scrolled out from under it, in pixels. */
export const FOCUS_GAP = 8;

/**
 * Scrolls `target` out from under `dock`, a panel at the bottom of the screen (WCAG 2.2 SC 2.4.11).
 * Does nothing if the panel does not cover it.
 */
export function scrollAbove(target: Element, dock: Element): void {
  const under = target.getBoundingClientRect().bottom - dock.getBoundingClientRect().top;
  if (under > 0) window.scrollBy(0, under + FOCUS_GAP);
}

/**
 * Scrolls `target` out from under the part that is pinned to the top of the screen and ends at `edge`,
 * in pixels from the top (WCAG 2.2 SC 2.4.11). Does nothing if that part does not cover it.
 */
export function scrollBelow(target: Element, edge: number): void {
  const under = edge - target.getBoundingClientRect().top;
  if (under > 0) window.scrollBy(0, -under - FOCUS_GAP);
}
