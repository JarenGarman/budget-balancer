import { describe, expect, it } from 'vitest';
import { defaultSetup } from '../setup/setup-schema';
import { emptyPreview, type Preview } from '../setup/storage';
import { category } from '../state/test-fixtures';
import type { YnabCategory } from '../ynab/schemas';
import { categoryRows, type CategoryRow } from './categorize';
import { buildChangeList, setProposal, toggleDone } from './changes';
import type { ChangeableGoal } from './goals';
import type { GoalProposal, Tag } from './types';
import { milli } from '../money';

/** Groceries: $`amount` a week. */
function weekly(id = 'g', amount = 60_000): YnabCategory {
  return {
    ...category(id),
    name: 'Groceries',
    goal_type: 'NEED',
    goal_target: milli(amount),
    goal_cadence: 2,
  };
}

/** Laptop: $1,200 by June 2027, $500 funded before this month, 7 months left. */
function dated(id = 'l'): YnabCategory {
  return {
    ...category(id),
    name: 'Laptop',
    goal_type: 'TBD',
    goal_target: milli(1_200_000),
    goal_target_date: '2027-06-30',
    goal_months_to_budget: 7,
    goal_overall_funded: milli(600_000),
    budgeted: milli(100_000),
  };
}

/** Rows for `cats`, each tagged `tag` (Need by default). */
function rows(cats: YnabCategory[], tag: Tag | null = 'need'): CategoryRow[] {
  const setup = defaultSetup('p1');
  for (const c of cats) {
    setup.categories[c.id] = {
      tier: 'B',
      locked: false,
      minimumPerPeriod: milli(0),
      ...(tag === null ? {} : { tag }),
    };
  }
  return categoryRows(cats, setup);
}

const perWeek = (amount: number): GoalProposal => ({
  kind: 'repeating',
  amount: milli(amount),
  unit: 'week',
  every: 1,
});

function goalOf(c: YnabCategory): ChangeableGoal {
  const goal = rows([c])[0]?.goal;
  if (goal?.kind !== 'repeating' && goal?.kind !== 'dated') throw new Error('not changeable');
  return goal;
}

/** The preview after proposing `p` for Groceries while YNAB has `$60/week`. */
function proposing(p: GoalProposal, preview: Preview = emptyPreview()): Preview {
  return setProposal(preview, 'g', goalOf(weekly()), p);
}

describe('setProposal', () => {
  it('records the proposal and the YNAB goal it starts from', () => {
    expect(proposing(perWeek(50_000))).toEqual({
      ...emptyPreview(),
      proposed: { g: perWeek(50_000) },
      from: { g: perWeek(60_000) },
    });
  });

  it('starts over when the proposal changes: new start, not ticked', () => {
    const before = { ...proposing(perWeek(50_000)), from: { g: perWeek(65_000) }, done: ['g'] };
    const next = proposing(perWeek(40_000), before);
    expect(next.from).toEqual({ g: perWeek(60_000) });
    expect(next.done).toEqual([]);
  });

  it('leaves the preview as it is when the proposal is the same', () => {
    const before = { ...proposing(perWeek(50_000)), from: { g: perWeek(65_000) }, done: ['g'] };
    expect(proposing(perWeek(50_000), before)).toBe(before);
  });

  it('removes a proposal, its start and its tick', () => {
    const before = { ...proposing(perWeek(50_000)), done: ['g'] };
    expect(setProposal(before, 'g', goalOf(weekly()), null)).toEqual(emptyPreview());
  });

  it('does not change the preview it is given', () => {
    const before = emptyPreview();
    proposing(perWeek(50_000), before);
    expect(before).toEqual(emptyPreview());
  });
});

describe('toggleDone', () => {
  it('ticks an item off once, and back', () => {
    const ticked = toggleDone(toggleDone(emptyPreview(), 'g', true), 'g', true);
    expect(ticked.done).toEqual(['g']);
    expect(toggleDone(ticked, 'g', false).done).toEqual([]);
  });
});

describe('buildChangeList', () => {
  it('lists a change in YNAB terms: $60/week → $50/week', () => {
    expect(buildChangeList(rows([weekly()]), proposing(perWeek(50_000)))).toEqual([
      { categoryId: 'g', name: 'Groceries', from: '$60/week', to: '$50/week', status: 'todo' },
    ]);
  });

  it('keeps a dated goal’s date and changes its target total', () => {
    const preview = setProposal(emptyPreview(), 'l', goalOf(dated()), {
      kind: 'dated',
      target: milli(850_000),
      targetDate: '2027-06-30',
    });
    expect(buildChangeList(rows([dated()]), preview)[0]).toMatchObject({
      from: '$1,200 by Jun 2027',
      to: '$850 by Jun 2027',
    });
  });

  it('describes a cut to nothing', () => {
    expect(buildChangeList(rows([weekly()]), proposing(perWeek(0)))[0]?.to).toBe('$0/week');
  });

  it('leaves out a proposal that is the goal YNAB already has (Review Focus 5)', () => {
    expect(buildChangeList(rows([weekly()]), proposing(perWeek(60_000)))).toEqual([]);
  });

  it('never lists a balance goal or a category with no goal', () => {
    const balance = { ...category('e'), goal_type: 'TB' as const, goal_target: milli(1) };
    const preview: Preview = {
      ...emptyPreview(),
      proposed: { e: perWeek(1), n: perWeek(1) },
      from: { e: perWeek(2), n: perWeek(2) },
    };
    expect(buildChangeList(rows([balance, category('n')]), preview)).toEqual([]);
  });

  it('lists only categories with a proposal, in YNAB’s order', () => {
    const cats = [weekly('a'), weekly('b'), weekly('c')];
    let preview = emptyPreview();
    for (const id of ['c', 'a']) preview = setProposal(preview, id, goalOf(weekly(id)), perWeek(1));
    expect(buildChangeList(rows(cats), preview).map((c) => c.categoryId)).toEqual(['a', 'c']);
  });

  it('ignores proposals for categories that no longer exist', () => {
    expect(buildChangeList([], proposing(perWeek(50_000)))).toEqual([]);
  });

  it.each([['excluded' as const], [null]])(
    'leaves out a category that is %s rather than in a group (spec §5.7)',
    (tag) => {
      expect(buildChangeList(rows([weekly()], tag), proposing(perWeek(50_000)))).toEqual([]);
    },
  );

  it('shows an item ticked off as ticked', () => {
    const preview = toggleDone(proposing(perWeek(50_000)), 'g', true);
    expect(buildChangeList(rows([weekly()]), preview)[0]?.status).toBe('ticked');
  });

  it('shows an item as done in YNAB once the YNAB goal matches its proposal', () => {
    // The user changed Groceries to $50/week in YNAB and reloaded.
    const preview = proposing(perWeek(50_000));
    expect(buildChangeList(rows([weekly('g', 50_000)]), preview)).toEqual([
      { categoryId: 'g', name: 'Groceries', from: '$60/week', to: '$50/week', status: 'inYnab' },
    ]);
  });

  it('keeps showing an item done in YNAB after it leaves its group', () => {
    const preview = proposing(perWeek(50_000));
    expect(buildChangeList(rows([weekly('g', 50_000)], 'excluded'), preview)[0]?.status).toBe(
      'inYnab',
    );
  });

  it('lists the change again, un-ticked, from a different goal set in YNAB', () => {
    // Ticked, but $55/week was typed in YNAB by mistake.
    const preview = toggleDone(proposing(perWeek(50_000)), 'g', true);
    expect(buildChangeList(rows([weekly('g', 55_000)]), preview)).toEqual([
      { categoryId: 'g', name: 'Groceries', from: '$55/week', to: '$50/week', status: 'todo' },
    ]);
  });

  it('keeps a dated proposal’s target when a month passes (no drift)', () => {
    const preview = setProposal(emptyPreview(), 'l', goalOf(dated()), {
      kind: 'dated',
      target: milli(1_500_000),
      targetDate: '2027-06-30',
    });
    // A month on: one month fewer to go and $100 more funded.
    const later = { ...dated(), goal_months_to_budget: 6, goal_overall_funded: milli(700_000) };
    expect(buildChangeList(rows([later]), preview)[0]?.to).toBe('$1,500 by Jun 2027');
  });
});
