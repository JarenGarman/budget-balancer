/**
 * The 50/30/20 split: each group's monthly goal total against its share of planning income
 * (spec §5.5).
 */
import { assertNonNegativeInteger, distribute, milli } from '../money';
import type { PlanningIncome } from './income';
import { GROUPS, type Group, type Milli, type TargetShares } from './types';

/** One category's monthly goal amount, by the group it is tagged with. */
export interface SplitRow {
  categoryId: string;
  group: Group | 'untagged';
  monthly: Milli;
}

/** One group's totals. */
export interface GroupSummary {
  group: Group;
  monthly: Milli;
  /** Percent of planning income to one decimal; `null` when there is no income to divide by. */
  percent: number | null;
  /** This group's share of planning income. */
  target: Milli;
  /**
   * `target − monthly`: positive means room to add, negative means over target. With zero
   * income every target is 0, so check `percent === null` before acting on a gap.
   */
  gap: Milli;
}

/** The whole split. */
export interface Split {
  /** Planning income, the 100% that percents and targets are taken from. */
  income: Milli;
  /** Totals for Needs, Wants and Savings; savings includes pre-paycheck retirement. */
  groups: Record<Group, GroupSummary>;
  /** Goals on untagged categories: subtracted from `unplanned`, counted in no group. */
  untagged: Milli;
  /** Goals on excluded categories: in no percent and not subtracted from `unplanned`. */
  excluded: Milli;
  /** `income − need − want − savings − untagged`; negative means overcommitted. */
  unplanned: Milli;
}

function assertShares(shares: TargetShares): void {
  for (const g of GROUPS) assertNonNegativeInteger(`shares.${g}`, shares[g]);
  const total = GROUPS.reduce((sum, g) => sum + shares[g], 0);
  if (total !== 100) {
    throw new RangeError(`shares must total 100, got ${String(total)}`);
  }
}

function assertSafeTotal(value: number): void {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError('split total is past the safe integer range');
  }
}

/** Percent to one decimal; `null` when income is 0, so the UI never shows NaN or Infinity. */
function percentOf(monthly: Milli, income: Milli): number | null {
  if (income === 0) return null;
  // Divide first: `monthly * 1000` could pass the safe integer range for large amounts.
  return Math.round((monthly / income) * 1000) / 10;
}

/**
 * Totals goal amounts per group and compares them with each group's target.
 *
 * Retirement taken out before the paycheck is counted as savings, since planning income
 * already includes it. Targets are split with largest-remainder, so they sum exactly to
 * income. Untagged goals count against `unplanned` so they never drop out of the math.
 *
 * @param rows - Monthly goal amounts of tagged and untagged categories.
 * @param excludedMonthly - Total monthly goals of excluded categories.
 * @param income - Planning income, as from `planningIncome`.
 * @param shares - Whole-number percents that total 100.
 * @throws RangeError if an amount is not a non-negative safe integer, retirement is larger
 * than income, a row's group is unknown, a total leaves the safe integer range, or the shares
 * are not non-negative integers totalling 100.
 */
export function computeSplit(
  rows: readonly SplitRow[],
  excludedMonthly: Milli,
  income: PlanningIncome,
  shares: TargetShares,
): Split {
  assertNonNegativeInteger('income.monthly', income.monthly);
  assertNonNegativeInteger('income.retirementMonthly', income.retirementMonthly);
  if (income.retirementMonthly > income.monthly) {
    throw new RangeError('income.retirementMonthly is larger than income.monthly');
  }
  assertNonNegativeInteger('excludedMonthly', excludedMonthly);
  assertShares(shares);

  const totals: Record<Group | 'untagged', Milli> = {
    need: milli(0),
    want: milli(0),
    savings: income.retirementMonthly,
    untagged: milli(0),
  };
  let committed: number = income.retirementMonthly;
  for (const r of rows) {
    assertNonNegativeInteger(`monthly of ${r.categoryId}`, r.monthly);
    // The type rules this out, but rows may come from stored data; an unknown group would
    // otherwise drop the amount from every total.
    if (!Object.hasOwn(totals, r.group)) {
      throw new RangeError(`row ${r.categoryId} has unknown group ${r.group}`);
    }
    committed += r.monthly;
    assertSafeTotal(committed);
    // Both terms are integers, so `milli` cannot throw; the range is checked through `committed`.
    totals[r.group] = milli(totals[r.group] + r.monthly);
  }

  const targets = distribute(
    income.monthly,
    GROUPS.map((g) => shares[g]),
  );
  const summary = (g: Group): GroupSummary => {
    // Looked up by the group's own position, so reordering GROUPS cannot mix up targets.
    const target = targets[GROUPS.indexOf(g)];
    if (target === undefined) {
      throw new Error(`no target for group ${g}: distribute returned too few shares`);
    }
    return {
      group: g,
      monthly: totals[g],
      percent: percentOf(totals[g], income.monthly),
      target,
      gap: milli(target - totals[g]),
    };
  };

  return {
    income: income.monthly,
    groups: { need: summary('need'), want: summary('want'), savings: summary('savings') },
    untagged: totals.untagged,
    excluded: excludedMonthly,
    // Both terms are safe and non-negative, so the difference is safe too.
    unplanned: milli(income.monthly - committed),
  };
}
