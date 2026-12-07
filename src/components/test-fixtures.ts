/** Test helpers for components. Not imported by app code. */
import { saveToken } from '../lib/auth/oauth';
import { createAppStore, type AppStore } from '../lib/state/app.svelte';
import { FakeStorage, FakeYnab, plan } from '../lib/state/test-fixtures';
import { vi } from 'vitest';

/**
 * Stubs `matchMedia` (jsdom has none) so that `(min-width: 768px)` matches only when `wide`.
 * Call `vi.unstubAllGlobals()` after the test.
 */
export function stubViewport(wide: boolean): void {
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: wide && media.includes('min-width: 768px'),
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  }));
}

/** Fakes behind a store, so a test can steer YNAB and read storage. */
export interface StoreRig {
  store: AppStore;
  /** The login the store's `connect()` starts. */
  beginLogin: ReturnType<typeof vi.fn>;
  ynab: FakeYnab;
  storage: FakeStorage;
  session: FakeStorage;
}

/**
 * A store with a valid token saved and the given plans in YNAB, not yet started. Pass `storage`
 * to make its saves fail.
 */
export function storeRig(
  planNames: string[] = ['Household'],
  storage: FakeStorage = new FakeStorage(),
): StoreRig {
  const session = new FakeStorage();
  const ynab = new FakeYnab();
  ynab.plans = { ok: true, value: planNames.map((name, i) => plan(`p${String(i + 1)}`, name)) };
  saveToken(session, { token: 't', expiresAt: Date.now() + 3_600_000 });
  const beginLogin = vi.fn();
  const store = createAppStore({
    storage,
    session,
    client: ynab.client,
    now: () => Date.now(),
    beginLogin,
  });
  return { store, beginLogin, ynab, storage, session };
}
