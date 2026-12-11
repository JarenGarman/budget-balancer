/**
 * YNAB goals in the app's terms: map a category's goal fields to a {@link Goal}, convert it to a
 * monthly equivalent for the 50/30/20 math, and convert a monthly amount back into the goal's own
 * cadence for the change list. Spec §5.3 and §5.7.
 */
import { assertNonNegativeInteger, formatMoney, milli, roundToUnit } from '../money';
import type { YnabCategory } from '../ynab/schemas';
import type { GoalProposal, Milli } from './types';

/** A category's goal, reduced to what the app needs. */
export type Goal =
  | {
      /** A goal that repeats: `amount` per `every` `unit`s. */
      kind: 'repeating';
      amount: Milli;
      unit: 'week' | 'month' | 'year';
      every: number;
      snoozed: boolean;
    }
  | {
      /** Save `target` in total by `targetDate`. */
      kind: 'dated';
      target: Milli;
      /** ISO date, for example `2027-06-30`. */
      targetDate: string;
      /**
       * Months left in the goal period, including this one (`goal_months_to_budget`), so the
       * target month itself reports 1. A goal past its date may report 0, which is treated as 1.
       */
      monthsLeft: number;
      /**
       * Funded before this month, never below 0, so the monthly amount does not depend on what is
       * assigned now.
       */
      fundedBefore: Milli;
      snoozed: boolean;
    }
  | {
      /**
       * A goal with no monthly rate the app can work out. It counts only through a planning amount
       * the user enters, stays out of suggestions and the change list, and is flagged in the UI
       * with its `reason`.
       */
      kind: 'balance';
      /** YNAB's `goal_target`, or 0 when it has none. */
      target: Milli;
      snoozed: boolean;
      reason: BalanceReason;
    }
  | { kind: 'none' };

/**
 * Why a goal is a balance goal:
 * - `target-balance`: TB, or NEED with no repeat and no date. YNAB's goal has no rate (spec §5.3).
 * - `no-date`: a TBD goal with no target date.
 * - `no-months`: a dated goal with no `goal_months_to_budget`.
 * - `no-target`: a goal with no `goal_target`.
 * - `negative-target`: a goal with a negative `goal_target`.
 *
 * All but the first are data the app cannot read. They are flagged rather than guessed at, so a
 * goal never drops out of the math or gets a made-up amount without the user seeing it.
 */
export type BalanceReason =
  'target-balance' | 'no-date' | 'no-months' | 'no-target' | 'negative-target';

/** A goal suggestions and hand edits can change: repeating and dated goals (spec §5.6). */
export type ChangeableGoal = Extract<Goal, { kind: 'repeating' | 'dated' }>;

/** Whether suggestions and hand edits can change the goal. */
export function isChangeable(goal: Goal): goal is ChangeableGoal {
  return goal.kind === 'repeating' || goal.kind === 'dated';
}

/** The goal as the user sets it in YNAB, without its funding progress or snooze. */
export function toProposal(goal: ChangeableGoal): GoalProposal {
  return goal.kind === 'repeating'
    ? { kind: 'repeating', amount: goal.amount, unit: goal.unit, every: goal.every }
    : { kind: 'dated', target: goal.target, targetDate: goal.targetDate };
}

/** Whether two proposals set the same goal in YNAB. */
export function sameProposal(a: GoalProposal, b: GoalProposal): boolean {
  if (a.kind === 'repeating') {
    return (
      b.kind === 'repeating' && a.amount === b.amount && a.unit === b.unit && a.every === b.every
    );
  }
  return b.kind === 'dated' && a.target === b.target && a.targetDate === b.targetDate;
}

/**
 * The goal a proposal describes, for working out its monthly amount: a dated proposal keeps the
 * current goal's months left and funding. `null` for a dated proposal on a goal that is no longer
 * dated, which has neither.
 */
export function applyProposal(goal: ChangeableGoal, p: GoalProposal): ChangeableGoal | null {
  if (p.kind === 'repeating') return { ...p, snoozed: goal.snoozed };
  if (goal.kind !== 'dated') return null;
  return { ...goal, target: p.target, targetDate: p.targetDate };
}

const MILLI_PER_UNIT = 1000;
const WEEKS_PER_YEAR = 52;
const MONTHS_PER_YEAR = 12;

/**
 * YNAB's repeat count for cadences 1, 2 and 13. YNAB's default is 1, and the schema does not
 * bound the field, so a missing or non-positive value is read as 1 rather than divided by.
 */
function frequency(c: YnabCategory): number {
  const f = c.goal_cadence_frequency;
  return f !== null && f >= 1 ? f : 1;
}

/** Maps a goal with a repeating cadence (1–14). Cadence 0 or none is handled by the caller. */
function repeating(c: YnabCategory, amount: Milli, cadence: number, snoozed: boolean): Goal {
  if (cadence === 2) {
    return { kind: 'repeating', amount, unit: 'week', every: frequency(c), snoozed };
  }
  if (cadence === 13) {
    return { kind: 'repeating', amount, unit: 'year', every: frequency(c), snoozed };
  }
  if (cadence === 14) {
    return { kind: 'repeating', amount, unit: 'year', every: 2, snoozed };
  }
  // Cadence 1 repeats every `frequency` months; 3–12 mean every 2–11 months.
  const every = cadence === 1 ? frequency(c) : cadence - 1;
  return { kind: 'repeating', amount, unit: 'month', every, snoozed };
}

/**
 * Maps a goal with a target date and no repeat. Funding before this month is clamped at 0: YNAB
 * may leave `goal_overall_funded` empty, or report less than this month's assignment, and a
 * negative value would overstate the monthly amount and could propose a negative target.
 */
function datedGoal(c: YnabCategory, target: Milli, targetDate: string, snoozed: boolean): Goal {
  if (c.goal_months_to_budget === null) {
    return { kind: 'balance', target, snoozed, reason: 'no-months' };
  }
  return {
    kind: 'dated',
    target,
    targetDate,
    monthsLeft: c.goal_months_to_budget,
    fundedBefore: milli(Math.max(0, (c.goal_overall_funded ?? 0) - c.budgeted)),
    snoozed,
  };
}

/**
 * Maps a YNAB category's goal fields to a {@link Goal}.
 *
 * - MF, DEBT and NEED with cadence 1–14 are repeating; MF and DEBT with no cadence repeat
 *   monthly. TBD and TB never repeat, whatever their cadence.
 * - TBD, or NEED with no repeat and a date, is dated.
 * - TB, or NEED with no repeat and no date, is a balance goal. So is any goal whose data the app
 *   cannot read; see {@link BalanceReason}.
 */
export function toGoal(c: YnabCategory): Goal {
  if (c.goal_type === null) {
    return { kind: 'none' };
  }
  const snoozed = c.goal_snoozed_at !== null;
  const target = c.goal_target;
  if (target === null) {
    return { kind: 'balance', target: milli(0), snoozed, reason: 'no-target' };
  }
  if (target < 0) {
    return { kind: 'balance', target, snoozed, reason: 'negative-target' };
  }
  const cadence = c.goal_cadence ?? 0;
  const date = c.goal_target_date;

  // Every case returns, so a new goal type in the schema fails the type check here.
  switch (c.goal_type) {
    case 'MF':
    case 'DEBT':
      return repeating(c, target, cadence === 0 ? 1 : cadence, snoozed);
    case 'NEED':
      if (cadence !== 0) {
        return repeating(c, target, cadence, snoozed);
      }
      return date === null
        ? { kind: 'balance', target, snoozed, reason: 'target-balance' }
        : datedGoal(c, target, date, snoozed);
    case 'TBD':
      return date === null
        ? { kind: 'balance', target, snoozed, reason: 'no-date' }
        : datedGoal(c, target, date, snoozed);
    case 'TB':
      return { kind: 'balance', target, snoozed, reason: 'target-balance' };
  }
}

/**
 * A goal period's length as the fraction `months / periods`, kept as two integers so the one
 * division happens last and rounding sees the most exact value.
 */
function periodLength(
  unit: 'week' | 'month' | 'year',
  every: number,
): { months: number; periods: number } {
  switch (unit) {
    case 'week':
      return { months: MONTHS_PER_YEAR * every, periods: WEEKS_PER_YEAR };
    case 'month':
      return { months: every, periods: 1 };
    case 'year':
      return { months: MONTHS_PER_YEAR * every, periods: 1 };
  }
}

/** A goal past its date may report 0 months left; what is left is then due this month. */
function monthsToSpread(monthsLeft: number): number {
  return Math.max(monthsLeft, 1);
}

/**
 * The goal's amount per month, rounded to whole milliunits.
 *
 * @param g - The goal.
 * @param planningMonthly - The user's planning amount; used only for balance goals.
 * @returns For a repeating goal, its amount scaled to one month. For a dated goal, the target
 * less the funding before this month, spread over the months left (never negative). For a balance
 * goal, `planningMonthly` or 0. For no goal, 0.
 */
export function monthlyEquivalent(g: Goal, planningMonthly?: Milli): Milli {
  switch (g.kind) {
    case 'repeating': {
      const { months, periods } = periodLength(g.unit, g.every);
      return milli(Math.round((g.amount * periods) / months));
    }
    case 'dated':
      return milli(
        Math.max(0, Math.round((g.target - g.fundedBefore) / monthsToSpread(g.monthsLeft))),
      );
    case 'balance':
      return planningMonthly ?? milli(0);
    case 'none':
      return milli(0);
  }
}

/**
 * Converts a monthly amount back into the goal's own terms: a weekly goal stays weekly, and a
 * dated goal keeps its date while its target total changes. The new amount or target is rounded
 * to `unit`.
 *
 * If `monthly` equals the goal's current monthly equivalent, the same goal object is returned.
 * Converting back and rounding again could otherwise change an amount nobody changed (a goal of
 * $60.50/week would become $61/week, and a dated goal funded past its target would get a new
 * target), and that no-op would show up in the change list.
 *
 * @param g - The goal to convert into.
 * @param monthly - New monthly amount in milliunits; a non-negative safe integer.
 * @param unit - Rounding step in milliunits. Defaults to one whole currency unit.
 * @returns A new goal; or `g` itself for a balance or no-goal goal, or when `monthly` is unchanged.
 * @throws RangeError if `monthly` is not a non-negative safe integer, or `unit` is not a positive
 * integer.
 */
export function withMonthly(g: ChangeableGoal, monthly: Milli, unit?: Milli): ChangeableGoal;
export function withMonthly(g: Goal, monthly: Milli, unit?: Milli): Goal;
export function withMonthly(g: Goal, monthly: Milli, unit: Milli = milli(MILLI_PER_UNIT)): Goal {
  assertNonNegativeInteger('monthly', monthly);
  // Checked here, not only in the rounding below, so a bad setting fails on every path.
  if (!Number.isSafeInteger(unit) || unit <= 0) {
    throw new RangeError(`unit must be a positive integer, got ${String(unit)}`);
  }
  if (g.kind === 'balance' || g.kind === 'none' || monthly === monthlyEquivalent(g)) {
    return g;
  }
  if (g.kind === 'dated') {
    const target = monthly * monthsToSpread(g.monthsLeft) + g.fundedBefore;
    return { ...g, target: roundToUnit(milli(target), unit) };
  }
  const { months, periods } = periodLength(g.unit, g.every);
  // One rounding step, straight to `unit`: rounding to whole milliunits first can turn 0.4997 of
  // a unit into exactly a half, which then rounds the wrong way. Both operands are non-negative,
  // so Math.round rounds halves away from zero, as roundToUnit does.
  return { ...g, amount: milli(Math.round((monthly * months) / (periods * unit)) * unit) };
}

/**
 * Whether two goals are the same as the user sets them in YNAB: kind, amount or target, cadence
 * and date. Funding progress (`monthsLeft`, `fundedBefore`) and snoozing are ignored, so a change
 * list item counts as done once YNAB's goal matches, whenever it is checked.
 */
export function sameYnabGoal(a: Goal, b: Goal): boolean {
  switch (a.kind) {
    case 'repeating':
      return (
        b.kind === 'repeating' && a.amount === b.amount && a.unit === b.unit && a.every === b.every
      );
    case 'dated':
      return b.kind === 'dated' && a.target === b.target && a.targetDate === b.targetDate;
    case 'balance':
      return b.kind === 'balance' && a.target === b.target;
    case 'none':
      return b.kind === 'none';
  }
}

/** Money for goal text: whole amounts without cents (`$60`), others with them (`$60.50`). */
export function formatGoalAmount(amount: Milli): string {
  // formatMoney always shows two decimals for USD; drop them only when they are zero.
  return formatMoney(amount).replace(/\.00$/, '');
}

const monthYear = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

/** `2027-06-30` → `Jun 2027`. Read as UTC so the user's time zone cannot shift the month. */
export function formatMonth(isoDate: string): string {
  return monthYear.format(new Date(`${isoDate}T00:00:00Z`));
}

/**
 * Describes a goal in YNAB's terms, for example `$60/week`, `$300 every 3 months` or
 * `$1,200 by Jun 2027`.
 */
export function describeGoal(g: Goal): string {
  switch (g.kind) {
    case 'repeating': {
      const amount = formatGoalAmount(g.amount);
      return g.every === 1
        ? `${amount}/${g.unit}`
        : `${amount} every ${String(g.every)} ${g.unit}s`;
    }
    case 'dated':
      return `${formatGoalAmount(g.target)} by ${formatMonth(g.targetDate)}`;
    case 'balance':
      return g.reason === 'no-target'
        ? 'Goal with no target'
        : `${formatGoalAmount(g.target)} balance`;
    case 'none':
      return 'No goal';
  }
}
