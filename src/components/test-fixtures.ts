/** Test helpers for components. Not imported by app code. */
import { saveToken } from '../lib/auth/oauth';
import { DEFAULT_CATEGORY_SETUP, type CategoryRow } from '../lib/domain/categorize';
import { createAppStore, type AppStore } from '../lib/state/app.svelte';
import { FakeStorage, FakeYnab, plan } from '../lib/state/test-fixtures';
import { fireEvent } from '@testing-library/svelte';
import { onTestFinished, vi } from 'vitest';
import { milli } from '../lib/money';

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

/** A category row with a $60/week goal, untagged and with default settings, unless overridden. */
export function goalRow(overrides: Partial<CategoryRow> = {}): CategoryRow {
  return {
    id: 'c1',
    name: 'Groceries',
    ynabGroup: 'Everyday',
    goal: { kind: 'repeating', amount: milli(60_000), unit: 'week', every: 1, snoozed: false },
    monthly: milli(260_000),
    setup: { ...DEFAULT_CATEGORY_SETUP },
    place: 'untagged',
    ...overrides,
  };
}

/** Whether `element` is in a part that takes no input. Reads the property: jsdom has no attribute. */
export function isInert(element: Element): boolean {
  for (let e: Element | null = element; e !== null; e = e.parentElement) {
    if (e instanceof HTMLElement && e.inert) return true;
  }
  return false;
}

/** Types `text` into a field and commits it, as leaving the field does. */
export async function commitText(input: HTMLElement, text: string): Promise<void> {
  await fireEvent.input(input, { target: { value: text } });
  await fireEvent.change(input);
}

/**
 * Collects errors thrown by event handlers for the rest of the test, instead of letting jsdom
 * report them. Returns a reader for the errors caught so far.
 */
export function catchUncaught(): () => unknown[] {
  const errors: unknown[] = [];
  const listener = (event: ErrorEvent): void => {
    event.preventDefault();
    errors.push(event.error);
  };
  window.addEventListener('error', listener);
  onTestFinished(() => {
    window.removeEventListener('error', listener);
  });
  return () => errors;
}
