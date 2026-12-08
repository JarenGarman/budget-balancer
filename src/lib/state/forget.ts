/** Deleting this app's data from the browser (spec §5.11, privacy policy). */

/** Every key this app writes starts with `bb.` (OAuth) or `bb:` (setup, preview, plan, link). */
const APP_KEY = /^bb[.:]/;

/**
 * Removes every key of this app from each storage, and nothing else, so other data on the same
 * origin is left alone. Every storage is tried even when one fails, so pass the one that matters
 * most (the token's) first.
 *
 * @throws the first error a storage threw (a `DOMException` when site storage is blocked), once
 * all have been tried; keys removed before a failure stay removed.
 */
export function forgetAppData(storages: readonly Storage[]): void {
  const failures: unknown[] = [];
  for (const storage of storages) {
    try {
      forgetFrom(storage);
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length > 0) throw failures[0];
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
