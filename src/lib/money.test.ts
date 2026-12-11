import { describe, expect, expectTypeOf, it } from 'vitest';
import type { Milli } from './domain/types';
import {
  assertNonNegativeInteger,
  distribute,
  formatMoney,
  formatMoneyInput,
  milli,
  parseMoneyInput,
  roundToUnit,
} from './money';
import { uncheckedMilli } from './test-money';

const sum = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0);

describe('assertNonNegativeInteger', () => {
  it('accepts zero and positive safe integers', () => {
    expect(() => {
      assertNonNegativeInteger('x', 0);
      assertNonNegativeInteger('x', Number.MAX_SAFE_INTEGER);
    }).not.toThrow();
  });

  it.each([-1, 1.5, Number.NaN, 2 ** 53])('rejects %s and names the field', (value) => {
    expect(() => {
      assertNonNegativeInteger('netPerPaycheck', value);
    }).toThrow(/^netPerPaycheck must be a non-negative safe integer/);
  });
});

describe('milli', () => {
  it('returns the same safe integer, typed as milliunits', () => {
    expect(milli(123930)).toBe(123930);
    expect(milli(-220)).toBe(-220);
    expect(milli(0)).toBe(0);
    expect(milli(Number.MAX_SAFE_INTEGER)).toBe(Number.MAX_SAFE_INTEGER);
    expectTypeOf(milli(1)).toEqualTypeOf<Milli>();
  });

  it.each([1.5, -0.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'rejects %s',
    (value) => {
      expect(() => milli(value)).toThrow(RangeError);
    },
  );

  it('leaves the safe integer range to the schemas and total checks', () => {
    // A total of YNAB amounts can pass the range; the screens show it as too large.
    expect(milli(2 ** 53)).toBe(2 ** 53);
  });

  it('is the only way to make milliunits from a plain number', () => {
    const plain = 1000;
    // @ts-expect-error -- a plain number is not milliunits until `milli` checks it.
    const amount: Milli = plain;
    expect(amount).toBe(1000);
    // @ts-expect-error -- arithmetic drops the brand, so its result must go through `milli`.
    const sum: Milli = milli(1) + milli(2);
    expect(sum).toBe(3);
    // A Milli is still a number for reading, comparing and display.
    expectTypeOf<Milli>().toExtend<number>();
  });

  it('refuses a plain number where the money helpers expect milliunits', () => {
    // @ts-expect-error -- formatMoney takes milliunits, not dollars or cents.
    expect(formatMoney(12)).toBe('$0.01');
    // @ts-expect-error -- roundToUnit takes milliunits.
    expect(roundToUnit(1500)).toBe(2000);
    // @ts-expect-error -- distribute splits an amount in milliunits; weights stay plain.
    expect(distribute(3, [1, 1, 1])).toEqual([1, 1, 1]);
    // @ts-expect-error -- formatMoneyInput takes milliunits.
    expect(formatMoneyInput(40000)).toBe('40');
  });

  it('types the amounts the helpers return as milliunits', () => {
    expectTypeOf(roundToUnit(milli(1500))).toEqualTypeOf<Milli>();
    expectTypeOf(distribute(milli(3), [1, 2])).toEqualTypeOf<Milli[]>();
    expectTypeOf(parseMoneyInput('40')).toEqualTypeOf<Milli | null>();
  });
});

describe('formatMoney', () => {
  it('formats milliunits as US dollars by default', () => {
    expect(formatMoney(milli(123930))).toBe('$123.93');
  });

  it('formats negative amounts with a leading minus sign', () => {
    expect(formatMoney(milli(-220))).toBe('-$0.22');
  });

  it('formats zero', () => {
    expect(formatMoney(milli(0))).toBe('$0.00');
  });

  it('groups thousands', () => {
    expect(formatMoney(milli(1_200_000))).toBe('$1,200.00');
  });

  it('uses the given currency', () => {
    expect(formatMoney(milli(123930), 'EUR')).toBe('€123.93');
  });

  it('shows negative amounts that round to zero without a minus sign', () => {
    expect(formatMoney(milli(-4))).toBe('$0.00');
    expect(formatMoney(milli(-0))).toBe('$0.00');
  });

  it('rejects an invalid currency code', () => {
    expect(() => formatMoney(milli(1000), 'usd1')).toThrow(RangeError);
  });

  it('rejects an amount that is not a safe integer', () => {
    expect(() => formatMoney(uncheckedMilli(Number.NaN))).toThrow(RangeError);
    expect(() => formatMoney(uncheckedMilli(1.5))).toThrow(RangeError);
    expect(() => formatMoney(uncheckedMilli(2 ** 53))).toThrow(RangeError);
  });
});

describe('roundToUnit', () => {
  it('rounds half away from zero to whole units by default', () => {
    expect(roundToUnit(milli(1500))).toBe(2000);
    expect(roundToUnit(milli(-1500))).toBe(-2000);
  });

  it('rounds below half towards zero', () => {
    expect(roundToUnit(milli(1499))).toBe(1000);
    expect(roundToUnit(milli(-1499))).toBe(-1000);
  });

  it('never returns negative zero', () => {
    expect(Object.is(roundToUnit(milli(-400)), 0)).toBe(true);
  });

  it('rounds to a custom unit', () => {
    expect(roundToUnit(milli(12_345), milli(10))).toBe(12_350);
    expect(roundToUnit(milli(12_345), milli(5000))).toBe(10_000);
  });

  it('rejects a unit that is not a positive integer', () => {
    expect(() => roundToUnit(milli(1000), milli(0))).toThrow(RangeError);
    expect(() => roundToUnit(milli(1000), milli(-10))).toThrow(RangeError);
    expect(() => roundToUnit(milli(1000), uncheckedMilli(2.5))).toThrow(RangeError);
  });

  it('rejects an amount that is not a safe integer', () => {
    expect(() => roundToUnit(uncheckedMilli(Number.NaN))).toThrow(RangeError);
    expect(() => roundToUnit(uncheckedMilli(1.5))).toThrow(RangeError);
    expect(() => roundToUnit(uncheckedMilli(2 ** 53))).toThrow(RangeError);
  });
});

describe('distribute', () => {
  it('splits by weight with largest remainder so the total is exact', () => {
    const shares = distribute(milli(200_000), [1, 16, 4]);
    expect(shares).toEqual([9524, 152_381, 38_095]);
    expect(sum(shares)).toBe(200_000);
  });

  it('returns all zeros when every weight is zero', () => {
    expect(distribute(milli(100), [0, 0])).toEqual([0, 0]);
  });

  it('keeps the total exact when it is smaller than the number of shares', () => {
    const shares = distribute(milli(1), [1, 1, 1]);
    expect(sum(shares)).toBe(1);
    expect(shares).toEqual([1, 0, 0]);
  });

  it('gives ties to the earlier entries, in order', () => {
    expect(distribute(milli(2), [1, 1, 1])).toEqual([1, 1, 0]);
  });

  it('breaks ties by index even when the tied shares have different whole parts', () => {
    // Exact shares are 4/3, 1/3 and 1/3: all three remainders are 1/3.
    expect(distribute(milli(2), [4, 1, 1])).toEqual([2, 0, 0]);
  });

  it('gives nothing to zero-weight entries', () => {
    expect(distribute(milli(999), [0, 1, 0, 2])).toEqual([0, 333, 0, 666]);
    expect(distribute(milli(1000), [0, 1, 0, 2])).toEqual([0, 333, 0, 667]);
  });

  it('returns the whole total for a single weight', () => {
    expect(distribute(milli(7), [1])).toEqual([7]);
  });

  it('splits a total of zero into zeros without negative zero', () => {
    const shares = distribute(milli(0), [1, 2]);
    expect(shares).toEqual([0, 0]);
    expect(shares.every((s) => Object.is(s, 0))).toBe(true);
  });

  it('distributes a negative total symmetrically', () => {
    expect(distribute(milli(-200_000), [1, 16, 4])).toEqual([-9524, -152_381, -38_095]);
    expect(distribute(milli(-2), [1, 1, 1])).toEqual([-1, -1, 0]);
  });

  it('stays exact for the largest safe total', () => {
    const shares = distribute(milli(Number.MAX_SAFE_INTEGER), [1, 2]);
    // Remainders are 1/3 and 2/3, so the one leftover unit goes to the second share.
    expect(shares).toEqual([3_002_399_751_580_330, 6_004_799_503_160_661]);
  });

  it('returns an empty array for no weights', () => {
    expect(distribute(milli(500), [])).toEqual([]);
  });

  it('rejects a total that is not a safe integer', () => {
    expect(() => distribute(uncheckedMilli(1.5), [1])).toThrow(RangeError);
    expect(() => distribute(uncheckedMilli(2 ** 53), [1, 1])).toThrow(RangeError);
    expect(() => distribute(uncheckedMilli(1e300), [1, 1])).toThrow(RangeError);
  });

  it('rejects weights that are not non-negative safe integers', () => {
    expect(() => distribute(milli(100), [1, -1])).toThrow(RangeError);
    expect(() => distribute(milli(100), [0.5, 0.5])).toThrow(RangeError);
    expect(() => distribute(milli(100), [Number.NaN])).toThrow(RangeError);
    expect(() => distribute(milli(100), [Number.POSITIVE_INFINITY])).toThrow(RangeError);
  });

  it('rejects weights whose sum is not a safe integer', () => {
    expect(() => distribute(milli(100), [Number.MAX_SAFE_INTEGER, 1])).toThrow(RangeError);
  });
});

describe('parseMoneyInput', () => {
  it.each([
    ['40', 40_000],
    ['40.5', 40_500],
    ['  $1,200.25 ', 1_200_250],
    ['0', 0],
    ['.75', 750],
    ['40.', 40_000],
  ])('reads %j as %i milliunits', (text, milli) => {
    expect(parseMoneyInput(text)).toBe(milli);
  });

  it.each(['', 'abc', '-5', '1.234', '1e3', '12..5', '$', '1,2,', '.', '$.'])(
    'rejects %j',
    (text) => {
      expect(parseMoneyInput(text)).toBeNull();
    },
  );

  it('rejects amounts above the given maximum', () => {
    expect(parseMoneyInput('101', 100_000)).toBeNull();
    expect(parseMoneyInput('100', 100_000)).toBe(100_000);
  });
});

describe('formatMoneyInput', () => {
  it('writes whole amounts without cents and others with two decimals', () => {
    expect(formatMoneyInput(milli(40_000))).toBe('40');
    expect(formatMoneyInput(milli(40_500))).toBe('40.50');
    expect(formatMoneyInput(milli(1_200_250))).toBe('1200.25');
  });

  it('rounds amounts that are not whole cents to the nearest cent with integer arithmetic', () => {
    // 40.505 and 1.005 are not exact binary floats, so toFixed(2) rounds them unevenly.
    expect(formatMoneyInput(milli(40_505))).toBe('40.51');
    expect(formatMoneyInput(milli(1_005))).toBe('1.01');
    expect(formatMoneyInput(milli(1_004))).toBe('1');
    expect(formatMoneyInput(milli(999_995))).toBe('1000');
    expect(formatMoneyInput(milli(0))).toBe('0');
  });
});
