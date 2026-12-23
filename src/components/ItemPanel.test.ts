import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import type { CategoryRow } from '../lib/domain/categorize';
import type { GoalProposal } from '../lib/domain/types';
import { milli } from '../lib/money';
import ItemPanel from './ItemPanel.svelte';
import { commitText, goalRow } from './test-fixtures';

const setup = { tier: 'B', locked: false, minimumPerPeriod: milli(0) } as const;
const need = { place: 'need', setup: { ...setup, tag: 'need' } } as const;

function renderPanel(overrides: Partial<CategoryRow> = {}, proposal?: GoalProposal) {
  const onupdate = vi.fn();
  const onpreview = vi.fn();
  const onclose = vi.fn();
  render(ItemPanel, {
    row: goalRow({ ...need, ...overrides }),
    preview: { proposal, unit: milli(1000), onchange: onpreview },
    onupdate,
    onclose,
  });
  return { onupdate, onpreview, onclose };
}

const LAPTOP = {
  name: 'Laptop',
  goal: {
    kind: 'dated',
    target: milli(1_200_000),
    targetDate: '2027-06-30',
    monthsLeft: 7,
    fundedBefore: milli(500_000),
    snoozed: false,
  },
  monthly: milli(100_000),
} as const;

const region = () => screen.getByRole('region', { name: 'Groceries' });
const button = (name: string) => screen.getByRole('button', { name });
const field = (name: string) => screen.getByRole('textbox', { name });
const buttonNames = () =>
  screen.getAllByRole('button').map((b) => b.textContent.trim().replace(/\s+/g, ' '));

const NEW_GOAL = 'New goal for Groceries (dollars per week)';

describe('ItemPanel', () => {
  it('shows the item name, the goal in YNAB terms and its monthly amount', () => {
    renderPanel();
    const heading = screen.getByRole('heading', { name: 'Groceries' });
    // Focus moves to the name when the panel opens, so it can take focus but is no tab stop.
    expect(heading.tabIndex).toBe(-1);
    expect(region().textContent).toContain('$60/week');
    expect(region().textContent).toContain('$260.00/month');
    expect(region().textContent).not.toContain('Snoozed');
  });

  it('marks a snoozed goal', () => {
    renderPanel({
      goal: { kind: 'repeating', amount: milli(60_000), unit: 'week', every: 1, snoozed: true },
    });
    expect(screen.getByText('Snoozed')).toBeTruthy();
  });

  it('says a monthly amount past the safe integer range is too large instead of failing', () => {
    renderPanel({ monthly: milli(Number.MAX_SAFE_INTEGER * 4) });
    expect(region().textContent).toContain('too large per month');
  });

  it('places the item: a tier also unlocks it', async () => {
    const { onupdate } = renderPanel({ setup: { ...need.setup, locked: true } });
    expect(button('Lock Groceries').getAttribute('aria-pressed')).toBe('true');
    await fireEvent.click(button('Tier A for Groceries'));
    expect(onupdate.mock.calls).toEqual([[{ tier: 'A', locked: false }]]);
  });

  it('locks the item', async () => {
    const { onupdate } = renderPanel();
    await fireEvent.click(button('Lock Groceries'));
    expect(onupdate.mock.calls).toEqual([[{ locked: true }]]);
  });

  it('shows no tier as pressed for an unranked item', () => {
    renderPanel({ setup: { ...need.setup, unranked: true } });
    expect(button('Tier B for Groceries').getAttribute('aria-pressed')).toBe('false');
  });

  it('takes the minimum in the goal’s own period', async () => {
    const { onupdate } = renderPanel();
    await commitText(field('Minimum for Groceries (dollars per week)'), '40');
    expect(onupdate.mock.calls).toEqual([[{ minimumPerPeriod: 40_000 }]]);
  });

  it('shows the current goal in its own terms until there is a proposal', () => {
    renderPanel();
    expect(field(NEW_GOAL)).toHaveProperty('value', '60');
  });

  it('shows the proposed amount', () => {
    renderPanel({}, { kind: 'repeating', amount: milli(50_000), unit: 'week', every: 1 });
    expect(field(NEW_GOAL)).toHaveProperty('value', '50');
  });

  it('passes up a typed amount in the goal’s own terms', async () => {
    const { onpreview } = renderPanel();
    await commitText(field(NEW_GOAL), '45');
    expect(onpreview.mock.calls).toEqual([[45_000]]);
  });

  it('refuses an amount that is not whole dollars, and says so', async () => {
    const { onpreview } = renderPanel();
    await commitText(field(NEW_GOAL), '45.50');
    expect(onpreview).not.toHaveBeenCalled();
    expect(screen.getByText('Enter whole dollars.')).toBeTruthy();
  });

  it('takes a dated goal’s new target total, and its minimum per month', () => {
    renderPanel(LAPTOP);
    expect(screen.getByRole('region', { name: 'Laptop' }).textContent).toContain(
      '$1,200 by Jun 2027',
    );
    expect(field('New target for Laptop (dollars by Jun 2027)')).toHaveProperty('value', '1200');
    expect(field('Minimum for Laptop (dollars per month)')).toHaveProperty('value', '0');
  });

  it.each<[string, Partial<CategoryRow>]>([
    [
      'a balance goal',
      {
        goal: {
          kind: 'balance',
          target: milli(5_000_000),
          snoozed: false,
          reason: 'target-balance',
        },
      },
    ],
    ['an item with no goal', { goal: { kind: 'none' }, monthly: milli(0) }],
    ['an excluded item', { place: 'excluded', setup: { ...setup, tag: 'excluded' } }],
  ])('has only the goal, "Move to…" and "Close" for %s', (_, overrides) => {
    renderPanel(overrides);
    expect(buttonNames()).toEqual(['Move to…', 'Close']);
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('moves the item, and puts the focus back on its name', async () => {
    const { onupdate } = renderPanel();
    await fireEvent.click(button('Move to…'));
    await fireEvent.click(button('Wants'));
    expect(onupdate.mock.calls).toEqual([[{ tag: 'want' }]]);
    expect(screen.queryByRole('group', { name: 'Move Groceries to' })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Groceries' }));
  });

  it('opens "Move to…" with the focus in it, and Cancel gives the focus back', async () => {
    const { onupdate } = renderPanel();
    await fireEvent.click(button('Move to…'));
    expect(screen.getByRole('group', { name: 'Move Groceries to' })).toBe(
      document.activeElement?.closest('[role="group"]'),
    );
    await fireEvent.click(button('Cancel'));
    expect(document.activeElement).toBe(button('Move to…'));
    expect(onupdate).not.toHaveBeenCalled();
  });

  it('stays open for one press of Close when an amount was refused, and goes to that field', async () => {
    const { onclose } = renderPanel();
    await commitText(field(NEW_GOAL), '1,5x');
    await fireEvent.click(button('Close'));
    expect(onclose).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(field(NEW_GOAL));

    // Other refused text is a new error, so the user sees that one too.
    await commitText(field(NEW_GOAL), '1,6x');
    await fireEvent.click(button('Close'));
    expect(onclose).not.toHaveBeenCalled();

    await fireEvent.click(button('Close'));
    expect(onclose).toHaveBeenCalledOnce();
  });

  it.each([
    ['a press', () => fireEvent.pointerDown(button('Close'))],
    ['a key', () => fireEvent.keyDown(button('Close'), { key: 'Enter' })],
  ])('closes at once with %s when the error was on the screen before', async (_, start) => {
    const { onclose } = renderPanel();
    await commitText(field(NEW_GOAL), '1,5x');
    await start();
    await fireEvent.click(button('Close'));
    expect(onclose).toHaveBeenCalledOnce();
  });

  it('stays open for a new refused amount in a field that already shows an error', async () => {
    const { onclose } = renderPanel();
    await commitText(field(NEW_GOAL), '1,5x');
    // The press starts while the new text is only typed. Then the field loses the focus.
    await fireEvent.input(field(NEW_GOAL), { target: { value: '2,5y' } });
    await fireEvent.pointerDown(button('Close'));
    await fireEvent.change(field(NEW_GOAL));
    await fireEvent.click(button('Close'));
    expect(onclose).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(field(NEW_GOAL));
  });

  it('goes to the amount that was refused last, not to an error the user has seen', async () => {
    renderPanel();
    await commitText(field(NEW_GOAL), '1,5x');
    await fireEvent.pointerDown(document.body);
    await commitText(field('Minimum for Groceries (dollars per week)'), '2,5y');
    await fireEvent.click(button('Close'));
    expect(document.activeElement).toBe(field('Minimum for Groceries (dollars per week)'));
  });

  it('closes', async () => {
    const { onclose } = renderPanel();
    await fireEvent.click(button('Close'));
    expect(onclose).toHaveBeenCalledOnce();
  });
});
