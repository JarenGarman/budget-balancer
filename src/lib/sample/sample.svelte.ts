/**
 * The sample plan that a visitor can open with no YNAB account (spec §5.1, ADR 0025).
 *
 * The sample has a store of its own. That store never gets the storage of the browser, so it cannot read or
 * change a saved setup, a saved preview or a token.
 */
import { saveToken } from '../auth/oauth';
import { createAppStore, type AppStore } from '../state/app.svelte';
import { createSampleClient } from './client';
import { MemoryStorage } from './memory-storage';

/**
 * What the store reads in place of a token, because it loads no plan without one. It stays in memory, and
 * the client of the sample does not use it. It never expires.
 */
const NO_TOKEN = { token: 'sample', expiresAt: Number.MAX_SAFE_INTEGER };

/** The sample plan: open or closed. */
export class Sample {
  /** The store of the open sample, or `null` while the sample is closed. */
  store = $state.raw<AppStore | null>(null);

  readonly #now: () => number;

  /** @param now - The current time in epoch milliseconds. */
  constructor(now: () => number) {
    this.#now = now;
  }

  /**
   * Opens the sample with no item sorted. It shows only after its plan has loaded.
   *
   * @throws an error that is a bug. The sample then opens and shows that something went wrong.
   */
  async open(): Promise<void> {
    const session = new MemoryStorage();
    saveToken(session, NO_TOKEN);
    const store = createAppStore({
      storage: new MemoryStorage(),
      session,
      client: () => createSampleClient(this.#now),
      now: this.#now,
      beginLogin: null,
    });
    try {
      await store.start('');
    } finally {
      // After a bug, the store has an error. The screen must show it, or the button would do nothing.
      this.store = store;
    }
  }

  /** Closes the sample. Its answers are lost. */
  leave(): void {
    this.store = null;
  }
}
