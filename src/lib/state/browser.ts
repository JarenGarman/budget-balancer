/** Access to the browser's storage, checked where it enters the app. */
import { errorName, log } from '../log';

/**
 * The browser's `localStorage` and `sessionStorage`, or `null` when the browser refuses access
 * (reading either property throws a `SecurityError` when site data is blocked). The app then
 * shows a message instead of a blank page, and the refusal is logged by its class name.
 *
 * @throws whatever else reading them throws (a bug).
 */
export function openStorage(
  win: Pick<Window, 'localStorage' | 'sessionStorage'>,
): { storage: Storage; session: Storage } | null {
  try {
    return { storage: win.localStorage, session: win.sessionStorage };
  } catch (error) {
    if (!(error instanceof DOMException)) throw error;
    log('warn', 'storage.unavailable', { errorName: errorName(error) });
    return null;
  }
}
