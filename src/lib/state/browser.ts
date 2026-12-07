/** Access to the browser's storage, checked where it enters the app. */

/**
 * The browser's `localStorage` and `sessionStorage`, or `null` when the browser refuses access
 * (reading either property throws a `SecurityError` when site data is blocked). The app then
 * shows a message instead of a blank page.
 *
 * @throws whatever else reading them throws (a bug).
 */
export function openStorage(
  win: Pick<Window, 'localStorage' | 'sessionStorage'>,
): { storage: Storage; session: Storage } | null {
  try {
    return { storage: win.localStorage, session: win.sessionStorage };
  } catch (error) {
    if (error instanceof DOMException) return null;
    throw error;
  }
}
