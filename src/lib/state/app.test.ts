import { beforeEach, describe, expect, it } from 'vitest';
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
import type { YnabCategory } from '../ynab/schemas';
import { createAppStore, LAST_PLAN_KEY, type AppStore } from './app.svelte';
import {
  category,
  deferred,
  FakeStorage,
  FakeYnab,
  FullStorage,
  plan,
  type Call,
} from './test-fixtures';
import type { Result } from '../result';
import type { YnabError } from '../ynab/client';

const NOW = 1_000_000;
const CALLBACK = '#access_token=t&token_type=bearer&expires_in=7200&state=s';

let storage: FakeStorage;
let session: FakeStorage;
let ynab: FakeYnab;
let now: number;

function newStore(): AppStore {
  return createAppStore({ storage, session, client: ynab.client, now: () => now });
}

/** Saves the login state the callback must match, as `beginLogin` does. */
function loginStarted(): void {
  session.setItem('bb.oauth.state', 's');
}

function callsTo(method: Call['method']): Call[] {
  return ynab.calls.filter((c) => c.method === method);
}

function withAmount(preview: Preview, id: string, amount: number): Preview {
  return { ...preview, amounts: { ...preview.amounts, [id]: amount } };
}

beforeEach(() => {
  storage = new FakeStorage();
  session = new FakeStorage();
  ynab = new FakeYnab();
  now = NOW;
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
    expect(store.preview.amounts).toEqual({ rent: 5000 });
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
    expect(store.preview.amounts).toEqual({ c1: 42_000 });
    expect(loadPreview(storage, 'a').value.amounts).toEqual({ c1: 42_000 });
    expect(loadToken(session, now)).toBeNull();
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
    expect(loadPreview(storage, 'a').value.amounts).toEqual({ c1: 7000 });
  });

  it('starts with no failed save', async () => {
    const store = await readyStore();
    store.updatePreview((p) => withAmount(p, 'c1', 1));
    expect(store.saveFailed).toBe(false);
  });

  it('reports a failed save instead of dropping it, and keeps the change in memory', async () => {
    storage = new FullStorage();
    const store = await readyStore();
    store.updatePreview((p) => withAmount(p, 'c1', 1));
    expect(store.saveFailed).toBe(true);
    expect(store.preview.amounts).toEqual({ c1: 1 });
  });

  it('throws on an invalid setup rather than reporting it as a storage failure', async () => {
    const store = await readyStore();
    expect(() => {
      store.updateSetup((s) => ({ ...s, shares: { need: 99, want: 0, savings: 0 } }));
    }).toThrow(RangeError);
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
      expect(store.preview.amounts).toEqual({ c1: 1 });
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
      expect(store.preview.amounts).toEqual({});
    });

    it('saves over them once the user chooses to replace them', async () => {
      const store = await readyStore();
      store.updatePreview((p) => withAmount(p, 'c1', 1));
      store.replaceSavedData();
      expect(store.loadProblems).toEqual({ setup: null, preview: null });
      expect(loadSetup(storage, 'a')).toEqual({ value: defaultSetup('a'), problem: null });
      expect(loadPreview(storage, 'a').value.amounts).toEqual({ c1: 1 });
    });
  });
});
