/**
 * The 50/30/20 split: each group's monthly goal total against its share of planning income
 * (spec §5.5).
 */
import { distribute } from '../money';
import type { PlanningIncome } from './income';
import type { Group, Milli, TargetShares } from './types';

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
  /** `target − monthly`: positive means room to add, negative means over target. */
  gap: Milli;
}

/** The whole split. */
export interface Split {
  income: Milli;
  groups: Record<Group, GroupSummary>;
  /** Goals on untagged categories: in `unplanned`, in no group. */
  untagged: Milli;
  /** Goals on excluded categories: in no percent and not in `unplanned`. */
  excluded: Milli;
  /** `income − need − want − savings − untagged`; negative means overcommitted. */
  unplanned: Milli;
}

const GROUPS: readonly Group[] = ['need', 'want', 'savings'];

function assertNonNegativeInteger(name: string, value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative safe integer, got ${String(value)}`);
  }
}

function assertShares(shares: TargetShares): void {
  for (const g of GROUPS) assertNonNegativeInteger(`shares.${g}`, shares[g]);
  const total = shares.need + shares.want + shares.savings;
  if (total !== 100) {
    throw new RangeError(`shares must total 100, got ${String(total)}`);
  }
}

/** Percent to one decimal; exact integer arithmetic until the final division. */
function percentOf(monthly: Milli, income: Milli): number | null {
  if (income === 0) return null;
  return Math.round((monthly * 1000) / income) / 10;
}

/**
 * Totals goal amounts per group and compares them with each group's target.
 *
 * Retirement taken out before the paycheck is counted as savings, since planning income
 * already includes it. Targets are split with largest-remainder, so they sum exactly to
 * income.
 *
 * @param rows - Monthly goal amounts of tagged and untagged categories.
 * @param excludedMonthly - Total monthly goals of excluded categories.
 * @param income - Planning income, as from `planningIncome`.
 * @param shares - Whole-number percents that total 100.
 * @throws RangeError if an amount is not a non-negative safe integer, or the shares are not
 * non-negative integers totalling 100.
 */
export function computeSplit(
  rows: readonly SplitRow[],
  excludedMonthly: Milli,
  income: PlanningIncome,
  shares: TargetShares,
): Split {
  assertNonNegativeInteger('income.monthly', income.monthly);
  assertNonNegativeInteger('income.retirementMonthly', income.retirementMonthly);
  assertNonNegativeInteger('excludedMonthly', excludedMonthly);
  assertShares(shares);

  const totals: Record<Group | 'untagged', Milli> = {
    need: 0,
    want: 0,
    savings: income.retirementMonthly,
    untagged: 0,
  };
  for (const r of rows) {
    assertNonNegativeInteger(`monthly of ${r.categoryId}`, r.monthly);
    totals[r.group] += r.monthly;
  }

  const targets = distribute(
    income.monthly,
    GROUPS.map((g) => shares[g]),
  );
  const summary = (g: Group, i: number): GroupSummary => {
    // `targets` has one entry per group by construction.
    const target = targets[i] ?? 0;
    return {
      group: g,
      monthly: totals[g],
      percent: percentOf(totals[g], income.monthly),
      target,
      gap: target - totals[g],
    };
  };

  return {
    income: income.monthly,
    groups: {
      need: summary('need', 0),
      want: summary('want', 1),
      savings: summary('savings', 2),
    },
    untagged: totals.untagged,
    excluded: excludedMonthly,
    unplanned: income.monthly - totals.need - totals.want - totals.savings - totals.untagged,
  };
}
