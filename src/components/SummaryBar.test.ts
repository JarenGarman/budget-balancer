import { render, screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import { computeSplit, type Split } from '../lib/domain/split';
import { DEFAULT_SHARES } from '../lib/domain/types';
import SummaryBar from './SummaryBar.svelte';

function split(
  rows: { group: 'need' | 'want' | 'savings' | 'untagged'; monthly: number }[],
  income: number,
  excluded = 0,
): Split {
  return computeSplit(
    rows.map((r, i) => ({ categoryId: String(i), ...r })),
    excluded,
    { monthly: income, retirementMonthly: 0 },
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
});
