import { describe, expect, it } from 'vitest';
import { distribute, formatMoney, roundToUnit } from './money';

const sum = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0);

describe('formatMoney', () => {
  it('formats milliunits as US dollars by default', () => {
    expect(formatMoney(123930)).toBe('$123.93');
  });

  it('formats negative amounts with a leading minus sign', () => {
    expect(formatMoney(-220)).toBe('-$0.22');
  });

  it('formats zero', () => {
    expect(formatMoney(0)).toBe('$0.00');
  });

  it('groups thousands', () => {
    expect(formatMoney(1_200_000)).toBe('$1,200.00');
  });

  it('uses the given currency', () => {
    expect(formatMoney(123930, 'EUR')).toBe('€123.93');
  });
});

describe('roundToUnit', () => {
  it('rounds half away from zero to whole units by default', () => {
    expect(roundToUnit(1500)).toBe(2000);
    expect(roundToUnit(-1500)).toBe(-2000);
  });

  it('rounds below half towards zero', () => {
    expect(roundToUnit(1499)).toBe(1000);
    expect(roundToUnit(-1499)).toBe(-1000);
  });

  it('never returns negative zero', () => {
    expect(Object.is(roundToUnit(-400), 0)).toBe(true);
  });

  it('rounds to a custom unit', () => {
    expect(roundToUnit(12_345, 10)).toBe(12_350);
    expect(roundToUnit(12_345, 5000)).toBe(10_000);
  });

  it('rejects a unit that is not a positive integer', () => {
    expect(() => roundToUnit(1000, 0)).toThrow(RangeError);
    expect(() => roundToUnit(1000, -10)).toThrow(RangeError);
    expect(() => roundToUnit(1000, 2.5)).toThrow(RangeError);
  });
});

describe('distribute', () => {
  it('splits by weight with largest remainder so the total is exact', () => {
    const shares = distribute(200_000, [1, 16, 4]);
    expect(shares).toEqual([9524, 152_381, 38_095]);
    expect(sum(shares)).toBe(200_000);
  });

  it('returns all zeros when every weight is zero', () => {
    expect(distribute(100, [0, 0])).toEqual([0, 0]);
  });

  it('keeps the total exact when it is smaller than the number of shares', () => {
    const shares = distribute(1, [1, 1, 1]);
    expect(sum(shares)).toBe(1);
    expect(shares).toEqual([1, 0, 0]);
  });

  it('gives nothing to zero-weight entries', () => {
    expect(distribute(999, [0, 1, 0, 2])).toEqual([0, 333, 0, 666]);
  });

  it('distributes a negative total symmetrically', () => {
    expect(distribute(-200_000, [1, 16, 4])).toEqual([-9524, -152_381, -38_095]);
  });

  it('returns an empty array for no weights', () => {
    expect(distribute(500, [])).toEqual([]);
  });

  it('supports fractional weights', () => {
    const shares = distribute(10, [0.5, 0.5]);
    expect(shares).toEqual([5, 5]);
  });

  it('rejects a total that is not an integer', () => {
    expect(() => distribute(1.5, [1])).toThrow(RangeError);
  });

  it('rejects negative or non-finite weights', () => {
    expect(() => distribute(100, [1, -1])).toThrow(RangeError);
    expect(() => distribute(100, [Number.NaN])).toThrow(RangeError);
    expect(() => distribute(100, [Number.POSITIVE_INFINITY])).toThrow(RangeError);
  });
});
