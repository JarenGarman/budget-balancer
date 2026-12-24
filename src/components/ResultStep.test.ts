import { fireEvent, render, screen, within } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CategoryRow, Place } from '../lib/domain/categorize';
import { computeSplit, type Split } from '../lib/domain/split';
import { DEFAULT_SHARES, type CategorySetup } from '../lib/domain/types';
import { milli } from '../lib/money';
import ResultStep from './ResultStep.svelte';
import { goalRow, isInert } from './test-fixtures';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

function row(id: string, place: Place, setup: Partial<CategorySetup> = {}): CategoryRow {
  const base = goalRow();
  return goalRow({
    id,
    name: id,
    place,
    setup: { ...base.setup, ...(place === 'untagged' ? {} : { tag: place }), ...setup },
  });
}

/** A balance goal, which counts as $0 until it has a planning amount. */
const balance = (id: string, place: Place, setup: Partial<CategorySetup> = {}): CategoryRow => ({
  ...row(id, place, setup),
  goal: { kind: 'balance', reason: 'target-balance', target: milli(900_000), snoozed: false },
});

const noGoal = (id: string): CategoryRow => ({ ...row(id, 'untagged'), goal: { kind: 'none' } });

function split(income: number): Split {
  return computeSplit(
    [{ categoryId: 'a', group: 'need', monthly: milli(400_000) }],
    milli(0),
    { monthly: milli(income), retirementMonthly: milli(0) },
    DEFAULT_SHARES,
  );
}

function open(rows: CategoryRow[], result: Split | 'too-large' = split(1_000_000)) {
  const calls = { onrank: vi.fn(), onsort: vi.fn(), onincome: vi.fn(), onclose: vi.fn() };
  render(ResultStep, { split: result, shares: DEFAULT_SHARES, rows, ...calls });
  return calls;
}

const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const todo = () =>
  within(screen.getByRole('list', { name: 'Not finished' }))
    .getAllByRole('listitem')
    .map((item) => item.querySelector('span')?.textContent);

describe('ResultStep', () => {
  it('shows the split, with the focus on its heading', () => {
    open([row('a', 'need')]);
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Your split' }));
    expect(screen.getByRole('listitem', { name: 'Needs' }).textContent).toContain('40.0%');
    expect(screen.queryByRole('list', { name: 'Not finished' })).toBeNull();
  });

  it('lists the unranked items of each group, the items not sorted and the items with no goal', async () => {
    const { onrank, onsort } = open([
      row('a', 'need', { unranked: true }),
      row('b', 'need', { unranked: true }),
      row('c', 'want'),
      row('d', 'savings', { unranked: true }),
      row('e', 'savings', { unranked: true, locked: true }),
      row('f', 'untagged'),
      noGoal('g'),
      noGoal('h'),
    ]);
    expect(todo()).toEqual([
      'Needs: 2 to rank',
      'Savings: 1 to rank',
      '1 item not sorted yet',
      '2 items have no goal in YNAB',
    ]);
    await press('Rank Needs');
    await press('Rank Savings');
    expect(onrank.mock.calls).toEqual([['need'], ['savings']]);
    await press('Sort 1 item');
    await press('Sort 2 items with no goal');
    expect(onsort.mock.calls).toEqual([['goals'], ['no-goals']]);
  });

  it('lists the goals of each group that have no planning amount', async () => {
    const { onrank } = open([
      balance('a', 'need'),
      balance('b', 'savings'),
      balance('c', 'savings'),
      balance('d', 'savings', { planningMonthly: milli(50_000) }),
      row('e', 'want'),
      balance('f', 'excluded'),
    ]);
    expect(todo()).toEqual([
      'Needs: 1 goal with no planning amount',
      'Savings: 2 goals with no planning amount',
    ]);
    await press('Add amount for Needs');
    await press('Add amounts for Savings');
    expect(onrank.mock.calls).toEqual([['need'], ['savings']]);
  });

  it('takes a planning amount of $0 as an answer', () => {
    open([balance('a', 'savings', { planningMonthly: milli(0) })]);
    expect(screen.queryByRole('list', { name: 'Not finished' })).toBeNull();
  });

  it('gives a group with items to rank and a missing amount two buttons with different names', async () => {
    const { onrank } = open([
      row('a', 'savings', { unranked: true }),
      balance('b', 'savings', { unranked: true }),
      row('c', 'want', { unranked: true }),
      balance('d', 'want'),
      row('e', 'untagged'),
    ]);
    // The lines of a group are together, in the order of the boards.
    expect(todo()).toEqual([
      'Wants: 1 to rank',
      'Wants: 1 goal with no planning amount',
      'Savings: 1 to rank',
      'Savings: 1 goal with no planning amount',
      '1 item not sorted yet',
    ]);
    await press('Rank Savings');
    await press('Add amount for Savings');
    expect(onrank.mock.calls).toEqual([['savings'], ['savings']]);
  });

  it('says how many items with a goal are in no group', () => {
    open([row('a', 'untagged'), row('b', 'untagged'), noGoal('c')]);
    expect(screen.getByText(/^Untagged: .* across 2 categories with goals/)).toBeTruthy();
  });

  it('uses the right number for one item with no goal and more items to sort', () => {
    open([row('a', 'untagged'), row('b', 'untagged'), noGoal('c')]);
    expect(todo()).toEqual(['2 items not sorted yet', '1 item has no goal in YNAB']);
    expect(screen.getByRole('button', { name: 'Sort 1 item with no goal' })).toBeTruthy();
  });

  it('asks for income in place of the split when there is none', async () => {
    const { onincome } = open([row('a', 'need')], split(0));
    expect(screen.getByText('Add your income to see the split.')).toBeTruthy();
    expect(screen.queryByRole('listitem', { name: 'Needs' })).toBeNull();
    await press('Add income');
    expect(onincome).toHaveBeenCalledOnce();
  });

  it('says why there is no split when the goals are too large to add up', () => {
    open([row('a', 'need')], 'too-large');
    expect(screen.getByRole('alert').textContent).toMatch(/too large to add up/);
    expect(screen.queryByRole('button', { name: 'Add income' })).toBeNull();
  });

  it('opens the main screen', async () => {
    const { onclose } = open([row('a', 'need')]);
    await press('Open main screen');
    expect(onclose).toHaveBeenCalledOnce();
  });

  it('takes no input for a moment after it opens, so that a double tap presses nothing', async () => {
    open([row('a', 'untagged')]);
    const closed = () =>
      ['Sort 1 item', 'Open main screen'].map((name) =>
        isInert(screen.getByRole('button', { name })),
      );
    expect(closed()).toEqual([true, true]);
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Your split' }));
    vi.advanceTimersByTime(200);
    await tick();
    expect(closed()).toEqual([false, false]);
  });
});
