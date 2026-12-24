import { fireEvent, render, screen, within } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { categoryRows, withCategory } from '../lib/domain/categorize';
import type { FlowItems } from '../lib/domain/flow';
import { milli } from '../lib/money';
import type { AppStore } from '../lib/state/app.svelte';
import { category, type FakeStorage } from '../lib/state/test-fixtures';
import type { YnabCategory } from '../lib/ynab/schemas';
import Flow from './Flow.svelte';
import { storeRig } from './test-fixtures';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

const withGoal = (id: string, name: string): YnabCategory => ({
  ...category(id, name),
  goal_type: 'MF',
  goal_target: milli(50_000),
  goal_cadence: 1,
});

const ITEMS = [withGoal('r', 'Rent'), withGoal('w', 'Water'), withGoal('p', 'Phone')];

interface FlowRig {
  store: AppStore;
  storage: FakeStorage;
  onclose: ReturnType<typeof vi.fn>;
  announce: ReturnType<typeof vi.fn>;
  /** Shows the flow what YNAB sends from now on. */
  resend: (categories: YnabCategory[]) => Promise<void>;
}

/** The flow over a real store, with rows that follow the store as they do in `Workspace`. */
async function open(
  what: FlowItems = 'goals',
  prepare: (store: AppStore) => void = () => undefined,
): Promise<FlowRig> {
  const { store, storage, ynab } = storeRig();
  ynab.categories.set('p1', { ok: true, value: ITEMS });
  await store.start('');
  prepare(store);
  const rows = () => (store.setup === null ? [] : categoryRows(store.categories, store.setup));
  const onclose = vi.fn();
  const announce = vi.fn();
  render(Flow, {
    store,
    what,
    onclose,
    announce,
    get rows() {
      return rows();
    },
  });
  await wait();
  return {
    store,
    storage,
    onclose,
    announce,
    resend: async (categories) => {
      ynab.categories.set('p1', { ok: true, value: categories });
      await store.reload();
      await wait();
    },
  };
}

/** Lets the open card take input: a card ignores all input for a moment after it opens. */
async function wait(): Promise<void> {
  await tick();
  vi.advanceTimersByTime(200);
  await tick();
}

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const back = () => screen.queryByRole('button', { name: 'Back' });
const itemName = () => screen.getByRole('heading').textContent;

async function press(name: string | RegExp): Promise<void> {
  await fireEvent.click(button(name));
  await wait();
}

describe('Flow', () => {
  it('saves an answer, opens the next item and moves the focus to its name', async () => {
    const { store, storage, announce } = await open();
    expect(itemName()).toBe('Rent');
    expect(screen.getByText('Item 1 of 3')).toBeTruthy();

    await press(/^Need/);
    expect(store.setup?.categories.r).toMatchObject({ tag: 'need', tier: 'B', unranked: true });
    expect(storage.getItem('bb:setup:p1')).toContain('"tag":"need"');
    expect(announce).toHaveBeenLastCalledWith('Rent moved to Needs.');
    expect(itemName()).toBe('Water');
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Water' }));
    expect(screen.getByText('Item 2 of 3')).toBeTruthy();
  });

  it('goes back with the earlier answer marked, and erases nothing', async () => {
    const { store } = await open();
    await press(/^Need/);
    await press(/^Want/);
    expect(itemName()).toBe('Phone');

    await press('Back');
    expect(itemName()).toBe('Water');
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Water' }));
    expect(button(/^Want/).getAttribute('aria-pressed')).toBe('true');
    await press('Back');
    expect(itemName()).toBe('Rent');
    expect(button(/^Need/).getAttribute('aria-pressed')).toBe('true');
    expect(store.setup?.categories).toMatchObject({ r: { tag: 'need' }, w: { tag: 'want' } });

    // A changed answer goes on to the next item, which keeps its own answer.
    await press(/^Excluded/);
    expect(store.setup?.categories.r).toMatchObject({ tag: 'excluded' });
    expect(itemName()).toBe('Water');
    expect(button(/^Want/).getAttribute('aria-pressed')).toBe('true');
  });

  it('keeps the tier and the lock when the answer is the group that the item has', async () => {
    const { store } = await open('review', (s) => {
      s.updateSetup((setup) => withCategory(setup, 'r', { tag: 'need', tier: 'S', locked: true }));
    });
    const before = store.setup?.categories.r;
    await press(/^Need/);
    expect(store.setup?.categories.r).toEqual(before);
  });

  it('hides Back on the first step', async () => {
    await open();
    expect(back()).toBeNull();
    await press(/^Need/);
    expect(back()).toBeTruthy();
    await press('Back');
    expect(back()).toBeNull();
  });

  it('puts an item off to the end one time', async () => {
    const { store, onclose } = await open();
    await press('Decide later');
    expect(itemName()).toBe('Water');
    await press(/^Need/);
    await press(/^Need/);
    expect(itemName()).toBe('Rent');
    expect(screen.getByText('Decide later: 1 of 1')).toBeTruthy();
    expect(onclose).not.toHaveBeenCalled();

    await press('Decide later');
    expect(onclose).toHaveBeenCalledOnce();
    expect(store.setup?.categories).not.toHaveProperty('r');
  });

  it('keeps the answer that an item has when it is put off after a step back', async () => {
    const { store } = await open();
    await press(/^Need/);
    await press('Back');
    await press('Decide later');
    expect(itemName()).toBe('Water');
    expect(store.setup?.categories).toMatchObject({ r: { tag: 'need' } });
  });

  it('shows the position on a progress bar, also for the items that were put off', async () => {
    await open();
    const progress = () => {
      const bar = screen.getByRole<HTMLProgressElement>('progressbar', { hidden: true });
      return [bar.value, bar.max];
    };
    expect(progress()).toEqual([1, 3]);
    await press('Decide later');
    expect(progress()).toEqual([2, 3]);
    await press('Decide later');
    await press(/^Need/);
    expect(progress()).toEqual([1, 2]);
  });

  it('does not ask again for a deferred item that is answered after a step back', async () => {
    const { onclose } = await open();
    await press('Decide later');
    await press('Back');
    await press(/^Need/);
    await press(/^Need/);
    await press(/^Need/);
    expect(onclose).toHaveBeenCalledOnce();
  });

  // Review Focus 1 of the build plan.
  it('answers one item for a double tap', async () => {
    const { store } = await open();
    await fireEvent.click(button(/^Need/));
    await fireEvent.click(button(/^Need/));
    expect(itemName()).toBe('Water');
    expect(Object.keys(store.setup?.categories ?? {})).toEqual(['r']);
  });

  it('puts off one item for a double tap', async () => {
    await open();
    await fireEvent.click(button('Decide later'));
    await fireEvent.click(button('Decide later'));
    expect(itemName()).toBe('Water');
  });

  // Review Focus 2 of the build plan.
  describe('when YNAB no longer sends an item', () => {
    it('opens the item after it, and Back skips it', async () => {
      const { resend } = await open();
      await press(/^Need/);
      expect(itemName()).toBe('Water');
      await resend([ITEMS[0], ITEMS[2]].filter((c) => c !== undefined));
      expect(itemName()).toBe('Phone');
      expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Phone' }));
      await press('Back');
      expect(itemName()).toBe('Rent');
      expect(back()).toBeNull();
      await press(/^Need/);
      expect(itemName()).toBe('Phone');
    });

    it('hides Back when no earlier item is left', async () => {
      const { resend } = await open();
      await press(/^Need/);
      await resend(ITEMS.slice(1));
      expect(itemName()).toBe('Water');
      expect(back()).toBeNull();
    });

    it('closes when no item is left', async () => {
      const { resend, onclose } = await open();
      await resend([]);
      expect(onclose).toHaveBeenCalledOnce();
      expect(screen.queryByRole('heading')).toBeNull();
    });
  });

  it('closes after the last item, with its answer saved and said', async () => {
    const { store, onclose, announce } = await open();
    await press(/^Need/);
    await press(/^Need/);
    expect(onclose).not.toHaveBeenCalled();
    await press(/^Savings/);
    expect(store.setup?.categories.p).toMatchObject({ tag: 'savings' });
    expect(announce).toHaveBeenLastCalledWith('Phone moved to Savings.');
    expect(onclose).toHaveBeenCalledOnce();
  });

  it('closes with Finish later and keeps the answers', async () => {
    const { store, onclose } = await open();
    await press(/^Need/);
    await press('Finish later');
    expect(onclose).toHaveBeenCalledOnce();
    expect(store.setup?.categories).toMatchObject({ r: { tag: 'need' } });
  });

  it('is a region with the position in it', async () => {
    await open();
    expect(
      within(screen.getByRole('region', { name: 'Sort items' })).getByText('Item 1 of 3'),
    ).toBeTruthy();
  });
});
