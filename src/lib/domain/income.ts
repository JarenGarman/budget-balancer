/**
 * Monthly planning income: the 100% that the 50/30/20 split is measured against (spec §5.4).
 */
import { assertNonNegativeInteger, milli } from '../money';
import type { IncomeSource, Milli } from './types';

/** Planning income per month, in milliunits. */
export interface PlanningIncome {
  /** Net pay, minus smoothing set-asides, plus pre-paycheck retirement. */
  monthly: Milli;
  /** The retirement part of `monthly`; the split counts it as locked savings. */
  retirementMonthly: Milli;
}

const MONTHS_PER_YEAR = 12;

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
 * @param sources - Income sources with non-negative safe integer amounts and paycheck counts.
 * @returns The monthly income; `retirementMonthly` is never more than `monthly`.
 * @throws RangeError if an amount or paycheck count is not a non-negative safe integer, a
 * source's set-aside is larger than its net pay, or a total leaves the safe integer range.
 */
export function planningIncome(sources: readonly IncomeSource[]): PlanningIncome {
  let yearly = 0;
  let retirementYearly = 0;
  for (const s of sources) {
    assertNonNegativeInteger(`${s.id}.netPerPaycheck`, s.netPerPaycheck);
    assertNonNegativeInteger(
      `${s.id}.smoothingSetAsidePerPaycheck`,
      s.smoothingSetAsidePerPaycheck,
    );
    assertNonNegativeInteger(`${s.id}.retirementPerPaycheck`, s.retirementPerPaycheck);
    assertNonNegativeInteger(`${s.id}.paychecksPerYear`, s.paychecksPerYear);
    // The set-aside comes out of the paycheck; retirement is withheld before it, so it cannot
    // fund a set-aside. Allowing that would make retirement larger than the income it is part of.
    if (s.smoothingSetAsidePerPaycheck > s.netPerPaycheck) {
      throw new RangeError(`income source ${s.id}: set-aside is larger than net pay`);
    }
    const perPaycheck = s.netPerPaycheck - s.smoothingSetAsidePerPaycheck + s.retirementPerPaycheck;
    yearly += perPaycheck * s.paychecksPerYear;
    retirementYearly += s.retirementPerPaycheck * s.paychecksPerYear;
    assertSafeTotal(yearly);
    assertSafeTotal(retirementYearly);
  }
  return {
    monthly: milli(Math.round(yearly / MONTHS_PER_YEAR)),
    retirementMonthly: milli(Math.round(retirementYearly / MONTHS_PER_YEAR)),
  };
}
