import { fireEvent, render, screen, within } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { categoryRows, withCategory, type CategoryPatch } from '../lib/domain/categorize';
import { DEFAULT_WEIGHTS, type CategorySetup, type Group } from '../lib/domain/types';
import { milli } from '../lib/money';
import type { AppStore } from '../lib/state/app.svelte';
import { category } from '../lib/state/test-fixtures';
import type { YnabCategory } from '../lib/ynab/schemas';
import RankStep from './RankStep.svelte';
import { commitText, isInert, storeRig } from './test-fixtures';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

const monthly = (id: string, name: string): YnabCategory => ({
  ...category(id, name),
  goal_type: 'MF',
  goal_target: milli(50_000),
  goal_cadence: 1,
});

/** A goal of a balance with no date: suggestions cannot change it. */
const fund: YnabCategory = {
  ...category('fund', 'Emergency fund'),
  goal_type: 'TB',
  goal_target: milli(5_000_000),
};

const PHONE = monthly('phone', 'Phone');
const WATER = monthly('water', 'Water');
const RENT = monthly('rent', 'Rent');

interface RankRig {
  store: AppStore;
  onnext: ReturnType<typeof vi.fn>;
  announce: ReturnType<typeof vi.fn>;
  /** Shows the board what YNAB sends from now on. */
  resend: (categories: YnabCategory[]) => Promise<void>;
}

/** The board of `group` over a real store. Each item is in `group`, with `settings` added. */
async function openNow(
  items: YnabCategory[],
  settings: Record<string, Partial<CategorySetup>> = {},
  group: Group = 'need',
): Promise<RankRig> {
  const { store, ynab } = storeRig();
  ynab.categories.set('p1', { ok: true, value: items });
  await store.start('');
  for (const { id } of items) {
    store.updateSetup((s) => withCategory(s, id, { tag: group }));
    store.updateSetup((s) => withCategory(s, id, settings[id] ?? {}));
  }
  const onnext = vi.fn();
  const announce = vi.fn();
  const rows = () => (store.setup === null ? [] : categoryRows(store.categories, store.setup));
  render(RankStep, {
    group,
    get rows() {
      return rows();
    },
    weights: DEFAULT_WEIGHTS,
    position: 'Needs, board 1 of 3',
    nextLabel: 'Next: Wants',
    announce,
    onupdate: (id: string, patch: CategoryPatch) => {
      store.updateSetup((s) => withCategory(s, id, patch));
    },
    onnext,
  });
  return {
    store,
    onnext,
    announce,
    resend: async (categories) => {
      ynab.categories.set('p1', { ok: true, value: categories });
      await store.reload();
      await wait();
    },
  };
}

/** The same, after the moment in which a new step ignores input. */
async function open(...args: Parameters<typeof openNow>): Promise<RankRig> {
  const rig = await openNow(...args);
  await wait();
  return rig;
}

/** Lets the step take input: it ignores input for a moment after it opens and after a placement. */
async function wait(): Promise<void> {
  await tick();
  vi.advanceTimersByTime(200);
  await tick();
}

const button = (name: string) => screen.getByRole('button', { name });
const title = (name: string) => screen.getByRole('heading', { level: 4, name });
const lane = (name: string) =>
  within(screen.getByRole('list', { name }))
    .queryAllByRole('button')
    .map((b) => b.textContent.trim());

async function press(name: string): Promise<void> {
  await fireEvent.click(button(name));
  await wait();
}

describe('RankStep', () => {
  it('asks its question and says which board it is, with the focus on the question', async () => {
    await open([PHONE]);
    const heading = screen.getByRole('heading', {
      level: 3,
      name: 'Needs, board 1 of 3: Which would you protect most?',
    });
    expect(document.activeElement).toBe(heading);
    expect(screen.getByText('1 of 1 can change.')).toBeTruthy();
  });

  it('selects the first unranked item, and the next one after each placement', async () => {
    const { store } = await open([RENT, PHONE, WATER], { rent: { tier: 'S' } });
    expect(title('Phone')).toBeTruthy();
    expect(button('Phone').getAttribute('aria-current')).toBe('true');
    expect(screen.getByText('$50/month')).toBeTruthy();

    await press('Tier B for Phone');
    expect(store.setup?.categories.phone).toMatchObject({ tier: 'B', locked: false });
    expect(store.setup?.categories.phone).not.toHaveProperty('unranked');
    expect(lane('Tier B')).toEqual(['Phone']);
    expect(title('Water')).toBeTruthy();
    expect(button('Water').getAttribute('aria-current')).toBe('true');

    await press('Lock Water');
    expect(store.setup?.categories.water).toMatchObject({ locked: true });
    expect(lane('Locked')).toEqual(['Water']);
  });

  it('says "Phone placed in B. Water selected."', async () => {
    const { announce } = await open([PHONE, WATER, RENT]);
    await press('Tier B for Phone');
    expect(announce).toHaveBeenLastCalledWith('Phone placed in B. Water selected.');
    await press('Lock Water');
    expect(announce).toHaveBeenLastCalledWith('Water locked. Rent selected.');
    await press('Tier S for Rent');
    expect(announce).toHaveBeenLastCalledWith('Rent placed in S.');
  });

  it('says "5 not ranked. Each counts as B." and still offers Next', async () => {
    const items = ['a', 'b', 'c', 'd', 'e'].map((id) => monthly(id, `Item ${id}`));
    const { onnext } = await open(items);
    expect(screen.getByText('5 not ranked. Each counts as B.')).toBeTruthy();
    await press('Next: Wants');
    expect(onnext).toHaveBeenCalledOnce();
  });

  it('says "It counts as B." for one item, and nothing when all are ranked', async () => {
    await open([PHONE]);
    expect(screen.getByText('1 not ranked. It counts as B.')).toBeTruthy();
    await press('Tier A for Phone');
    expect(screen.queryByText(/not ranked/)).toBeNull();
  });

  it('keeps the focus on the tier button until the last placement', async () => {
    await open([PHONE, WATER]);
    const tierB = button('Tier B for Phone');
    tierB.focus();
    await press('Tier B for Phone');
    expect(document.activeElement).toBe(tierB);
    expect(tierB).toBe(button('Tier B for Water'));
  });

  it('moves the focus to "All ranked" after the last placement', async () => {
    await open([PHONE]);
    await press('Tier B for Phone');
    expect(document.activeElement).toBe(title('All ranked'));
    expect(screen.queryByRole('button', { name: /^Tier/ })).toBeNull();
    expect(button('Next: Wants')).toBeTruthy();
  });

  it('places an item again that the user selects, with the focus on its name', async () => {
    const { store, announce } = await open([RENT, PHONE], { rent: { tier: 'S', locked: true } });
    await press('Rent');
    expect(document.activeElement).toBe(title('Rent'));
    expect(button('Lock Rent').getAttribute('aria-pressed')).toBe('true');
    // The same text can come again, and a live region says only a change.
    expect(announce).toHaveBeenLastCalledWith('');

    await press('Tier D for Rent');
    expect(store.setup?.categories.rent).toMatchObject({ tier: 'D', locked: false });
    expect(title('Phone')).toBeTruthy();
  });

  it('opens with "All ranked" when all items are ranked, as in a review', async () => {
    await open([PHONE], { phone: { tier: 'A' } });
    expect(title('All ranked')).toBeTruthy();
    expect(screen.getByText('Select an item to change it.')).toBeTruthy();
  });

  it('shows only "Move to…" for an item that needs no tier', async () => {
    await open([fund], {}, 'savings');
    expect(title('Nothing to rank here')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Move to…' })).toBeNull();

    await press('Emergency fund');
    expect(title('Emergency fund')).toBeTruthy();
    expect(screen.getByText('$5,000 balance')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Tier/ })).toBeNull();
    expect(button('Move to…')).toBeTruthy();
  });

  it('saves a planning amount for a balance goal', async () => {
    const { store } = await open([fund], {}, 'savings');
    await commitText(screen.getByLabelText(/^Planning amount for Emergency fund/), '100');
    expect(store.setup?.categories.fund).toMatchObject({ planningMonthly: milli(100_000) });
  });

  it('keeps the board open when an item moves, and says "Vacation moved to Wants."', async () => {
    const { store, onnext, announce } = await open(
      [monthly('v', 'Vacation'), monthly('h', 'House fund')],
      { v: { minimumPerPeriod: milli(10_000) } },
      'savings',
    );
    await press('Move to…');
    expect(document.activeElement).toBe(screen.getByRole('group', { name: 'Move Vacation to' }));
    await press('Wants');
    expect(store.setup?.categories.v).toMatchObject({
      tag: 'want',
      unranked: true,
      minimumPerPeriod: 10_000,
    });
    expect(announce).toHaveBeenLastCalledWith('Vacation moved to Wants.');
    expect(screen.queryByRole('button', { name: 'Vacation' })).toBeNull();
    expect(document.activeElement).toBe(title('House fund'));
    expect(onnext).not.toHaveBeenCalled();
  });

  it('stays open when its last item moves away', async () => {
    await open([PHONE]);
    await press('Move to…');
    await press('Excluded');
    expect(screen.getByText('No items in Needs yet.')).toBeTruthy();
    expect(document.activeElement).toBe(title('Nothing to rank here'));
    expect(button('Next: Wants')).toBeTruthy();
  });

  it('cancels a move with the focus back on "Move to…"', async () => {
    const { store } = await open([PHONE]);
    await press('Move to…');
    await press('Cancel');
    expect(document.activeElement).toBe(button('Move to…'));
    expect(store.setup?.categories.phone).toMatchObject({ tag: 'need' });
  });

  it('closes "Move to…" when the user selects another item', async () => {
    await open([PHONE, WATER]);
    await press('Move to…');
    await press('Water');
    expect(screen.queryByRole('group', { name: /^Move/ })).toBeNull();
    expect(title('Water')).toBeTruthy();
  });

  // Review Focus 1 of the build plan.
  it('places one item for a double tap', async () => {
    const { store } = await open([PHONE, WATER]);
    await fireEvent.click(button('Tier B for Phone'));
    await fireEvent.click(button('Tier B for Water'));
    expect(store.setup?.categories.phone).not.toHaveProperty('unranked');
    expect(store.setup?.categories.water).toMatchObject({ unranked: true });
  });

  it('moves one item for a double tap', async () => {
    const { store, onnext } = await open([PHONE, WATER]);
    await press('Move to…');
    await fireEvent.click(button('Wants'));
    for (const name of ['Next: Wants', 'Tier B for Water', 'Move to…']) {
      await fireEvent.click(button(name));
    }
    expect(onnext).not.toHaveBeenCalled();
    expect(store.setup?.categories.water).toMatchObject({ tag: 'need', unranked: true });
    expect(screen.queryByRole('group', { name: /^Move/ })).toBeNull();
  });

  // "Next" can be where "Cancel" was.
  it('does not go on for a double tap on Cancel, and has the focus on "Move to…"', async () => {
    const { onnext } = await open([PHONE]);
    await press('Move to…');
    await fireEvent.click(button('Cancel'));
    await fireEvent.click(button('Next: Wants'));
    await fireEvent.click(button('Move to…'));
    expect(onnext).not.toHaveBeenCalled();
    expect(screen.queryByRole('group', { name: /^Move/ })).toBeNull();
    expect(document.activeElement).toBe(button('Move to…'));
    // An inert element cannot take the focus in a browser. In jsdom it can.
    expect(isInert(button('Move to…'))).toBe(false);
    await wait();
    await press('Next: Wants');
    expect(onnext).toHaveBeenCalledOnce();
  });

  // The controls can become higher and cover the item.
  it('selects an item for a double tap, and does not place it', async () => {
    const { store } = await open([RENT], { rent: { tier: 'S' } });
    await fireEvent.click(button('Rent'));
    await fireEvent.click(button('Tier B for Rent'));
    expect(store.setup?.categories.rent).toMatchObject({ tier: 'S' });
    await wait();
    await press('Tier B for Rent');
    expect(store.setup?.categories.rent).toMatchObject({ tier: 'B' });
  });

  it('takes no input except on the heading for a moment after it opens', async () => {
    await openNow([PHONE]);
    const closed = (name: string) =>
      isInert(button(name)) || button(name).getAttribute('aria-disabled') === 'true';
    const names = ['Phone', 'Tier B for Phone', 'Move to…', 'Next: Wants'];
    expect(names.map(closed)).toEqual([true, true, true, true]);
    expect(isInert(screen.getByRole('heading', { level: 3 }))).toBe(false);
    await wait();
    expect(names.map(closed)).toEqual([false, false, false, false]);
  });

  // Review Focus 2 of the build plan.
  it('selects the next item when YNAB no longer sends the selected one', async () => {
    const { resend } = await open([PHONE, WATER]);
    await press('Move to…');
    await resend([WATER]);
    expect(title('Water')).toBeTruthy();
    expect(screen.queryByRole('group', { name: /^Move/ })).toBeNull();
    await resend([]);
    expect(title('Nothing to rank here')).toBeTruthy();
  });
});
