import { describe, expect, it } from 'vitest';
import { defaultSetup } from '../setup/setup-schema';
import { emptyPreview, type Preview } from '../setup/storage';
import { category } from '../state/test-fixtures';
import type { YnabCategory } from '../ynab/schemas';
import { categoryRows, type CategoryRow } from './categorize';
import { buildChangeList, DEFAULT_ROUNDING_UNIT } from './changes';
import type { Goal } from './goals';
import {
  checkHandEdit,
  handEdit,
  minimumMonthly,
  perPeriod,
  previewRows,
  shortfallMessage,
  suggest,
} from './preview';
import type { CategorySetup, Setup } from './types';

const UNIT = DEFAULT_ROUNDING_UNIT;

const weekly60: Goal = {
  kind: 'repeating',
  amount: 60_000,
  unit: 'week',
  every: 1,
  snoozed: false,
};
const laptop: Goal = {
  kind: 'dated',
  target: 1_200_000,
  targetDate: '2027-06-30',
  monthsLeft: 7,
  fundedBefore: 500_000,
  snoozed: false,
};

function monthlyGoal(id: string, amount: number): YnabCategory {
  return { ...category(id), name: id, goal_type: 'MF', goal_target: amount, goal_cadence: 1 };
}

/** A setup with `income` a month of pay (and optional retirement), and these categories. */
function setupWith(
  categories: Record<string, Partial<CategorySetup>>,
  income: number,
  retirement = 0,
): Setup {
  const full: Setup['categories'] = {};
  for (const [id, s] of Object.entries(categories)) {
    full[id] = { tier: 'B', locked: false, minimumPerPeriod: 0, ...s };
  }
  return {
    ...defaultSetup('p1'),
    categories: full,
    incomeSources: [
      {
        id: 's1',
        name: 'Pay',
        netPerPaycheck: income - retirement,
        paychecksPerYear: 12,
        smoothingSetAsidePerPaycheck: 0,
        retirementPerPaycheck: retirement,
      },
    ],
  };
}

/** The plan's engine example (Task 8): three $400/month needs; Needs' target is $1,000. */
function threeNeeds(overrides: Record<string, Partial<CategorySetup>> = {}): {
  rows: CategoryRow[];
  setup: Setup;
} {
  const cats = [monthlyGoal('A', 400_000), monthlyGoal('B', 400_000), monthlyGoal('C', 400_000)];
  const setup = setupWith(
    {
      A: { tag: 'need', tier: 'S', ...overrides.A },
      B: { tag: 'need', tier: 'D', ...overrides.B },
      C: { tag: 'need', tier: 'B', ...overrides.C },
    },
    2_000_000,
  );
  return { rows: categoryRows(cats, setup), setup };
}

describe('minimumMonthly', () => {
  it('converts a minimum in the goal’s own period to a month', () => {
    expect(minimumMonthly(weekly60, 40_000)).toBe(173_333);
    expect(minimumMonthly({ ...weekly60, unit: 'year', every: 2 }, 240_000)).toBe(10_000);
  });

  it('takes a dated goal’s minimum as monthly already', () => {
    expect(minimumMonthly(laptop, 50_000)).toBe(50_000);
  });

  it('is 0 for goals suggestions never change', () => {
    expect(minimumMonthly({ kind: 'none' }, 50_000)).toBe(0);
    expect(
      minimumMonthly({ kind: 'balance', target: 1, snoozed: false, reason: 'target-balance' }, 5),
    ).toBe(0);
  });
});

describe('perPeriod', () => {
  it('is the goal’s own amount, or a dated goal’s target, with no preview', () => {
    expect(perPeriod(weekly60, undefined, UNIT)).toBe(60_000);
    expect(perPeriod(laptop, undefined, UNIT)).toBe(1_200_000);
  });

  it('is the preview’s amount in the goal’s terms, rounded as the change list rounds it', () => {
    expect(perPeriod(weekly60, 216_667, UNIT)).toBe(50_000);
    expect(perPeriod(laptop, 50_000, UNIT)).toBe(850_000);
  });
});

describe('checkHandEdit', () => {
  it('accepts an amount in whole rounding units', () => {
    expect(checkHandEdit(weekly60, 50_000, UNIT)).toBeNull();
    expect(checkHandEdit(weekly60, 0, UNIT)).toBeNull();
  });

  it('asks for whole dollars when the unit is a dollar', () => {
    expect(checkHandEdit(weekly60, 50_500, UNIT)).toBe('Enter whole dollars.');
  });

  it('names any other unit', () => {
    expect(checkHandEdit(weekly60, 50_500, 5000)).toBe('Enter a multiple of $5.');
    expect(checkHandEdit(weekly60, 50_505, 10)).toBe('Enter a multiple of $0.01.');
  });

  it('keeps a dated goal’s target at or above what is already funded', () => {
    expect(checkHandEdit(laptop, 500_000, UNIT)).toBeNull();
    expect(checkHandEdit(laptop, 400_000, UNIT)).toBe(
      'Enter at least $500.00, the amount already funded.',
    );
  });
});

describe('handEdit', () => {
  it('stores the amount as a monthly amount and marks the row edited by hand', () => {
    const next = handEdit(emptyPreview(), 'g', weekly60, 50_000);
    expect(next.amounts).toEqual({ g: 216_667 });
    expect(next.handEdited).toEqual(['g']);
  });

  it('stores a dated goal’s new target as its monthly amount', () => {
    expect(handEdit(emptyPreview(), 'l', laptop, 850_000).amounts).toEqual({ l: 50_000 });
  });

  it('round-trips to the amount typed, in the change list', () => {
    const cat = {
      ...category('g'),
      goal_type: 'NEED' as const,
      goal_target: 60_000,
      goal_cadence: 2,
    };
    const yearly = { ...cat, goal_cadence: 14 };
    for (const [c, typed] of [
      [cat, 47_000],
      [yearly, 2_347_000],
    ] as const) {
      const goal = categoryRows([c], defaultSetup('p1'))[0]?.goal;
      if (goal?.kind !== 'repeating') throw new Error('expected a repeating goal');
      const p = handEdit(emptyPreview(), 'g', goal, typed);
      expect(perPeriod(goal, p.amounts.g, UNIT)).toBe(typed);
    }
  });

  it('lists a row edited twice once', () => {
    const once = handEdit(emptyPreview(), 'g', weekly60, 50_000);
    expect(handEdit(once, 'g', weekly60, 40_000).handEdited).toEqual(['g']);
  });

  it('throws for a goal suggestions cannot change', () => {
    expect(() => handEdit(emptyPreview(), 'n', { kind: 'none' }, 1000)).toThrow(RangeError);
  });

  it('does not change the preview it is given', () => {
    const p = emptyPreview();
    handEdit(p, 'g', weekly60, 50_000);
    expect(p).toEqual(emptyPreview());
  });
});

describe('previewRows', () => {
  it('replaces the monthly amount of rows with a preview amount', () => {
    const { rows } = threeNeeds();
    const preview: Preview = { ...emptyPreview(), amounts: { A: 300_000 } };
    expect(previewRows(rows, preview).map((r) => r.monthly)).toEqual([300_000, 400_000, 400_000]);
  });

  it('leaves balance goals at their planning amount', () => {
    const cats = [{ ...category('e'), goal_type: 'TB' as const, goal_target: 9_000_000 }];
    const rows = categoryRows(cats, setupWith({ e: { planningMonthly: 100_000 } }, 1_000_000));
    const preview: Preview = { ...emptyPreview(), amounts: { e: 1 } };
    expect(previewRows(rows, preview)[0]?.monthly).toBe(100_000);
  });
});

describe('suggest', () => {
  it('fills the preview from the engine, rounded to whole dollars', () => {
    // Engine: A 390,476, B 247,619, C 361,905 (Task 8). Rounded to $390, $248, $362.
    const { rows, setup } = threeNeeds();
    const { preview, shortfalls } = suggest(rows, setup, emptyPreview(), UNIT);
    expect(preview.amounts).toEqual({ A: 390_000, B: 248_000, C: 362_000 });
    // Needs reaches its target; Wants and Savings have no goals to raise.
    expect(shortfalls.map((s) => s.group)).toEqual(['want', 'savings']);
  });

  it('keeps hand-edited rows and moves the others around them', () => {
    // A is held at $300 by hand, so B and C share the rest of the cut by weight.
    const { rows, setup } = threeNeeds();
    const edited = handEdit(emptyPreview(), 'A', rows[0]?.goal ?? weekly60, 300_000);
    const { preview } = suggest(rows, setup, edited, UNIT);
    expect(preview.amounts.A).toBe(300_000);
    expect(preview.handEdited).toEqual(['A']);
    expect((preview.amounts.B ?? 0) + (preview.amounts.C ?? 0)).toBe(700_000);
  });

  it('never changes a locked goal and drops an earlier suggestion for it', () => {
    const { rows, setup } = threeNeeds({ A: { locked: true } });
    const earlier: Preview = { ...emptyPreview(), amounts: { A: 1000 } };
    const { preview } = suggest(rows, setup, earlier, UNIT);
    expect(Object.hasOwn(preview.amounts, 'A')).toBe(false);
  });

  it('drops earlier suggestions for categories no longer in a group', () => {
    const { rows, setup } = threeNeeds({ C: { tag: 'excluded' } });
    const earlier: Preview = { ...emptyPreview(), amounts: { C: 1000 } };
    expect(Object.hasOwn(suggest(rows, setup, earlier, UNIT).preview.amounts, 'C')).toBe(false);
  });

  it('leaves out goals already on their suggested amount', () => {
    // Needs' target is exactly the $1,200 the goals add up to.
    const { rows, setup } = threeNeeds();
    const { preview } = suggest(
      rows,
      { ...setup, shares: { need: 60, want: 20, savings: 20 } },
      emptyPreview(),
      UNIT,
    );
    expect(preview.amounts).toEqual({});
  });

  it('never rounds a goal below its minimum', () => {
    // B's minimum is $300.40/month; the engine holds B there, and $300 would be below it.
    const { rows, setup } = threeNeeds({ B: { minimumPerPeriod: 300_400 } });
    const { preview } = suggest(rows, setup, emptyPreview(), UNIT);
    expect(preview.amounts.B).toBe(301_000);
  });

  it('reports a cut the minimums block as a shortfall', () => {
    const { rows, setup } = threeNeeds({
      A: { minimumPerPeriod: 400_000 },
      B: { minimumPerPeriod: 400_000 },
      C: { minimumPerPeriod: 350_000 },
    });
    expect(suggest(rows, setup, emptyPreview(), UNIT).shortfalls).toContainEqual({
      group: 'need',
      amount: 150_000,
      direction: 'cut',
    });
  });

  it('reports a boost with no goals to raise as a shortfall (spec §5.7)', () => {
    // Savings' target is $400 and it has no goals.
    const { rows, setup } = threeNeeds();
    expect(suggest(rows, setup, emptyPreview(), UNIT).shortfalls).toContainEqual({
      group: 'savings',
      amount: 400_000,
      direction: 'boost',
    });
  });

  it('counts retirement and balance planning amounts as fixed parts of a group', () => {
    // Savings' target is $400: $150 retirement and a $50 planning amount leave $200 for the
    // one savings goal, which is $300 now.
    const cats = [
      monthlyGoal('fund', 300_000),
      { ...category('e'), goal_type: 'TB' as const, goal_target: 9_000_000 },
    ];
    const setup = setupWith(
      { fund: { tag: 'savings' }, e: { tag: 'savings', planningMonthly: 50_000 } },
      2_000_000,
      150_000,
    );
    const { preview } = suggest(categoryRows(cats, setup), setup, emptyPreview(), UNIT);
    expect(preview.amounts).toEqual({ fund: 200_000 });
  });

  it('reports the part of a group that its fixed amounts already put over target', () => {
    // Savings' target is $400, and retirement alone is $500.
    const cats = [monthlyGoal('fund', 100_000)];
    const setup = setupWith({ fund: { tag: 'savings' } }, 2_000_000, 500_000);
    const { preview, shortfalls } = suggest(categoryRows(cats, setup), setup, emptyPreview(), UNIT);
    expect(preview.amounts).toEqual({ fund: 0 });
    expect(shortfalls).toContainEqual({ group: 'savings', amount: 100_000, direction: 'cut' });
  });

  it('gives suggestions that the change list shows in YNAB terms', () => {
    const { rows, setup } = threeNeeds();
    const cats = [monthlyGoal('A', 400_000), monthlyGoal('B', 400_000), monthlyGoal('C', 400_000)];
    const { preview } = suggest(rows, setup, emptyPreview(), UNIT);
    expect(buildChangeList(cats, preview, UNIT).map((c) => `${c.from} → ${c.to}`)).toEqual([
      '$400/month → $390/month',
      '$400/month → $248/month',
      '$400/month → $362/month',
    ]);
  });
});

describe('shortfallMessage', () => {
  it('says a cut needs unlocking or lower minimums', () => {
    expect(shortfallMessage({ group: 'need', amount: 150_000, direction: 'cut' }, 50)).toBe(
      'Needs can’t reach 50% without unlocking goals or lowering minimums: $150 over.',
    );
  });

  it('says a boost needs more goals, as spec §5.7 words it', () => {
    expect(shortfallMessage({ group: 'savings', amount: 180_000, direction: 'boost' }, 20)).toBe(
      'Savings is $180 short — add goals in YNAB to more savings categories.',
    );
  });

  it('shows cents only when there are some', () => {
    expect(shortfallMessage({ group: 'want', amount: 180_500, direction: 'boost' }, 30)).toBe(
      'Wants is $180.50 short — add goals in YNAB to more want categories.',
    );
  });
});
