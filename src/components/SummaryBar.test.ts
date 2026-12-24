import { render, screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import { computeSplit, type Split } from '../lib/domain/split';
import { DEFAULT_SHARES } from '../lib/domain/types';
import SummaryBar from './SummaryBar.svelte';
import { milli } from '../lib/money';

function split(
  rows: { group: 'need' | 'want' | 'savings' | 'untagged'; monthly: number }[],
  income: number,
  excluded = 0,
): Split {
  return computeSplit(
    rows.map((r, i) => ({ categoryId: String(i), group: r.group, monthly: milli(r.monthly) })),
    milli(excluded),
    { monthly: milli(income), retirementMonthly: milli(0) },
    DEFAULT_SHARES,
  );
}

const group = (name: string) => screen.getByRole('listitem', { name });

describe('SummaryBar', () => {
  it('gives each group its percent, target and gap in words', () => {
    render(SummaryBar, {
      split: split(
        [
          { group: 'need', monthly: 400_000 },
          { group: 'want', monthly: 450_000 },
          { group: 'savings', monthly: 200_000 },
        ],
        1_000_000,
      ),
      shares: DEFAULT_SHARES,
      untaggedGoals: 0,
    });
    const needs = group('Needs').textContent;
    expect(needs).toContain('40.0%');
    expect(needs).toContain('$400.00/month');
    expect(needs).toContain('target 50% ($500.00)');
    expect(needs).toContain('$100.00 under target');
    expect(group('Wants').textContent).toContain('$150.00 over target');
    expect(group('Savings').textContent).toContain('on target');
  });

  it('marks the target on each bar, hidden from screen readers', () => {
    render(SummaryBar, {
      split: split([], 1_000_000),
      shares: { need: 60, want: 25, savings: 15 },
      untaggedGoals: 0,
    });
    const marks = ['Needs', 'Wants', 'Savings'].map((name) =>
      group(name).querySelector<HTMLElement>('.target'),
    );
    expect(marks.map((mark) => mark?.style.getPropertyValue('--target'))).toEqual([
      '60%',
      '25%',
      '15%',
    ]);
    expect(marks.map((mark) => mark?.getAttribute('aria-hidden'))).toEqual(Array(3).fill('true'));
  });

  // Phones hide the long line, and the mark is hidden from screen readers.
  it('says the target in the short line too', () => {
    render(SummaryBar, {
      split: split([{ group: 'need', monthly: 400_000 }], 1_000_000),
      shares: DEFAULT_SHARES,
      untaggedGoals: 0,
    });
    const brief = group('Needs').querySelector('.brief');
    expect(brief?.textContent).toBe('Target 50%, $100.00 under target');
  });

  it('says how much is overcommitted', () => {
    render(SummaryBar, {
      split: split([{ group: 'need', monthly: 1_100_000 }], 1_000_000),
      shares: DEFAULT_SHARES,
      untaggedGoals: 0,
    });
    expect(screen.getByText('Overcommitted by $100.00/month')).toBeTruthy();
  });

  it('says how much is unplanned, untagged and excluded', () => {
    render(SummaryBar, {
      split: split([{ group: 'untagged', monthly: 50_000 }], 1_000_000, 70_000),
      shares: DEFAULT_SHARES,
      untaggedGoals: 1,
    });
    expect(screen.getByText('Unplanned: $950.00/month')).toBeTruthy();
    expect(screen.getByText(/Untagged: \$50\.00\/month/)).toBeTruthy();
    expect(screen.getByText(/Excluded: \$70\.00\/month/)).toBeTruthy();
  });

  it('shows the Untagged line while an untagged category has a goal, even at $0 (spec §5.2)', () => {
    render(SummaryBar, { split: split([], 1_000_000), shares: DEFAULT_SHARES, untaggedGoals: 2 });
    expect(
      screen.getByText(/Untagged: \$0\.00\/month across 2 categories with goals/),
    ).toBeTruthy();
  });

  it('leaves the Untagged line out when no untagged category has a goal', () => {
    render(SummaryBar, { split: split([], 1_000_000), shares: DEFAULT_SHARES, untaggedGoals: 0 });
    expect(screen.queryByText(/Untagged/)).toBeNull();
  });

  it('asks for income instead of showing percents when income is 0 (Review Focus 2)', () => {
    render(SummaryBar, {
      split: split([{ group: 'need', monthly: 400_000 }], 0),
      shares: DEFAULT_SHARES,
      untaggedGoals: 0,
    });
    expect(screen.getByText(/Enter your income/)).toBeTruthy();
    const needs = group('Needs').textContent;
    expect(needs).toContain('$400.00/month');
    expect(needs).not.toMatch(/%|NaN|Infinity|target/);
    expect(screen.queryByText(/Unplanned|Overcommitted/)).toBeNull();
  });

  describe('with a preview', () => {
    const current = split([{ group: 'need', monthly: 600_000 }], 1_000_000);
    const preview = split([{ group: 'need', monthly: 500_000 }], 1_000_000);

    it('shows each group’s preview percent, amount and gap beside the current ones', () => {
      render(SummaryBar, { split: current, preview, shares: DEFAULT_SHARES, untaggedGoals: 0 });
      const needs = group('Needs').textContent;
      expect(needs).toContain('60.0%');
      expect(needs).toContain('$100.00 over target');
      // Phones show the short line; wider screens the long one.
      expect(needs).toContain('Preview: 50.0%');
      expect(needs).toContain('Preview: 50.0% · $500.00/month · on target');
    });

    it('shows the preview’s unplanned amount', () => {
      render(SummaryBar, { split: current, preview, shares: DEFAULT_SHARES, untaggedGoals: 0 });
      expect(screen.getByText('Unplanned: $400.00/month')).toBeTruthy();
      expect(screen.getByText('Preview unplanned: $500.00/month')).toBeTruthy();
    });

    it('shows a preview overcommitment', () => {
      const over = split([{ group: 'need', monthly: 1_200_000 }], 1_000_000);
      render(SummaryBar, {
        split: current,
        preview: over,
        shares: DEFAULT_SHARES,
        untaggedGoals: 0,
      });
      expect(screen.getByText('Preview overcommitted by $200.00/month')).toBeTruthy();
    });

    it('shows only monthly amounts while there is no income (Review Focus 2)', () => {
      const none = split([{ group: 'need', monthly: 600_000 }], 0);
      const noneAfter = split([{ group: 'need', monthly: 500_000 }], 0);
      render(SummaryBar, {
        split: none,
        preview: noneAfter,
        shares: DEFAULT_SHARES,
        untaggedGoals: 0,
      });
      const needs = group('Needs').textContent;
      expect(needs).toContain('Preview: $500.00/month');
      expect(needs).not.toMatch(/%|NaN|Infinity/);
    });

    it('shows nothing about a preview without one', () => {
      render(SummaryBar, { split: current, shares: DEFAULT_SHARES, untaggedGoals: 0 });
      expect(screen.queryByText(/Preview/)).toBeNull();
    });
  });
});
