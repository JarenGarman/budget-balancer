/**
 * The preview (spec §5.7, §5.8): a proposed goal per category, in YNAB's own terms, filled by
 * suggestions or typed by hand. Monthly figures for the summary are worked out from the
 * proposals when needed, so a proposal never drifts as a dated goal's months pass (ADR 0006).
 *
 * Every function here returns new values and leaves its arguments alone.
 */
import type { Preview } from '../setup/storage';
import { currentSplit, type CategoryRow, type Place } from './categorize';
import { setProposal } from './changes';
import {
  applyProposal,
  formatGoalAmount,
  isChangeable,
  monthlyEquivalent,
  sameProposal,
  toProposal,
  withMonthly,
  type ChangeableGoal,
  type Goal,
} from './goals';
import { planningIncome } from './income';
import { suggestForGroup, type SuggestItem } from './suggest';
import type { GoalProposal, Group, Milli, Setup } from './types';

const GROUPS: readonly Group[] = ['need', 'want', 'savings'];

function inGroup(place: Place): boolean {
  return (GROUPS as readonly Place[]).includes(place);
}

function own<T>(record: Readonly<Record<string, T>>, id: string): T | undefined {
  return Object.hasOwn(record, id) ? record[id] : undefined;
}

/** The goal with its amount (repeating) or target total (dated) set to `value`. */
function withPerPeriod(goal: ChangeableGoal, value: Milli): ChangeableGoal {
  return goal.kind === 'repeating' ? { ...goal, amount: value } : { ...goal, target: value };
}

function perPeriodOf(goal: ChangeableGoal | GoalProposal): Milli {
  return goal.kind === 'repeating' ? goal.amount : goal.target;
}

/** Whether a proposal is in the goal's own terms: same kind and cadence, or same date. */
function sameTerms(goal: ChangeableGoal, p: GoalProposal): boolean {
  if (goal.kind === 'repeating') {
    return p.kind === 'repeating' && p.unit === goal.unit && p.every === goal.every;
  }
  return p.kind === 'dated' && p.targetDate === goal.targetDate;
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
 * What the preview field of a changeable goal shows: the proposal's amount per period, or a dated
 * proposal's target total. Without a proposal in the goal's own terms (none, or YNAB's cadence or
 * date has changed since), the goal's current figure.
 */
export function perPeriod(goal: ChangeableGoal, proposal: GoalProposal | undefined): Milli {
  return perPeriodOf(proposal !== undefined && sameTerms(goal, proposal) ? proposal : goal);
}

/**
 * Why a hand-typed figure cannot be used, or `null`: it must be a whole number of rounding units,
 * so hand edits follow the same rounding rule as suggestions (ADR 0006).
 *
 * @param unit - The rounding unit, a positive integer (the setup schema allows only `ROUNDING_UNITS`).
 */
export function checkHandEdit(value: Milli, unit: Milli): string | null {
  if (value % unit === 0) return null;
  return unit === 1000 ? 'Enter whole dollars.' : `Enter a multiple of ${formatGoalAmount(unit)}.`;
}

/**
 * Proposes a figure typed in the goal's own terms (an amount per period, or a dated goal's target
 * total), exactly as typed, and marks the category edited by hand, so later suggestion runs leave
 * it alone until reset (spec §5.7).
 *
 * @throws RangeError if `checkHandEdit` refuses `value`.
 */
export function handEdit(
  preview: Preview,
  id: string,
  goal: ChangeableGoal,
  value: Milli,
  unit: Milli,
): Preview {
  const problem = checkHandEdit(value, unit);
  if (problem !== null) throw new RangeError(problem);
  const next = setProposal(preview, id, goal, toProposal(withPerPeriod(goal, value)));
  return next.handEdited.includes(id) ? next : { ...next, handEdited: [...next.handEdited, id] };
}

/**
 * A row's monthly amount under its proposal: the proposal's monthly equivalent for a changeable
 * goal in a group, using a dated goal's current months left and funding. Otherwise, or when the
 * proposal cannot be worked out (a dated proposal on a goal no longer dated), the row's own.
 */
function proposedMonthly(row: CategoryRow, preview: Preview): Milli {
  const proposal = own(preview.proposed, row.id);
  if (proposal === undefined || !isChangeable(row.goal) || !inGroup(row.place)) return row.monthly;
  const goal = applyProposal(row.goal, proposal);
  return goal === null ? row.monthly : monthlyEquivalent(goal);
}

/** The rows with each grouped changeable goal's monthly amount taken from its proposal. */
export function previewRows(rows: readonly CategoryRow[], preview: Preview): CategoryRow[] {
  return rows.map((r) => {
    const monthly = proposedMonthly(r, preview);
    return monthly === r.monthly ? r : { ...r, monthly };
  });
}

/** What a group could not reach: the amount over (`cut`) or under (`boost`) its target. */
export interface GroupShortfall {
  group: Group;
  amount: Milli;
  direction: 'cut' | 'boost';
}

/**
 * The engine's monthly amount as a goal in its own terms, rounded to `unit`. Rounding never takes
 * a goal below its minimum (spec §5.7): it rounds up one unit instead. An engine amount already
 * below the minimum (a goal that was below it to start with, and so not cut) is left as rounded.
 */
function rounded(goal: ChangeableGoal, monthly: Milli, minimum: Milli, unit: Milli): GoalProposal {
  const goalAt = withMonthly(goal, monthly, unit);
  if (monthlyEquivalent(goalAt) >= minimum || monthly < minimum) return toProposal(goalAt);
  return toProposal(withPerPeriod(goalAt, perPeriodOf(goalAt) + unit));
}

/** Whether the category's YNAB goal already matches its proposal: a change made in YNAB. */
function madeInYnab(goal: ChangeableGoal, proposal: GoalProposal | undefined): boolean {
  return proposal !== undefined && sameProposal(toProposal(goal), proposal);
}

/**
 * "Apply suggestions" (spec §5.7): runs the engine for each group against its target, starting
 * from the current YNAB goals, and proposes the results, rounded to `unit` in each goal's own
 * terms.
 *
 * - Each group is solved on its own. Goals edited by hand keep their proposal and count as locked.
 *   Balance goals' planning amounts and, in Savings, retirement are fixed parts of the group.
 * - A proposal that is the same as before is kept as it is, so a change already made in YNAB stays
 *   listed as done. Otherwise earlier proposals are replaced, or removed where there is no change
 *   to make: for goals on their suggested amount, for locked goals, and for categories outside the
 *   groups (hand edits there too). A change already made in YNAB is never removed.
 *
 * Call it only with planning income: with none, every target is 0.
 *
 * @returns The new preview, and a shortfall per group that could not reach its target.
 * @throws RangeError as `currentSplit` does, when YNAB's goal amounts total past the safe integer
 * range, and as `suggestForGroup` does for invalid setup values (which a valid setup never has).
 */
export function suggest(
  rows: readonly CategoryRow[],
  setup: Setup,
  preview: Preview,
  unit: Milli,
): { preview: Preview; shortfalls: GroupShortfall[] } {
  const split = currentSplit(rows, setup);
  const retirement = planningIncome(setup.incomeSources).retirementMonthly;
  let next = preview;
  const handEdited = new Set(preview.handEdited);

  /** Removes a proposal that is no change to make, keeping one already made in YNAB. */
  const drop = (row: CategoryRow & { goal: ChangeableGoal }): void => {
    if (madeInYnab(row.goal, own(next.proposed, row.id))) return;
    next = setProposal(next, row.id, row.goal, null);
    handEdited.delete(row.id);
  };

  for (const row of rows) {
    const { goal } = row;
    if (!inGroup(row.place) && isChangeable(goal)) drop({ ...row, goal });
  }

  const shortfalls: GroupShortfall[] = [];
  for (const group of GROUPS) {
    let fixed = group === 'savings' ? retirement : 0;
    const items: (SuggestItem & { row: CategoryRow & { goal: ChangeableGoal } })[] = [];
    for (const row of rows.filter((r) => r.place === group)) {
      const { goal } = row;
      if (!isChangeable(goal)) {
        fixed += row.monthly;
        continue;
      }
      const edited = handEdited.has(row.id) && Object.hasOwn(next.proposed, row.id);
      items.push({
        id: row.id,
        monthly: edited ? proposedMonthly(row, next) : row.monthly,
        tier: row.setup.tier,
        locked: edited || row.setup.locked,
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
      if (handEdited.has(i.id)) continue;
      if (i.locked) {
        drop(i.row);
        continue;
      }
      const monthly = result.amounts[i.id] ?? i.monthly;
      const proposal = rounded(i.row.goal, monthly, i.minimumMonthly, unit);
      const existing = own(next.proposed, i.id);
      if (existing !== undefined && sameProposal(existing, proposal)) continue;
      if (sameProposal(proposal, toProposal(i.row.goal))) drop(i.row);
      else next = setProposal(next, i.id, i.row.goal, proposal);
    }
  }

  return { preview: { ...next, handEdited: [...handEdited] }, shortfalls };
}

const GROUP_LABELS: Record<Group, string> = { need: 'Needs', want: 'Wants', savings: 'Savings' };

/** The message for a group that suggestions could not bring to its target (spec §5.7). */
export function shortfallMessage(s: GroupShortfall, share: number): string {
  const label = GROUP_LABELS[s.group];
  const amount = formatGoalAmount(s.amount);
  return s.direction === 'cut'
    ? `${label} can’t reach ${String(share)}% without unlocking or lowering minimums (${amount} over).`
    : `${label} is ${amount} short — add goals in YNAB to more ${label.toLowerCase()} categories.`;
}
