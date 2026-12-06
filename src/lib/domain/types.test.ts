import { describe, expect, it } from 'vitest';
import { DEFAULT_SHARES, DEFAULT_WEIGHTS } from './types';

describe('domain defaults', () => {
  it('weights double from S to D', () => {
    expect(DEFAULT_WEIGHTS).toEqual({ S: 1, A: 2, B: 4, C: 8, D: 16 });
  });

  it('shares follow 50/30/20 and total 100', () => {
    expect(DEFAULT_SHARES).toEqual({ need: 50, want: 30, savings: 20 });
    expect(DEFAULT_SHARES.need + DEFAULT_SHARES.want + DEFAULT_SHARES.savings).toBe(100);
  });

  it('defaults cannot be mutated by accident', () => {
    expect(Object.isFrozen(DEFAULT_WEIGHTS)).toBe(true);
    expect(Object.isFrozen(DEFAULT_SHARES)).toBe(true);
  });
});
