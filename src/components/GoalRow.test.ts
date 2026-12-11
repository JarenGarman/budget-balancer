import { fireEvent, render, screen, within } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import { commitText, goalRow } from './test-fixtures';
import GoalRow from './GoalRow.svelte';
import type { CategoryRow } from '../lib/domain/categorize';
import type { GoalProposal } from '../lib/domain/types';
import { milli } from '../lib/money';
import { uncheckedMilli } from '../lib/test-money';

function renderRow(overrides: Partial<CategoryRow> = {}) {
  const onupdate = vi.fn();
  render(GoalRow, { row: goalRow(overrides), onupdate });
  return onupdate;
}

const tier = (name: string) => screen.getByRole('radio', { name });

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
    renderRow({ monthly: uncheckedMilli(Number.MAX_SAFE_INTEGER * 4) });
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

  describe('tier', () => {
    it('is a radio group with the saved tier checked and the only one in the tab order', () => {
      renderRow();
      expect(screen.getByRole('radiogroup', { name: 'Tier for Groceries' })).toBeTruthy();
      expect(tier('B').getAttribute('aria-checked')).toBe('true');
      expect(tier('B').tabIndex).toBe(0);
      expect(tier('A').tabIndex).toBe(-1);
    });

    it('changes with the arrow, Home and End keys, wrapping at the ends', async () => {
      const onupdate = renderRow();
      await fireEvent.keyDown(tier('B'), { key: 'ArrowRight' });
      expect(onupdate).toHaveBeenLastCalledWith({ tier: 'C' });
      expect(document.activeElement).toBe(tier('C'));
      await fireEvent.keyDown(tier('B'), { key: 'ArrowUp' });
      expect(onupdate).toHaveBeenLastCalledWith({ tier: 'A' });
      await fireEvent.keyDown(tier('B'), { key: 'Home' });
      expect(onupdate).toHaveBeenLastCalledWith({ tier: 'S' });
      await fireEvent.keyDown(tier('B'), { key: 'End' });
      expect(onupdate).toHaveBeenLastCalledWith({ tier: 'D' });
      await fireEvent.keyDown(tier('B'), { key: 'Tab' });
      expect(onupdate).toHaveBeenCalledTimes(4);
    });

    it('wraps from S to D and back', async () => {
      const onupdate = renderRow({
        setup: { tier: 'S', locked: false, minimumPerPeriod: milli(0) },
      });
      await fireEvent.keyDown(tier('S'), { key: 'ArrowLeft' });
      expect(onupdate).toHaveBeenLastCalledWith({ tier: 'D' });
      await fireEvent.keyDown(tier('S'), { key: 'ArrowDown' });
      expect(onupdate).toHaveBeenLastCalledWith({ tier: 'A' });
    });

    it('changes on click', async () => {
      const onupdate = renderRow();
      await fireEvent.click(tier('D'));
      expect(onupdate).toHaveBeenLastCalledWith({ tier: 'D' });
    });
  });

  it('shows the lock state to screen readers and toggles it', async () => {
    const onupdate = renderRow({ setup: { tier: 'B', locked: true, minimumPerPeriod: milli(0) } });
    const lock = screen.getByRole('button', { name: 'Lock Groceries' });
    expect(lock.getAttribute('aria-pressed')).toBe('true');
    await fireEvent.click(lock);
    expect(onupdate).toHaveBeenLastCalledWith({ locked: false });
  });

  it('takes the minimum in the goal’s own period', async () => {
    const onupdate = renderRow();
    const input = screen.getByRole('textbox', {
      name: 'Minimum for Groceries (dollars per week)',
    });
    await fireEvent.input(input, { target: { value: '40' } });
    await fireEvent.change(input);
    expect(onupdate).toHaveBeenLastCalledWith({ minimumPerPeriod: 40_000 });
  });

  it('offers a planning amount, not tier or minimum, for a goal with no monthly rate', async () => {
    const onupdate = renderRow({
      goal: { kind: 'balance', target: milli(5_000_000), snoozed: false, reason: 'target-balance' },
      monthly: milli(0),
    });
    expect(screen.getByText(/No monthly rate/)).toBeTruthy();
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(screen.queryByRole('button', { name: /Lock/ })).toBeNull();
    const input = screen.getByRole('textbox', {
      name: 'Planning amount for Groceries (dollars per month)',
    });
    await fireEvent.input(input, { target: { value: '50' } });
    await fireEvent.change(input);
    expect(onupdate).toHaveBeenLastCalledWith({ planningMonthly: 50_000 });
  });

  it('stops asking for a planning amount once one is entered', () => {
    renderRow({
      goal: { kind: 'balance', target: milli(5_000_000), snoozed: false, reason: 'target-balance' },
      monthly: milli(50_000),
      setup: {
        tier: 'B',
        locked: false,
        minimumPerPeriod: milli(0),
        planningMonthly: milli(50_000),
      },
    });
    const item = screen.getByRole('listitem');
    expect(item.textContent).toContain('No monthly rate in YNAB');
    expect(item.textContent).not.toMatch(/enter a planning amount/i);
    expect(item.textContent).toContain('Counted at your planning amount.');
    expect(
      screen.getByRole('textbox', { name: 'Planning amount for Groceries (dollars per month)' }),
    ).toHaveProperty('value', '50');
  });

  it('takes the minimum of a dated goal per month', () => {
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
    expect(
      screen.getByRole('textbox', { name: 'Minimum for Groceries (dollars per month)' }),
    ).toBeTruthy();
  });

  it('says why a goal it could not read has no amount', () => {
    renderRow({
      goal: { kind: 'balance', target: milli(0), snoozed: false, reason: 'no-target' },
      monthly: milli(0),
    });
    expect(screen.getByText(/YNAB goal has no target amount/)).toBeTruthy();
  });

  it('says "plan", not "budget", for a dated goal with no months left (YNAB OAuth review)', () => {
    renderRow({
      goal: { kind: 'balance', target: milli(1_200_000), snoozed: false, reason: 'no-months' },
      monthly: milli(0),
    });
    const text = screen.getByRole('listitem').textContent;
    expect(text).toContain('YNAB goal has no months left in its period.');
    expect(text).not.toMatch(/budget/i);
  });

  it('offers only the tag for a category with no goal', () => {
    renderRow({ goal: { kind: 'none' }, monthly: milli(0) });
    expect(screen.getByRole('listitem').textContent).toContain('No goal');
    expect(screen.getByRole('combobox')).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('radiogroup')).toBeNull();
  });

  describe('preview', () => {
    function renderPreview(overrides: Partial<CategoryRow> = {}, proposal?: GoalProposal) {
      const onpreview = vi.fn();
      render(GoalRow, {
        row: goalRow(overrides),
        onupdate: vi.fn(),
        preview: { proposal, unit: milli(1000), onchange: onpreview },
      });
      return onpreview;
    }
    const field = (name: string) => screen.getByRole('textbox', { name });
    const NEW_GOAL = 'New goal for Groceries (dollars per week)';

    it('shows the current goal in its own terms until there is a preview', () => {
      renderPreview();
      expect(field(NEW_GOAL)).toHaveProperty('value', '60');
    });

    it('shows the proposed amount', () => {
      renderPreview({}, { kind: 'repeating', amount: milli(50_000), unit: 'week', every: 1 });
      expect(field(NEW_GOAL)).toHaveProperty('value', '50');
    });

    it('passes up a typed amount in the goal’s own terms', async () => {
      const onpreview = renderPreview();
      await commitText(field(NEW_GOAL), '45');
      expect(onpreview).toHaveBeenCalledWith(45_000);
    });

    it('refuses an amount that is not whole dollars, and says so', async () => {
      const onpreview = renderPreview();
      await commitText(field(NEW_GOAL), '45.50');
      expect(onpreview).not.toHaveBeenCalled();
      expect(screen.getByText('Enter whole dollars.')).toBeTruthy();
    });

    it('takes a dated goal’s new target total', () => {
      renderPreview({
        name: 'Laptop',
        goal: {
          kind: 'dated',
          target: milli(1_200_000),
          targetDate: '2027-06-30',
          monthsLeft: 7,
          fundedBefore: milli(500_000),
          snoozed: false,
        },
      });
      expect(field('New target for Laptop (dollars by Jun 2027)')).toHaveProperty('value', '1200');
    });

    it('has no field for a goal suggestions cannot change', () => {
      renderPreview({ goal: { kind: 'none' }, monthly: milli(0) });
      expect(screen.queryByRole('textbox', { name: /^New/ })).toBeNull();
    });

    it('has no field when the row is shown without a preview', () => {
      renderRow();
      expect(screen.queryByRole('textbox', { name: /^New/ })).toBeNull();
    });
  });
});
