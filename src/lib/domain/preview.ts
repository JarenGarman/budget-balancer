/**
 * The preview (spec §5.7, §5.8): proposed goal amounts per category, filled by suggestions or
 * typed by hand. Amounts are stored per month; the user sees and types them in each goal's own
 * terms (an amount per period, or a dated goal's target total).
 *
 * Every function here returns new values and leaves its arguments alone. Callers pass the result
 * through `relist` (changes.ts) before saving, so the change list stays in step.
 */
import { formatMoney } from '../money';
import type { Preview } from '../setup/storage';
import { currentSplit, type CategoryRow } from './categorize';
import { monthlyEquivalent, withMonthly, type Goal } from './goals';
import { planningIncome } from './income';
import { suggestForGroup, type SuggestItem } from './suggest';
import type { Group, Milli, Setup } from './types';

/** A goal suggestions and hand edits can change. */
export type ChangeableGoal = Extract<Goal, { kind: 'repeating' | 'dated' }>;

/** Whether suggestions and hand edits can change the goal: repeating and dated goals. */
export function isChangeable(goal: Goal): goal is ChangeableGoal {
  return goal.kind === 'repeating' || goal.kind === 'dated';
}

/** The goal with its amount (repeating) or target total (dated) set to `value`. */
function withPerPeriod(goal: ChangeableGoal, value: Milli): ChangeableGoal {
  return goal.kind === 'repeating' ? { ...goal, amount: value } : { ...goal, target: value };
}

function perPeriodOf(goal: ChangeableGoal): Milli {
  return goal.kind === 'repeating' ? goal.amount : goal.target;
}

/** Money without `.00`: `$150`, `$150.50`. */
function formatAmount(milli: Milli): string {
  return formatMoney(milli).replace(/\.00$/, '');
}

/**
 * A minimum entered in the goal's own period, as a monthly amount for the engine (spec §5.8).
 * A dated goal's minimum is already per month. Goals suggestions never change have none: 0.
 */
export function minimumMonthly(goal: Goal, minimumPerPeriod: Milli): Milli {
  switch (goal.kind) {
    case 'repeating':
      return monthlyEquivalent({ ...goal, amount: minimumPerPeriod });
    case 'dated':
      return minimumPerPeriod;
    case 'balance':
    case 'none':
      return 0;
  }
}

/**
 * What the preview field of a changeable goal shows: the amount per period of a repeating goal,
 * or a dated goal's target total. With a preview amount, it is that amount in the goal's terms,
 * rounded as the change list rounds it; without one, the goal's current figure.
 */
export function perPeriod(goal: ChangeableGoal, monthly: Milli | undefined, unit: Milli): Milli {
  return perPeriodOf(
    monthly === undefined ? goal : (withMonthly(goal, monthly, unit) as ChangeableGoal),
  );
}

/**
 * Why a hand-typed figure cannot be used, or `null`. It must be a whole number of rounding units,
 * so the change list shows exactly what was typed, and a dated goal's target cannot be below what
 * is already funded (no monthly amount would give it).
 */
export function checkHandEdit(goal: ChangeableGoal, value: Milli, unit: Milli): string | null {
  if (value % unit !== 0) {
    return unit === 1000 ? 'Enter whole dollars.' : `Enter a multiple of ${formatAmount(unit)}.`;
  }
  if (goal.kind === 'dated' && value < goal.fundedBefore) {
    return `Enter at least ${formatMoney(goal.fundedBefore)}, the amount already funded.`;
  }
  return null;
}

/**
 * Sets a category's preview to a figure typed in the goal's own terms, and marks it edited by
 * hand so later suggestion runs leave it alone until reset (spec §5.7).
 *
 * @throws RangeError if the goal is not one suggestions can change (balance or no goal).
 */
export function handEdit(preview: Preview, id: string, goal: Goal, value: Milli): Preview {
  if (!isChangeable(goal)) throw new RangeError(`category ${id} has no goal to change`);
  const monthly = monthlyEquivalent(withPerPeriod(goal, value));
  return {
    ...preview,
    amounts: { ...preview.amounts, [id]: monthly },
    handEdited: preview.handEdited.includes(id) ? preview.handEdited : [...preview.handEdited, id],
  };
}

/** The rows with each changeable goal's monthly amount replaced by its preview amount, if any. */
export function previewRows(rows: readonly CategoryRow[], preview: Preview): CategoryRow[] {
  return rows.map((r) => {
    const monthly = Object.hasOwn(preview.amounts, r.id) ? preview.amounts[r.id] : undefined;
    return monthly === undefined || !isChangeable(r.goal) ? r : { ...r, monthly };
  });
}

/** What a group could not reach: the amount over (`cut`) or under (`boost`) its target. */
export interface GroupShortfall {
  group: Group;
  amount: Milli;
  direction: 'cut' | 'boost';
}

const GROUPS: readonly Group[] = ['need', 'want', 'savings'];

/**
 * The engine's monthly amount rounded in the goal's own terms, as the change list will show it.
 * Rounding never takes a goal below its minimum: it rounds up one unit instead (spec §2).
 */
function rounded(goal: ChangeableGoal, monthly: Milli, minimum: Milli, unit: Milli): Milli {
  const goalAt = withMonthly(goal, monthly, unit) as ChangeableGoal;
  const result = monthlyEquivalent(goalAt);
  if (result >= minimum || monthly < minimum) return result;
  return monthlyEquivalent(withPerPeriod(goalAt, perPeriodOf(goalAt) + unit));
}

/**
 * "Apply suggestions" (spec §5.7): runs the engine for each group against its target and puts the
 * results, rounded to `unit` in each goal's own terms, in the preview.
 *
 * Each group is solved on its own. Goals edited by hand keep their preview amount and count as
 * locked. Balance goals' planning amounts and, in Savings, retirement are fixed parts of the
 * group. Suggestions start from the current YNAB goals, and earlier suggestions are replaced:
 * a row that is locked, in no group, or already on its suggested amount ends up with no preview
 * amount, so it is not in the change list.
 *
 * Call it only with planning income: with none, every target is 0.
 *
 * @returns The new preview, and a shortfall per group that could not reach its target.
 * @throws RangeError as `currentSplit` does, when YNAB's goal amounts total past the safe integer
 * range. The caller must catch it.
 */
export function suggest(
  rows: readonly CategoryRow[],
  setup: Setup,
  preview: Preview,
  unit: Milli,
): { preview: Preview; shortfalls: GroupShortfall[] } {
  const split = currentSplit(rows, setup);
  const retirement = planningIncome(setup.incomeSources).retirementMonthly;
  const handEdited = new Set(preview.handEdited);
  const amounts = new Map(Object.entries(preview.amounts).filter(([id]) => handEdited.has(id)));
  const shortfalls: GroupShortfall[] = [];

  for (const group of GROUPS) {
    const inGroup = rows.filter((r) => r.place === group);
    let fixed = group === 'savings' ? retirement : 0;
    const items: (SuggestItem & { row: CategoryRow & { goal: ChangeableGoal } })[] = [];
    for (const row of inGroup) {
      const { goal } = row;
      if (!isChangeable(goal)) {
        fixed += row.monthly;
        continue;
      }
      const edited = amounts.get(row.id);
      items.push({
        id: row.id,
        monthly: edited ?? row.monthly,
        tier: row.setup.tier,
        locked: edited !== undefined || row.setup.locked,
        minimumMonthly: minimumMonthly(goal, row.setup.minimumPerPeriod),
        row: { ...row, goal },
      });
    }

    const target = split.groups[group].target;
    const total = fixed + items.reduce((sum, i) => sum + i.monthly, 0);
    const result = suggestForGroup(items, Math.max(0, target - fixed), setup.weights);
    const shortfall = result.shortfall + Math.max(0, fixed - target);
    if (shortfall > 0) {
      shortfalls.push({ group, amount: shortfall, direction: total > target ? 'cut' : 'boost' });
    }

    for (const i of items) {
      if (i.locked) continue;
      const monthly = rounded(
        i.row.goal,
        result.amounts[i.id] ?? i.monthly,
        i.minimumMonthly,
        unit,
      );
      if (monthly !== i.row.monthly) amounts.set(i.id, monthly);
    }
  }

  return { preview: { ...preview, amounts: Object.fromEntries(amounts) }, shortfalls };
}

const GROUP_LABELS: Record<Group, string> = { need: 'Needs', want: 'Wants', savings: 'Savings' };

/** The message for a group that suggestions could not bring to its target (spec §5.7). */
export function shortfallMessage(s: GroupShortfall, share: number): string {
  const label = GROUP_LABELS[s.group];
  const amount = formatAmount(s.amount);
  return s.direction === 'cut'
    ? `${label} can’t reach ${String(share)}% without unlocking goals or lowering minimums: ${amount} over.`
    : `${label} is ${amount} short — add goals in YNAB to more ${s.group} categories.`;
}
