/**
 * YNAB goals in the app's terms: map a category's goal fields to a {@link Goal}, convert it to a
 * monthly equivalent for the 50/30/20 math, and convert a monthly amount back into the goal's own
 * cadence for the change list. Spec §5.3 and §5.7.
 */
import { formatMoney, roundToUnit } from '../money';
import type { YnabCategory } from '../ynab/schemas';
import type { Milli } from './types';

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
      /** Months left including this one, as YNAB reports it; 0 is treated as 1. */
      monthsLeft: number;
      /** Funded before this month, so the monthly amount does not depend on what is assigned now. */
      fundedBefore: Milli;
      snoozed: boolean;
    }
  | {
      /** Keep a balance of `target`, with no date: there is no natural monthly rate. */
      kind: 'balance';
      target: Milli;
      snoozed: boolean;
    }
  | { kind: 'none' };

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
function repeating(c: YnabCategory, cadence: number, snoozed: boolean): Goal {
  const amount = c.goal_target ?? 0;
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
 * Maps a YNAB category's goal fields to a {@link Goal}.
 *
 * - Any goal type with cadence 1–14 is repeating (TB aside). MF and DEBT with no cadence repeat
 *   monthly.
 * - TBD, or NEED with no repeat and a date, is dated. A TBD with no date has no rate, so it is
 *   treated as a balance goal.
 * - TB, or NEED with no repeat and no date, is a balance goal.
 */
export function toGoal(c: YnabCategory): Goal {
  if (c.goal_type === null) {
    return { kind: 'none' };
  }
  const snoozed = c.goal_snoozed_at !== null;
  const cadence = c.goal_cadence ?? 0;
  const target = c.goal_target ?? 0;

  switch (c.goal_type) {
    case 'MF':
    case 'DEBT':
      return repeating(c, cadence === 0 ? 1 : cadence, snoozed);
    case 'NEED':
      if (cadence !== 0) {
        return repeating(c, cadence, snoozed);
      }
      break;
    case 'TBD':
    case 'TB':
      break;
  }

  if (c.goal_type !== 'TB' && c.goal_target_date !== null) {
    return {
      kind: 'dated',
      target,
      targetDate: c.goal_target_date,
      monthsLeft: c.goal_months_to_budget ?? 0,
      fundedBefore: (c.goal_overall_funded ?? 0) - c.budgeted,
      snoozed,
    };
  }
  return { kind: 'balance', target, snoozed };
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

/** YNAB reports 0 months left in the target month itself; the remainder is due that month. */
function monthsToSpread(monthsLeft: number): number {
  return Math.max(monthsLeft, 1);
}

/**
 * The goal's amount per month, rounded to whole milliunits.
 *
 * @param g - The goal.
 * @param planningMonthly - The user's planning amount; used only for balance goals.
 * @returns For a dated goal, what is left after the funding before this month, spread over the
 * months left (never negative). For a balance goal, `planningMonthly` or 0. For no goal, 0.
 */
export function monthlyEquivalent(g: Goal, planningMonthly?: Milli): Milli {
  switch (g.kind) {
    case 'repeating': {
      const { months, periods } = periodLength(g.unit, g.every);
      return Math.round((g.amount * periods) / months);
    }
    case 'dated':
      return Math.max(0, Math.round((g.target - g.fundedBefore) / monthsToSpread(g.monthsLeft)));
    case 'balance':
      return planningMonthly ?? 0;
    case 'none':
      return 0;
  }
}

/**
 * Converts a monthly amount back into the goal's own terms: a weekly goal stays weekly, and a
 * dated goal keeps its date while its target total changes. The new amount or target is rounded
 * to `unit`.
 *
 * If `monthly` equals the goal's current monthly equivalent, the goal is returned unchanged, so an
 * unchanged suggestion never shows up as a change (for example because of rounding, or a dated
 * goal funded past its target).
 *
 * @param g - The goal to convert into.
 * @param monthly - New monthly amount in milliunits; a non-negative safe integer.
 * @param unit - Rounding step in milliunits. Defaults to one whole currency unit.
 * @returns A new goal; balance and no-goal goals are returned unchanged.
 * @throws RangeError if `monthly` is not a non-negative safe integer, or `unit` is not a positive
 * integer.
 */
export function withMonthly(g: Goal, monthly: Milli, unit?: Milli): Goal {
  if (!Number.isSafeInteger(monthly) || monthly < 0) {
    throw new RangeError(`monthly must be a non-negative safe integer, got ${String(monthly)}`);
  }
  if (g.kind === 'balance' || g.kind === 'none' || monthly === monthlyEquivalent(g)) {
    return g;
  }
  if (g.kind === 'dated') {
    const target = monthly * monthsToSpread(g.monthsLeft) + g.fundedBefore;
    return { ...g, target: roundToUnit(target, unit) };
  }
  const { months, periods } = periodLength(g.unit, g.every);
  return { ...g, amount: roundToUnit(Math.round((monthly * months) / periods), unit) };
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
function formatAmount(milli: Milli): string {
  // formatMoney always shows two decimals in en-US; drop them only when they are zero.
  return formatMoney(milli).replace(/\.00$/, '');
}

const monthYear = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

/** `2027-06-30` → `Jun 2027`. Read as UTC so the user's time zone cannot shift the month. */
function formatMonth(isoDate: string): string {
  return monthYear.format(new Date(`${isoDate}T00:00:00Z`));
}

/**
 * Describes a goal in YNAB's terms, for example `$60/week`, `$300 every 3 months` or
 * `$1,200 by Jun 2027`.
 */
export function describeGoal(g: Goal): string {
  switch (g.kind) {
    case 'repeating': {
      const amount = formatAmount(g.amount);
      return g.every === 1
        ? `${amount}/${g.unit}`
        : `${amount} every ${String(g.every)} ${g.unit}s`;
    }
    case 'dated':
      return `${formatAmount(g.target)} by ${formatMonth(g.targetDate)}`;
    case 'balance':
      return `${formatAmount(g.target)} balance`;
    case 'none':
      return 'No goal';
  }
}
