import { fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CategoryRow } from '../lib/domain/categorize';
import type { Goal } from '../lib/domain/goals';
import type { Tag } from '../lib/domain/types';
import { milli } from '../lib/money';
import { goalRow } from './test-fixtures';
import SortCard from './SortCard.svelte';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

function renderCard(overrides: Partial<CategoryRow> = {}) {
  const onanswer = vi.fn<(tag: Tag) => void>();
  const onlater = vi.fn<() => void>();
  const { container } = render(SortCard, { row: goalRow(overrides), onanswer, onlater });
  return { onanswer, onlater, container };
}

/** Lets the card take input: it ignores all input for a moment after it opens. */
async function wait(): Promise<void> {
  vi.advanceTimersByTime(200);
  await tick();
}

const ANSWERS = [
  ['Need', 'You must pay it', 'need'],
  ['Want', 'You could live without it', 'want'],
  ['Savings', 'Money for later', 'savings'],
  ['Excluded', 'Left out of the percentages', 'excluded'],
] as const;

const answer = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}`) });
const later = () => screen.getByRole('button', { name: 'Decide later' });

const monthlyGoal: Goal = {
  kind: 'repeating',
  amount: milli(260_000),
  unit: 'month',
  every: 1,
  snoozed: false,
};
const balance: Goal = {
  kind: 'balance',
  target: milli(5_000_000),
  snoozed: false,
  reason: 'no-date',
};

describe('SortCard', () => {
  it('shows the YNAB group, the name, the goal and its monthly amount', () => {
    const { container } = renderCard();
    expect(screen.getByText('Everyday')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Groceries' })).toBeTruthy();
    expect(screen.getByText('$60/week')).toBeTruthy();
    expect(screen.getByText('$260.00 a month')).toBeTruthy();
    expect(container.textContent).not.toContain('Snoozed');
  });

  it('shows a dated goal in YNAB terms, with its monthly amount', () => {
    renderCard({
      goal: {
        kind: 'dated',
        target: milli(1_200_000),
        targetDate: '2027-06-30',
        monthsLeft: 6,
        fundedBefore: milli(0),
        snoozed: false,
      },
      monthly: milli(200_000),
    });
    expect(screen.getByText('$1,200 by Jun 2027')).toBeTruthy();
    expect(screen.getByText('$200.00 a month')).toBeTruthy();
  });

  it.each<[string, Partial<CategoryRow>, string]>([
    ['a monthly goal', { goal: monthlyGoal }, '$260/month'],
    ['no goal', { goal: { kind: 'none' }, monthly: milli(0) }, 'No goal'],
    [
      'a balance goal with no planning amount',
      { goal: balance, monthly: milli(0) },
      '$5,000 balance',
    ],
  ])('shows no monthly amount for %s', (_, overrides, goal) => {
    const { container } = renderCard(overrides);
    expect(screen.getByText(goal)).toBeTruthy();
    expect(container.textContent).not.toContain('a month');
  });

  it('shows the planning amount of a balance goal as its monthly amount', () => {
    const { setup } = goalRow();
    renderCard({
      goal: balance,
      monthly: milli(50_000),
      setup: { ...setup, planningMonthly: milli(50_000) },
    });
    expect(screen.getByText('$50.00 a month')).toBeTruthy();
  });

  it('shows no YNAB group when YNAB sends none', () => {
    renderCard({ ynabGroup: null });
    expect(screen.queryByText('Everyday')).toBeNull();
    expect(screen.queryByText('null')).toBeNull();
  });

  it('marks a snoozed goal', () => {
    renderCard({ goal: { ...monthlyGoal, snoozed: true } });
    expect(screen.getByText('Snoozed')).toBeTruthy();
  });

  it('says that a monthly amount past the safe integer range is too large', () => {
    renderCard({ monthly: milli(Number.MAX_SAFE_INTEGER + 1) });
    expect(screen.getByText('too large per month')).toBeTruthy();
  });

  it.each(ANSWERS)('answers %s (%s)', async (name, hint, tag) => {
    const { onanswer, onlater } = renderCard();
    await wait();
    expect(answer(name).textContent).toContain(hint);
    await fireEvent.click(answer(name));
    expect(onanswer.mock.calls).toEqual([[tag]]);
    expect(onlater).not.toHaveBeenCalled();
  });

  it('marks no answer for an item that is not sorted', () => {
    renderCard();
    for (const [name] of ANSWERS) {
      expect(answer(name).getAttribute('aria-pressed')).toBe('false');
    }
    expect(screen.queryByText('Your answer')).toBeNull();
  });

  it.each(ANSWERS)('marks the saved answer %s', (name, _, tag) => {
    const { setup } = goalRow();
    renderCard({ setup: { ...setup, tag }, place: tag });
    const pressed = screen.getAllByRole('button', { pressed: true });
    expect(pressed).toEqual([answer(name)]);
    expect(pressed[0]?.textContent).toContain('Your answer');
    expect(screen.getAllByText('Your answer')).toHaveLength(1);
  });

  it('puts the item off with "Decide later"', async () => {
    const { onanswer, onlater } = renderCard();
    await wait();
    await fireEvent.click(later());
    expect(onlater).toHaveBeenCalledOnce();
    expect(onanswer).not.toHaveBeenCalled();
  });

  it('moves the focus to the item name when it opens', () => {
    renderCard();
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Groceries' }));
  });

  // Review Focus 1 of the build plan.
  it('ignores input for 200 ms after it opens, and says so to assistive technology', async () => {
    const { onanswer, onlater } = renderCard();
    const buttons = [...ANSWERS.map(([name]) => answer(name)), later()];
    vi.advanceTimersByTime(199);
    await tick();
    for (const button of buttons) {
      expect(button.getAttribute('aria-disabled')).toBe('true');
      await fireEvent.click(button);
    }
    expect(onanswer).not.toHaveBeenCalled();
    expect(onlater).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    await tick();
    for (const button of buttons) expect(button.getAttribute('aria-disabled')).toBe('false');
  });

  // The browser clicks a button on each repeated keydown of Enter, unless the event is cancelled.
  it('ignores the Enter key while it is held down', async () => {
    renderCard();
    await wait();
    for (const button of [answer('Need'), later()]) {
      const notCancelled = (init: KeyboardEventInit) => fireEvent.keyDown(button, init);
      expect(await notCancelled({ key: 'Enter' })).toBe(true);
      expect(await notCancelled({ key: 'Enter', repeat: true })).toBe(false);
      // A held Tab key still moves through the answers.
      expect(await notCancelled({ key: 'Tab', repeat: true })).toBe(true);
    }
  });
});
