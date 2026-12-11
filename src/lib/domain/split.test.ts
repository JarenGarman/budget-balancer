import { describe, expect, it } from 'vitest';
import { computeSplit, type SplitRow } from './split';
import { DEFAULT_SHARES, type Group } from './types';
import { milli } from '../money';
import { uncheckedMilli } from '../test-money';

function row(
  group: Group | 'untagged',
  monthly: number,
  categoryId = `${group}-${String(monthly)}`,
): SplitRow {
  return { categoryId, group, monthly: milli(monthly) };
}

const KNOWN_ROWS: readonly SplitRow[] = [
  row('need', 4_000_000),
  row('need', 1_500_000),
  row('want', 2_000_000),
  row('savings', 1_000_000),
  row('untagged', 300_000),
];

describe('computeSplit', () => {
  it('computes totals, percents, targets and gaps for a known split', () => {
    const split = computeSplit(
      KNOWN_ROWS,
      milli(200_000),
      { monthly: milli(10_000_000), retirementMonthly: milli(500_000) },
      DEFAULT_SHARES,
    );
    expect(split).toEqual({
      income: 10_000_000,
      groups: {
        need: { group: 'need', monthly: 5_500_000, percent: 55, target: 5_000_000, gap: -500_000 },
        want: { group: 'want', monthly: 2_000_000, percent: 20, target: 3_000_000, gap: 1_000_000 },
        savings: {
          group: 'savings',
          monthly: 1_500_000,
          percent: 15,
          target: 2_000_000,
          gap: 500_000,
        },
      },
      untagged: 300_000,
      excluded: 200_000,
      unplanned: 700_000,
    });
  });

  it('rounds percents to one decimal', () => {
    const split = computeSplit(
      [row('need', 1_000_000), row('want', 2_000_000)],
      milli(0),
      { monthly: milli(3_000_000), retirementMonthly: milli(0) },
      DEFAULT_SHARES,
    );
    expect(split.groups.need.percent).toBe(33.3);
    expect(split.groups.want.percent).toBe(66.7);
  });

  it('counts retirement as savings', () => {
    const split = computeSplit(
      [],
      milli(0),
      { monthly: milli(4_000_000), retirementMonthly: milli(400_000) },
      DEFAULT_SHARES,
    );
    expect(split.groups.savings.monthly).toBe(400_000);
    expect(split.groups.savings.percent).toBe(10);
    expect(split.unplanned).toBe(3_600_000);
  });

  it('counts untagged rows in untagged and unplanned, not in any group', () => {
    const split = computeSplit(
      [row('untagged', 250_000), row('untagged', 50_000)],
      milli(0),
      { monthly: milli(1_000_000), retirementMonthly: milli(0) },
      DEFAULT_SHARES,
    );
    expect(split.untagged).toBe(300_000);
    expect(split.unplanned).toBe(700_000);
    for (const g of Object.values(split.groups)) expect(g.monthly).toBe(0);
  });

  it('keeps excluded amounts out of the percents and unplanned', () => {
    const base = computeSplit(
      KNOWN_ROWS,
      milli(0),
      { monthly: milli(10_000_000), retirementMonthly: milli(0) },
      DEFAULT_SHARES,
    );
    const withExcluded = computeSplit(
      KNOWN_ROWS,
      milli(900_000),
      { monthly: milli(10_000_000), retirementMonthly: milli(0) },
      DEFAULT_SHARES,
    );
    expect(withExcluded.excluded).toBe(900_000);
    expect(withExcluded.groups).toEqual(base.groups);
    expect(withExcluded.unplanned).toBe(base.unplanned);
  });

  it('shows overcommitment as negative unplanned', () => {
    const split = computeSplit(
      [row('need', 1_200_000)],
      milli(0),
      { monthly: milli(1_000_000), retirementMonthly: milli(0) },
      DEFAULT_SHARES,
    );
    expect(split.unplanned).toBe(-200_000);
    expect(split.groups.need.percent).toBe(120);
    expect(split.groups.need.gap).toBe(-700_000);
  });

  it('gives null percents and no NaN when income is zero (Review Focus 2)', () => {
    const split = computeSplit(
      KNOWN_ROWS,
      milli(100_000),
      { monthly: milli(0), retirementMonthly: milli(0) },
      DEFAULT_SHARES,
    );
    for (const g of Object.values(split.groups)) {
      expect(g.percent).toBeNull();
      expect(g.target).toBe(0);
      expect(g.gap).toBe(g.monthly * -1);
    }
    const numbers = JSON.stringify(split);
    expect(numbers).not.toMatch(/NaN|Infinity/);
    expect(split.unplanned).toBe(-8_800_000);
  });

  it('splits targets exactly so they sum to income', () => {
    const split = computeSplit(
      [],
      milli(0),
      { monthly: milli(1_000_001), retirementMonthly: milli(0) },
      {
        need: 33,
        want: 33,
        savings: 34,
      },
    );
    const { need, want, savings } = split.groups;
    expect(need.target + want.target + savings.target).toBe(1_000_001);
    // The leftover milliunit goes to the largest remainder (savings).
    expect([need.target, want.target, savings.target]).toEqual([330_000, 330_000, 340_001]);
  });

  it('gives a zero share a zero target', () => {
    const split = computeSplit(
      [row('need', 100_000)],
      milli(0),
      { monthly: milli(1_000_000), retirementMonthly: milli(0) },
      { need: 0, want: 50, savings: 50 },
    );
    expect(split.groups.need).toEqual({
      group: 'need',
      monthly: 100_000,
      percent: 10,
      target: 0,
      gap: -100_000,
    });
    expect(split.groups.want.target).toBe(500_000);
  });

  it('rejects a row whose group is not need, want, savings or untagged', () => {
    // Simulates a caller passing a Tag straight through from untyped data.
    const excluded = { categoryId: 'x', group: 'excluded', monthly: 1 } as unknown as SplitRow;
    expect(() =>
      computeSplit(
        [excluded],
        milli(0),
        { monthly: milli(1_000_000), retirementMonthly: milli(0) },
        DEFAULT_SHARES,
      ),
    ).toThrow(RangeError);
  });

  it('rejects totals past the safe integer range', () => {
    const big = Number.MAX_SAFE_INTEGER - 1;
    expect(() =>
      computeSplit(
        [row('need', big), row('want', big)],
        milli(0),
        { monthly: milli(0), retirementMonthly: milli(0) },
        DEFAULT_SHARES,
      ),
    ).toThrow(RangeError);
  });

  it('computes percents without overflow for large safe amounts', () => {
    const big = milli(2 ** 52);
    const split = computeSplit(
      [row('need', big)],
      milli(0),
      { monthly: big, retirementMonthly: milli(0) },
      DEFAULT_SHARES,
    );
    expect(split.groups.need.percent).toBe(100);
  });

  it('uses custom shares', () => {
    const split = computeSplit(
      [],
      milli(0),
      { monthly: milli(1_000_000), retirementMonthly: milli(0) },
      {
        need: 60,
        want: 20,
        savings: 20,
      },
    );
    expect(split.groups.need.target).toBe(600_000);
    expect(split.groups.want.target).toBe(200_000);
  });

  it.each([
    ['do not sum to 100', { need: 50, want: 30, savings: 30 }],
    ['are fractional', { need: 49.5, want: 30.5, savings: 20 }],
    ['are negative', { need: 110, want: -10, savings: 0 }],
  ])('rejects shares that %s', (_label, shares) => {
    expect(() =>
      computeSplit(
        [],
        milli(0),
        { monthly: milli(1_000_000), retirementMonthly: milli(0) },
        shares,
      ),
    ).toThrow(RangeError);
  });

  // Each case names its own check, so a later `milli()` inside computeSplit cannot pass for it.
  it.each([
    ['negative income', [], 0, { monthly: -1, retirementMonthly: 0 }, /^income\.monthly /],
    [
      'negative retirement',
      [],
      0,
      { monthly: 0, retirementMonthly: -1 },
      /^income\.retirementMonthly must/,
    ],
    [
      'retirement larger than income',
      [],
      0,
      { monthly: 0, retirementMonthly: 400_000 },
      /^income\.retirementMonthly is larger/,
    ],
    ['NaN income', [], 0, { monthly: Number.NaN, retirementMonthly: 0 }, /^income\.monthly /],
    [
      'a negative excluded amount',
      [],
      -1,
      { monthly: 0, retirementMonthly: 0 },
      /^excludedMonthly /,
    ],
    [
      'a fractional row amount',
      [{ ...row('need', 0), monthly: uncheckedMilli(1.5) }],
      0,
      { monthly: 0, retirementMonthly: 0 },
      /^monthly of need-0 /,
    ],
    [
      'a negative row amount',
      [row('want', -1)],
      0,
      { monthly: 0, retirementMonthly: 0 },
      /^monthly of want--1 /,
    ],
  ])('rejects %s', (_label, rows: SplitRow[], excluded: number, income, message: RegExp) => {
    const unchecked = {
      monthly: uncheckedMilli(income.monthly),
      retirementMonthly: uncheckedMilli(income.retirementMonthly),
    };
    const run = () => computeSplit(rows, uncheckedMilli(excluded), unchecked, DEFAULT_SHARES);
    expect(run).toThrow(RangeError);
    expect(run).toThrow(message);
  });

  it('refuses plain numbers for amounts', () => {
    const income = { monthly: milli(1_000_000), retirementMonthly: milli(0) };
    // @ts-expect-error -- the excluded amount is milliunits, not a plain number.
    expect(() => computeSplit([], 0, income, DEFAULT_SHARES)).not.toThrow();
    const plainIncome = { monthly: 1000, retirementMonthly: 0 };
    // @ts-expect-error -- income amounts are milliunits.
    expect(() => computeSplit([], milli(0), plainIncome, DEFAULT_SHARES)).not.toThrow();
  });
});
