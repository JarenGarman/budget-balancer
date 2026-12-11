import { describe, expect, it } from 'vitest';
import { defaultSetup } from '../setup/setup-schema';
import { emptyPreview, type Preview } from '../setup/storage';
import { category } from '../state/test-fixtures';
import type { YnabCategory } from '../ynab/schemas';
import { categoryRows, type CategoryRow } from './categorize';
import { buildChangeList, setProposal } from './changes';
import type { ChangeableGoal, Goal } from './goals';
import {
  checkHandEdit,
  handEdit,
  minimumMonthly,
  perPeriod,
  previewRows,
  shortfallMessage,
  suggest,
} from './preview';
import { DEFAULT_ROUNDING_UNIT, type CategorySetup, type GoalProposal, type Setup } from './types';
import { milli } from '../money';

const UNIT = milli(DEFAULT_ROUNDING_UNIT);

const weekly60: ChangeableGoal = {
  kind: 'repeating',
  amount: milli(60_000),
  unit: 'week',
  every: 1,
  snoozed: false,
};
const laptop: ChangeableGoal = {
  kind: 'dated',
  target: milli(1_200_000),
  targetDate: '2027-06-30',
  monthsLeft: 7,
  fundedBefore: milli(500_000),
  snoozed: false,
};
const perMonth = (amount: number): GoalProposal => ({
  kind: 'repeating',
  amount: milli(amount),
  unit: 'month',
  every: 1,
});

function monthlyGoal(id: string, amount: number): YnabCategory {
  return {
    ...category(id),
    name: id,
    goal_type: 'MF',
    goal_target: milli(amount),
    goal_cadence: 1,
  };
}

/** A setup with `income` a month of pay (and optional retirement), and these categories. */
function setupWith(
  categories: Record<string, Partial<CategorySetup>>,
  income: number,
  retirement = 0,
): Setup {
  const full: Setup['categories'] = {};
  for (const [id, s] of Object.entries(categories)) {
    full[id] = { tier: 'B', locked: false, minimumPerPeriod: milli(0), ...s };
  }
  return {
    ...defaultSetup('p1'),
    categories: full,
    incomeSources: [
      {
        id: 's1',
        name: 'Pay',
        netPerPaycheck: milli(income - retirement),
        paychecksPerYear: 12,
        smoothingSetAsidePerPaycheck: milli(0),
        retirementPerPaycheck: milli(retirement),
      },
    ],
  };
}

const THREE = [monthlyGoal('A', 400_000), monthlyGoal('B', 400_000), monthlyGoal('C', 400_000)];

/** The plan's engine example (Task 8): three $400/month needs; Needs' target is $1,000. */
function threeNeeds(
  overrides: Record<string, Partial<CategorySetup>> = {},
  cats: YnabCategory[] = THREE,
): { rows: CategoryRow[]; setup: Setup } {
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

function changeable(goal: Goal | undefined): ChangeableGoal {
  if (goal?.kind !== 'repeating' && goal?.kind !== 'dated') throw new Error('not changeable');
  return goal;
}

describe('minimumMonthly', () => {
  it('converts a minimum in the goal’s own period to a month', () => {
    expect(minimumMonthly(weekly60, milli(40_000))).toBe(173_333);
    expect(minimumMonthly({ ...weekly60, unit: 'year', every: 2 }, milli(240_000))).toBe(10_000);
  });

  it('takes a dated goal’s minimum as monthly already', () => {
    expect(minimumMonthly(laptop, milli(50_000))).toBe(50_000);
  });

  it('is 0 for goals suggestions never change', () => {
    expect(minimumMonthly({ kind: 'none' }, milli(50_000))).toBe(0);
    expect(
      minimumMonthly(
        { kind: 'balance', target: milli(1), snoozed: false, reason: 'target-balance' },
        milli(5),
      ),
    ).toBe(0);
  });
});

describe('perPeriod', () => {
  it('is the goal’s own amount, or a dated goal’s target, with no proposal', () => {
    expect(perPeriod(weekly60, undefined)).toBe(60_000);
    expect(perPeriod(laptop, undefined)).toBe(1_200_000);
  });

  it('is the proposal’s amount or target', () => {
    expect(
      perPeriod(weekly60, { kind: 'repeating', amount: milli(50_000), unit: 'week', every: 1 }),
    ).toBe(50_000);
    expect(
      perPeriod(laptop, { kind: 'dated', target: milli(850_000), targetDate: '2027-06-30' }),
    ).toBe(850_000);
  });

  it('is the goal’s own figure when the proposal is in other terms', () => {
    // YNAB's goal changed from weekly to monthly since the proposal was made.
    expect(
      perPeriod(
        { ...weekly60, unit: 'month' },
        { kind: 'repeating', amount: milli(1), unit: 'week', every: 1 },
      ),
    ).toBe(60_000);
    expect(perPeriod(laptop, { kind: 'dated', target: milli(1), targetDate: '2027-07-31' })).toBe(
      1_200_000,
    );
    expect(perPeriod(laptop, perMonth(1))).toBe(1_200_000);
  });
});

describe('checkHandEdit', () => {
  it('accepts an amount in whole rounding units', () => {
    expect(checkHandEdit(milli(50_000), UNIT)).toBeNull();
    expect(checkHandEdit(milli(0), UNIT)).toBeNull();
  });

  it('asks for whole dollars when the unit is a dollar', () => {
    expect(checkHandEdit(milli(50_500), UNIT)).toBe('Enter whole dollars.');
  });

  it('names any other unit', () => {
    expect(checkHandEdit(milli(50_500), milli(5000))).toBe('Enter a multiple of $5.');
    expect(checkHandEdit(milli(50_505), milli(10))).toBe('Enter a multiple of $0.01.');
  });
});

describe('handEdit', () => {
  it('proposes the typed figure in the goal’s own terms and marks the row edited by hand', () => {
    const next = handEdit(emptyPreview(), 'g', weekly60, milli(50_000), UNIT);
    expect(next.proposed).toEqual({
      g: { kind: 'repeating', amount: 50_000, unit: 'week', every: 1 },
    });
    expect(next.handEdited).toEqual(['g']);
  });

  it('proposes a dated goal’s new target total, even one below what is already funded', () => {
    // $1,500 is funded, past both the old target and the new one.
    const funded = { ...laptop, target: milli(1_000_000), fundedBefore: milli(1_500_000) };
    expect(handEdit(emptyPreview(), 'l', funded, milli(1_500_000), UNIT).proposed).toEqual({
      l: { kind: 'dated', target: 1_500_000, targetDate: '2027-06-30' },
    });
  });

  it('keeps cents exactly when the unit allows them', () => {
    const yearly = { ...weekly60, unit: 'year' as const, every: 2 };
    expect(
      handEdit(emptyPreview(), 'g', yearly, milli(1_200_030), milli(10)).proposed.g,
    ).toMatchObject({
      amount: 1_200_030,
    });
  });

  it('lists a row edited twice once', () => {
    const once = handEdit(emptyPreview(), 'g', weekly60, milli(50_000), UNIT);
    expect(handEdit(once, 'g', weekly60, milli(40_000), UNIT).handEdited).toEqual(['g']);
  });

  it('throws for a figure that is not whole rounding units', () => {
    expect(() => handEdit(emptyPreview(), 'g', weekly60, milli(50_500), UNIT)).toThrow(RangeError);
  });

  it('does not change the preview it is given', () => {
    const p = emptyPreview();
    handEdit(p, 'g', weekly60, milli(50_000), UNIT);
    expect(p).toEqual(emptyPreview());
  });
});

describe('previewRows', () => {
  it('replaces the monthly amount of grouped rows with their proposal’s', () => {
    const { rows } = threeNeeds();
    const preview = setProposal(emptyPreview(), 'A', changeable(rows[0]?.goal), perMonth(300_000));
    expect(previewRows(rows, preview).map((r) => r.monthly)).toEqual([300_000, 400_000, 400_000]);
  });

  it('works out a dated proposal from the goal’s current months and funding', () => {
    const cat: YnabCategory = {
      ...category('l'),
      goal_type: 'TBD',
      goal_target: milli(1_200_000),
      goal_target_date: '2027-06-30',
      goal_months_to_budget: 7,
      goal_overall_funded: milli(500_000),
    };
    const rows = categoryRows([cat], setupWith({ l: { tag: 'need' } }, 1_000_000));
    const preview = setProposal(emptyPreview(), 'l', changeable(rows[0]?.goal), {
      kind: 'dated',
      target: milli(850_000),
      targetDate: '2027-06-30',
    });
    expect(previewRows(rows, preview)[0]?.monthly).toBe(50_000);
  });

  it('keeps the current amount for a dated proposal on a goal that is no longer dated', () => {
    const { rows } = threeNeeds();
    const preview: Preview = {
      ...emptyPreview(),
      proposed: { A: { kind: 'dated', target: milli(1), targetDate: '2027-06-30' } },
    };
    expect(previewRows(rows, preview)[0]?.monthly).toBe(400_000);
  });

  it('ignores proposals for rows outside the groups', () => {
    const { rows } = threeNeeds({ A: { tag: 'excluded' } });
    const preview: Preview = { ...emptyPreview(), proposed: { A: perMonth(1) } };
    expect(previewRows(rows, preview)[0]?.monthly).toBe(400_000);
  });

  it('leaves balance goals at their planning amount', () => {
    const cats = [{ ...category('e'), goal_type: 'TB' as const, goal_target: milli(9_000_000) }];
    const rows = categoryRows(
      cats,
      setupWith({ e: { tag: 'need', planningMonthly: milli(100_000) } }, 1_000_000),
    );
    const preview: Preview = { ...emptyPreview(), proposed: { e: perMonth(1) } };
    expect(previewRows(rows, preview)[0]?.monthly).toBe(100_000);
  });
});

describe('suggest', () => {
  it('proposes the engine’s amounts, rounded to whole dollars in each goal’s terms', () => {
    // Engine: A 390,476, B 247,619, C 361,905 (Task 8). Rounded to $390, $248, $362.
    const { rows, setup } = threeNeeds();
    const { preview, shortfalls } = suggest(rows, setup, emptyPreview(), UNIT);
    expect(preview.proposed).toEqual({
      A: perMonth(390_000),
      B: perMonth(248_000),
      C: perMonth(362_000),
    });
    expect(preview.from).toEqual({
      A: perMonth(400_000),
      B: perMonth(400_000),
      C: perMonth(400_000),
    });
    // Needs reaches its target; Wants and Savings have no goals to raise.
    expect(shortfalls.map((s) => s.group)).toEqual(['want', 'savings']);
  });

  it('keeps hand-edited rows and moves the others around them by weight', () => {
    // A is held at $300 by hand: the $100 cut goes to B (weight 16) and C (weight 4).
    const { rows, setup } = threeNeeds();
    const edited = handEdit(emptyPreview(), 'A', changeable(rows[0]?.goal), milli(300_000), UNIT);
    const { preview } = suggest(rows, setup, edited, UNIT);
    expect(preview.proposed).toEqual({
      A: perMonth(300_000),
      B: perMonth(320_000),
      C: perMonth(380_000),
    });
    expect(preview.handEdited).toEqual(['A']);
  });

  it('never changes a locked goal and drops an earlier suggestion for it', () => {
    const { rows, setup } = threeNeeds({ A: { locked: true } });
    const earlier = setProposal(emptyPreview(), 'A', changeable(rows[0]?.goal), perMonth(1000));
    const { preview } = suggest(rows, setup, earlier, UNIT);
    expect(Object.hasOwn(preview.proposed, 'A')).toBe(false);
  });

  it('drops earlier proposals, hand edits too, for categories no longer in a group', () => {
    const { rows, setup } = threeNeeds({ C: { tag: 'excluded' } });
    const earlier = handEdit(emptyPreview(), 'C', changeable(rows[2]?.goal), milli(1000), UNIT);
    const { preview } = suggest(rows, setup, earlier, UNIT);
    expect(Object.hasOwn(preview.proposed, 'C')).toBe(false);
    expect(preview.handEdited).toEqual([]);
  });

  it('keeps a change already made in YNAB listed as done (ADR 0006)', () => {
    // All three suggestions were made in YNAB; running suggestions again must keep them.
    const { rows, setup } = threeNeeds();
    const first = suggest(rows, setup, emptyPreview(), UNIT).preview;
    const after = threeNeeds({}, [
      monthlyGoal('A', 390_000),
      monthlyGoal('B', 248_000),
      monthlyGoal('C', 362_000),
    ]);
    const { preview } = suggest(after.rows, after.setup, first, UNIT);
    expect(buildChangeList(after.rows, preview).map((c) => [c.from, c.to, c.status])).toEqual([
      ['$400/month', '$390/month', 'inYnab'],
      ['$400/month', '$248/month', 'inYnab'],
      ['$400/month', '$362/month', 'inYnab'],
    ]);
  });

  it('keeps a done-in-YNAB item for a category that has since left its group', () => {
    const { rows, setup } = threeNeeds();
    const first = suggest(rows, setup, emptyPreview(), UNIT).preview;
    const after = threeNeeds({ A: { tag: 'excluded' } }, [
      monthlyGoal('A', 390_000),
      ...THREE.slice(1),
    ]);
    const { preview } = suggest(after.rows, after.setup, first, UNIT);
    expect(preview.proposed.A).toEqual(perMonth(390_000));
  });

  it('makes no proposal for goals already on their suggested amount', () => {
    // Needs' target is exactly the $1,200 the goals add up to.
    const { rows, setup } = threeNeeds();
    const shares = { need: 60, want: 20, savings: 20 };
    const { preview } = suggest(rows, { ...setup, shares }, emptyPreview(), UNIT);
    expect(preview.proposed).toEqual({});
  });

  it('never rounds a goal below its minimum, rounding up one unit instead', () => {
    // B's minimum is $300.40/month; the engine holds B there, and $300 would be below it.
    const { rows, setup } = threeNeeds({ B: { minimumPerPeriod: milli(300_400) } });
    const { preview } = suggest(rows, setup, emptyPreview(), UNIT);
    expect(preview.proposed.B).toEqual(perMonth(301_000));
  });

  it('rounds a weekly goal with a cents minimum up, not down', () => {
    // B is $100/week; its minimum is $69.40/week. The engine holds it there; $69 is below it.
    const cats = [
      monthlyGoal('A', 400_000),
      { ...monthlyGoal('B', 100_000), goal_type: 'NEED' as const, goal_cadence: 2 },
      monthlyGoal('C', 400_000),
    ];
    const { rows, setup } = threeNeeds({ B: { minimumPerPeriod: milli(69_400) } }, cats);
    const { preview } = suggest(rows, setup, emptyPreview(), UNIT);
    expect(preview.proposed.B).toEqual({
      kind: 'repeating',
      amount: 70_000,
      unit: 'week',
      every: 1,
    });
  });

  it('reports a cut the minimums block as a shortfall', () => {
    const { rows, setup } = threeNeeds({
      A: { minimumPerPeriod: milli(400_000) },
      B: { minimumPerPeriod: milli(400_000) },
      C: { minimumPerPeriod: milli(350_000) },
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
      { ...category('e'), goal_type: 'TB' as const, goal_target: milli(9_000_000) },
    ];
    const setup = setupWith(
      { fund: { tag: 'savings' }, e: { tag: 'savings', planningMonthly: milli(50_000) } },
      2_000_000,
      150_000,
    );
    const { preview } = suggest(categoryRows(cats, setup), setup, emptyPreview(), UNIT);
    expect(preview.proposed).toEqual({ fund: perMonth(200_000) });
  });

  it('reports the part of a group that its fixed amounts already put over target', () => {
    // Savings' target is $400, and retirement alone is $500.
    const cats = [monthlyGoal('fund', 100_000)];
    const setup = setupWith({ fund: { tag: 'savings' } }, 2_000_000, 500_000);
    const result = suggest(categoryRows(cats, setup), setup, emptyPreview(), UNIT);
    expect(result.preview.proposed).toEqual({ fund: perMonth(0) });
    expect(result.shortfalls).toContainEqual({
      group: 'savings',
      amount: 100_000,
      direction: 'cut',
    });
  });

  it('gives proposals that the change list shows in YNAB terms', () => {
    const { rows, setup } = threeNeeds();
    const { preview } = suggest(rows, setup, emptyPreview(), UNIT);
    expect(buildChangeList(rows, preview).map((c) => `${c.from} → ${c.to}`)).toEqual([
      '$400/month → $390/month',
      '$400/month → $248/month',
      '$400/month → $362/month',
    ]);
  });
});

describe('shortfallMessage', () => {
  it('says a cut needs unlocking or lower minimums, as spec §5.7 words it', () => {
    expect(shortfallMessage({ group: 'need', amount: milli(150_000), direction: 'cut' }, 50)).toBe(
      'Needs can’t reach 50% without unlocking or lowering minimums ($150 over).',
    );
  });

  it('says a boost needs more goals, as spec §5.7 words it', () => {
    expect(
      shortfallMessage({ group: 'savings', amount: milli(180_000), direction: 'boost' }, 20),
    ).toBe('Savings is $180 short — add goals in YNAB to more savings categories.');
  });

  it('names the group in plain words and shows cents only when there are some', () => {
    expect(
      shortfallMessage({ group: 'want', amount: milli(180_500), direction: 'boost' }, 30),
    ).toBe('Wants is $180.50 short — add goals in YNAB to more wants categories.');
  });
});
