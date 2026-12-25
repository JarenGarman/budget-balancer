import { fireEvent, isInaccessible, render, screen, within } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import type { CategoryRow } from '../lib/domain/categorize';
import type { BalanceReason } from '../lib/domain/goals';
import { DEFAULT_WEIGHTS, TIERS, type CategorySetup, type Group } from '../lib/domain/types';
import { milli } from '../lib/money';
import Board from './Board.svelte';
import { commitText, goalRow } from './test-fixtures';

/** An item of Needs with a $60/week goal, unless overridden. */
function need(
  id: string,
  name: string,
  setup: Partial<CategorySetup> = {},
  overrides: Partial<CategoryRow> = {},
): CategoryRow {
  return goalRow({
    id,
    name,
    place: 'need',
    setup: { tag: 'need', tier: 'B', locked: false, minimumPerPeriod: milli(0), ...setup },
    ...overrides,
  });
}

function fund(reason: BalanceReason, setup: Partial<CategorySetup> = {}): CategoryRow {
  return need('f', 'Emergency fund', setup, {
    goal: { kind: 'balance', target: milli(5_000_000), snoozed: false, reason },
    monthly: milli(0),
  });
}

function renderBoard(
  rows: CategoryRow[],
  props: Partial<{
    group: Group;
    selectedId: string;
    changedIds: ReadonlySet<string>;
    weights: typeof DEFAULT_WEIGHTS;
  }> = {},
) {
  const onselect = vi.fn();
  const onupdate = vi.fn();
  render(Board, {
    group: 'need',
    rows,
    weights: DEFAULT_WEIGHTS,
    selectedId: null,
    changedIds: new Set<string>(),
    onselect,
    onupdate,
    ...props,
  });
  return { onselect, onupdate };
}

const namesIn = (list: string) =>
  within(screen.getByRole('list', { name: list }))
    .queryAllByRole('button')
    .map((b) => b.textContent.trim());

describe('Board', () => {
  it('shows a list for each lane and a tray of the items to rank', () => {
    renderBoard([
      need('rent', 'Rent', { locked: true }),
      need('phone', 'Phone', { unranked: true }),
      need('ins', 'Insurance', { tier: 'S' }),
      need('water', 'Water', { unranked: true }),
    ]);
    expect(screen.getAllByRole('list')).toEqual(
      ['Locked', 'Tier S', 'Tier A', 'Tier B', 'Tier C', 'Tier D', 'To rank (2)'].map((name) =>
        screen.getByRole('list', { name }),
      ),
    );
    expect(namesIn('Locked')).toEqual(['Rent']);
    expect(namesIn('Tier S')).toEqual(['Insurance']);
    expect(namesIn('Tier B')).toEqual([]);
    expect(namesIn('To rank (2)')).toEqual(['Phone', 'Water']);
  });

  // VoiceOver on iOS often does not read the name of a list, so the tier must also be text before it.
  it.each(['Locked', 'Tier S', 'Tier A', 'Tier B', 'Tier C', 'Tier D'])(
    'gives "%s" as text that a screen reader reads before the items of that lane',
    (name) => {
      renderBoard([need('rent', 'Rent')]);
      const label = screen.getByText(name);
      expect(isInaccessible(label)).toBe(false);
      const list = screen.getByRole('list', { name });
      expect(list.getAttribute('aria-labelledby')).toBe(label.id);
      expect(label.compareDocumentPosition(list)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    },
  );

  it.each(TIERS)('hides the visible letter %s, so that it is not read a second time', (tier) => {
    renderBoard([need('rent', 'Rent')]);
    expect(isInaccessible(screen.getByText(tier))).toBe(true);
  });

  it('has no tray when every item is ranked', () => {
    renderBoard([need('rent', 'Rent')]);
    expect(screen.queryByRole('list', { name: /To rank/ })).toBeNull();
  });

  it('says how many items suggestions can change', () => {
    renderBoard(
      [
        need('rent', 'Rent', { locked: true }),
        need('ins', 'Insurance', { tier: 'S' }),
        need('phone', 'Phone', { unranked: true }),
      ],
      { weights: { ...DEFAULT_WEIGHTS, S: 0 } },
    );
    expect(screen.getByText('1 of 3 can change.')).toBeTruthy();
  });

  it('selects an item, and marks the selected one', async () => {
    const { onselect } = renderBoard([need('rent', 'Rent'), need('phone', 'Phone')], {
      selectedId: 'phone',
    });
    expect(screen.getByRole('button', { name: 'Phone' }).getAttribute('aria-current')).toBe('true');
    expect(screen.getByRole('button', { name: 'Rent' }).getAttribute('aria-current')).toBeNull();
    await fireEvent.click(screen.getByRole('button', { name: 'Rent' }));
    expect(onselect.mock.calls).toEqual([['rent']]);
  });

  it('says in words which items have a proposed goal', () => {
    renderBoard([need('g', 'Groceries'), need('rent', 'Rent')], { changedIds: new Set(['g']) });
    expect(screen.getByRole('button', { name: 'Groceries, changed' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Rent' })).toBeTruthy();
  });

  it('puts items that suggestions cannot change in a part of their own', async () => {
    const { onselect } = renderBoard([
      need('rent', 'Rent'),
      need('c', 'Coffee', {}, { goal: { kind: 'none' }, monthly: milli(0) }),
      fund('target-balance'),
    ]);
    const part = within(screen.getByRole('list', { name: 'No tier needed' }));
    expect(part.getAllByRole('listitem')).toHaveLength(2);
    await fireEvent.click(part.getByRole('button', { name: 'Coffee' }));
    expect(onselect.mock.calls).toEqual([['c']]);
  });

  it('shows no lanes when no item of the group needs a tier', () => {
    renderBoard([fund('target-balance')]);
    expect(screen.getAllByRole('list')).toHaveLength(1);
    expect(screen.queryByText(/can change/)).toBeNull();
  });

  it('takes the planning amount of a balance goal', async () => {
    const { onupdate } = renderBoard([fund('target-balance')]);
    expect(
      screen.getByText('No monthly rate in YNAB. Enter a planning amount to count it.'),
    ).toBeTruthy();
    await commitText(
      screen.getByRole('textbox', {
        name: 'Planning amount for Emergency fund (dollars per month)',
      }),
      '50',
    );
    expect(onupdate.mock.calls).toEqual([['f', { planningMonthly: 50_000 }]]);
  });

  it.each([
    ['nothing until a planning amount is entered', {}, ''],
    ['a planning amount of 0', { planningMonthly: milli(0) }, '0'],
  ])('shows %s', (_, setup, text) => {
    renderBoard([fund('target-balance', setup)]);
    expect(screen.getByRole('textbox', { name: /^Planning amount/ })).toHaveProperty('value', text);
  });

  it('stops asking for a planning amount once one is entered', () => {
    renderBoard([fund('target-balance', { planningMonthly: milli(50_000) })]);
    expect(
      screen.getByText('No monthly rate in YNAB. Counted at your planning amount.'),
    ).toBeTruthy();
    expect(
      screen.getByRole('textbox', {
        name: 'Planning amount for Emergency fund (dollars per month)',
      }),
    ).toHaveProperty('value', '50');
  });

  // "plan", not "budget", in each text: YNAB's OAuth app review asks for it.
  it.each<[BalanceReason, string]>([
    ['target-balance', 'No monthly rate in YNAB.'],
    ['no-date', 'YNAB goal has no target date.'],
    ['no-months', 'YNAB goal has no months left in its period.'],
    ['no-target', 'YNAB goal has no target amount.'],
    ['negative-target', 'YNAB goal has a negative target.'],
  ])('says why a %s goal has no monthly amount', (reason, text) => {
    renderBoard([fund(reason)]);
    expect(screen.getByRole('listitem').textContent).toContain(text);
    expect(screen.getByRole('listitem').textContent).not.toMatch(/budget/i);
  });

  it('says when the group has no item', () => {
    renderBoard([goalRow({ place: 'want' })]);
    expect(screen.getByText('No items in Needs yet.')).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
  });
});
