import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sampleSetup } from '../../../tests/fixtures/sample-household';
import { TOKEN_KEY } from '../auth/oauth';
import { categoryRows } from '../domain/categorize';
import type { AppStore } from '../state/app.svelte';
import { Sample } from './sample.svelte';

const JANUARY = Date.UTC(2027, 0, 15);

/** A sample that is open, and its store. */
async function openSample(now = JANUARY): Promise<{ sample: Sample; store: AppStore }> {
  const sample = new Sample(() => now);
  await sample.open();
  const { store } = sample;
  if (store === null) throw new Error('the sample is not open');
  return { sample, store };
}

/** What the browser keeps for this site. */
const saved = () => [Object.entries(localStorage), Object.entries(sessionStorage)];

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn());
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});

describe('Sample', () => {
  it('is closed at first', () => {
    expect(new Sample(() => JANUARY).store).toBeNull();
  });

  it('opens the household with no token, no request and no sorted item', async () => {
    const { store } = await openSample();
    expect(store.phase).toBe('ready');
    expect(store.plan?.name).toBe('Household');
    if (store.setup === null) throw new Error('the sample has no setup');
    const rows = categoryRows(store.categories, store.setup);
    expect(rows).toHaveLength(17);
    expect(rows.filter((r) => r.place !== 'untagged')).toEqual([]);
    expect(store.setup.incomeSources).toEqual([]);
    expect(sessionStorage.getItem(TOKEN_KEY)).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('counts the dates of the goals from the current month', async () => {
    const { store } = await openSample(Date.UTC(2031, 8, 9));
    const vacation = store.categories.find((c) => c.name === 'Summer vacation');
    expect(vacation?.goal_target_date).toBe('2032-02-01');
  });

  it('opens with an error if its plan does not load, so that the button does something', async () => {
    // No date exists at this time, so the client cannot give the goals their dates.
    const sample = new Sample(() => 8.7e15);
    await expect(sample.open()).rejects.toThrow(RangeError);
    expect(sample.store?.error).toEqual({ source: 'unexpected' });
  });

  it('still loads the plan a long time after it opened', async () => {
    let now = JANUARY;
    const sample = new Sample(() => now);
    await sample.open();
    // A token of YNAB stops after 2 hours. The sample has none, so it must not expire.
    now += 365 * 24 * 3_600_000;
    await sample.store?.reload();
    expect(sample.store?.phase).toBe('ready');
  });

  it('reads and changes nothing that the browser keeps', async () => {
    const setup = sampleSetup();
    // A person who uses the app can open the sample too, and could have a plan with the same ID.
    localStorage.setItem(`bb:setup:${setup.planId}`, JSON.stringify(setup));
    localStorage.setItem(`bb:preview:${setup.planId}`, '{not json');
    localStorage.setItem('bb:last-plan', 'another-plan');
    sessionStorage.setItem(TOKEN_KEY, '{not json');
    const before = saved();

    const { sample, store } = await openSample();
    expect(store.setup?.categories).toEqual({});
    expect(store.loadProblems).toEqual({ setup: null, preview: null });
    store.updateSetup((s) => ({ ...sampleSetup(), planId: s.planId }));
    store.updatePreview((p) => ({ ...p, handEdited: [] }));
    expect(store.setup).toEqual(setup);
    sample.leave();

    expect(saved()).toEqual(before);
  });

  it('forgets the answers when the visitor leaves', async () => {
    const { sample, store } = await openSample();
    store.updateSetup(() => sampleSetup());
    sample.leave();
    expect(sample.store).toBeNull();
    await sample.open();
    expect(sample.store?.setup?.categories).toEqual({});
  });
});
