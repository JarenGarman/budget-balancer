import { flushSync } from 'svelte';
import { toStore } from 'svelte/store';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { loadToken, saveToken } from '../auth/oauth';
import type { Setup } from '../domain/types';
import { defaultSetup } from '../setup/setup-schema';
import {
  emptyPreview,
  loadPreview,
  loadSetup,
  savePreview,
  saveSetup,
  type Preview,
} from '../setup/storage';
import { fullSetup } from '../setup/test-fixtures';
import type { PlanSummary, YnabCategory } from '../ynab/schemas';
import {
  createAppStore,
  LAST_PLAN_KEY,
  PENDING_SHARE_KEY,
  type AppStore,
  type ForgetOrigin,
} from './app.svelte';
import {
  category,
  deferred,
  FakeStorage,
  FakeYnab,
  FailingStorage,
  FullStorage,
  plan,
  unread,
  type Call,
} from './test-fixtures';
import type { Result } from '../result';
import type { YnabError } from '../ynab/client';
import { milli } from '../money';

const NOW = 1_000_000;
const CALLBACK = '#access_token=t&token_type=bearer&expires_in=7200&state=s';

let storage: FakeStorage;
let session: FakeStorage;
let ynab: FakeYnab;
let now: number;

let beginLogin: (() => void) | null;

let announceForget: ((finished: boolean) => void) | undefined;

/** `console.warn`, where the logger writes, captured without printing. */
let warn: MockInstance<typeof console.warn>;

/** Expects `warn` to have received the log entry `event` with exactly `fields`. */
function expectLogged(event: string, fields: Record<string, unknown>): void {
  expect(warn).toHaveBeenCalledWith(expect.objectContaining({ event, fields }));
}

/** How many entries for `event` were written. */
function loggedCount(event: string): number {
  return warn.mock.calls.filter(
    ([entry]: unknown[]) => (entry as { event?: unknown }).event === event,
  ).length;
}

function newStore(): AppStore {
  return createAppStore({
    storage,
    session,
    client: ynab.client,
    now: () => now,
    beginLogin,
    announceForget,
  });
}

/** Saves the login state the callback must match, as `beginLogin` does. */
function loginStarted(): void {
  session.setItem('bb.oauth.state', 's');
}

function callsTo(method: Call['method']): Call[] {
  return ynab.calls.filter((c) => c.method === method);
}

/** A proposed goal of `amount` a month. */
const monthly = (amount: number) =>
  ({ kind: 'repeating', amount: milli(amount), unit: 'month', every: 1 }) as const;

/** The preview with a proposed $`amount`/month goal for category `id`. */
function withAmount(preview: Preview, id: string, amount: number): Preview {
  const proposal = { kind: 'repeating', amount: milli(amount), unit: 'month', every: 1 } as const;
  return { ...preview, proposed: { ...preview.proposed, [id]: proposal } };
}

beforeEach(() => {
  storage = new FakeStorage();
  session = new FakeStorage();
  ynab = new FakeYnab();
  now = NOW;
  beginLogin = () => undefined;
  announceForget = undefined;
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  warn.mockRestore();
});

describe('signing in', () => {
  it('starts signed out with no token and no callback', async () => {
    const store = newStore();
    await store.start('');
    expect(store.phase).toBe('signed-out');
    expect(ynab.calls).toEqual([]);
  });

  it('stores the token from the callback and lists the plans', async () => {
    loginStarted();
    ynab.plans = { ok: true, value: [plan('a'), plan('b')] };
    const store = newStore();
    await store.start(CALLBACK);

    expect(loadToken(session, now)).toEqual({ token: 't', expiresAt: NOW + 7_200_000 });
    expect(session.getItem('bb.oauth.state')).toBeNull();
    expect(callsTo('listPlans')).toHaveLength(1);
    expect(callsTo('listPlans')[0]?.token).toBe('t');
    expect(store.phase).toBe('choosing-plan');
    expect(store.plans.map((p) => p.id)).toEqual(['a', 'b']);
  });

  it('shows the connect screen with the reason when the callback is rejected', async () => {
    session.setItem('bb.oauth.state', 's');
    const store = newStore();
    await store.start('#error=access_denied&state=s');
    expect(store.phase).toBe('signed-out');
    expect(store.error).toEqual({ source: 'auth', reason: 'access_denied' });
    expect(ynab.calls).toEqual([]);
  });

  it('rejects a callback when no login was started in this tab', async () => {
    const store = newStore();
    await store.start(CALLBACK);
    expect(store.error).toEqual({ source: 'auth', reason: 'state_mismatch' });
    expect(loadToken(session, now)).toBeNull();
  });

  it('ignores a fragment that is not an OAuth response and keeps the login state', async () => {
    loginStarted();
    const store = newStore();
    await store.start('#setup=abc');
    expect(store.phase).toBe('signed-out');
    expect(store.error).toBeNull();
    expect(session.getItem('bb.oauth.state')).toBe('s');
  });

  it('resumes with a token saved earlier in this tab', async () => {
    saveToken(session, { token: 'saved', expiresAt: NOW + 1000 });
    ynab.plans = { ok: true, value: [plan('a'), plan('b')] };
    const store = newStore();
    await store.start('');
    expect(callsTo('listPlans')[0]?.token).toBe('saved');
    expect(store.phase).toBe('choosing-plan');
  });

  it('treats a saved token past its expiry as signed out', async () => {
    saveToken(session, { token: 'old', expiresAt: NOW });
    const store = newStore();
    await store.start('');
    expect(store.phase).toBe('signed-out');
    expect(ynab.calls).toEqual([]);
  });
});

describe('choosing a plan', () => {
  it('skips the picker when there is only one plan', async () => {
    loginStarted();
    ynab.plans = { ok: true, value: [plan('only', 'Household')] };
    ynab.categories.set('only', { ok: true, value: [category('c1')] });
    const store = newStore();
    await store.start(CALLBACK);

    expect(store.phase).toBe('ready');
    expect(store.planId).toBe('only');
    expect(store.plan?.name).toBe('Household');
    expect(store.categories.map((c) => c.id)).toEqual(['c1']);
  });

  it('keeps the names of categories YNAB sent malformed', async () => {
    loginStarted();
    ynab.plans = { ok: true, value: [plan('only')] };
    ynab.categories.set('only', { ok: true, value: [category('c1')] });
    ynab.skipped.set('only', [unread('g', 'Groceries'), unread(null, null)]);
    const store = newStore();
    await store.start(CALLBACK);

    expect(store.phase).toBe('ready');
    expect(store.categories.map((c) => c.id)).toEqual(['c1']);
    expect(store.skippedCategories).toEqual([unread('g', 'Groceries'), unread(null, null)]);
  });

  it('forgets the skipped categories of the previous plan', async () => {
    loginStarted();
    ynab.plans = { ok: true, value: [plan('a'), plan('b')] };
    ynab.skipped.set('a', [unread('g', 'Groceries')]);
    ynab.categories.set('b', { ok: false, error: { kind: 'network' } });
    const store = newStore();
    await store.start(CALLBACK);
    await store.choosePlan('a');
    expect(store.skippedCategories).toEqual([unread('g', 'Groceries')]);

    await store.choosePlan('b');
    expect(store.skippedCategories).toEqual([]);
  });

  it('clears the skipped categories when a reload reads them all', async () => {
    loginStarted();
    ynab.plans = { ok: true, value: [plan('only')] };
    ynab.skipped.set('only', [unread('g', 'Groceries')]);
    const store = newStore();
    await store.start(CALLBACK);

    ynab.skipped.delete('only');
    await store.reload();
    expect(store.skippedCategories).toEqual([]);
  });

  it('keeps the skipped categories when a reload fails', async () => {
    loginStarted();
    ynab.plans = { ok: true, value: [plan('only')] };
    ynab.skipped.set('only', [unread('g', 'Groceries')]);
    const store = newStore();
    await store.start(CALLBACK);

    ynab.categories.set('only', { ok: false, error: { kind: 'network' } });
    await store.reload();
    expect(store.phase).toBe('error');
    expect(store.skippedCategories).toEqual([unread('g', 'Groceries')]);
  });

  it('shows the picker with no plans when YNAB has none', async () => {
    loginStarted();
    const store = newStore();
    await store.start(CALLBACK);
    expect(store.phase).toBe('choosing-plan');
    expect(store.plans).toEqual([]);
  });

  it('loads the chosen plan with its saved setup and preview, and remembers it', async () => {
    saveSetup(storage, fullSetup('b'));
    savePreview(storage, 'b', withAmount(emptyPreview(), 'rent', 5000));
    loginStarted();
    ynab.plans = { ok: true, value: [plan('a'), plan('b')] };
    ynab.categories.set('b', { ok: true, value: [category('rent')] });
    const store = newStore();
    await store.start(CALLBACK);
    await store.choosePlan('b');

    expect(store.phase).toBe('ready');
    expect(store.setup).toEqual(fullSetup('b'));
    expect(store.preview.proposed).toEqual({ rent: monthly(5000) });
    expect(storage.getItem(LAST_PLAN_KEY)).toBe('b');
    expect(callsTo('listCategories')[0]?.planId).toBe('b');
  });

  it('opens the last used plan straight away when it still exists', async () => {
    storage.setItem(LAST_PLAN_KEY, 'b');
    loginStarted();
    ynab.plans = { ok: true, value: [plan('a'), plan('b')] };
    const store = newStore();
    await store.start(CALLBACK);
    expect(store.planId).toBe('b');
    expect(store.phase).toBe('ready');
  });

  it('shows the picker when the last used plan is gone', async () => {
    storage.setItem(LAST_PLAN_KEY, 'deleted');
    loginStarted();
    ynab.plans = { ok: true, value: [plan('a'), plan('b')] };
    const store = newStore();
    await store.start(CALLBACK);
    expect(store.phase).toBe('choosing-plan');
    expect(store.planId).toBeNull();
  });

  it('goes back to the picker to switch plans, keeping the loaded plan list', async () => {
    loginStarted();
    ynab.plans = { ok: true, value: [plan('a'), plan('b')] };
    const store = newStore();
    await store.start(CALLBACK);
    await store.choosePlan('a');
    store.switchPlan();
    expect(store.phase).toBe('choosing-plan');
    expect(store.plans).toHaveLength(2);
    expect(callsTo('listPlans')).toHaveLength(1);
  });

  it('cancels the previous plan request and drops its result when switching plans', async () => {
    loginStarted();
    ynab.plans = { ok: true, value: [plan('a'), plan('b')] };
    const slow = deferred<Result<YnabCategory[], YnabError>>();
    ynab.categories.set('a', slow.promise);
    ynab.categories.set('b', { ok: true, value: [category('b1')] });
    const store = newStore();
    await store.start(CALLBACK);

    const first = store.choosePlan('a');
    await store.choosePlan('b');
    expect(callsTo('listCategories')[0]?.signal?.aborted).toBe(true);

    slow.resolve({ ok: false, error: { kind: 'aborted' } });
    await first;
    expect(store.planId).toBe('b');
    expect(store.phase).toBe('ready');
    expect(store.categories.map((c) => c.id)).toEqual(['b1']);
  });

  it('drops a successful result that arrives after switching plans', async () => {
    loginStarted();
    ynab.plans = { ok: true, value: [plan('a'), plan('b')] };
    const slow = deferred<Result<YnabCategory[], YnabError>>();
    ynab.categories.set('a', slow.promise);
    ynab.categories.set('b', { ok: true, value: [category('b1')] });
    const store = newStore();
    await store.start(CALLBACK);

    const first = store.choosePlan('a');
    await store.choosePlan('b');
    slow.resolve({ ok: true, value: [category('a1')] });
    await first;
    expect(store.phase).toBe('ready');
    expect(store.categories.map((c) => c.id)).toEqual(['b1']);
  });

  it('stays on the picker when a result arrives after going back to it', async () => {
    loginStarted();
    ynab.plans = { ok: true, value: [plan('a'), plan('b')] };
    const slow = deferred<Result<YnabCategory[], YnabError>>();
    ynab.categories.set('a', slow.promise);
    const store = newStore();
    await store.start(CALLBACK);

    const opening = store.choosePlan('a');
    store.switchPlan();
    slow.resolve({ ok: true, value: [category('a1')] });
    await opening;
    expect(store.phase).toBe('choosing-plan');
    expect(store.categories).toEqual([]);
  });

  it('starts each plan fresh: problems, preview and categories do not carry over', async () => {
    storage.setItem('bb:setup:a', '{not json');
    savePreview(storage, 'a', withAmount(emptyPreview(), 'x', 1));
    loginStarted();
    ynab.plans = { ok: true, value: [plan('a'), plan('b')] };
    ynab.categories.set('a', { ok: true, value: [category('a1')] });
    const slow = deferred<Result<YnabCategory[], YnabError>>();
    ynab.categories.set('b', slow.promise);
    const store = newStore();
    await store.start(CALLBACK);
    await store.choosePlan('a');

    const opening = store.choosePlan('b');
    expect(store.categories).toEqual([]);
    expect(store.loadProblems).toEqual({ setup: null, preview: null });
    expect(store.preview).toEqual(emptyPreview());
    store.updatePreview((p) => withAmount(p, 'b1', 2));
    expect(loadPreview(storage, 'b').value.proposed).toEqual({ b1: monthly(2) });
    expect(loadPreview(storage, 'a').value.proposed).toEqual({ x: monthly(1) });
    slow.resolve({ ok: true, value: [] });
    await opening;
  });
});

describe('YNAB errors', () => {
  async function readyStore(): Promise<AppStore> {
    loginStarted();
    ynab.plans = { ok: true, value: [plan('a')] };
    const store = newStore();
    await store.start(CALLBACK);
    return store;
  }

  it('keeps the preview and asks to reconnect on 401 during reload (Review Focus 1)', async () => {
    const store = await readyStore();
    store.updatePreview((p) => withAmount(p, 'c1', 42_000));
    ynab.categories.set('a', { ok: false, error: { kind: 'unauthorized' } });
    await store.reload();

    expect(store.phase).toBe('expired');
    expect(store.preview.proposed).toEqual({ c1: monthly(42_000) });
    expect(loadPreview(storage, 'a').value.proposed).toEqual({ c1: monthly(42_000) });
    expect(loadToken(session, now)).toBeNull();
  });

  it('keeps the plan, setup and categories when the connection expires', async () => {
    ynab.categories.set('a', { ok: true, value: [category('c1')] });
    const store = await readyStore();
    store.updateSetup((s) => ({ ...s, shares: { need: 60, want: 20, savings: 20 } }));
    ynab.categories.set('a', { ok: false, error: { kind: 'unauthorized' } });
    await store.reload();
    expect(store.phase).toBe('expired');
    expect(store.planId).toBe('a');
    expect(store.setup?.shares.need).toBe(60);
    expect(store.categories.map((c) => c.id)).toEqual(['c1']);
  });

  it('drops a request still in flight when the token expires', async () => {
    const store = await readyStore();
    const slow = deferred<Result<YnabCategory[], YnabError>>();
    ynab.categories.set('a', slow.promise);
    const loading = store.reload();
    now = NOW + 7_200_000;
    await store.reload();
    expect(store.phase).toBe('expired');

    slow.resolve({ ok: true, value: [category('late')] });
    await loading;
    expect(store.phase).toBe('expired');
    expect(store.categories).toEqual([]);
  });

  it('clears an earlier error when the connection expires or the user switches plans', async () => {
    loginStarted();
    ynab.plans = { ok: true, value: [plan('a'), plan('b')] };
    ynab.categories.set('a', { ok: false, error: { kind: 'network' } });
    const store = newStore();
    await store.start(CALLBACK);
    await store.choosePlan('a');
    expect(store.error).not.toBeNull();
    store.switchPlan();
    expect(store.error).toBeNull();

    await store.choosePlan('a');
    now = NOW + 7_200_000;
    await store.reload();
    expect(store.phase).toBe('expired');
    expect(store.error).toBeNull();
  });

  it('asks to reconnect without a request once the token has expired', async () => {
    const store = await readyStore();
    const before = ynab.calls.length;
    now = NOW + 7_200_000;
    await store.reload();
    expect(store.phase).toBe('expired');
    expect(ynab.calls).toHaveLength(before);
  });

  it('reloads the last plan after reconnecting', async () => {
    const store = await readyStore();
    ynab.plans = { ok: true, value: [plan('z'), plan('a')] };
    ynab.categories.set('a', { ok: false, error: { kind: 'unauthorized' } });
    await store.reload();
    expect(store.phase).toBe('expired');

    // Reconnecting leaves the page for YNAB and comes back to a fresh store.
    ynab.categories.set('a', { ok: true, value: [category('c1')] });
    loginStarted();
    const after = newStore();
    await after.start(CALLBACK);
    expect(after.phase).toBe('ready');
    expect(after.planId).toBe('a');
    expect(after.categories.map((c) => c.id)).toEqual(['c1']);
  });

  it('asks to reconnect when listing plans returns 401', async () => {
    saveToken(session, { token: 't', expiresAt: NOW + 1000 });
    ynab.plans = { ok: false, error: { kind: 'unauthorized' } };
    const store = newStore();
    await store.start('');
    expect(store.phase).toBe('expired');
  });

  it.each<YnabError>([
    { kind: 'network' },
    { kind: 'rate_limited' },
    { kind: 'http', status: 500 },
    { kind: 'invalid_response', detail: 'data.plans' },
  ])('shows an error for $kind and retries the plan list', async (error) => {
    loginStarted();
    ynab.plans = { ok: false, error };
    const store = newStore();
    await store.start(CALLBACK);
    expect(store.phase).toBe('error');
    expect(store.error).toEqual({ source: 'ynab', error });

    ynab.plans = { ok: true, value: [plan('a'), plan('b')] };
    await store.retry();
    expect(store.phase).toBe('choosing-plan');
    expect(store.error).toBeNull();
  });

  it('retries the plan categories after a failed reload', async () => {
    const store = await readyStore();
    ynab.categories.set('a', { ok: false, error: { kind: 'network' } });
    await store.reload();
    expect(store.phase).toBe('error');

    ynab.categories.set('a', { ok: true, value: [category('c2')] });
    await store.retry();
    expect(store.phase).toBe('ready');
    expect(store.categories.map((c) => c.id)).toEqual(['c2']);
  });
});

describe('saving setup and preview', () => {
  async function readyStore(): Promise<AppStore> {
    loginStarted();
    ynab.plans = { ok: true, value: [plan('a')] };
    const store = newStore();
    await store.start(CALLBACK);
    return store;
  }

  it('saves the setup on every change', async () => {
    const store = await readyStore();
    store.updateSetup((s) => ({ ...s, shares: { need: 60, want: 20, savings: 20 } }));
    expect(store.setup?.shares.need).toBe(60);
    expect(loadSetup(storage, 'a').value.shares.need).toBe(60);
  });

  it('saves the preview on every change', async () => {
    const store = await readyStore();
    store.updatePreview((p) => withAmount(p, 'c1', 7000));
    expect(loadPreview(storage, 'a').value.proposed).toEqual({ c1: monthly(7000) });
  });

  it('starts with nothing unsaved', async () => {
    const store = await readyStore();
    store.updatePreview((p) => withAmount(p, 'c1', 1));
    expect(store.unsaved).toEqual({ setup: false, preview: false });
  });

  it('reports a failed save instead of dropping it, and keeps the change in memory', async () => {
    storage = new FullStorage();
    const store = await readyStore();
    store.updatePreview((p) => withAmount(p, 'c1', 1));
    expect(store.unsaved).toEqual({ setup: false, preview: true });
    expect(store.preview.proposed).toEqual({ c1: monthly(1) });
    expectLogged('storage.entry_not_saved', {
      entry: 'preview',
      errorName: 'QuotaExceededError',
    });
    expect(loggedCount('storage.entry_not_saved')).toBe(1);
  });

  it('keeps reporting an unsaved setup until the setup itself is saved', async () => {
    let setupFails = true;
    storage = new FailingStorage((key, op) => op === 'set' && key === 'bb:setup:a' && setupFails);
    const store = await readyStore();
    store.updateSetup((s) => ({ ...s, shares: { need: 60, want: 20, savings: 20 } }));
    store.updatePreview((p) => withAmount(p, 'c1', 1));
    expect(store.unsaved).toEqual({ setup: true, preview: false });
    expectLogged('storage.entry_not_saved', { entry: 'setup', errorName: 'QuotaExceededError' });
    expect(loggedCount('storage.entry_not_saved')).toBe(1);

    setupFails = false;
    store.updateSetup((s) => ({ ...s, shares: { need: 55, want: 25, savings: 20 } }));
    expect(store.unsaved).toEqual({ setup: false, preview: false });
    expect(loggedCount('storage.entry_not_saved')).toBe(1);
  });

  it('does not count a failure to remember the last plan as an unsaved change', async () => {
    storage = new FailingStorage((key, op) => op === 'set' && key === LAST_PLAN_KEY);
    const store = await readyStore();
    expect(store.phase).toBe('ready');
    expect(store.unsaved).toEqual({ setup: false, preview: false });
    expect(warn).toHaveBeenCalledOnce();
    expectLogged('storage.last_plan_not_saved', { errorName: 'QuotaExceededError' });
  });

  it('lets an error from storage that is not a DOMException propagate', async () => {
    storage = new FailingStorage(
      (key, op) => op === 'set' && key === 'bb:preview:a',
      () => new TypeError('bug'),
    );
    const store = await readyStore();
    expect(() => {
      store.updatePreview((p) => withAmount(p, 'c1', 1));
    }).toThrow(TypeError);
    expect(store.unsaved).toEqual({ setup: false, preview: false });
    // A bug reaches the console as the thrown error, not as a log entry.
    expect(warn).not.toHaveBeenCalled();
  });

  it('throws on an invalid setup and changes nothing', async () => {
    const store = await readyStore();
    expect(() => {
      store.updateSetup((s) => ({ ...s, shares: { need: 99, want: 0, savings: 0 } }));
    }).toThrow(RangeError);
    expect(store.setup?.shares.need).toBe(50);
  });

  it('refuses a setup for another plan, so it never saves over that plan', async () => {
    saveSetup(storage, fullSetup('b'));
    const store = await readyStore();
    expect(() => {
      store.updateSetup((s) => ({ ...s, planId: 'b' }));
    }).toThrow(RangeError);
    expect(loadSetup(storage, 'b').value).toEqual(fullSetup('b'));
    expect(store.setup?.planId).toBe('a');
  });

  it('ignores updates before a plan is loaded', async () => {
    const store = newStore();
    await store.start('');
    store.updateSetup(() => defaultSetup('x'));
    store.updatePreview((p) => withAmount(p, 'c1', 1));
    expect(store.setup).toBeNull();
    expect(storage.length).toBe(0);
  });

  describe('when the saved data cannot be used', () => {
    beforeEach(() => {
      storage.setItem('bb:setup:a', '{not json');
      storage.setItem('bb:preview:a', JSON.stringify({ amounts: { c1: -5 } }));
    });

    it('reports the problems and does not save over the entries', async () => {
      const store = await readyStore();
      expect(store.loadProblems).toEqual({ setup: 'corrupt', preview: 'invalid' });

      store.updateSetup((s): Setup => ({ ...s, shares: { need: 60, want: 20, savings: 20 } }));
      store.updatePreview((p) => withAmount(p, 'c1', 1));
      expect(storage.getItem('bb:setup:a')).toBe('{not json');
      expect(store.setup?.shares.need).toBe(60);
      expect(store.preview.proposed).toEqual({ c1: monthly(1) });
    });

    it('reports each entry with a change that is not saved until the user replaces them', async () => {
      const store = await readyStore();
      expect(store.paused).toEqual({ setup: false, preview: false });

      store.updateSetup((s): Setup => ({ ...s, roundingUnit: 10_000 }));
      expect(store.paused).toEqual({ setup: true, preview: false });
      store.updatePreview((p) => withAmount(p, 'c1', 1));
      expect(store.paused).toEqual({ setup: true, preview: true });
      // No save failed: the app did not try to save.
      expect(store.unsaved).toEqual({ setup: false, preview: false });

      store.replaceSavedData();
      expect(store.paused).toEqual({ setup: false, preview: false });
    });

    it('keeps reporting a change that is not saved when the save that replaces the entry fails', async () => {
      const corrupt = storage;
      storage = new FailingStorage((key, op) => op === 'set' && key === 'bb:setup:a');
      for (const [key, value] of corrupt.items) storage.items.set(key, value);
      const store = await readyStore();
      store.updateSetup((s): Setup => ({ ...s, roundingUnit: 10_000 }));
      store.replaceSavedData();
      expect(store.paused).toEqual({ setup: true, preview: false });
      expect(store.unsaved).toEqual({ setup: true, preview: false });
    });

    it('reports nothing for the next plan that opens', async () => {
      const store = await readyStore();
      store.updateSetup((s): Setup => ({ ...s, roundingUnit: 10_000 }));
      expect(store.paused.setup).toBe(true);
      await store.choosePlan('b');
      expect(store.paused).toEqual({ setup: false, preview: false });
    });

    it('still rejects an invalid setup or preview while saving is paused', async () => {
      const store = await readyStore();
      expect(() => {
        store.updateSetup((s) => ({ ...s, shares: { need: 99, want: 0, savings: 0 } }));
      }).toThrow(RangeError);
      expect(() => {
        store.updatePreview((p) => withAmount(p, 'c1', -1));
      }).toThrow(RangeError);
      expect(store.setup?.shares.need).toBe(50);
      expect(store.preview.proposed).toEqual({});
    });

    it('saves over them once the user chooses to replace them', async () => {
      const store = await readyStore();
      store.updatePreview((p) => withAmount(p, 'c1', 1));
      store.replaceSavedData();
      expect(store.loadProblems).toEqual({ setup: null, preview: null });
      expect(loadSetup(storage, 'a')).toEqual({ value: defaultSetup('a'), problem: null });
      expect(loadPreview(storage, 'a').value.proposed).toEqual({ c1: monthly(1) });
    });

    it('clears only the problem whose entry was replaced when the other save fails', async () => {
      const corrupt = storage;
      storage = new FailingStorage((key, op) => op === 'set' && key === 'bb:preview:a');
      for (const [key, value] of corrupt.items) storage.items.set(key, value);
      const store = await readyStore();
      store.replaceSavedData();
      expect(store.loadProblems).toEqual({ setup: null, preview: 'invalid' });
      expect(store.unsaved).toEqual({ setup: false, preview: true });
      expect(loadSetup(storage, 'a').problem).toBeNull();
    });
  });
});

describe('storage failures', () => {
  const blocked = () => new DOMException('blocked', 'SecurityError');

  it('shows a storage error instead of hanging when reading saved data fails', async () => {
    storage = new FailingStorage((_, op) => op === 'get', blocked);
    loginStarted();
    ynab.plans = { ok: true, value: [plan('a')] };
    const store = newStore();
    await store.start(CALLBACK);
    expect(store.phase).toBe('error');
    expect(store.error).toEqual({ source: 'storage' });
    expect(warn).toHaveBeenCalledOnce();
    expectLogged('storage.failed', { errorName: 'SecurityError' });
  });

  it('shows a storage error when the token cannot be saved', async () => {
    loginStarted();
    const consumed = session.getItem('bb.oauth.state');
    session = new FailingStorage((key, op) => op === 'set' && key === 'bb.oauth.token', blocked);
    session.setItem('bb.oauth.state', consumed ?? '');
    const store = newStore();
    await store.start(CALLBACK);
    expect(store.phase).toBe('error');
    expect(store.error).toEqual({ source: 'storage' });
  });

  it('reports any other failure and still rejects, so it reaches the console', async () => {
    storage = new FailingStorage(
      (_, op) => op === 'get',
      () => new TypeError('bug'),
    );
    loginStarted();
    ynab.plans = { ok: true, value: [plan('a')] };
    const store = newStore();
    await expect(store.start(CALLBACK)).rejects.toThrow(TypeError);
    expect(store.phase).toBe('error');
    expect(store.error).toEqual({ source: 'unexpected' });
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('connecting', () => {
  it('starts the login', () => {
    const begin = vi.fn();
    beginLogin = begin;
    const store = newStore();
    expect(store.canConnect).toBe(true);
    store.connect();
    expect(begin).toHaveBeenCalledOnce();
  });

  it('cannot connect when the build has no client ID', () => {
    beginLogin = null;
    const store = newStore();
    expect(store.canConnect).toBe(false);
    store.connect();
    expect(store.phase).toBe('signed-out');
  });

  it('shows a storage error when the login state cannot be saved', () => {
    beginLogin = () => {
      throw new DOMException('blocked', 'SecurityError');
    };
    const store = newStore();
    store.connect();
    expect(store.phase).toBe('error');
    expect(store.error).toEqual({ source: 'storage' });
    expectLogged('storage.failed', { errorName: 'SecurityError' });
  });
});

describe('a setup that waits for an answer', () => {
  it.each<[string, () => FakeStorage]>([
    ['held in sessionStorage', () => new FakeStorage()],
    [
      'that sessionStorage refused',
      () => new FailingStorage((key, op) => key === PENDING_SHARE_KEY && op === 'set'),
    ],
  ])('tells its readers about a link %s', async (_, makeSession) => {
    session = makeSession();
    const store = newStore();
    const seen: boolean[] = [];
    const stop = toStore(() => store.setupWaiting).subscribe((waiting) => seen.push(waiting));
    await store.start('#setup=x');
    flushSync();
    store.forgetDevice();
    flushSync();
    stop();
    expect(seen).toEqual([false, true, false]);
  });
});

describe("deleting this device's data", () => {
  async function openPlan(): Promise<AppStore> {
    saveSetup(storage, fullSetup('a'));
    loginStarted();
    ynab.plans = { ok: true, value: [plan('a')] };
    ynab.categories.set('a', { ok: true, value: [category('c1')] });
    const store = newStore();
    await store.start(CALLBACK);
    expect(store.phase).toBe('ready');
    return store;
  }

  it('removes the token, setup, preview and last plan, and signs out', async () => {
    const store = await openPlan();
    store.updatePreview((p) => withAmount(p, 'c1', 5000));
    session.setItem('bb:pending-share', '#setup=x');
    storage.setItem('not-ours', 'kept');

    store.forgetDevice();

    expect([...storage.items.keys()]).toEqual(['not-ours']);
    expect(session.length).toBe(0);
    expect(store.phase).toBe('signed-out');
    expect(store.error).toBeNull();
    expect(store.forgotten).toBe(true);
    expect(store.planId).toBeNull();
    expect(store.setup).toBeNull();
    expect(store.plans).toEqual([]);
    expect(store.categories).toEqual([]);
    expect(store.preview).toEqual(emptyPreview());
    expect(store.pendingImport).toBeNull();
    expect(store.unsaved).toEqual({ setup: false, preview: false });
  });

  it('tells other tabs, unless the deletion came from another tab', async () => {
    const announce = vi.fn();
    announceForget = announce;
    const store = await openPlan();
    store.forgetDevice('other-tab');
    expect(announce).not.toHaveBeenCalled();
    expect(store.phase).toBe('signed-out');
    expect(session.length).toBe(0);
    store.forgetDevice();
    expect(announce).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('does not say the data is deleted when the other tab could not finish', async () => {
    const announce = vi.fn();
    announceForget = announce;
    const store = await openPlan();
    store.forgetDevice('other-tab-unfinished');
    expect(store.phase).toBe('signed-out');
    expect(session.length).toBe(0);
    expect(storage.length).toBe(0);
    expect(store.forgotten).toBe(false);
    expect(announce).not.toHaveBeenCalled();
  });

  describe.each([
    ['the browser refuses', () => new DOMException('blocked', 'SecurityError')],
    ['a storage throws a bug', () => new TypeError('bug')],
  ])('when it does not finish because %s', (_, failure) => {
    /** Deletes from `origin` while `localStorage` fails; a bug's rethrow is tested on its own. */
    async function failToForget(origin?: ForgetOrigin): Promise<AppStore> {
      const store = await openPlan();
      storage.removeItem = () => {
        throw failure();
      };
      try {
        store.forgetDevice(origin);
      } catch (error) {
        if (!(error instanceof TypeError)) throw error;
      }
      expect(store.phase).toBe('error');
      return store;
    }

    it('still tells the other tabs, once, that it did not finish', async () => {
      const announce = vi.fn();
      announceForget = announce;
      await failToForget();
      expect(announce).toHaveBeenCalledExactlyOnceWith(false);
    });

    it('does not tell them when the deletion came from another tab', async () => {
      const announce = vi.fn();
      announceForget = announce;
      await failToForget('other-tab');
      expect(announce).not.toHaveBeenCalled();
    });
  });

  it('forgets a share link held only in memory', async () => {
    session = new FailingStorage((key, op) => op === 'set' && key === 'bb:pending-share');
    loginStarted();
    ynab.plans = { ok: true, value: [plan('a')] };
    ynab.categories.set('a', { ok: true, value: [category('c1')] });
    const store = newStore();
    await store.start(CALLBACK);
    await store.openShareLink('#setup=held-link');
    await store.dismissImport();
    await store.openShareLink('#setup=held-link');
    store.forgetDevice();

    loginStarted();
    await store.start(CALLBACK);
    expect(store.phase).toBe('ready');
    expect(store.pendingImport).toBeNull();
  });

  it('cancels a request in flight and drops its result', async () => {
    loginStarted();
    const slow = deferred<Result<PlanSummary[], YnabError>>();
    ynab.plans = slow.promise;
    const store = newStore();
    const started = store.start(CALLBACK);

    store.forgetDevice();
    expect(callsTo('listPlans')[0]?.signal?.aborted).toBe(true);

    slow.resolve({ ok: true, value: [plan('a')] });
    await started;
    expect(store.phase).toBe('signed-out');
    expect(store.plans).toEqual([]);
  });

  it('removes the sign-in first and says the deletion did not finish when the browser refuses', async () => {
    const store = await openPlan();
    storage.removeItem = () => {
      throw new DOMException('blocked', 'SecurityError');
    };
    store.forgetDevice();
    expect(session.length).toBe(0);
    expect(storage.getItem('bb:setup:a')).not.toBeNull();
    expect(store.phase).toBe('error');
    expect(store.error).toEqual({ source: 'forget' });
    expect(store.forgotten).toBe(false);
    expect(store.planId).toBeNull();
    expect(warn).toHaveBeenCalledOnce();
    expectLogged('storage.forget_failed', { errorName: 'SecurityError' });
  });

  it('logs each refusal when both storages refuse', async () => {
    const store = await openPlan();
    session.removeItem = () => {
      throw new DOMException('blocked', 'SecurityError');
    };
    storage.removeItem = () => {
      throw new DOMException('gone', 'InvalidStateError');
    };
    store.forgetDevice();
    expect(store.error).toEqual({ source: 'forget' });
    expect(warn).toHaveBeenCalledTimes(2);
    expectLogged('storage.forget_failed', { errorName: 'SecurityError' });
    expectLogged('storage.forget_failed', { errorName: 'InvalidStateError' });
  });

  it('rethrows an error that is not a storage refusal, and offers the deletion again', async () => {
    const store = await openPlan();
    storage.removeItem = () => {
      throw new TypeError('bug');
    };
    expect(() => {
      store.forgetDevice();
    }).toThrow(TypeError);
    expect(store.phase).toBe('error');
    expect(store.error).toEqual({ source: 'forget' });
    expect(store.forgotten).toBe(false);
    expect(warn).not.toHaveBeenCalled();
  });

  it('rethrows a bug when the deletion came from another tab too', async () => {
    const store = await openPlan();
    storage.removeItem = () => {
      throw new TypeError('bug');
    };
    expect(() => {
      store.forgetDevice('other-tab');
    }).toThrow(TypeError);
  });

  it('rethrows a bug from one storage and logs the refusal from the other', async () => {
    const store = await openPlan();
    session.removeItem = () => {
      throw new DOMException('blocked', 'SecurityError');
    };
    storage.removeItem = () => {
      throw new TypeError('bug');
    };
    expect(() => {
      store.forgetDevice();
    }).toThrow(TypeError);
    expect(store.phase).toBe('error');
    expect(store.error).toEqual({ source: 'forget' });
    expect(warn).toHaveBeenCalledOnce();
    expectLogged('storage.forget_failed', { errorName: 'SecurityError' });
  });

  it('clears the deleted notice when the user connects again', async () => {
    const store = await openPlan();
    store.forgetDevice();
    store.connect();
    expect(store.forgotten).toBe(false);
  });
});
