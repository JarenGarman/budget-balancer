/**
 * The flow that asks for one item at a time (spec §5.10): which items it goes through, and which
 * step comes next. Pure: `Flow.svelte` holds the run and the steps that the user went through.
 */
import { laneOf, type CategoryRow } from './categorize';
import { isChangeable } from './goals';
import { GROUP_LABELS, GROUPS, type Group, type Milli } from './types';

/** One screen of the flow, in the order that the flow shows them. */
export type Step =
  /** A card. `at` is an index in {@link FlowRun.queue}. */
  | { kind: 'sort'; at: number }
  /** The tier board of one group. */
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
 * Whether the item counts as $0 only because the user gave it no planning amount. An amount of $0 that
 * the user entered is an answer.
 */
export function needsAmount({ goal, setup }: CategoryRow): boolean {
  return goal.kind === 'balance' && setup.planningMonthly === undefined;
}

/** Whether the item still needs an answer on its board: a tier, or a planning amount. */
function needsBoard(row: CategoryRow): boolean {
  return needsAmount(row) || (isChangeable(row.goal) && laneOf(row.setup) === 'unranked');
}

/** The group's items with a goal. An item with none never makes a board show. */
function onBoard(rows: readonly CategoryRow[], group: Group): CategoryRow[] {
  return rows.filter((row) => row.place === group && row.goal.kind !== 'none');
}

/**
 * Whether the flow shows the group's board. A review shows it if the group has an item with a goal.
 * Another run shows it only if such an item still needs an answer.
 */
export function showsBoard(rows: readonly CategoryRow[], group: Group, review: boolean): boolean {
  const items = onBoard(rows, group);
  return review ? items.length > 0 : items.some(needsBoard);
}

/**
 * Where the group's board is among the boards of the plan: `Needs, board 1 of 3`. It counts each
 * group that has an item with a goal, and not each board that the run shows, so that the number of
 * a group stays the same when the user ranks its last item.
 */
export function boardPosition(rows: readonly CategoryRow[], group: Group): string {
  // The open group counts too: its last item can move away while its board is open.
  const boards = GROUPS.filter((g) => g === group || onBoard(rows, g).length > 0);
  const board = String(boards.indexOf(group) + 1);
  return `${GROUP_LABELS[group]}, board ${board} of ${String(boards.length)}`;
}

/**
 * The step after `step` (`null`: the first), or `null` at the end. Skips items that are not in
 * `rows`: YNAB can stop sending one while the flow is open.
 */
export function nextStep(
  run: FlowRun,
  step: Step | null,
  rows: readonly CategoryRow[],
  monthlyIncome: Milli,
): Step | null {
  if (step === null || step.kind === 'sort') {
    const there = new Set(rows.map((row) => row.id));
    const at = run.queue.findIndex((id, i) => i > (step?.at ?? -1) && there.has(id));
    if (at !== -1) return { kind: 'sort', at };
  }
  if (step?.kind === 'result') return null;
  if (step?.kind === 'income') return { kind: 'result' };
  const later = step?.kind === 'rank' ? GROUPS.slice(GROUPS.indexOf(step.group) + 1) : GROUPS;
  const group = later.find((g) => showsBoard(rows, g, run.review));
  if (group !== undefined) return { kind: 'rank', group };
  return { kind: monthlyIncome === 0 ? 'income' : 'result' };
}

/**
 * Whether the flow opens by itself: only for a plan with an item to sort and none sorted. It stays
 * closed until the answers can be saved, and while a shared setup waits for the user's answer.
 */
export function opensByItself(
  rows: readonly CategoryRow[],
  s: {
    categoriesLoaded: boolean;
    /** `false` if the saved setup could not be read, so that new answers would not be saved. */
    setupReadable: boolean;
    setupWaiting: boolean;
  },
): boolean {
  if (!s.categoriesLoaded || !s.setupReadable || s.setupWaiting) return false;
  return (
    rows.every((row) => row.place === 'untagged') && rows.some((row) => row.goal.kind !== 'none')
  );
}
