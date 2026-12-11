import { describe, expect, it } from 'vitest';
import { planningIncome } from './income';
import type { IncomeSource } from './types';
import { milli } from '../money';
import { uncheckedMilli } from '../test-money';

function source(overrides: Partial<IncomeSource> = {}): IncomeSource {
  return {
    id: 's1',
    name: 'Paycheck',
    netPerPaycheck: milli(0),
    paychecksPerYear: 26,
    smoothingSetAsidePerPaycheck: milli(0),
    retirementPerPaycheck: milli(0),
    ...overrides,
  };
}

describe('planningIncome', () => {
  it('adds retirement, subtracts the set-aside and spreads paychecks over 12 months', () => {
    const a = source({ id: 'a', netPerPaycheck: milli(2_400_000), paychecksPerYear: 26 });
    const b = source({
      id: 'b',
      netPerPaycheck: milli(2_000_000),
      paychecksPerYear: 20,
      smoothingSetAsidePerPaycheck: milli(300_000),
      retirementPerPaycheck: milli(150_000),
    });
    expect(planningIncome([a, b])).toEqual({ monthly: 8_283_333, retirementMonthly: 250_000 });
  });

  it('returns zero for no sources', () => {
    expect(planningIncome([])).toEqual({ monthly: 0, retirementMonthly: 0 });
  });

  it('rounds once on the yearly total, not per source', () => {
    // Each source alone is 0.5 milli a month; rounding each would give 2, not 1.
    const tiny = source({ netPerPaycheck: milli(6), paychecksPerYear: 1 });
    expect(planningIncome([tiny, { ...tiny, id: 's2' }]).monthly).toBe(1);
  });

  it('counts a source with zero paychecks as no income', () => {
    expect(
      planningIncome([source({ netPerPaycheck: milli(1_000_000), paychecksPerYear: 0 })]),
    ).toEqual({
      monthly: 0,
      retirementMonthly: 0,
    });
  });

  it.each([
    ['a fractional amount', { netPerPaycheck: uncheckedMilli(1.5) }],
    ['NaN', { netPerPaycheck: uncheckedMilli(Number.NaN) }],
    ['a negative amount', { retirementPerPaycheck: milli(-1) }],
    ['a negative set-aside', { smoothingSetAsidePerPaycheck: milli(-1) }],
    ['fractional paychecks', { paychecksPerYear: 2.5 }],
    ['negative paychecks', { paychecksPerYear: -1 }],
  ])('rejects %s', (_label, overrides: Partial<IncomeSource>) => {
    expect(() => planningIncome([source(overrides)])).toThrow(RangeError);
  });

  it('rejects a set-aside larger than net pay', () => {
    const s = source({
      netPerPaycheck: milli(100_000),
      smoothingSetAsidePerPaycheck: milli(200_000),
    });
    expect(() => planningIncome([s])).toThrow(RangeError);
  });

  it('rejects a set-aside larger than net pay even when retirement would cover it', () => {
    // Retirement is withheld before the paycheck, so it cannot fund a set-aside.
    const s = source({
      netPerPaycheck: milli(100_000),
      smoothingSetAsidePerPaycheck: milli(150_000),
      retirementPerPaycheck: milli(100_000),
    });
    expect(() => planningIncome([s])).toThrow(RangeError);
  });

  it('accepts a set-aside equal to net pay, leaving only retirement', () => {
    const s = source({
      netPerPaycheck: milli(100_000),
      smoothingSetAsidePerPaycheck: milli(100_000),
      retirementPerPaycheck: milli(60_000),
      paychecksPerYear: 12,
    });
    expect(planningIncome([s])).toEqual({ monthly: 60_000, retirementMonthly: 60_000 });
  });

  it('names the source in validation errors', () => {
    expect(() => planningIncome([source({ id: 'job-b', netPerPaycheck: milli(-1) })])).toThrow(
      /^job-b\.netPerPaycheck /,
    );
  });

  it('rejects totals past the safe integer range', () => {
    const huge = source({ netPerPaycheck: milli(Number.MAX_SAFE_INTEGER), paychecksPerYear: 26 });
    expect(() => planningIncome([huge])).toThrow(RangeError);
  });
});
