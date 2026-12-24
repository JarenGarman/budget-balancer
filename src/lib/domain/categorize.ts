/**
 * Joins the plan's categories with the user's setup: each category's goal, monthly amount,
 * settings and where it shows (a group, Untagged or Excluded), and the current split
 * (spec §5.2, §5.5).
 */
import { milli } from '../money';
import type { YnabCategory } from '../ynab/schemas';
import { monthlyEquivalent, toGoal, type Goal } from './goals';
import { planningIncome } from './income';
import { computeSplit, type Split, type SplitRow } from './split';
import {
  GROUPS,
  type CategorySetup,
  type Group,
  type Milli,
  type Setup,
  type Tag,
  type Tier,
} from './types';

/** Settings of a category the user has not changed: untagged, tier B, unlocked, no minimum. */
export const DEFAULT_CATEGORY_SETUP: Readonly<CategorySetup> = Object.freeze({
  tier: 'B',
  locked: false,
  minimumPerPeriod: milli(0),
});

/** Where a category shows: its group, the Excluded row, or `untagged` until the user sorts it. */
export type Place = Tag | 'untagged';

/** Whether a category shows in one of the groups. */
export function isGroup(place: Place): place is Group {
  return (GROUPS as readonly Place[]).includes(place);
}

/** Where an item shows on the tier board of its group. */
export type Lane = 'locked' | Tier | 'unranked';

/** The lane of an item with these settings. An item that is locked and unranked is `locked`. */
export function laneOf(setup: Readonly<CategorySetup>): Lane {
  if (setup.locked) return 'locked';
  return setup.unranked ? 'unranked' : setup.tier;
}

/** One category as the UI shows it. */
export interface CategoryRow {
  id: string;
  name: string;
  /** The category group in YNAB, for example "Bills"; `null` when YNAB sends none. */
  ynabGroup: string | null;
  goal: Goal;
  /** Monthly equivalent; for a balance goal, its planning amount or 0. */
  monthly: Milli;
  /** The saved settings, or {@link DEFAULT_CATEGORY_SETUP}. */
  setup: Readonly<CategorySetup>;
  place: Place;
}

/**
 * Builds one row per category, in YNAB's order. Categories with no goal are kept (at 0), so
 * every category can be tagged and none drops out of view.
 */
export function categoryRows(categories: readonly YnabCategory[], setup: Setup): CategoryRow[] {
  return categories.map((c) => {
    const saved = Object.hasOwn(setup.categories, c.id) ? setup.categories[c.id] : undefined;
    const settings = saved ?? DEFAULT_CATEGORY_SETUP;
    const goal = toGoal(c);
    return {
      id: c.id,
      name: c.name,
      ynabGroup: c.category_group_name ?? null,
      goal,
      monthly: monthlyEquivalent(goal, settings.planningMonthly),
      setup: settings,
      place: settings.tag ?? 'untagged',
    };
  });
}

/**
 * The split of the current goals against the setup's planning income and target shares.
 *
 * @throws RangeError as `planningIncome` and `computeSplit` do: in practice when YNAB's goal
 * amounts total past the safe integer range (YNAB amounts are bounded only to safe integers, and
 * a valid setup never makes either function throw). The caller must catch it.
 */
export function currentSplit(rows: readonly CategoryRow[], setup: Setup): Split {
  const splitRows: SplitRow[] = [];
  let excluded = milli(0);
  for (const r of rows) {
    if (r.place === 'excluded') excluded = milli(excluded + r.monthly);
    else splitRows.push({ categoryId: r.id, group: r.place, monthly: r.monthly });
  }
  return computeSplit(splitRows, excluded, planningIncome(setup.incomeSources), setup.shares);
}

/** A change to one category's settings. `null` removes the planning amount. */
export interface CategoryPatch {
  /** A category cannot go back to untagged. */
  tag?: Tag;
  tier?: Tier;
  locked?: boolean;
  /** In the goal's own period (see {@link goalPeriod}), not per month. */
  minimumPerPeriod?: Milli;
  planningMonthly?: Milli | null;
}

/**
 * Returns a copy of `setup` with one category's settings changed; `setup` is not modified.
 *
 * - A `tag` that differs from the saved one makes the item unranked, in tier B: a tier compares the
 *   items of one group, so it means nothing in another. The same tag again changes nothing.
 * - A `tier` removes the `unranked` mark, also when the tier stays the same.
 */
export function withCategory(setup: Setup, id: string, patch: CategoryPatch): Setup {
  const before = Object.hasOwn(setup.categories, id) ? setup.categories[id] : undefined;
  const { tag, tier, locked, minimumPerPeriod, planningMonthly } = patch;
  const next: CategorySetup = { ...DEFAULT_CATEGORY_SETUP, ...before };
  // Each key is copied only when given: a spread would write `undefined` into a required field.
  if (tag !== undefined && tag !== next.tag) {
    next.tag = tag;
    next.tier = 'B';
    next.unranked = true;
  }
  if (tier !== undefined) {
    next.tier = tier;
    delete next.unranked;
  }
  if (locked !== undefined) next.locked = locked;
  if (minimumPerPeriod !== undefined) next.minimumPerPeriod = minimumPerPeriod;
  if (planningMonthly === null) delete next.planningMonthly;
  else if (planningMonthly !== undefined) next.planningMonthly = planningMonthly;
  return { ...setup, categories: { ...setup.categories, [id]: next } };
}

/**
 * The period a goal's minimum is entered in, as text after the amount (`per week`,
 * `every 3 months`; dated goals `per month`). `null` for goals suggestions never change
 * (balance and no goal), which have no minimum.
 */
export function goalPeriod(goal: Goal): string | null {
  switch (goal.kind) {
    case 'repeating':
      return goal.every === 1 ? `per ${goal.unit}` : `every ${String(goal.every)} ${goal.unit}s`;
    case 'dated':
      return 'per month';
    case 'balance':
    case 'none':
      return null;
  }
}
