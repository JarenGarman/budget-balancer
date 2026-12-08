/** Deleting this app's data from the browser (spec §5.11, privacy policy). */

/** Every key this app writes starts with `bb.` (OAuth) or `bb:` (setup, preview, plan, link). */
const APP_KEY = /^bb[.:]/;

/**
 * Removes every key of this app from each storage, and nothing else, so other data on the same
 * origin is left alone.
 *
 * @throws whatever the storage throws (a `DOMException` when site storage is blocked); keys
 * removed before the failure stay removed.
 */
export function forgetAppData(storages: readonly Storage[]): void {
  for (const storage of storages) {
    // Collect first: removing a key shifts the indexes `key(i)` reads.
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key !== null && APP_KEY.test(key)) keys.push(key);
    }
    for (const key of keys) storage.removeItem(key);
  }
}
