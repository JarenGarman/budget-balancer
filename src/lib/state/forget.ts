/** Deleting this app's data from the browser (spec §5.11, privacy policy). */
import { errorName, log } from '../log';

/** Every key this app writes starts with `bb.` (OAuth) or `bb:` (setup, preview, plan, link). */
const APP_KEY = /^bb[.:]/;

/**
 * Removes every key of this app from each storage, and nothing else, so other data on the same
 * origin is left alone. Every storage is tried even when one fails, so pass the one that matters
 * most (the token's) first. Each refusal (`DOMException`) is logged by its class name, so a bug that
 * is thrown in its place does not hide it.
 *
 * @throws once all have been tried, the first error a storage threw that is not a `DOMException`
 * (a bug), so a storage refusal cannot hide it; otherwise the first `DOMException` (the browser
 * refused: storage blocked or full). Keys removed before a failure stay removed.
 */
export function forgetAppData(storages: readonly Storage[]): void {
  const failures: unknown[] = [];
  for (const storage of storages) {
    try {
      forgetFrom(storage);
    } catch (error) {
      failures.push(error);
      if (error instanceof DOMException) {
        log('warn', 'storage.forget_failed', { errorName: errorName(error) });
      }
    }
  }
  if (failures.length === 0) return;
  // An index, not `find`: a storage can throw `undefined`, and that is a bug too.
  const bug = failures.findIndex((failure) => !(failure instanceof DOMException));
  throw failures[bug === -1 ? 0 : bug];
}

function forgetFrom(storage: Storage): void {
  // Collect first: removing a key shifts the indexes `key(i)` reads.
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key !== null && APP_KEY.test(key)) keys.push(key);
  }
  for (const key of keys) storage.removeItem(key);
}
