/**
 * The flow that asks for one item at a time (spec §5.10): which items it goes through, and which
 * step comes next. Pure: `Flow.svelte` holds the run and the steps that the user went through.
 */
import type { CategoryRow } from './categorize';
import type { Group } from './types';

/** One screen of the flow. */
export type Step =
  /** A card. `at` is an index in {@link FlowRun.queue}. */
  | { kind: 'sort'; at: number }
  | { kind: 'rank'; group: Group }
  | { kind: 'income' }
  | { kind: 'result' };

/**
 * Which items a run goes through: `goals` for untagged items with a goal, `no-goals` for untagged
 * items with none, `review` for all items with a goal.
 */
export type FlowItems = 'goals' | 'no-goals' | 'review';

/**
 * One run of the flow. An answer never changes the queue before its card, so a step back finds the
 * same item. It can only remove a later repeat (see {@link answerItem}).
 */
export interface FlowRun {
  /** Goes through sorted items too. */
  readonly review: boolean;
  /** Item IDs. Deferred items are at the end a second time, from index `firstPass`. */
  readonly queue: readonly string[];
  /** How many items the run started with. */
  readonly firstPass: number;
}

/** Whether a run through `what` asks for this item. */
function asksFor(row: CategoryRow, what: FlowItems): boolean {
  const hasGoal = row.goal.kind !== 'none';
  if (what === 'review') return hasGoal;
  return row.place === 'untagged' && hasGoal === (what === 'goals');
}

/** Starts a run through the items as they are now, in YNAB's order. */
export function startRun(rows: readonly CategoryRow[], what: FlowItems): FlowRun {
  const queue = rows.filter((row) => asksFor(row, what)).map((row) => row.id);
  return { review: what === 'review', queue, firstPass: queue.length };
}

/** "Decide later" on the card at `at`: adds its item at the end, unless it is there already. */
export function deferItem(run: FlowRun, at: number): FlowRun {
  const id = run.queue[at];
  if (id === undefined || run.queue.lastIndexOf(id) >= run.firstPass) return run;
  return { ...run, queue: [...run.queue, id] };
}

/** An answer on the card at `at`: removes a later repeat of its item. */
export function answerItem(run: FlowRun, at: number): FlowRun {
  const id = run.queue[at];
  const queue = run.queue.filter((other, i) => i <= at || other !== id);
  return queue.length === run.queue.length ? run : { ...run, queue };
}

/** The number of the card at `at` in its pass, and the number of cards in that pass. */
export function sortProgress(run: FlowRun, at: number): { item: number; total: number } {
  return at < run.firstPass
    ? { item: at + 1, total: run.firstPass }
    : { item: at - run.firstPass + 1, total: run.queue.length - run.firstPass };
}

/** Where the card at `at` is in the run: `Item 6 of 17`, or `Decide later: 1 of 2`. */
export function sortPosition(run: FlowRun, at: number): string {
  const { item, total } = sortProgress(run, at);
  return at < run.firstPass
    ? `Item ${String(item)} of ${String(total)}`
    : `Decide later: ${String(item)} of ${String(total)}`;
}

/**
 * The step after `step` (`null`: the first), or `null` at the end. Skips items that are not in
 * `rows`: YNAB can stop sending one while the flow is open.
 */
export function nextStep(
  run: FlowRun,
  step: Step | null,
  rows: readonly CategoryRow[],
): Step | null {
  // The cards come first, so none is left after a step of another kind.
  const from = step === null ? 0 : step.kind === 'sort' ? step.at + 1 : run.queue.length;
  const there = new Set(rows.map((row) => row.id));
  const at = run.queue.findIndex((id, i) => i >= from && there.has(id));
  return at === -1 ? null : { kind: 'sort', at };
}
