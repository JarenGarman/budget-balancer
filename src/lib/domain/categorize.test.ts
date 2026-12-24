import { describe, expect, it } from 'vitest';
import { defaultSetup } from '../setup/setup-schema';
import { category } from '../state/test-fixtures';
import type { YnabCategory } from '../ynab/schemas';
import {
  categoryRows,
  currentSplit,
  DEFAULT_CATEGORY_SETUP,
  goalPeriod,
  isGroup,
  laneOf,
  withCategory,
  type CategoryPatch,
  type Lane,
  type Place,
} from './categorize';
import type { CategorySetup, Setup } from './types';
import { milli } from '../money';

function weekly(id: string, amount: number): YnabCategory {
  return { ...category(id), goal_type: 'NEED', goal_target: milli(amount), goal_cadence: 2 };
}

function monthly(id: string, amount: number): YnabCategory {
  return { ...category(id), goal_type: 'MF', goal_target: milli(amount), goal_cadence: 1 };
}

function balance(id: string, target: number): YnabCategory {
  return { ...category(id), goal_type: 'TB', goal_target: milli(target) };
}

function setupWith(categories: Setup['categories'], income = 0): Setup {
  return {
    ...defaultSetup('p1'),
    categories,
    incomeSources:
      income === 0
        ? []
        : [
            {
              id: 's1',
              name: 'Pay',
              netPerPaycheck: milli(income),
              paychecksPerYear: 12,
              smoothingSetAsidePerPaycheck: milli(0),
              retirementPerPaycheck: milli(0),
            },
          ],
  };
}

describe('categoryRows', () => {
  it('gives each category its goal, monthly amount and default settings when it has none', () => {
    const [row] = categoryRows([weekly('c1', 60_000)], defaultSetup('p1'));
    expect(row).toEqual({
      id: 'c1',
      name: 'Category c1',
      ynabGroup: null,
      goal: { kind: 'repeating', amount: 60_000, unit: 'week', every: 1, snoozed: false },
      monthly: 260_000,
      setup: DEFAULT_CATEGORY_SETUP,
      place: 'untagged',
    });
  });

  it('places a row by its tag', () => {
    const rows = categoryRows(
      [monthly('a', 1), monthly('b', 1), monthly('c', 1), monthly('d', 1), monthly('e', 1)],
      setupWith({
        a: { ...DEFAULT_CATEGORY_SETUP, tag: 'need' },
        b: { ...DEFAULT_CATEGORY_SETUP, tag: 'want' },
        c: { ...DEFAULT_CATEGORY_SETUP, tag: 'savings' },
        d: { ...DEFAULT_CATEGORY_SETUP, tag: 'excluded' },
      }),
    );
    expect(rows.map((r) => r.place)).toEqual(['need', 'want', 'savings', 'excluded', 'untagged']);
  });

  it('uses the planning amount of a balance goal and ignores it on other goals', () => {
    const rows = categoryRows(
      [balance('b', 5_000_000), monthly('m', 100_000)],
      setupWith({
        b: { ...DEFAULT_CATEGORY_SETUP, planningMonthly: milli(50_000) },
        m: { ...DEFAULT_CATEGORY_SETUP, planningMonthly: milli(50_000) },
      }),
    );
    expect(rows.map((r) => r.monthly)).toEqual([50_000, 100_000]);
  });

  it('keeps categories with no goal, at 0 a month', () => {
    const [row] = categoryRows([category('c1')], defaultSetup('p1'));
    expect(row?.goal).toEqual({ kind: 'none' });
    expect(row?.monthly).toBe(0);
  });

  it('gives the YNAB group of a row, or null when YNAB sends none', () => {
    const rows = categoryRows(
      [{ ...category('a'), category_group_name: 'Bills' }, category('b')],
      defaultSetup('p1'),
    );
    expect(rows.map((r) => r.ynabGroup)).toEqual(['Bills', null]);
  });
});

describe('currentSplit', () => {
  it('totals tagged groups, untagged and excluded goals against planning income', () => {
    const setup = setupWith(
      {
        a: { ...DEFAULT_CATEGORY_SETUP, tag: 'need' },
        b: { ...DEFAULT_CATEGORY_SETUP, tag: 'want' },
        d: { ...DEFAULT_CATEGORY_SETUP, tag: 'excluded' },
      },
      1_000_000,
    );
    const rows = categoryRows(
      [monthly('a', 400_000), monthly('b', 100_000), monthly('c', 50_000), monthly('d', 70_000)],
      setup,
    );
    const split = currentSplit(rows, setup);
    expect(split.income).toBe(1_000_000);
    expect(split.groups.need).toMatchObject({ monthly: 400_000, percent: 40, target: 500_000 });
    expect(split.groups.want).toMatchObject({ monthly: 100_000, percent: 10 });
    expect(split.untagged).toBe(50_000);
    expect(split.excluded).toBe(70_000);
    expect(split.unplanned).toBe(450_000);
  });

  it('gives no percent when there is no income (Review Focus 2)', () => {
    const setup = setupWith({ a: { ...DEFAULT_CATEGORY_SETUP, tag: 'need' } });
    const split = currentSplit(categoryRows([monthly('a', 400_000)], setup), setup);
    expect(split.groups.need.percent).toBeNull();
    expect(split.unplanned).toBe(-400_000);
  });
});

describe('withCategory', () => {
  it('ignores fields given as undefined instead of clearing them', () => {
    const before = setupWith({ c1: { ...DEFAULT_CATEGORY_SETUP, tier: 'S', locked: true } });
    const next = withCategory(before, 'c1', {
      tier: undefined,
      locked: undefined,
      minimumPerPeriod: undefined,
    });
    expect(next.categories.c1).toEqual({ ...DEFAULT_CATEGORY_SETUP, tier: 'S', locked: true });
  });

  it('sets a planning amount and leaves other categories alone', () => {
    const before = setupWith({ other: { ...DEFAULT_CATEGORY_SETUP, tag: 'want' } });
    const next = withCategory(before, 'c1', { planningMonthly: milli(50_000) });
    expect(next.categories.c1).toEqual({ ...DEFAULT_CATEGORY_SETUP, planningMonthly: 50_000 });
    expect(next.categories.other).toBe(before.categories.other);
  });

  it('adds settings for a category that had none, from the defaults', () => {
    const next = withCategory(defaultSetup('p1'), 'c1', { locked: true });
    expect(next.categories.c1).toEqual({ ...DEFAULT_CATEGORY_SETUP, locked: true });
  });

  it('makes a newly sorted item unranked', () => {
    const next = withCategory(defaultSetup('p1'), 'c1', { tag: 'want' });
    expect(next.categories.c1).toEqual({ ...DEFAULT_CATEGORY_SETUP, tag: 'want', unranked: true });
  });

  it.each(['want', 'excluded'] as const)(
    'makes an item unranked in tier B when it moves to %s, and keeps its lock and minimum',
    (tag) => {
      const kept = { locked: true, minimumPerPeriod: milli(5000) };
      const before = setupWith({ c1: { tag: 'need', tier: 'S', ...kept } });
      const next = withCategory(before, 'c1', { tag });
      expect(next.categories.c1).toEqual({ tag, tier: 'B', unranked: true, ...kept });
    },
  );

  it.each<[string, Partial<CategorySetup>]>([
    ['tier', { tier: 'S' }],
    ['unranked mark', { unranked: true }],
  ])('keeps the %s when the item gets the group it already has', (_, overrides) => {
    const item: CategorySetup = { ...DEFAULT_CATEGORY_SETUP, tag: 'need', ...overrides };
    const next = withCategory(setupWith({ c1: item }), 'c1', { tag: 'need' });
    expect(next.categories.c1).toEqual(item);
  });

  it('uses the tier of a patch that also changes the group', () => {
    const next = withCategory(defaultSetup('p1'), 'c1', { tag: 'need', tier: 'A' });
    expect(next.categories.c1).toEqual({ ...DEFAULT_CATEGORY_SETUP, tag: 'need', tier: 'A' });
  });

  it('changes only the given fields and leaves the old setup alone', () => {
    const before = setupWith({ c1: { ...DEFAULT_CATEGORY_SETUP, tag: 'need', tier: 'S' } });
    const next = withCategory(before, 'c1', { locked: true });
    expect(next.categories.c1).toEqual({
      ...DEFAULT_CATEGORY_SETUP,
      tag: 'need',
      tier: 'S',
      locked: true,
    });
    expect(before.categories.c1?.locked).toBe(false);
  });

  it('removes the planning amount when given null', () => {
    const before = setupWith({
      c1: { ...DEFAULT_CATEGORY_SETUP, tag: 'need', planningMonthly: milli(5) },
    });
    const next = withCategory(before, 'c1', { planningMonthly: null });
    expect(next.categories.c1).toEqual({ ...DEFAULT_CATEGORY_SETUP, tag: 'need' });
    expect(Object.hasOwn(next.categories.c1 ?? {}, 'planningMonthly')).toBe(false);
  });

  it('removes the unranked mark when a tier is set, even to the tier it has', () => {
    const before = setupWith({ c1: { ...DEFAULT_CATEGORY_SETUP, tag: 'need', unranked: true } });
    const next = withCategory(before, 'c1', { tier: 'B' });
    expect(next.categories.c1).toEqual({ ...DEFAULT_CATEGORY_SETUP, tag: 'need' });
    expect(next.categories.c1).not.toHaveProperty('unranked');
    expect(before.categories.c1?.unranked).toBe(true);
  });

  it.each<[string, CategoryPatch]>([
    ['the lock', { locked: true }],
    ['the minimum', { minimumPerPeriod: milli(5000) }],
    ['the planning amount', { planningMonthly: milli(5000) }],
    ['a tier given as undefined', { tier: undefined }],
  ])('keeps the unranked mark when the patch has %s', (_, patch) => {
    const before = setupWith({ c1: { ...DEFAULT_CATEGORY_SETUP, tag: 'need', unranked: true } });
    expect(withCategory(before, 'c1', patch).categories.c1?.unranked).toBe(true);
  });
});

describe('laneOf', () => {
  it.each<[string, Partial<CategorySetup>, Lane]>([
    ['the tier of a ranked item', { tier: 'A' }, 'A'],
    ['B for an item saved before the mark existed', {}, 'B'],
    ['unranked for a marked item', { unranked: true }, 'unranked'],
    ['locked for a locked item, whatever its tier', { tier: 'S', locked: true }, 'locked'],
    ['locked for an item that is also unranked', { locked: true, unranked: true }, 'locked'],
  ])('is %s', (_, overrides, lane) => {
    expect(laneOf({ ...DEFAULT_CATEGORY_SETUP, tag: 'need', ...overrides })).toBe(lane);
  });
});

describe('goalPeriod', () => {
  it('names the period a minimum is entered in', () => {
    expect(
      goalPeriod({ kind: 'repeating', amount: milli(1), unit: 'week', every: 1, snoozed: false }),
    ).toBe('per week');
    expect(
      goalPeriod({ kind: 'repeating', amount: milli(1), unit: 'month', every: 3, snoozed: false }),
    ).toBe('every 3 months');
    expect(
      goalPeriod({
        kind: 'dated',
        target: milli(1),
        targetDate: '2027-06-30',
        monthsLeft: 2,
        fundedBefore: milli(0),
        snoozed: false,
      }),
    ).toBe('per month');
  });

  it('is null for goals that suggestions never change', () => {
    expect(goalPeriod({ kind: 'none' })).toBeNull();
    expect(
      goalPeriod({ kind: 'balance', target: milli(1), snoozed: false, reason: 'target-balance' }),
    ).toBeNull();
  });
});

describe('isGroup', () => {
  it('is true for each group and false for Excluded and Untagged', () => {
    const places: Place[] = ['need', 'want', 'savings', 'excluded', 'untagged'];
    expect(places.map(isGroup)).toEqual([true, true, true, false, false]);
  });
});
