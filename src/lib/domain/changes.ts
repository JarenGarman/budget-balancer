/**
 * The change list (spec §5.8): the goal changes the preview proposes, in YNAB's own terms, for
 * the user to make by hand in YNAB and tick off. See ADR 0006.
 */
import type { Preview } from '../setup/storage';
import type { CategoryRow, Place } from './categorize';
import {
  describeGoal,
  isChangeable,
  sameProposal,
  toProposal,
  type ChangeableGoal,
  type Goal,
} from './goals';
import type { GoalProposal, Milli } from './types';

/**
 * Proposed goals are rounded to this many milliunits: whole currency units (spec §5.7). Task 14
 * makes it a setting.
 */
export const DEFAULT_ROUNDING_UNIT: Milli = 1000;

/**
 * Where a change stands: still to make, ticked off by the user, or already made in YNAB (its
 * goal matches the proposal, whatever was ticked).
 */
export type ChangeStatus = 'todo' | 'ticked' | 'inYnab';

/** One goal change to make in YNAB. */
export interface Change {
  categoryId: string;
  name: string;
  /** The goal the change starts from, in YNAB's terms, for example `$60/week`. */
  from: string;
  /** The goal to set in YNAB, for example `$50/week`. */
  to: string;
  status: ChangeStatus;
}

const GROUP_PLACES: readonly Place[] = ['need', 'want', 'savings'];

/** The proposal's goal for describing it; describing ignores funding progress. */
function describeProposal(p: GoalProposal): string {
  const goal: Goal =
    p.kind === 'repeating'
      ? { ...p, snoozed: false }
      : { ...p, monthsLeft: 1, fundedBefore: 0, snoozed: false };
  return describeGoal(goal);
}

function own<T>(record: Readonly<Record<string, T>>, id: string): T | undefined {
  return Object.hasOwn(record, id) ? record[id] : undefined;
}

/** A copy of `record` without `id`. Built from entries, so `__proto__` stays an ordinary key. */
function without<T>(record: Readonly<Record<string, T>>, id: string): Record<string, T> {
  return Object.fromEntries(Object.entries(record).filter(([key]) => key !== id));
}

/** A copy of `record` with `id` set to `value`, safe for any id. */
function withEntry<T>(
  record: Readonly<Record<string, T>>,
  id: string,
  value: T,
): Record<string, T> {
  return Object.fromEntries([...Object.entries(without(record, id)), [id, value]]);
}

/**
 * Sets or removes the proposal for one category. A new or different proposal starts over: it
 * records `goal`, the category's goal in YNAB now, as where the change starts from, and clears
 * the tick. The same proposal again leaves the preview as it is, so a change already made in YNAB
 * keeps its start and stays listed as done. `null` removes the proposal, its start and its tick.
 *
 * @returns `preview` itself when nothing changes; otherwise a new preview.
 */
export function setProposal(
  preview: Preview,
  id: string,
  goal: ChangeableGoal,
  proposal: GoalProposal | null,
): Preview {
  const existing = own(preview.proposed, id);
  if (proposal !== null && existing !== undefined && sameProposal(existing, proposal)) {
    return preview;
  }
  const done = preview.done.filter((d) => d !== id);
  if (proposal === null) {
    return {
      ...preview,
      proposed: without(preview.proposed, id),
      from: without(preview.from, id),
      done,
    };
  }
  return {
    ...preview,
    proposed: withEntry(preview.proposed, id, proposal),
    from: withEntry(preview.from, id, toProposal(goal)),
    done,
  };
}

/** Ticks a change-list item off (`true`) or back (`false`). */
export function toggleDone(preview: Preview, id: string, done: boolean): Preview {
  const rest = preview.done.filter((d) => d !== id);
  return { ...preview, done: done ? [...rest, id] : rest };
}

/**
 * The change list, in YNAB's order.
 *
 * A category in a group whose proposal differs from its YNAB goal is listed from its current goal,
 * ticked only while YNAB still has the goal the change started from (so a different value typed
 * in YNAB shows up as a change again). A category whose YNAB goal already matches its proposal is
 * listed, from where it started, as done in YNAB; in any place, so it does not vanish once made.
 * Proposals that are no change, balance goals, categories with no goal, and categories outside the
 * groups (spec §5.7) are left out.
 */
export function buildChangeList(rows: readonly CategoryRow[], preview: Preview): Change[] {
  const changes: Change[] = [];
  for (const row of rows) {
    const proposal = own(preview.proposed, row.id);
    if (proposal === undefined || !isChangeable(row.goal)) continue;
    const current = toProposal(row.goal);
    const from = own(preview.from, row.id);
    const item = { categoryId: row.id, name: row.name, to: describeProposal(proposal) };
    if (sameProposal(current, proposal)) {
      if (from !== undefined && !sameProposal(from, proposal)) {
        changes.push({ ...item, from: describeProposal(from), status: 'inYnab' });
      }
      continue;
    }
    if (!GROUP_PLACES.includes(row.place)) continue;
    const ticked =
      preview.done.includes(row.id) && from !== undefined && sameProposal(from, current);
    changes.push({ ...item, from: describeProposal(current), status: ticked ? 'ticked' : 'todo' });
  }
  return changes;
}
