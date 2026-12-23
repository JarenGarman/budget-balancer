import { fireEvent, render, screen, within } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import { goalRow } from './test-fixtures';
import GoalRow from './GoalRow.svelte';
import type { CategoryRow } from '../lib/domain/categorize';
import { milli } from '../lib/money';

function renderRow(overrides: Partial<CategoryRow> = {}) {
  const onupdate = vi.fn();
  render(GoalRow, { row: goalRow(overrides), onupdate });
  return onupdate;
}

describe('GoalRow', () => {
  it('shows the name, the goal in YNAB terms and its monthly amount', () => {
    renderRow();
    const item = screen.getByRole('listitem');
    expect(within(item).getByText('Groceries', { selector: 'strong' })).toBeTruthy();
    expect(item.textContent).toContain('$60/week');
    expect(item.textContent).toContain('$260.00/month');
    expect(item.textContent).not.toContain('Snoozed');
  });

  it('says a monthly amount past the safe integer range is too large instead of failing', () => {
    renderRow({ monthly: milli(Number.MAX_SAFE_INTEGER * 4) });
    expect(screen.getByRole('listitem').textContent).toContain('too large per month');
  });

  it('marks a snoozed goal', () => {
    renderRow({
      goal: { kind: 'repeating', amount: milli(60_000), unit: 'week', every: 1, snoozed: true },
    });
    expect(screen.getByText('Snoozed')).toBeTruthy();
  });

  it('tags the category, or untags it', async () => {
    const onupdate = renderRow();
    const select = screen.getByRole('combobox', { name: 'Group for Groceries' });
    expect(select).toHaveProperty('value', '');
    await fireEvent.change(select, { target: { value: 'want' } });
    expect(onupdate).toHaveBeenLastCalledWith({ tag: 'want' });
    await fireEvent.change(select, { target: { value: '' } });
    expect(onupdate).toHaveBeenLastCalledWith({ tag: null });
  });

  it('shows the saved tag', () => {
    renderRow({ setup: { tier: 'B', locked: false, minimumPerPeriod: milli(0), tag: 'excluded' } });
    expect(screen.getByRole('combobox', { name: 'Group for Groceries' })).toHaveProperty(
      'value',
      'excluded',
    );
  });

  it('has only the group select: the board and the item panel have the rest', () => {
    renderRow();
    expect(screen.getAllByRole('combobox')).toHaveLength(1);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('shows a dated goal in YNAB terms', () => {
    renderRow({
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
    expect(screen.getByRole('listitem').textContent).toContain('$1,200 by Jun 2027');
  });

  it('offers the group for a category with no goal', () => {
    renderRow({ goal: { kind: 'none' }, monthly: milli(0) });
    expect(screen.getByRole('listitem').textContent).toContain('No goal');
    expect(screen.getByRole('combobox')).toBeTruthy();
  });
});
