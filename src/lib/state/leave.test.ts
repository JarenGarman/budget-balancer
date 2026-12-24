/**
 * The store knows whether there are changes that are not saved, and asks before "Switch plan" or
 * "Reconnect YNAB" drops them.
 */
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { saveToken } from '../auth/oauth';
import { loadSetup } from '../setup/storage';
import { createAppStore, LAST_PLAN_KEY, type AppStore, type Leave } from './app.svelte';
import { category, deferred, FailingStorage, FakeStorage, FakeYnab, plan } from './test-fixtures';
import type { Result } from '../result';
import type { YnabError } from '../ynab/client';
import type { YnabCategory } from '../ynab/schemas';

const NOW = 1_000_000;

/** Whether `localStorage` refuses to save the setup and the preview. */
let full: boolean;
let storage: FakeStorage;
let session: FakeStorage;
let ynab: FakeYnab;
let beginLogin: ReturnType<typeof vi.fn<() => void>>;
let warn: MockInstance<typeof console.warn>;

beforeEach(() => {
  full = false;
  storage = new FailingStorage((key, op) => op === 'set' && key !== LAST_PLAN_KEY && full);
  storage.setItem(LAST_PLAN_KEY, 'a');
  session = new FakeStorage();
  saveToken(session, { token: 't', expiresAt: NOW + 7_200_000 });
  ynab = new FakeYnab();
  ynab.plans = { ok: true, value: [plan('a'), plan('b')] };
  ynab.categories.set('a', { ok: true, value: [category('c1')] });
  beginLogin = vi.fn<() => void>();
  // Each refused save writes a log entry, which app.test.ts checks.
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  warn.mockRestore();
});

/** A store with plan `a` open. */
async function openPlan(): Promise<AppStore> {
  const store = createAppStore({
    storage,
    session,
    client: ynab.client,
    now: () => NOW,
    beginLogin,
  });
  await store.start('');
  expect(store.planId).toBe('a');
  return store;
}

/** Rounds goals to $10, which is not the default. */
function changeSetup(store: AppStore): void {
  store.updateSetup((s) => ({ ...s, roundingUnit: 10_000 }));
}

function changePreview(store: AppStore): void {
  store.updatePreview((p) => ({ ...p, handEdited: ['c1'] }));
}

/** A store with plan `a` open and a setup change that `localStorage` refused. */
async function openWithRefusedChange(): Promise<AppStore> {
  const store = await openPlan();
  full = true;
  changeSetup(store);
  expect(store.unsaved.setup).toBe(true);
  return store;
}

interface Action {
  leave: Leave;
  act: (store: AppStore) => void;
  /** Whether the app did the action. */
  left: (store: AppStore) => boolean;
}

const actions: Action[] = [
  {
    leave: 'switch-plan',
    act: (store) => {
      store.switchPlan();
    },
    left: (store) => store.phase === 'choosing-plan',
  },
  {
    leave: 'reconnect',
    act: (store) => {
      store.connect();
    },
    left: () => beginLogin.mock.calls.length > 0,
  },
];

const causes: [string, string, (store: AppStore) => void][] = [
  ['a setup change that the browser refused', '', changeSetup],
  ['a preview change that the browser refused', '', changePreview],
  ['a setup change that waits for "Replace saved data"', 'bb:setup:a', changeSetup],
  ['a preview change that waits for "Replace saved data"', 'bb:preview:a', changePreview],
];

describe.each(actions)('$leave', ({ leave, act, left }) => {
  it('does not ask when all changes are saved', async () => {
    const store = await openPlan();
    changeSetup(store);
    changePreview(store);
    act(store);
    expect(store.leaving).toBeNull();
    expect(left(store)).toBe(true);
  });

  it.each(causes)('asks first when there is %s', async (_, damaged, change) => {
    if (damaged !== '') storage.setItem(damaged, '{not json');
    const store = await openPlan();
    full = damaged === '';
    change(store);
    const { setup, preview, phase } = store;

    act(store);

    expect(store.leaving).toBe(leave);
    expect(left(store)).toBe(false);
    expect(store.phase).toBe(phase);
    expect(store.setup).toBe(setup);
    expect(store.preview).toBe(preview);
  });

  it('keeps the changes when the user stays', async () => {
    const store = await openWithRefusedChange();
    act(store);
    store.stay();
    expect(store.leaving).toBeNull();
    expect(left(store)).toBe(false);
    expect(store.phase).toBe('ready');
    expect(store.setup?.roundingUnit).toBe(10_000);
    expect(store.unsaved.setup).toBe(true);
  });

  it('continues when the user confirms', async () => {
    const store = await openWithRefusedChange();
    act(store);
    store.confirmLeave();
    expect(store.leaving).toBeNull();
    expect(left(store)).toBe(true);
  });

  it('stops asking when the changes are saved in the meantime', async () => {
    const store = await openWithRefusedChange();
    act(store);
    full = false;
    changeSetup(store);
    expect(store.leaving).toBeNull();
    expect(left(store)).toBe(false);

    // The next refused change must not bring the old question back.
    full = true;
    changeSetup(store);
    expect(store.leaving).toBeNull();
  });

  it('keeps asking while one of two changes is not saved', async () => {
    const store = await openWithRefusedChange();
    changePreview(store);
    act(store);
    full = false;
    changePreview(store);
    expect(store.unsaved).toEqual({ setup: true, preview: false });
    expect(store.leaving).toBe(leave);
  });

  it('stops asking when "Replace saved data" saves the changes', async () => {
    storage.setItem('bb:setup:a', '{not json');
    const store = await openPlan();
    changeSetup(store);
    act(store);
    expect(store.leaving).toBe(leave);
    store.replaceSavedData();
    expect(store.leaving).toBeNull();
    expect(left(store)).toBe(false);
    expect(loadSetup(storage, 'a').value.roundingUnit).toBe(10_000);
  });

  it('stops asking when another tab deletes the data', async () => {
    const store = await openWithRefusedChange();
    act(store);
    store.forgetDevice('other-tab');
    expect(store.leaving).toBeNull();
  });
});

it('drops the changes only when a plan opens after the user confirms', async () => {
  const store = await openWithRefusedChange();
  store.switchPlan();
  store.confirmLeave();
  await store.choosePlan('a');
  expect(store.setup?.roundingUnit).toBe(1000);
  expect(store.unsaved).toEqual({ setup: false, preview: false });
});

it('does not cancel a request in flight until the user confirms', async () => {
  const store = await openWithRefusedChange();
  const slow = deferred<Result<YnabCategory[], YnabError>>();
  ynab.categories.set('a', slow.promise);
  const loading = store.reload();

  store.switchPlan();
  expect(ynab.calls.at(-1)?.signal?.aborted).toBe(false);
  store.confirmLeave();
  expect(ynab.calls.at(-1)?.signal?.aborted).toBe(true);

  slow.resolve({ ok: true, value: [] });
  await loading;
  expect(store.phase).toBe('choosing-plan');
});

it('asks about the last action that the user chose', async () => {
  const store = await openWithRefusedChange();
  store.connect();
  store.switchPlan();
  expect(store.leaving).toBe('switch-plan');
  store.confirmLeave();
  expect(store.phase).toBe('choosing-plan');
  expect(beginLogin).not.toHaveBeenCalled();
});

it('keeps the changes when the login cannot start', async () => {
  beginLogin.mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError');
  });
  const store = await openWithRefusedChange();
  store.connect();
  store.confirmLeave();
  expect(store.error).toEqual({ source: 'storage' });
  expect(store.setup?.roundingUnit).toBe(10_000);
  expect(store.unsaved.setup).toBe(true);
});

it('does nothing to confirm when it does not ask', async () => {
  const store = await openWithRefusedChange();
  store.confirmLeave();
  expect(store.phase).toBe('ready');
  expect(beginLogin).not.toHaveBeenCalled();
});

it('does not ask to reconnect when the build has no client ID', async () => {
  const store = createAppStore({
    storage,
    session,
    client: ynab.client,
    now: () => NOW,
    beginLogin: null,
  });
  await store.start('');
  full = true;
  changeSetup(store);
  store.connect();
  expect(store.leaving).toBeNull();
});

describe('hasUnsavedChanges', () => {
  it('is false when all changes are saved', async () => {
    const store = await openPlan();
    changeSetup(store);
    changePreview(store);
    expect(store.hasUnsavedChanges).toBe(false);
  });

  it.each(causes)('is true when there is %s', async (_, damaged, change) => {
    if (damaged !== '') storage.setItem(damaged, '{not json');
    const store = await openPlan();
    full = damaged === '';
    expect(store.hasUnsavedChanges).toBe(false);
    change(store);
    expect(store.hasUnsavedChanges).toBe(true);
  });

  it('is false again when the changes are saved', async () => {
    const store = await openWithRefusedChange();
    full = false;
    changeSetup(store);
    expect(store.hasUnsavedChanges).toBe(false);
  });

  it('is false in the plan picker, because the user agreed to lose the changes', async () => {
    const store = await openWithRefusedChange();
    store.switchPlan();
    expect(store.hasUnsavedChanges).toBe(true);
    store.confirmLeave();
    expect(store.hasUnsavedChanges).toBe(false);
  });

  it('is true when the plan stays because the next one cannot open', async () => {
    const store = await openWithRefusedChange();
    store.switchPlan();
    store.confirmLeave();
    vi.spyOn(storage, 'getItem').mockImplementation(() => {
      throw new DOMException('refused', 'SecurityError');
    });
    await store.choosePlan('b');
    expect(store.planId).toBe('a');
    expect(store.setup?.roundingUnit).toBe(10_000);
    expect(store.hasUnsavedChanges).toBe(true);
  });
});
