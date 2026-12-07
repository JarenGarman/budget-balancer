import { describe, expect, it } from 'vitest';
import { emptyPreview, type Preview } from '../setup/storage';
import { category } from '../state/test-fixtures';
import type { YnabCategory } from '../ynab/schemas';
import { buildChangeList, DEFAULT_ROUNDING_UNIT, relist } from './changes';

/** Groceries: $60 a week, which is $260 a month. */
function weekly(id = 'g', amount = 60_000): YnabCategory {
  return {
    ...category(id),
    name: 'Groceries',
    goal_type: 'NEED',
    goal_target: amount,
    goal_cadence: 2,
  };
}

/** Laptop: $1,200 by June 2027, $500 funded before this month, 7 months left. */
function dated(id = 'l'): YnabCategory {
  return {
    ...category(id),
    name: 'Laptop',
    goal_type: 'TBD',
    goal_target: 1_200_000,
    goal_target_date: '2027-06-30',
    goal_months_to_budget: 7,
    goal_overall_funded: 600_000,
    budgeted: 100_000,
  };
}

function balance(id = 'e'): YnabCategory {
  return { ...category(id), name: 'Emergency', goal_type: 'TB', goal_target: 10_000_000 };
}

function previewOf(amounts: Record<string, number>, extra: Partial<Preview> = {}): Preview {
  return { ...emptyPreview(), amounts, ...extra };
}

const UNIT = DEFAULT_ROUNDING_UNIT;

describe('buildChangeList', () => {
  it('lists a change in YNAB terms: $60/week → $50/week', () => {
    // $50/week is 216,667 milliunits a month.
    expect(buildChangeList([weekly()], previewOf({ g: 216_667 }), UNIT)).toEqual([
      {
        categoryId: 'g',
        name: 'Groceries',
        from: '$60/week',
        to: '$50/week',
        done: false,
        inYnab: false,
      },
    ]);
  });

  it('keeps a dated goal’s date and changes its target total', () => {
    const [change] = buildChangeList([dated()], previewOf({ l: 50_000 }), UNIT);
    expect(change).toMatchObject({ from: '$1,200 by Jun 2027', to: '$850 by Jun 2027' });
  });

  it.each([
    ['the current monthly amount', 260_000],
    ['an amount that rounds back to the current goal', 260_100],
  ])('leaves out a preview of %s (Review Focus 5)', (_, monthly) => {
    expect(buildChangeList([weekly()], previewOf({ g: monthly }), UNIT)).toEqual([]);
  });

  it('never lists a balance goal or a category with no goal', () => {
    const none = { ...category('n'), name: 'Coffee' };
    expect(buildChangeList([balance(), none], previewOf({ e: 50_000, n: 10_000 }), UNIT)).toEqual(
      [],
    );
  });

  it('lists only categories with a preview amount, in YNAB’s order', () => {
    const cats = [weekly('a'), weekly('b'), weekly('c')];
    const ids = buildChangeList(cats, previewOf({ c: 216_667, a: 216_667 }), UNIT).map(
      (c) => c.categoryId,
    );
    expect(ids).toEqual(['a', 'c']);
  });

  it('ignores preview amounts for categories that no longer exist', () => {
    expect(buildChangeList([], previewOf({ gone: 1000 }), UNIT)).toEqual([]);
  });

  it('marks an item ticked off in the preview as done', () => {
    const [change] = buildChangeList([weekly()], previewOf({ g: 216_667 }, { done: ['g'] }), UNIT);
    expect(change?.done).toBe(true);
    expect(change?.inYnab).toBe(false);
  });

  it('shows a listed item as done in YNAB once the YNAB goal matches the preview', () => {
    // The user changed Groceries to $50/week in YNAB and reloaded.
    const preview = previewOf({ g: 216_667 }, { listed: { g: '$60/week' } });
    expect(buildChangeList([weekly('g', 50_000)], preview, UNIT)).toEqual([
      {
        categoryId: 'g',
        name: 'Groceries',
        from: '$60/week',
        to: '$50/week',
        done: true,
        inYnab: true,
      },
    ]);
  });

  it('describes the change from the current YNAB goal while it is still needed', () => {
    // YNAB now says $55/week, which is neither the listed start nor the preview.
    const preview = previewOf({ g: 216_667 }, { listed: { g: '$60/week' } });
    const [change] = buildChangeList([weekly('g', 55_000)], preview, UNIT);
    expect(change).toMatchObject({ from: '$55/week', to: '$50/week', inYnab: false });
  });

  it('rounds to the given unit', () => {
    // $50.40/week in cents stays $50.40; in whole dollars it is $50.
    const monthly = Math.round((50_400 * 52) / 12);
    expect(buildChangeList([weekly()], previewOf({ g: monthly }), 10)[0]?.to).toBe('$50.40/week');
    expect(buildChangeList([weekly()], previewOf({ g: monthly }), UNIT)[0]?.to).toBe('$50/week');
  });
});

describe('relist', () => {
  it('records where a new change starts from', () => {
    const next = relist(emptyPreview(), previewOf({ g: 216_667 }), [weekly()], UNIT);
    expect(next.listed).toEqual({ g: '$60/week' });
  });

  it('records nothing for a preview amount that is not a change', () => {
    const next = relist(
      emptyPreview(),
      previewOf({ g: 260_000, e: 1000 }),
      [weekly(), balance()],
      UNIT,
    );
    expect(next.listed).toEqual({});
  });

  it('keeps the entries of items whose preview amount did not change', () => {
    // Groceries was applied in YNAB, so it is now a no-op that still shows as done.
    const before = previewOf({ g: 216_667, l: 50_000 }, { listed: { g: '$60/week' }, done: ['g'] });
    const after = { ...before, amounts: { ...before.amounts, l: 40_000 } };
    const next = relist(before, after, [weekly('g', 50_000), dated()], UNIT);
    expect(next.listed).toEqual({ g: '$60/week', l: '$1,200 by Jun 2027' });
    expect(next.done).toEqual(['g']);
  });

  it('starts an item over when its preview amount changes: new start, not done', () => {
    const before = previewOf({ g: 216_667 }, { listed: { g: '$65/week' }, done: ['g'] });
    const next = relist(
      before,
      previewOf({ g: 173_333 }, { listed: before.listed, done: ['g'] }),
      [weekly()],
      UNIT,
    );
    expect(next.listed).toEqual({ g: '$60/week' });
    expect(next.done).toEqual([]);
  });

  it('drops the entries of an item whose preview amount is removed', () => {
    const before = previewOf({ g: 216_667 }, { listed: { g: '$60/week' }, done: ['g'] });
    const next = relist(before, { ...before, amounts: {} }, [weekly()], UNIT);
    expect(next.listed).toEqual({});
    expect(next.done).toEqual([]);
  });

  it('does not change the preview it is given', () => {
    const after = previewOf({ g: 216_667 });
    relist(emptyPreview(), after, [weekly()], UNIT);
    expect(after.listed).toEqual({});
  });
});
