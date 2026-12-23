import { describe, expect, it } from 'vitest';
import { milli } from '../money';
import { boardOf, changeable, placeIn } from './board';
import { DEFAULT_CATEGORY_SETUP, type CategoryRow, type Place } from './categorize';
import type { Goal } from './goals';
import { DEFAULT_WEIGHTS, type CategorySetup } from './types';

const MONTHLY: Goal = {
  kind: 'repeating',
  amount: milli(80_000),
  unit: 'month',
  every: 1,
  snoozed: false,
};
const DATED: Goal = {
  kind: 'dated',
  target: milli(1_200_000),
  targetDate: '2027-06-30',
  monthsLeft: 6,
  fundedBefore: milli(0),
  snoozed: false,
};
const BALANCE: Goal = {
  kind: 'balance',
  target: milli(5_000_000),
  snoozed: false,
  reason: 'target-balance',
};

function row(
  id: string,
  place: Place,
  setup: Partial<CategorySetup> = {},
  goal: Goal = MONTHLY,
): CategoryRow {
  return {
    id,
    name: `Item ${id}`,
    ynabGroup: null,
    goal,
    monthly: milli(80_000),
    setup: {
      ...DEFAULT_CATEGORY_SETUP,
      ...(place === 'untagged' ? {} : { tag: place }),
      ...setup,
    },
    place,
  };
}

const ids = (rows: readonly CategoryRow[]) => rows.map((r) => r.id);

describe('boardOf', () => {
  it('puts each rankable item of the group in its lane, in the order given', () => {
    const board = boardOf(
      [
        row('phone', 'need', { unranked: true }),
        row('rent', 'need', { tier: 'S', locked: true }),
        row('water', 'need', { tier: 'A' }),
        row('laptop', 'need', { tier: 'A' }, DATED),
        row('fuel', 'need', { unranked: true }),
        row('old', 'need'),
      ],
      'need',
    );
    expect(ids(board.lanes.locked)).toEqual(['rent']);
    expect(ids(board.lanes.S)).toEqual([]);
    expect(ids(board.lanes.A)).toEqual(['water', 'laptop']);
    expect(ids(board.lanes.B)).toEqual(['old']);
    expect(ids(board.lanes.C)).toEqual([]);
    expect(ids(board.lanes.D)).toEqual([]);
    expect(ids(board.lanes.unranked)).toEqual(['phone', 'fuel']);
    expect(board.noTier).toEqual([]);
  });

  it('puts balance goals and items with no goal in noTier, whatever their tier or lock', () => {
    const board = boardOf(
      [
        row('fund', 'savings', { unranked: true }, BALANCE),
        row('coffee', 'savings', { tier: 'S' }, { kind: 'none' }),
        row('house', 'savings', { locked: true }, BALANCE),
      ],
      'savings',
    );
    expect(ids(board.noTier)).toEqual(['fund', 'coffee', 'house']);
    expect(Object.values(board.lanes).flat()).toEqual([]);
  });

  it('leaves out items of other groups, excluded items and untagged items', () => {
    const board = boardOf(
      [
        row('want', 'want'),
        row('excluded', 'excluded'),
        row('untagged', 'untagged'),
        row('fund', 'savings', {}, BALANCE),
      ],
      'need',
    );
    expect(Object.values(board.lanes).flat()).toEqual([]);
    expect(board.noTier).toEqual([]);
  });
});

describe('placeIn', () => {
  it('places in a tier and unlocks', () => {
    expect(placeIn('A')).toEqual({ tier: 'A', locked: false });
  });

  it('locks, and leaves the tier alone', () => {
    expect(placeIn('locked')).toEqual({ locked: true });
  });
});

describe('changeable', () => {
  it('counts the items that suggestions can change', () => {
    const rows = [
      row('locked', 'need', { locked: true }),
      row('never', 'need', { tier: 'S' }),
      row('ranked', 'need', { tier: 'B' }),
      row('unranked', 'need', { unranked: true }),
      row('balance', 'need', {}, BALANCE),
      row('other', 'want'),
    ];
    expect(changeable(rows, 'need', { ...DEFAULT_WEIGHTS, S: 0 })).toEqual({
      canChange: 2,
      total: 4,
    });
    expect(changeable(rows, 'need', DEFAULT_WEIGHTS)).toEqual({ canChange: 3, total: 4 });
  });

  it('counts an unranked item as B', () => {
    const rows = [row('unranked', 'need', { unranked: true })];
    expect(changeable(rows, 'need', { ...DEFAULT_WEIGHTS, B: 0 })).toEqual({
      canChange: 0,
      total: 1,
    });
  });
});
