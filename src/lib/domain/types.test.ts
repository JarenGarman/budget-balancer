import { describe, expect, it } from 'vitest';
import { DEFAULT_SHARES, DEFAULT_WEIGHTS, GROUP_LABELS, GROUPS, TIERS } from './types';

describe('domain defaults', () => {
  it('weights double from S to D', () => {
    expect(DEFAULT_WEIGHTS).toEqual({ S: 1, A: 2, B: 4, C: 8, D: 16 });
  });

  it('shares follow 50/30/20 and total 100', () => {
    expect(DEFAULT_SHARES).toEqual({ need: 50, want: 30, savings: 20 });
    expect(DEFAULT_SHARES.need + DEFAULT_SHARES.want + DEFAULT_SHARES.savings).toBe(100);
  });

  it('lists the groups in the order the app shows them, each with its name', () => {
    expect(GROUPS).toEqual(['need', 'want', 'savings']);
    expect(GROUPS.map((g) => GROUP_LABELS[g])).toEqual(['Needs', 'Wants', 'Savings']);
  });

  it('lists the tiers from the one that changes least to the one that changes most', () => {
    expect(TIERS).toEqual(['S', 'A', 'B', 'C', 'D']);
  });

  it('defaults cannot be mutated by accident', () => {
    expect(Object.isFrozen(DEFAULT_WEIGHTS)).toBe(true);
    expect(Object.isFrozen(DEFAULT_SHARES)).toBe(true);
    expect(Object.isFrozen(GROUPS)).toBe(true);
    expect(Object.isFrozen(GROUP_LABELS)).toBe(true);
    expect(Object.isFrozen(TIERS)).toBe(true);
  });
});
