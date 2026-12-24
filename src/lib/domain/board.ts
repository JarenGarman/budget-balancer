/**
 * The tier board of one group: which items are in which lane, and what places an item in a lane.
 * Only rankable items, whose goals suggestions can change, have a lane (spec §5.6).
 */
import { laneOf, type CategoryPatch, type CategoryRow, type Lane } from './categorize';
import { isChangeable } from './goals';
import type { Group, Tier, TierWeights } from './types';

/** The items of one group, as its board shows them. */
export interface GroupBoard {
  /** Rankable items by lane, each in YNAB's order. */
  lanes: Record<Lane, CategoryRow[]>;
  /** Balance goals and items with no goal: suggestions cannot change them. */
  noTier: CategoryRow[];
}

/** Sorts the group's items into the lanes of its board. Rows of other groups are left out. */
export function boardOf(rows: readonly CategoryRow[], group: Group): GroupBoard {
  const board: GroupBoard = {
    lanes: { locked: [], S: [], A: [], B: [], C: [], D: [], unranked: [] },
    noTier: [],
  };
  for (const row of rows) {
    if (row.place !== group) continue;
    (isChangeable(row.goal) ? board.lanes[laneOf(row.setup)] : board.noTier).push(row);
  }
  return board;
}

/** The patch that places an item in a lane. A tier also unlocks the item. */
export function placeIn(lane: 'locked' | Tier): CategoryPatch {
  return lane === 'locked' ? { locked: true } : { tier: lane, locked: false };
}

/**
 * How many rankable items the group has (`total`), and how many of them suggestions can change:
 * those not locked whose tier has a weight above 0. An unranked item counts with its tier, B.
 */
export function changeable(
  rows: readonly CategoryRow[],
  group: Group,
  weights: TierWeights,
): { canChange: number; total: number } {
  const rankable = rows.filter((r) => r.place === group && isChangeable(r.goal));
  const canChange = rankable.filter((r) => !r.setup.locked && weights[r.setup.tier] > 0);
  return { canChange: canChange.length, total: rankable.length };
}
