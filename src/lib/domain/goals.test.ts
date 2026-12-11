import { describe, expect, it } from 'vitest';
import * as v from 'valibot';
import fixture from '../../../tests/fixtures/categories.json';
import { CategoriesResponseSchema, type YnabCategory } from '../ynab/schemas';
import {
  applyProposal,
  describeGoal,
  formatGoalAmount,
  isChangeable,
  monthlyEquivalent,
  sameProposal,
  sameYnabGoal,
  toGoal,
  toProposal,
  withMonthly,
  type ChangeableGoal,
  type Goal,
} from './goals';
import { milli } from '../money';
import { uncheckedMilli } from '../test-money';

/** A visible category with no goal; tests override only the fields they care about. */
function category(overrides: Partial<YnabCategory> = {}): YnabCategory {
  return {
    id: 'c1',
    category_group_id: 'g1',
    name: 'Test',
    hidden: false,
    internal: false,
    deleted: false,
    budgeted: milli(0),
    goal_type: null,
    goal_target: null,
    goal_target_date: null,
    goal_cadence: null,
    goal_cadence_frequency: null,
    goal_months_to_budget: null,
    goal_overall_funded: null,
    goal_overall_left: null,
    goal_snoozed_at: null,
    ...overrides,
  };
}

type Repeating = Extract<Goal, { kind: 'repeating' }>;
type Dated = Extract<Goal, { kind: 'dated' }>;
type Balance = Extract<Goal, { kind: 'balance' }>;

const weekly60: Repeating = {
  kind: 'repeating',
  amount: milli(60_000),
  unit: 'week',
  every: 1,
  snoozed: false,
};

const dated: Dated = {
  kind: 'dated',
  target: milli(1_200_000),
  targetDate: '2027-06-30',
  monthsLeft: 7,
  fundedBefore: milli(500_000),
  snoozed: false,
};

describe('toGoal', () => {
  it('maps a category without a goal to none', () => {
    expect(toGoal(category())).toEqual({ kind: 'none' });
  });

  it.each([
    { cadence: 1, frequency: 1, unit: 'month', every: 1 },
    { cadence: 1, frequency: 2, unit: 'month', every: 2 },
    { cadence: 2, frequency: 1, unit: 'week', every: 1 },
    { cadence: 2, frequency: 3, unit: 'week', every: 3 },
    { cadence: 13, frequency: 1, unit: 'year', every: 1 },
    { cadence: 13, frequency: 2, unit: 'year', every: 2 },
    { cadence: 3, frequency: 1, unit: 'month', every: 2 },
    { cadence: 4, frequency: 9, unit: 'month', every: 3 },
    { cadence: 12, frequency: 0, unit: 'month', every: 11 },
    { cadence: 14, frequency: 5, unit: 'year', every: 2 },
  ] as const)(
    'maps cadence $cadence, frequency $frequency to every $every $unit',
    ({ cadence, frequency, unit, every }) => {
      const goal = toGoal(
        category({
          goal_type: 'NEED',
          goal_target: milli(100_000),
          goal_cadence: cadence,
          goal_cadence_frequency: frequency,
        }),
      );
      expect(goal).toEqual({ kind: 'repeating', amount: 100_000, unit, every, snoozed: false });
    },
  );

  it('keeps a repeating NEED goal repeating when it also has a date', () => {
    const goal = toGoal(
      category({
        goal_type: 'NEED',
        goal_target: milli(1_500_000),
        goal_target_date: '2026-12-01',
        goal_cadence: 1,
        goal_cadence_frequency: 1,
      }),
    );
    expect(goal.kind).toBe('repeating');
  });

  it.each([null, 0, -1])(
    'treats a missing or invalid frequency (%s) for cadences 1, 2 and 13 as 1',
    (frequency) => {
      const goal = toGoal(
        category({
          goal_type: 'NEED',
          goal_target: milli(100_000),
          goal_cadence: 2,
          goal_cadence_frequency: frequency,
        }),
      );
      expect(goal).toMatchObject({ kind: 'repeating', unit: 'week', every: 1 });
    },
  );

  describe.each(['MF', 'DEBT'] as const)('%s', (type) => {
    it.each([null, 0])('maps cadence %s to every 1 month', (cadence) => {
      expect(
        toGoal(category({ goal_type: type, goal_target: milli(250_000), goal_cadence: cadence })),
      ).toEqual({
        kind: 'repeating',
        amount: 250_000,
        unit: 'month',
        every: 1,
        snoozed: false,
      });
    });
  });

  it('ignores the cadence of a TBD goal', () => {
    const goal = toGoal(
      category({
        goal_type: 'TBD',
        goal_target: milli(1_200_000),
        goal_target_date: '2027-06-30',
        goal_cadence: 1,
        goal_cadence_frequency: 1,
        goal_months_to_budget: 7,
      }),
    );
    expect(goal.kind).toBe('dated');
  });

  it('ignores the cadence of a TB goal', () => {
    const goal = toGoal(
      category({ goal_type: 'TB', goal_target: milli(10_000_000), goal_cadence: 1 }),
    );
    expect(goal).toMatchObject({ kind: 'balance', reason: 'target-balance' });
  });

  it('maps TBD to dated and works out what was funded before this month', () => {
    const goal = toGoal(
      category({
        goal_type: 'TBD',
        goal_target: milli(1_200_000),
        goal_target_date: '2027-06-30',
        goal_cadence: 0,
        goal_months_to_budget: 7,
        goal_overall_funded: milli(600_000),
        budgeted: milli(100_000),
      }),
    );
    expect(goal).toEqual(dated);
  });

  it('maps NEED with no repeat and a date to dated', () => {
    const goal = toGoal(
      category({
        goal_type: 'NEED',
        goal_target: milli(1_200_000),
        goal_target_date: '2027-06-30',
        goal_cadence: 0,
        goal_months_to_budget: 7,
        goal_overall_funded: milli(400_000),
        budgeted: milli(100_000),
      }),
    );
    expect(goal).toMatchObject({ kind: 'dated', fundedBefore: 300_000, monthsLeft: 7 });
  });

  it('treats missing funding on a dated goal as 0', () => {
    const goal = toGoal(
      category({
        goal_type: 'TBD',
        goal_target: milli(300_000),
        goal_target_date: '2027-01-31',
        goal_months_to_budget: 3,
      }),
    );
    expect(goal).toEqual({
      kind: 'dated',
      target: 300_000,
      targetDate: '2027-01-31',
      monthsLeft: 3,
      fundedBefore: 0,
      snoozed: false,
    });
  });

  it('never counts more assigned this month than was funded in all (funding before is 0 or more)', () => {
    const base = {
      goal_type: 'TBD',
      goal_target: milli(300_000),
      goal_target_date: '2027-01-31',
      goal_months_to_budget: 3,
      budgeted: milli(100_000),
    } as const;
    expect(toGoal(category({ ...base, goal_overall_funded: null }))).toMatchObject({
      fundedBefore: 0,
    });
    expect(toGoal(category({ ...base, goal_overall_funded: milli(40_000) }))).toMatchObject({
      fundedBefore: 0,
    });
  });

  it.each([
    { type: 'TB', cadence: 0, date: null, reason: 'target-balance' },
    { type: 'TB', cadence: null, date: '2027-01-01', reason: 'target-balance' },
    { type: 'NEED', cadence: 0, date: null, reason: 'target-balance' },
    { type: 'NEED', cadence: null, date: null, reason: 'target-balance' },
    { type: 'TBD', cadence: 0, date: null, reason: 'no-date' },
  ] as const)(
    'maps $type with cadence $cadence and date $date to balance ($reason)',
    ({ type, cadence, date, reason }) => {
      const goal = toGoal(
        category({
          goal_type: type,
          goal_target: milli(10_000_000),
          goal_cadence: cadence,
          goal_target_date: date,
          goal_months_to_budget: 5,
        }),
      );
      expect(goal).toEqual({ kind: 'balance', target: 10_000_000, snoozed: false, reason });
    },
  );

  it.each(['TBD', 'NEED'] as const)(
    'flags a dated %s goal with no months-left count instead of guessing one',
    (type) => {
      const goal = toGoal(
        category({
          goal_type: type,
          goal_target: milli(12_000_000),
          goal_target_date: '2028-06-30',
          goal_cadence: 0,
          goal_months_to_budget: null,
        }),
      );
      expect(goal).toEqual({
        kind: 'balance',
        target: 12_000_000,
        snoozed: false,
        reason: 'no-months',
      });
    },
  );

  it.each(['MF', 'NEED', 'DEBT', 'TBD', 'TB'] as const)(
    'flags a %s goal with no target amount instead of treating it as zero',
    (type) => {
      const goal = toGoal(
        category({
          goal_type: type,
          goal_cadence: 1,
          goal_target_date: '2027-06-30',
          goal_months_to_budget: 7,
        }),
      );
      expect(goal).toEqual({ kind: 'balance', target: 0, snoozed: false, reason: 'no-target' });
    },
  );

  it('flags a goal with a negative target, which no rate can be worked out from', () => {
    const goal = toGoal(
      category({ goal_type: 'MF', goal_target: milli(-50_000), goal_cadence: 1 }),
    );
    expect(goal).toEqual({
      kind: 'balance',
      target: -50_000,
      snoozed: false,
      reason: 'negative-target',
    });
    expect(withMonthly(goal, monthlyEquivalent(goal))).toBe(goal);
  });

  it('carries the snoozed flag on a flagged goal', () => {
    const goal = toGoal(
      category({ goal_type: 'MF', goal_cadence: 1, goal_snoozed_at: '2026-11-28T17:04:12.000Z' }),
    );
    expect(goal).toMatchObject({ kind: 'balance', snoozed: true });
  });

  it('carries the snoozed flag', () => {
    const goal = toGoal(
      category({
        goal_type: 'NEED',
        goal_target: milli(200_000),
        goal_cadence: 1,
        goal_cadence_frequency: 1,
        goal_snoozed_at: '2026-11-28T17:04:12.000Z',
      }),
    );
    expect(goal).toMatchObject({ snoozed: true });
  });
});

describe('monthlyEquivalent', () => {
  it('converts a weekly $60 goal', () => {
    expect(monthlyEquivalent(weekly60)).toBe(260_000);
  });

  it('can return an amount past the safe integer range, which milli() lets through', () => {
    // A goal row shows this as "too large per month" (ADR 0015), so milli() must not throw.
    const huge = milli(Number.MAX_SAFE_INTEGER);
    const goal = {
      kind: 'repeating',
      amount: huge,
      unit: 'week',
      every: 1,
      snoozed: false,
    } as const;
    expect(monthlyEquivalent(goal)).toBeGreaterThan(Number.MAX_SAFE_INTEGER);
  });

  it('converts a yearly $1,200 goal', () => {
    expect(
      monthlyEquivalent({
        kind: 'repeating',
        amount: milli(1_200_000),
        unit: 'year',
        every: 1,
        snoozed: false,
      }),
    ).toBe(100_000);
  });

  it('converts a $300 goal every 3 months (cadence 4)', () => {
    const goal = toGoal(
      category({ goal_type: 'NEED', goal_target: milli(300_000), goal_cadence: 4 }),
    );
    expect(monthlyEquivalent(goal)).toBe(100_000);
  });

  it('converts a $200 goal every 2 months (cadence 1, frequency 2)', () => {
    const goal = toGoal(
      category({
        goal_type: 'NEED',
        goal_target: milli(200_000),
        goal_cadence: 1,
        goal_cadence_frequency: 2,
      }),
    );
    expect(monthlyEquivalent(goal)).toBe(100_000);
  });

  it('converts a $2,400 goal every 2 years (cadence 14)', () => {
    const goal = toGoal(
      category({ goal_type: 'NEED', goal_target: milli(2_400_000), goal_cadence: 14 }),
    );
    expect(monthlyEquivalent(goal)).toBe(100_000);
  });

  it('converts a $250 DEBT goal', () => {
    const goal = toGoal(
      category({ goal_type: 'DEBT', goal_target: milli(250_000), goal_cadence: null }),
    );
    expect(monthlyEquivalent(goal)).toBe(250_000);
  });

  it('converts a $60 goal every 2 weeks', () => {
    expect(monthlyEquivalent({ ...weekly60, every: 2 })).toBe(130_000);
  });

  it('rounds to whole milliunits', () => {
    expect(monthlyEquivalent({ ...weekly60, amount: milli(50_000) })).toBe(216_667);
  });

  it('spreads what is left of a dated goal over the months left', () => {
    expect(monthlyEquivalent(dated)).toBe(100_000);
  });

  it('treats 0 months left on a dated goal as 1', () => {
    expect(monthlyEquivalent({ ...dated, monthsLeft: 0 })).toBe(700_000);
  });

  it('never gives a dated goal funded past its target a negative amount', () => {
    expect(monthlyEquivalent({ ...dated, fundedBefore: milli(1_500_000) })).toBe(0);
  });

  it("ignores this month's assignment for a goal funded past its target", () => {
    // target 1,000,000; funded 1,200,000 in all, 300,000 of it this month; 2 months left.
    const goal = toGoal(
      category({
        goal_type: 'TBD',
        goal_target: milli(1_000_000),
        goal_target_date: '2027-01-31',
        goal_months_to_budget: 2,
        goal_overall_funded: milli(1_200_000),
        goal_overall_left: milli(0),
        budgeted: milli(300_000),
      }),
    );
    expect(monthlyEquivalent(goal)).toBe(50_000);
  });

  it('uses the planning amount for a balance goal, or 0 without one', () => {
    const balance: Balance = {
      kind: 'balance',
      target: milli(10_000_000),
      snoozed: false,
      reason: 'target-balance',
    };
    expect(monthlyEquivalent(balance)).toBe(0);
    expect(monthlyEquivalent(balance, milli(50_000))).toBe(50_000);
  });

  it('gives 0 for no goal, even with a planning amount', () => {
    expect(monthlyEquivalent({ kind: 'none' }, milli(50_000))).toBe(0);
  });

  it("agrees with YNAB's goal_overall_left for fixture goals not funded past their target", () => {
    const response = v.parse(CategoriesResponseSchema, fixture);
    const categories = response.data.category_groups.flatMap((g) => g.categories);
    const datedCategories = categories.filter(
      (c) => toGoal(c).kind === 'dated' && (c.goal_overall_funded ?? 0) <= (c.goal_target ?? 0),
    );
    expect(datedCategories.length).toBeGreaterThanOrEqual(2);
    for (const c of datedCategories) {
      const left = (c.goal_overall_left ?? 0) + c.budgeted;
      const months = Math.max(c.goal_months_to_budget ?? 0, 1);
      expect(monthlyEquivalent(toGoal(c)), c.name).toBe(Math.round(left / months));
    }
  });
});

describe('withMonthly', () => {
  it('refuses a plain number for the monthly amount or the unit', () => {
    // @ts-expect-error -- the monthly amount is milliunits, not dollars.
    expect(withMonthly(weekly60, 216_667)).toEqual(withMonthly(weekly60, milli(216_667)));
    // @ts-expect-error -- the rounding unit is milliunits.
    expect(withMonthly(weekly60, milli(216_667), 1000)).toBeTruthy();
  });

  it('converts back into a weekly goal and rounds to whole dollars', () => {
    expect(describeGoal(withMonthly(weekly60, milli(216_667)))).toBe('$50/week');
  });

  it.each([
    { unit: 'week', every: 2, monthly: 130_000, amount: 60_000 },
    { unit: 'month', every: 1, monthly: 123_400, amount: 123_000 },
    { unit: 'month', every: 3, monthly: 100_000, amount: 300_000 },
    { unit: 'year', every: 1, monthly: 100_000, amount: 1_200_000 },
    { unit: 'year', every: 2, monthly: 100_000, amount: 2_400_000 },
  ] as const)(
    'converts $monthly a month back to every $every $unit',
    ({ unit, every, monthly, amount }) => {
      const goal: Goal = { kind: 'repeating', amount: milli(1), unit, every, snoozed: true };
      expect(withMonthly(goal, milli(monthly))).toEqual({ ...goal, amount });
    },
  );

  it('rounds once, so an amount just under a half unit rounds down', () => {
    // 218,832 × 12 / 52 = 50,499.69 milli: $50, not $51 (rounding to milli first gives 50,500).
    expect(withMonthly(weekly60, milli(218_832))).toMatchObject({ amount: 50_000 });
  });

  it('can round a small suggestion down to a $0 goal', () => {
    expect(withMonthly(weekly60, milli(1_000))).toMatchObject({ amount: 0 });
  });

  it('rounds to the given unit', () => {
    expect(withMonthly(weekly60, milli(216_667), milli(10_000))).toMatchObject({ amount: 50_000 });
    expect(withMonthly(weekly60, milli(216_667), milli(1))).toMatchObject({ amount: 50_000 });
    expect(withMonthly(weekly60, milli(220_000), milli(5_000))).toMatchObject({ amount: 50_000 });
  });

  it('changes the target of a dated goal and keeps its date', () => {
    expect(withMonthly(dated, milli(50_000))).toEqual({ ...dated, target: 850_000 });
  });

  it('never proposes a negative target, even when cut to 0', () => {
    const goal = toGoal(
      category({
        goal_type: 'TBD',
        goal_target: milli(300_000),
        goal_target_date: '2027-01-31',
        goal_months_to_budget: 3,
        budgeted: milli(100_000),
      }),
    );
    expect(monthlyEquivalent(goal)).toBe(100_000);
    expect(withMonthly(goal, milli(0))).toMatchObject({ target: 0 });
  });

  it('keeps the rounding error of a dated target within one unit spread over the months left', () => {
    const goal: Dated = {
      ...dated,
      target: milli(1_000_000),
      monthsLeft: 3,
      fundedBefore: milli(333_333),
    };
    const result = withMonthly(goal, milli(100_000));
    expect(result).toMatchObject({ target: 633_000 });
    expect(Math.abs(monthlyEquivalent(result) - 100_000)).toBeLessThanOrEqual(1_000 / 3);
  });

  it('treats 0 months left as 1 when converting a dated goal back', () => {
    expect(withMonthly({ ...dated, monthsLeft: 0 }, milli(50_000))).toMatchObject({
      target: 550_000,
    });
  });

  it('returns balance and no-goal goals unchanged', () => {
    const balance: Balance = {
      kind: 'balance',
      target: milli(10_000_000),
      snoozed: false,
      reason: 'target-balance',
    };
    expect(withMonthly(balance, milli(50_000))).toBe(balance);
    const none: Goal = { kind: 'none' };
    expect(withMonthly(none, milli(50_000))).toBe(none);
  });

  it('returns the goal unchanged when the monthly amount does not change', () => {
    const odd: Goal = { ...weekly60, amount: milli(60_500) };
    expect(withMonthly(odd, monthlyEquivalent(odd))).toBe(odd);
    const overfunded: Goal = { ...dated, fundedBefore: milli(1_500_000) };
    expect(withMonthly(overfunded, monthlyEquivalent(overfunded))).toBe(overfunded);
  });

  it.each([-1, 0.5, Number.NaN])('rejects a monthly amount of %s', (monthly) => {
    expect(() => withMonthly(weekly60, uncheckedMilli(monthly))).toThrow(RangeError);
  });

  it.each([0, -1, 0.5])('rejects a rounding unit of %s on every path', (unit) => {
    expect(() => withMonthly(weekly60, milli(100_000), uncheckedMilli(unit))).toThrow(RangeError);
    expect(() => withMonthly(weekly60, monthlyEquivalent(weekly60), uncheckedMilli(unit))).toThrow(
      RangeError,
    );
    expect(() => withMonthly({ kind: 'none' }, milli(100_000), uncheckedMilli(unit))).toThrow(
      RangeError,
    );
  });
});

describe('sameYnabGoal', () => {
  it('is true after a round trip through the monthly amount (no-op change)', () => {
    expect(sameYnabGoal(weekly60, withMonthly(weekly60, monthlyEquivalent(weekly60)))).toBe(true);
  });

  it('is true for every fixture goal after a round trip', () => {
    const response = v.parse(CategoriesResponseSchema, fixture);
    for (const c of response.data.category_groups.flatMap((g) => g.categories)) {
      const goal = toGoal(c);
      expect(sameYnabGoal(goal, withMonthly(goal, monthlyEquivalent(goal))), c.name).toBe(true);
    }
  });

  it('compares what the user sets in YNAB, not funding progress or snoozing', () => {
    expect(sameYnabGoal(dated, { ...dated, monthsLeft: 6, fundedBefore: milli(600_000) })).toBe(
      true,
    );
    expect(sameYnabGoal(weekly60, { ...weekly60, snoozed: true })).toBe(true);
  });

  const balance1: Balance = {
    kind: 'balance',
    target: milli(1_200_000),
    snoozed: false,
    reason: 'no-date',
  };
  const different: [Goal, Goal][] = [
    [weekly60, { ...weekly60, amount: milli(50_000) }],
    [weekly60, { ...weekly60, unit: 'month' }],
    [weekly60, { ...weekly60, every: 2 }],
    [dated, { ...dated, target: milli(850_000) }],
    [dated, { ...dated, targetDate: '2027-07-31' }],
    [balance1, { ...balance1, target: milli(2) }],
    [balance1, dated],
    [dated, balance1],
    [weekly60, { kind: 'none' }],
    [{ kind: 'none' }, dated],
  ];
  it.each(different)('is false when the goals differ (%#)', (a, b) => {
    expect(sameYnabGoal(a, b)).toBe(false);
  });

  it('is true for two empty goals', () => {
    expect(sameYnabGoal({ kind: 'none' }, { kind: 'none' })).toBe(true);
  });
});

describe('describeGoal', () => {
  const cases: [Goal, string][] = [
    [weekly60, '$60/week'],
    [{ ...weekly60, every: 2 }, '$60 every 2 weeks'],
    [{ ...weekly60, unit: 'month' }, '$60/month'],
    [{ ...weekly60, unit: 'month', every: 3 }, '$60 every 3 months'],
    [{ ...weekly60, amount: milli(1_200_000), unit: 'year' }, '$1,200/year'],
    [{ ...weekly60, amount: milli(2_400_000), unit: 'year', every: 2 }, '$2,400 every 2 years'],
    [{ ...weekly60, amount: milli(60_500) }, '$60.50/week'],
    [{ ...weekly60, amount: milli(0) }, '$0/week'],
    [{ ...weekly60, amount: milli(10) }, '$0.01/week'],
    [dated, '$1,200 by Jun 2027'],
    [{ ...dated, targetDate: '2027-01-01' }, '$1,200 by Jan 2027'],
    [
      { kind: 'balance', target: milli(10_000_000), snoozed: false, reason: 'target-balance' },
      '$10,000 balance',
    ],
    [
      { kind: 'balance', target: milli(0), snoozed: false, reason: 'no-target' },
      'Goal with no target',
    ],
    [{ kind: 'none' }, 'No goal'],
  ];
  it.each(cases)('describes goal %# as %s', (goal, text) => {
    expect(describeGoal(goal)).toBe(text);
  });
});

describe('proposals', () => {
  const weekly: Goal = {
    kind: 'repeating',
    amount: milli(60_000),
    unit: 'week',
    every: 1,
    snoozed: true,
  };
  const dated: Goal = {
    kind: 'dated',
    target: milli(1_200_000),
    targetDate: '2027-06-30',
    monthsLeft: 7,
    fundedBefore: milli(500_000),
    snoozed: false,
  };
  const balance: Goal = {
    kind: 'balance',
    target: milli(1),
    snoozed: false,
    reason: 'target-balance',
  };

  it('says which goals suggestions can change', () => {
    expect(isChangeable(weekly)).toBe(true);
    expect(isChangeable(dated)).toBe(true);
    expect(isChangeable(balance)).toBe(false);
    expect(isChangeable({ kind: 'none' })).toBe(false);
  });

  it('keeps only what the user sets in YNAB', () => {
    if (!isChangeable(weekly) || !isChangeable(dated)) throw new Error('changeable');
    expect(toProposal(weekly)).toEqual({
      kind: 'repeating',
      amount: 60_000,
      unit: 'week',
      every: 1,
    });
    expect(toProposal(dated)).toEqual({
      kind: 'dated',
      target: 1_200_000,
      targetDate: '2027-06-30',
    });
  });

  it('compares proposals by every field', () => {
    const p = { kind: 'repeating', amount: milli(60_000), unit: 'week', every: 1 } as const;
    expect(sameProposal(p, { ...p })).toBe(true);
    expect(sameProposal(p, { ...p, amount: milli(50_000) })).toBe(false);
    expect(sameProposal(p, { ...p, every: 2 })).toBe(false);
    expect(
      sameProposal(p, { kind: 'dated', target: milli(60_000), targetDate: '2027-06-30' }),
    ).toBe(false);
    const d = { kind: 'dated', target: milli(1), targetDate: '2027-06-30' } as const;
    expect(sameProposal(d, { ...d })).toBe(true);
    expect(sameProposal(d, { ...d, targetDate: '2027-07-31' })).toBe(false);
  });

  it('gives the goal a proposal describes, keeping a dated goal’s funding progress', () => {
    if (!isChangeable(weekly) || !isChangeable(dated)) throw new Error('changeable');
    const p = { kind: 'repeating', amount: milli(50_000), unit: 'month', every: 2 } as const;
    expect(applyProposal(weekly, p)).toEqual({ ...p, snoozed: true });
    expect(
      applyProposal(dated, { kind: 'dated', target: milli(850_000), targetDate: '2027-09-30' }),
    ).toEqual({
      ...dated,
      target: 850_000,
      targetDate: '2027-09-30',
    });
  });

  it('cannot work out a dated proposal for a goal that is no longer dated', () => {
    if (!isChangeable(weekly)) throw new Error('changeable');
    expect(
      applyProposal(weekly, { kind: 'dated', target: milli(1), targetDate: '2027-06-30' }),
    ).toBeNull();
  });

  it('keeps the kind of goal through withMonthly', () => {
    if (!isChangeable(dated)) throw new Error('changeable');
    const result: ChangeableGoal = withMonthly(dated, milli(50_000));
    expect(result.kind).toBe('dated');
  });
});

describe('formatGoalAmount', () => {
  it('drops .00 but keeps other cents', () => {
    expect(formatGoalAmount(milli(150_000))).toBe('$150');
    expect(formatGoalAmount(milli(150_500))).toBe('$150.50');
  });
});
