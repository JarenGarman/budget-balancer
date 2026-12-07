/**
 * The change list (spec §5.8): the goal changes the preview proposes, in YNAB's own terms, for
 * the user to make by hand in YNAB and tick off.
 */
import type { Preview } from '../setup/storage';
import type { YnabCategory } from '../ynab/schemas';
import { describeGoal, sameYnabGoal, toGoal, withMonthly, type Goal } from './goals';
import type { Milli } from './types';

/**
 * Proposed goals are rounded to this many milliunits: whole currency units (spec §5.7). Task 14
 * makes it a setting.
 */
export const DEFAULT_ROUNDING_UNIT: Milli = 1000;

/** One goal change to make in YNAB. */
export interface Change {
  categoryId: string;
  name: string;
  /** The goal the change starts from, in YNAB's terms, for example `$60/week`. */
  from: string;
  /** The goal to set in YNAB, for example `$50/week`. */
  to: string;
  /** Ticked off by the user, or already made in YNAB. */
  done: boolean;
  /** The goal in YNAB already matches `to`, so the item is done whatever the user ticked. */
  inYnab: boolean;
}

/** Whether suggestions and the change list can change this goal: repeating and dated goals. */
function changeable(goal: Goal): boolean {
  return goal.kind === 'repeating' || goal.kind === 'dated';
}

/** The proposed goal for a monthly amount, or `null` when it is the goal YNAB already has. */
function proposal(goal: Goal, monthly: Milli, unit: Milli): Goal | null {
  const proposed = withMonthly(goal, monthly, unit);
  return sameYnabGoal(goal, proposed) ? null : proposed;
}

/**
 * The change list: one item per category whose preview amount, rounded to `unit` in the goal's
 * own cadence, differs from its YNAB goal, in YNAB's order. Balance goals and categories with no
 * goal are never listed (spec §5.7), and nor is a preview amount that rounds back to the current
 * goal (Review Focus 5).
 *
 * An item recorded in `preview.listed` whose YNAB goal now matches the preview stays in the list
 * as done in YNAB, from the goal it was listed with.
 *
 * @throws RangeError as `withMonthly` does, if `unit` is not a positive integer.
 */
export function buildChangeList(
  cats: readonly YnabCategory[],
  preview: Preview,
  unit: Milli,
): Change[] {
  const changes: Change[] = [];
  for (const c of cats) {
    const monthly = Object.hasOwn(preview.amounts, c.id) ? preview.amounts[c.id] : undefined;
    const goal = toGoal(c);
    if (monthly === undefined || !changeable(goal)) continue;
    const proposed = proposal(goal, monthly, unit);
    const item = { categoryId: c.id, name: c.name };
    if (proposed !== null) {
      const done = preview.done.includes(c.id);
      changes.push({
        ...item,
        from: describeGoal(goal),
        to: describeGoal(proposed),
        done,
        inYnab: false,
      });
      continue;
    }
    const listedFrom = Object.hasOwn(preview.listed, c.id) ? preview.listed[c.id] : undefined;
    if (listedFrom !== undefined) {
      changes.push({ ...item, from: listedFrom, to: describeGoal(goal), done: true, inYnab: true });
    }
  }
  return changes;
}

/**
 * Brings `after.listed` and `after.done` up to date with the preview amounts that changed since
 * `before`. A category whose amount changed starts over: it is no longer done, and it is listed
 * from its current YNAB goal if the new amount is a change, or not at all. Categories whose
 * amount did not change keep their entries, so an item made in YNAB stays listed as done.
 *
 * @param before - The preview as it was.
 * @param after - The preview with its new amounts; not modified.
 * @param cats - The plan's categories as last loaded.
 * @param unit - The rounding unit the change list uses.
 * @returns A copy of `after` with `listed` and `done` updated.
 */
export function relist(
  before: Preview,
  after: Preview,
  cats: readonly YnabCategory[],
  unit: Milli,
): Preview {
  const amount = (p: Preview, id: string): Milli | undefined =>
    Object.hasOwn(p.amounts, id) ? p.amounts[id] : undefined;
  const ids = new Set([...Object.keys(before.amounts), ...Object.keys(after.amounts)]);
  const changed = new Set([...ids].filter((id) => amount(before, id) !== amount(after, id)));

  // Built from entries, so an id such as `__proto__` stays an ordinary key.
  const listed = new Map(Object.entries(after.listed).filter(([id]) => !changed.has(id)));
  for (const id of changed) {
    const monthly = amount(after, id);
    const c = cats.find((cat) => cat.id === id);
    if (monthly === undefined || c === undefined) continue;
    const goal = toGoal(c);
    if (changeable(goal) && proposal(goal, monthly, unit) !== null) {
      listed.set(id, describeGoal(goal));
    }
  }
  return {
    ...after,
    done: after.done.filter((id) => !changed.has(id)),
    listed: Object.fromEntries(listed),
  };
}
