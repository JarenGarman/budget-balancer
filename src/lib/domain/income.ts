/**
 * Monthly planning income: the 100% that the 50/30/20 split is measured against (spec §5.4).
 */
import type { IncomeSource, Milli } from './types';

/** Planning income per month, in milliunits. */
export interface PlanningIncome {
  /** Net pay, minus smoothing set-asides, plus pre-paycheck retirement. */
  monthly: Milli;
  /** The retirement part of `monthly`; the split counts it as locked savings. */
  retirementMonthly: Milli;
}

const MONTHS_PER_YEAR = 12;

function assertNonNegativeInteger(name: string, value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative safe integer, got ${String(value)}`);
  }
}

function assertSafeTotal(value: number): void {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError('income total is past the safe integer range');
  }
}

/**
 * Sums income sources into a monthly planning income:
 * Σ (net − set-aside + retirement) × paychecks per year ÷ 12.
 *
 * Yearly totals are summed exactly and divided once, so the result is off by at most half a
 * milliunit however many sources there are.
 *
 * @param sources - Income sources with non-negative integer amounts and paycheck counts.
 * @throws RangeError if an amount or paycheck count is not a non-negative safe integer, a
 * source's set-aside is larger than its net pay plus retirement, or a total leaves the safe
 * integer range.
 */
export function planningIncome(sources: readonly IncomeSource[]): PlanningIncome {
  let yearly = 0;
  let retirementYearly = 0;
  for (const s of sources) {
    assertNonNegativeInteger('netPerPaycheck', s.netPerPaycheck);
    assertNonNegativeInteger('smoothingSetAsidePerPaycheck', s.smoothingSetAsidePerPaycheck);
    assertNonNegativeInteger('retirementPerPaycheck', s.retirementPerPaycheck);
    assertNonNegativeInteger('paychecksPerYear', s.paychecksPerYear);
    const perPaycheck = s.netPerPaycheck - s.smoothingSetAsidePerPaycheck + s.retirementPerPaycheck;
    // A negative paycheck would quietly lower the other sources' income; it is a data error.
    if (perPaycheck < 0) {
      throw new RangeError(
        `income source ${s.id}: set-aside is larger than net pay plus retirement`,
      );
    }
    yearly += perPaycheck * s.paychecksPerYear;
    retirementYearly += s.retirementPerPaycheck * s.paychecksPerYear;
    assertSafeTotal(yearly);
    assertSafeTotal(retirementYearly);
  }
  return {
    monthly: Math.round(yearly / MONTHS_PER_YEAR),
    retirementMonthly: Math.round(retirementYearly / MONTHS_PER_YEAR),
  };
}
