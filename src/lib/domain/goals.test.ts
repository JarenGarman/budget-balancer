import { describe, expect, it } from 'vitest';
import * as v from 'valibot';
import fixture from '../../../tests/fixtures/categories.json';
import { CategoriesResponseSchema, type YnabCategory } from '../ynab/schemas';
import {
  describeGoal,
  monthlyEquivalent,
  sameYnabGoal,
  toGoal,
  withMonthly,
  type Goal,
} from './goals';

/** A visible category with no goal; tests override only the fields they care about. */
function category(overrides: Partial<YnabCategory> = {}): YnabCategory {
  return {
    id: 'c1',
    category_group_id: 'g1',
    name: 'Test',
    hidden: false,
    internal: false,
    deleted: false,
    budgeted: 0,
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

const weekly60: Goal = {
  kind: 'repeating',
  amount: 60_000,
  unit: 'week',
  every: 1,
  snoozed: false,
};

const dated: Goal = {
  kind: 'dated',
  target: 1_200_000,
  targetDate: '2027-06-30',
  monthsLeft: 7,
  fundedBefore: 500_000,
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
          goal_target: 100_000,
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
        goal_target: 1_500_000,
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
          goal_target: 100_000,
          goal_cadence: 2,
          goal_cadence_frequency: frequency,
        }),
      );
      expect(goal).toMatchObject({ kind: 'repeating', unit: 'week', every: 1 });
    },
  );

  it.each(['MF', 'DEBT'] as const)('maps %s with no cadence to every 1 month', (type) => {
    for (const cadence of [null, 0]) {
      expect(
        toGoal(category({ goal_type: type, goal_target: 250_000, goal_cadence: cadence })),
      ).toEqual({
        kind: 'repeating',
        amount: 250_000,
        unit: 'month',
        every: 1,
        snoozed: false,
      });
    }
  });

  it('maps TBD to dated and works out what was funded before this month', () => {
    const goal = toGoal(
      category({
        goal_type: 'TBD',
        goal_target: 1_200_000,
        goal_target_date: '2027-06-30',
        goal_cadence: 0,
        goal_months_to_budget: 7,
        goal_overall_funded: 600_000,
        budgeted: 100_000,
      }),
    );
    expect(goal).toEqual(dated);
  });

  it('maps NEED with no repeat and a date to dated', () => {
    const goal = toGoal(
      category({
        goal_type: 'NEED',
        goal_target: 1_200_000,
        goal_target_date: '2027-06-30',
        goal_cadence: 0,
        goal_months_to_budget: 7,
        goal_overall_funded: 400_000,
        budgeted: 100_000,
      }),
    );
    expect(goal).toMatchObject({ kind: 'dated', fundedBefore: 300_000, monthsLeft: 7 });
  });

  it('treats missing funding and months left on a dated goal as 0', () => {
    const goal = toGoal(
      category({ goal_type: 'TBD', goal_target: 300_000, goal_target_date: '2027-01-31' }),
    );
    expect(goal).toEqual({
      kind: 'dated',
      target: 300_000,
      targetDate: '2027-01-31',
      monthsLeft: 0,
      fundedBefore: 0,
      snoozed: false,
    });
  });

  it.each([
    { type: 'TB', cadence: 0, date: null },
    { type: 'TB', cadence: null, date: '2027-01-01' },
    { type: 'NEED', cadence: 0, date: null },
    { type: 'NEED', cadence: null, date: null },
    { type: 'TBD', cadence: 0, date: null },
  ] as const)(
    'maps $type with cadence $cadence and date $date to balance',
    ({ type, cadence, date }) => {
      const goal = toGoal(
        category({
          goal_type: type,
          goal_target: 10_000_000,
          goal_cadence: cadence,
          goal_target_date: date,
        }),
      );
      expect(goal).toEqual({ kind: 'balance', target: 10_000_000, snoozed: false });
    },
  );

  it('treats a goal with no target amount as a target of 0', () => {
    expect(toGoal(category({ goal_type: 'MF', goal_cadence: 1 }))).toMatchObject({ amount: 0 });
  });

  it('carries the snoozed flag', () => {
    const goal = toGoal(
      category({
        goal_type: 'NEED',
        goal_target: 200_000,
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

  it('converts a yearly $1,200 goal', () => {
    expect(
      monthlyEquivalent({
        kind: 'repeating',
        amount: 1_200_000,
        unit: 'year',
        every: 1,
        snoozed: false,
      }),
    ).toBe(100_000);
  });

  it('converts a $300 goal every 3 months (cadence 4)', () => {
    const goal = toGoal(category({ goal_type: 'NEED', goal_target: 300_000, goal_cadence: 4 }));
    expect(monthlyEquivalent(goal)).toBe(100_000);
  });

  it('converts a $200 goal every 2 months (cadence 1, frequency 2)', () => {
    const goal = toGoal(
      category({
        goal_type: 'NEED',
        goal_target: 200_000,
        goal_cadence: 1,
        goal_cadence_frequency: 2,
      }),
    );
    expect(monthlyEquivalent(goal)).toBe(100_000);
  });

  it('converts a $2,400 goal every 2 years (cadence 14)', () => {
    const goal = toGoal(category({ goal_type: 'NEED', goal_target: 2_400_000, goal_cadence: 14 }));
    expect(monthlyEquivalent(goal)).toBe(100_000);
  });

  it('converts a $250 DEBT goal', () => {
    const goal = toGoal(category({ goal_type: 'DEBT', goal_target: 250_000, goal_cadence: null }));
    expect(monthlyEquivalent(goal)).toBe(250_000);
  });

  it('converts a $60 goal every 2 weeks', () => {
    expect(monthlyEquivalent({ ...weekly60, every: 2 })).toBe(130_000);
  });

  it('rounds to whole milliunits', () => {
    expect(monthlyEquivalent({ ...weekly60, amount: 50_000 })).toBe(216_667);
  });

  it('spreads what is left of a dated goal over the months left', () => {
    expect(monthlyEquivalent(dated)).toBe(100_000);
  });

  it('treats 0 months left on a dated goal as 1', () => {
    expect(monthlyEquivalent({ ...dated, monthsLeft: 0 })).toBe(700_000);
  });

  it('never gives a dated goal funded past its target a negative amount', () => {
    expect(monthlyEquivalent({ ...dated, fundedBefore: 1_500_000 })).toBe(0);
  });

  it('uses the planning amount for a balance goal, or 0 without one', () => {
    const balance: Goal = { kind: 'balance', target: 10_000_000, snoozed: false };
    expect(monthlyEquivalent(balance)).toBe(0);
    expect(monthlyEquivalent(balance, 50_000)).toBe(50_000);
  });

  it('gives 0 for no goal, even with a planning amount', () => {
    expect(monthlyEquivalent({ kind: 'none' }, 50_000)).toBe(0);
  });

  it("matches the spec's formula for every dated goal in the fixture", () => {
    const response = v.parse(CategoriesResponseSchema, fixture);
    const categories = response.data.category_groups.flatMap((g) => g.categories);
    const datedCategories = categories.filter((c) => toGoal(c).kind === 'dated');
    expect(datedCategories.length).toBeGreaterThanOrEqual(2);
    for (const c of datedCategories) {
      const left = (c.goal_overall_left ?? 0) + c.budgeted;
      const months = Math.max(c.goal_months_to_budget ?? 0, 1);
      expect(monthlyEquivalent(toGoal(c)), c.name).toBe(Math.round(left / months));
    }
  });
});

describe('withMonthly', () => {
  it('converts back into a weekly goal and rounds to whole dollars', () => {
    expect(describeGoal(withMonthly(weekly60, 216_667))).toBe('$50/week');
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
      const goal: Goal = { kind: 'repeating', amount: 1, unit, every, snoozed: true };
      expect(withMonthly(goal, monthly)).toEqual({ ...goal, amount });
    },
  );

  it('rounds to the given unit', () => {
    expect(withMonthly(weekly60, 216_667, 10_000)).toMatchObject({ amount: 50_000 });
    expect(withMonthly(weekly60, 216_667, 1)).toMatchObject({ amount: 50_000 });
    expect(withMonthly(weekly60, 220_000, 5_000)).toMatchObject({ amount: 50_000 });
  });

  it('changes the target of a dated goal and keeps its date', () => {
    expect(withMonthly(dated, 50_000)).toEqual({ ...dated, target: 850_000 });
  });

  it('treats 0 months left as 1 when converting a dated goal back', () => {
    expect(withMonthly({ ...dated, monthsLeft: 0 }, 50_000)).toMatchObject({ target: 550_000 });
  });

  it('returns balance and no-goal goals unchanged', () => {
    const balance: Goal = { kind: 'balance', target: 10_000_000, snoozed: false };
    expect(withMonthly(balance, 50_000)).toBe(balance);
    const none: Goal = { kind: 'none' };
    expect(withMonthly(none, 50_000)).toBe(none);
  });

  it('returns the goal unchanged when the monthly amount does not change', () => {
    const odd: Goal = { ...weekly60, amount: 60_500 };
    expect(withMonthly(odd, monthlyEquivalent(odd))).toBe(odd);
    const overfunded: Goal = { ...dated, fundedBefore: 1_500_000 };
    expect(withMonthly(overfunded, monthlyEquivalent(overfunded))).toBe(overfunded);
  });

  it.each([-1, 0.5, Number.NaN])('rejects a monthly amount of %s', (monthly) => {
    expect(() => withMonthly(weekly60, monthly)).toThrow(RangeError);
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
    expect(sameYnabGoal(dated, { ...dated, monthsLeft: 6, fundedBefore: 600_000 })).toBe(true);
    expect(sameYnabGoal(weekly60, { ...weekly60, snoozed: true })).toBe(true);
  });

  it.each([
    [weekly60, { ...weekly60, amount: 50_000 }],
    [weekly60, { ...weekly60, unit: 'month' }],
    [weekly60, { ...weekly60, every: 2 }],
    [dated, { ...dated, target: 850_000 }],
    [dated, { ...dated, targetDate: '2027-07-31' }],
    [
      { kind: 'balance', target: 1, snoozed: false },
      { kind: 'balance', target: 2, snoozed: false },
    ],
    [weekly60, { kind: 'none' }],
    [{ kind: 'none' }, dated],
  ] as [Goal, Goal][])('is false when the goals differ (%#)', (a, b) => {
    expect(sameYnabGoal(a, b)).toBe(false);
  });

  it('is true for two empty goals', () => {
    expect(sameYnabGoal({ kind: 'none' }, { kind: 'none' })).toBe(true);
  });
});

describe('describeGoal', () => {
  it.each([
    [weekly60, '$60/week'],
    [{ ...weekly60, every: 2 }, '$60 every 2 weeks'],
    [{ ...weekly60, unit: 'month' }, '$60/month'],
    [{ ...weekly60, unit: 'month', every: 3 }, '$60 every 3 months'],
    [{ ...weekly60, amount: 1_200_000, unit: 'year' }, '$1,200/year'],
    [{ ...weekly60, amount: 2_400_000, unit: 'year', every: 2 }, '$2,400 every 2 years'],
    [{ ...weekly60, amount: 60_500 }, '$60.50/week'],
    [dated, '$1,200 by Jun 2027'],
    [{ ...dated, targetDate: '2027-01-01' }, '$1,200 by Jan 2027'],
    [{ kind: 'balance', target: 10_000_000, snoozed: false }, '$10,000 balance'],
    [{ kind: 'none' }, 'No goal'],
  ] as [Goal, string][])('describes goal %# as %s', (goal, text) => {
    expect(describeGoal(goal)).toBe(text);
  });
});
