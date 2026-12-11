import { describe, expect, it } from 'vitest';
import { boostWeights, suggestForGroup, type SuggestItem } from './suggest';
import { DEFAULT_WEIGHTS, type Tier, type TierWeights } from './types';
import { milli } from '../money';
import { uncheckedMilli } from '../test-money';

function item(
  id: string,
  tier: Tier,
  monthly: number,
  extra: Partial<Pick<SuggestItem, 'locked' | 'minimumMonthly'>> = {},
): SuggestItem {
  return { id, tier, monthly: milli(monthly), locked: false, minimumMonthly: milli(0), ...extra };
}

const ABC: readonly SuggestItem[] = [
  item('A', 'S', 400_000),
  item('B', 'D', 400_000),
  item('C', 'B', 400_000),
];

function sum(amounts: Record<string, number>): number {
  return Object.values(amounts).reduce((a, b) => a + b, 0);
}

describe('boostWeights', () => {
  it('mirrors the weights so the least flexible tier gets the most', () => {
    expect(boostWeights(DEFAULT_WEIGHTS)).toEqual({ S: 16, A: 8, B: 4, C: 2, D: 1 });
  });

  it('mirrors custom weights tier by tier', () => {
    expect(boostWeights({ S: 1, A: 3, B: 5, C: 7, D: 9 })).toEqual({
      S: 9,
      A: 7,
      B: 5,
      C: 3,
      D: 1,
    });
  });

  it('keeps a zero weight on its own tier and mirrors only the positive weights', () => {
    expect(boostWeights({ ...DEFAULT_WEIGHTS, S: 0 })).toEqual({ S: 0, A: 16, B: 8, C: 4, D: 2 });
    expect(boostWeights({ ...DEFAULT_WEIGHTS, D: 0 })).toEqual({ S: 8, A: 4, B: 2, C: 1, D: 0 });
    expect(boostWeights({ S: 0, A: 3, B: 0, C: 7, D: 0 })).toEqual({
      S: 0,
      A: 7,
      B: 0,
      C: 3,
      D: 0,
    });
  });
});

describe('suggestForGroup: cut', () => {
  it('spreads a cut in proportion to tier weight', () => {
    expect(suggestForGroup(ABC, milli(1_000_000), DEFAULT_WEIGHTS)).toEqual({
      amounts: { A: 390_476, B: 247_619, C: 361_905 },
      shortfall: 0,
    });
  });

  it('holds a goal at its minimum and spreads its leftover over the others', () => {
    const items = [
      item('A', 'S', 400_000),
      item('B', 'D', 400_000, { minimumMonthly: milli(300_000) }),
      item('C', 'B', 400_000),
    ];
    expect(suggestForGroup(items, milli(1_000_000), DEFAULT_WEIGHTS)).toEqual({
      amounts: { A: 380_000, B: 300_000, C: 320_000 },
      shortfall: 0,
    });
  });

  it('keeps holding goals at their minimum over several rounds', () => {
    // Round 1 (weights 1, 4, 16, cut 210k): C overflows its 10k headroom.
    // Round 2 (weights 1, 4, cut 200k): B overflows its 100k headroom.
    // Round 3: A takes the last 100k.
    const items = [
      item('A', 'S', 500_000),
      item('B', 'B', 500_000, { minimumMonthly: milli(400_000) }),
      item('C', 'D', 500_000, { minimumMonthly: milli(490_000) }),
    ];
    expect(suggestForGroup(items, milli(1_290_000), DEFAULT_WEIGHTS)).toEqual({
      amounts: { A: 400_000, B: 400_000, C: 490_000 },
      shortfall: 0,
    });
  });

  it('never moves a locked goal', () => {
    const items = [item('L', 'D', 400_000, { locked: true }), item('U', 'S', 400_000)];
    expect(suggestForGroup(items, milli(600_000), DEFAULT_WEIGHTS)).toEqual({
      amounts: { L: 400_000, U: 200_000 },
      shortfall: 0,
    });
  });

  it('reports a shortfall when every goal is locked (Review Focus 4)', () => {
    const items = ABC.map((i) => ({ ...i, locked: true }));
    expect(suggestForGroup(items, milli(0), DEFAULT_WEIGHTS)).toEqual({
      amounts: { A: 400_000, B: 400_000, C: 400_000 },
      shortfall: 1_200_000,
    });
  });

  it('reports the whole cut as shortfall when every goal is at its minimum', () => {
    const items = ABC.map((i) => ({ ...i, minimumMonthly: i.monthly }));
    expect(suggestForGroup(items, milli(900_000), DEFAULT_WEIGHTS)).toEqual({
      amounts: { A: 400_000, B: 400_000, C: 400_000 },
      shortfall: 300_000,
    });
  });

  it('cuts to the floors and reports the rest when the cut is larger than all headroom', () => {
    const items = [
      item('A', 'S', 400_000, { minimumMonthly: milli(300_000) }),
      item('B', 'D', 400_000, { minimumMonthly: milli(350_000) }),
    ];
    expect(suggestForGroup(items, milli(500_000), DEFAULT_WEIGHTS)).toEqual({
      amounts: { A: 300_000, B: 350_000 },
      shortfall: 150_000,
    });
  });

  it('leaves a goal already below its minimum unchanged', () => {
    const items = [
      item('A', 'D', 100_000, { minimumMonthly: milli(200_000) }),
      item('B', 'S', 400_000),
    ];
    expect(suggestForGroup(items, milli(300_000), DEFAULT_WEIGHTS)).toEqual({
      amounts: { A: 100_000, B: 200_000 },
      shortfall: 0,
    });
  });

  it('reports the whole cut as shortfall when the total weight is 0', () => {
    const zero: TierWeights = { S: 0, A: 0, B: 0, C: 0, D: 0 };
    expect(suggestForGroup(ABC, milli(1_000_000), zero)).toEqual({
      amounts: { A: 400_000, B: 400_000, C: 400_000 },
      shortfall: 200_000,
    });
  });

  it('never cuts a goal whose tier has weight 0', () => {
    const weights: TierWeights = { ...DEFAULT_WEIGHTS, S: 0 };
    expect(suggestForGroup(ABC, milli(1_000_000), weights)).toEqual({
      amounts: { A: 400_000, B: 240_000, C: 360_000 },
      shortfall: 0,
    });
  });

  it('reports a shortfall when the only weighted goals reach their floors', () => {
    const weights: TierWeights = { ...DEFAULT_WEIGHTS, S: 0 };
    const items = [
      item('A', 'S', 400_000),
      item('B', 'D', 400_000, { minimumMonthly: milli(350_000) }),
    ];
    expect(suggestForGroup(items, milli(600_000), weights)).toEqual({
      amounts: { A: 400_000, B: 350_000 },
      shortfall: 150_000,
    });
  });
});

describe('suggestForGroup: boost', () => {
  it('spreads a boost with mirrored weights, with no upper cap', () => {
    expect(suggestForGroup(ABC, milli(1_410_000), DEFAULT_WEIGHTS)).toEqual({
      amounts: { A: 560_000, B: 410_000, C: 440_000 },
      shortfall: 0,
    });
  });

  it('never moves a locked goal', () => {
    const items = [item('L', 'S', 400_000, { locked: true }), item('U', 'D', 400_000)];
    expect(suggestForGroup(items, milli(1_000_000), DEFAULT_WEIGHTS)).toEqual({
      amounts: { L: 400_000, U: 600_000 },
      shortfall: 0,
    });
  });

  it('never boosts a goal whose tier has weight 0, and still boosts the opposite tier', () => {
    const weights: TierWeights = { ...DEFAULT_WEIGHTS, S: 0 };
    expect(suggestForGroup(ABC, milli(1_500_000), weights)).toEqual({
      amounts: { A: 400_000, B: 460_000, C: 640_000 },
      shortfall: 0,
    });
  });

  it('reports the whole boost as shortfall when every goal is locked', () => {
    const items = ABC.map((i) => ({ ...i, locked: true }));
    expect(suggestForGroup(items, milli(1_500_000), DEFAULT_WEIGHTS)).toEqual({
      amounts: { A: 400_000, B: 400_000, C: 400_000 },
      shortfall: 300_000,
    });
  });

  it('reports the whole boost as shortfall when the group has no goals', () => {
    expect(suggestForGroup([], milli(250_000), DEFAULT_WEIGHTS)).toEqual({
      amounts: {},
      shortfall: 250_000,
    });
  });

  it('reports the whole boost as shortfall when the total weight is 0', () => {
    const zero: TierWeights = { S: 0, A: 0, B: 0, C: 0, D: 0 };
    expect(suggestForGroup(ABC, milli(1_500_000), zero)).toEqual({
      amounts: { A: 400_000, B: 400_000, C: 400_000 },
      shortfall: 300_000,
    });
  });
});

describe('suggestForGroup: general', () => {
  it('returns the amounts unchanged when the group is on target', () => {
    expect(suggestForGroup(ABC, milli(1_200_000), DEFAULT_WEIGHTS)).toEqual({
      amounts: { A: 400_000, B: 400_000, C: 400_000 },
      shortfall: 0,
    });
  });

  it('meets the target or reports exactly what it missed, moving goals only one way', () => {
    const items = [
      item('A', 'S', 123_457),
      item('B', 'A', 98_765, { minimumMonthly: milli(90_000) }),
      item('C', 'C', 333_333),
      item('D', 'D', 10_001, { minimumMonthly: milli(5_000) }),
      item('E', 'B', 250_000, { locked: true }),
    ];
    const current = sum(Object.fromEntries(items.map((i) => [i.id, i.monthly])));
    // Only tier B (the locked goal) has weight, so every boost ends in a shortfall.
    const lockedOnly: TierWeights = { S: 0, A: 0, B: 4, C: 0, D: 0 };
    const targets = [0, 1, 600_000, 700_000, 815_556, 815_557, 999_999, 5_000_000];
    let boostShortfalls = 0;
    for (const weights of [DEFAULT_WEIGHTS, lockedOnly]) {
      for (const target of targets) {
        const { amounts, shortfall } = suggestForGroup(items, milli(target), weights);
        const isCut = target < current;
        if (!isCut && shortfall > 0) boostShortfalls += 1;
        // Cut: Σ amounts − shortfall = target. Boost: Σ amounts + shortfall = target.
        expect(sum(amounts) + (isCut ? shortfall * -1 : shortfall)).toBe(target);
        for (const i of items) {
          const amount = amounts[i.id] ?? Number.NaN;
          if (i.locked) expect(amount).toBe(i.monthly);
          else if (isCut) {
            expect(amount).toBeLessThanOrEqual(i.monthly);
            expect(amount).toBeGreaterThanOrEqual(Math.min(i.monthly, i.minimumMonthly));
          } else expect(amount).toBeGreaterThanOrEqual(i.monthly);
        }
      }
    }
    expect(boostShortfalls).toBeGreaterThan(0);
  });

  it('keeps an item whose id is "__proto__"', () => {
    const items = [item('__proto__', 'B', 100_000), item('x', 'B', 100_000)];
    const { amounts, shortfall } = suggestForGroup(items, milli(100_000), DEFAULT_WEIGHTS);
    expect(Object.hasOwn(amounts, '__proto__')).toBe(true);
    // A computed key makes an own property, where a literal `__proto__:` would set the prototype.
    expect(amounts).toEqual({ ['__proto__']: 50_000, x: 50_000 });
    expect(shortfall).toBe(0);
  });

  it('does not change the input items', () => {
    const items = ABC.map((i) => ({ ...i }));
    suggestForGroup(items, milli(1_000_000), DEFAULT_WEIGHTS);
    expect(items).toEqual(ABC);
  });

  it.each([
    ['a negative target', ABC, -1, DEFAULT_WEIGHTS, /^target/],
    ['a fractional target', ABC, 1.5, DEFAULT_WEIGHTS, /^target/],
    ['a negative monthly amount', [item('A', 'B', -1)], 0, DEFAULT_WEIGHTS, /^monthly of A/],
    [
      'a fractional minimum',
      [item('A', 'B', 10, { minimumMonthly: uncheckedMilli(0.5) })],
      0,
      DEFAULT_WEIGHTS,
      /^minimumMonthly of A/,
    ],
    // Tier A is unused by ABC, so only the weight check itself can catch these.
    ['a negative weight', ABC, 0, { ...DEFAULT_WEIGHTS, A: -1 }, /^weights\.A/],
    ['a fractional weight', ABC, 0, { ...DEFAULT_WEIGHTS, A: 1.5 }, /^weights\.A/],
    [
      'a duplicate id',
      [item('A', 'B', 1), item('A', 'S', 2)],
      0,
      DEFAULT_WEIGHTS,
      /^duplicate item id A/,
    ],
    ['an unknown tier', [item('A', 'X' as Tier, 1)], 0, DEFAULT_WEIGHTS, /unknown tier X/],
    [
      'a tier outside S to D, even when the weights carry it',
      [item('A', 'E' as Tier, 1, { locked: true })],
      0,
      { ...DEFAULT_WEIGHTS, E: 4 } as TierWeights,
      /unknown tier E/,
    ],
    [
      'a group total past the safe integer range',
      [item('A', 'B', Number.MAX_SAFE_INTEGER), item('B', 'B', 1)],
      0,
      DEFAULT_WEIGHTS,
      /^group total/,
    ],
    [
      'cut weights whose sum is past the safe integer range',
      [item('A', 'B', 2), item('B', 'B', 2)],
      0,
      { ...DEFAULT_WEIGHTS, B: Number.MAX_SAFE_INTEGER },
      /^the group's weights/,
    ],
    [
      'boost weights whose sum is past the safe integer range',
      [item('A', 'S', 1), item('B', 'S', 1)],
      0,
      { ...DEFAULT_WEIGHTS, D: Number.MAX_SAFE_INTEGER },
      /^the group's weights/,
    ],
  ] as const)('throws RangeError on %s', (_label, items, target, weights, message) => {
    expect(() => suggestForGroup(items, uncheckedMilli(target), weights)).toThrow(RangeError);
    expect(() => suggestForGroup(items, uncheckedMilli(target), weights)).toThrow(message);
  });
});
