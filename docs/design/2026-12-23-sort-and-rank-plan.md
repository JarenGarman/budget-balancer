# Sort and Rank Implementation Plan

> **Archived 2026-12-24.** All 5 tasks are done. Do not add to this file. Its workflow rules and its
> instructions for agentic workers no longer apply: see `CLAUDE.md`. Later decisions are in the spec,
> the ADRs and the PR descriptions.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A user sorts each item one time, ranks each group on a tier board, and uses the same boards on
the main screen.

**Architecture:** Pure modules in `src/lib/domain/` hold the board and flow logic. Svelte components show
it and send `CategoryPatch` values to the one store. The saved setup gets one optional field,
`unranked`, and no new storage key.

**Tech Stack:** Svelte 5 (runes), TypeScript strict, Valibot, Vitest with `@testing-library/svelte`,
Playwright with `@axe-core/playwright`. No new dependency.

**Spec:** [2026-12-23-sort-and-rank-design.md](2026-12-23-sort-and-rank-design.md) ("the design"). Read it
with this plan. [spec.md](spec.md) describes the app of today.

## Global Constraints

- One task = one issue = one session = one branch = one PR. Do the tasks in order. Each merge deploys.
- Runtime dependencies stay `svelte`, `valibot` and `@fontsource-variable/manrope`.
- The setup stays at version 1. A setup of today loads unchanged, and commit `fc5d123` can read a new setup.
- Money is `Milli`. The suggestion engine (`suggest.ts`) does not change.
- The CSP blocks inline `style=""` attributes. Components take colours only from tokens in `src/app.css`.
- WCAG 2.2 AA. Buttons are at least 44 px. Nothing scrolls sideways at 320 px or at 200% text.
- The footer and the messages in `Workspace.svelte` show on each step of the flow.
- Never log an item name, an amount or an item ID. This plan adds no log event.
- Each PR updates `spec.md` for its part, in the present tense. Each PR passes `pnpm check` and `pnpm e2e`.
- Use the exact copy of the design, sections 5 and 6.

## Review Focus

1. **A held key or a double tap** answers one item only. → Task 3.
2. **An item in the queue disappears** after a reconnect or "Try again": the flow skips it, with no crash
   and no empty card. → Task 3.
3. **Storage is full during the flow:** the answer stays on screen and today's message shows above the
   step. → Task 3.
4. **Long names and 40 items in one group** at 320 px: item buttons wrap, nothing scrolls sideways, and the
   fixed controls do not cover the focused item. → Task 2.
5. **A reload in the middle of the flow:** the next browser Back leaves the app. It does not go through
   the old steps. → Task 5.

## File Structure

```
src/lib/domain/
  types.ts          + CategorySetup.unranked, TIERS                              (Task 1)
  categorize.ts     + CategoryRow.ynabGroup, the rules for `unranked`            (Tasks 1, 2)
  board.ts          new: lanes of one group, count of items that can change      (Task 2)
  flow.ts           new: queue and step order of the flow                        (Tasks 3, 4)
src/lib/setup/setup-schema.ts   + unranked                                       (Task 1)
src/lib/state/
  app.svelte.ts     + setupWaiting                                              (Task 4)
  flow-history.ts   new: flow steps in the browser history                       (Task 5)
src/components/
  Board.svelte        new: lanes, To rank, No tier needed                        (Task 2)
  TierButtons.svelte  new: S A B C D and lock                                    (Task 2)
  MoveTo.svelte       new: the other groups and Excluded                         (Task 2)
  ItemPanel.svelte    new: controls for one item on the main screen              (Task 2)
  SortCard.svelte     new: one item and its four answers                         (Task 3)
  tap-guard.svelte.ts new: ignores input for 200 ms                              (Task 3)
  Flow.svelte         new: shows the current step, moves the focus               (Tasks 3, 4, 5)
  RankStep.svelte     new: a Board with the controls of the flow                 (Task 4)
  ResultStep.svelte   new: the split and what is not finished                    (Task 4)
  GroupPanel.svelte   deleted in Task 2
  GoalRow.svelte, UntaggedList.svelte   deleted in Task 3
```

---

### Task 1: The unranked mark

Branch `feat/unranked-mark` · Title `feat: let the setup mark an item as unranked` · Reviews: both

**Files:**

- Modify: `src/lib/domain/types.ts`, `src/lib/domain/categorize.ts`, `src/lib/domain/suggest.ts`,
  `src/lib/setup/setup-schema.ts`, `src/components/GoalRow.svelte`, `src/components/Settings.svelte`
- Test: `src/lib/domain/categorize.test.ts`, `src/lib/setup/setup-schema.test.ts`,
  `src/lib/setup/share.test.ts`
- Docs: `docs/adr/0018-unranked-mark-in-the-setup.md`, `spec.md` §5.6, `privacy.html`

**Interfaces:**

- Produces, in `types.ts`:
  - `CategorySetup.unranked?: true` ("Present while the user has not ranked the item. `tier` is then `B`.")
  - `export const TIERS: readonly Tier[]` = S, A, B, C, D. It replaces the local lists in `suggest.ts`,
    `GoalRow.svelte` and `Settings.svelte`.
- Produces, in `categorize.ts`:
  - `CategoryRow.ynabGroup: string | null`, from `category_group_name`, `null` when YNAB sends none.
  - `export type Lane = 'locked' | Tier | 'unranked'`
  - `export function laneOf(setup: Readonly<CategorySetup>): Lane`. Locked wins over unranked.

- [ ] **Step 1: Write the failing tests**

```ts
// categorize.test.ts
it('removes the unranked mark when a tier is set', () => {
  const next = withCategory(setupWith({ a: { ...base, unranked: true } }), 'a', { tier: 'B' });
  expect(next.categories['a']).not.toHaveProperty('unranked');
});
it('keeps the unranked mark when the lock or the minimum changes', () => {
  const s = setupWith({ a: { ...base, unranked: true } });
  expect(withCategory(s, 'a', { locked: true }).categories['a']?.unranked).toBe(true);
  expect(withCategory(s, 'a', { minimumPerPeriod: milli(5000) }).categories['a']?.unranked).toBe(
    true,
  );
});
it.each([
  [{ ...base, tier: 'A' as const }, 'A'],
  [{ ...base, unranked: true as const }, 'unranked'],
  [{ ...base, locked: true, unranked: true as const }, 'locked'],
])('gives the lane of %o', (setup, lane) => {
  expect(laneOf(setup)).toBe(lane);
});
it('gives the YNAB group of a row, or null', () => {
  /* a category with category_group_name 'Bills' → 'Bills'; one without the key → null */
});

// setup-schema.test.ts
it('keeps the unranked mark', () => {
  /* parseSetup of { …, unranked: true } returns it */
});
it('reads a setup with no unranked mark as it was', () => {
  /* the key is absent in the result */
});

// share.test.ts
it('carries the unranked mark through a link', async () => {
  /* encode → decode is equal */
});
```

`base` is `{ tag: 'need', tier: 'B', locked: false, minimumPerPeriod: milli(0) }`. `setupWith` builds a
setup from `defaultSetup('p1')` with these `categories`.

- [ ] **Step 2: Run the tests and confirm that they fail**

Run: `pnpm vitest run src/lib/domain/categorize.test.ts src/lib/setup`
Expected: FAIL, because `laneOf` does not exist and the schema drops `unranked`.

- [ ] **Step 3: Implement the interfaces above**

In the schema, use `unranked: v.optional(v.literal(true))`. In `withCategory`, a `tier` patch deletes
`unranked`. Do not write `unranked` anywhere yet: Task 2 does that.

- [ ] **Step 4: Run the tests and confirm that they pass**

Run: the command of Step 2, then `pnpm check` and `pnpm e2e`. Expected: PASS, with no change on screen.

- [ ] **Step 5: Write the documents**

ADR 0018 records the choice of an extra field over an optional `tier` and over version 2. Reason: an old
copy of the app drops the field and reads B (design, section 7). In `privacy.html`, add "whether you have
ranked an item" to the setup list and change the "Last updated" date.

- [ ] **Step 6: Commit** `feat: let the setup mark an item as unranked`

---

### Task 2: Boards on the main screen

Branch `feat/tier-boards` · Title `feat: rank items on tier boards` · Reviews: both · Needs Task 1

**Files:**

- Create: `src/lib/domain/board.ts`, `src/components/Board.svelte`, `TierButtons.svelte`, `MoveTo.svelte`,
  `ItemPanel.svelte`, and a test file next to each
- Modify: `src/lib/domain/categorize.ts`, `src/components/Workspace.svelte`, `ChangeList.svelte`,
  `GoalRow.svelte`, `src/app.css`, `src/theme.test.ts`
- Delete: `src/components/GroupPanel.svelte`, `GroupPanel.test.ts`
- Test: `tests/e2e/categorize.spec.ts`, `preview.spec.ts`, `style.spec.ts`, `a11y.spec.ts`
- Docs: `docs/adr/0019-tier-boards-replace-goal-rows.md`, `spec.md` §5.2, §5.6, §5.8, §5.10

**Interfaces:**

- Consumes: `Lane`, `laneOf`, `TIERS`, `CategorySetup.unranked` from Task 1.
- Produces, in `board.ts`:

```ts
export interface GroupBoard {
  /** Rankable items by lane, each in YNAB's order. */
  lanes: Record<Lane, CategoryRow[]>;
  /** Balance goals and items with no goal: suggestions cannot change them. */
  noTier: CategoryRow[];
}
export function boardOf(rows: readonly CategoryRow[], group: Group): GroupBoard;
/** The patch that places an item in a lane. A tier also unlocks the item. */
export function placeIn(lane: 'locked' | Tier): CategoryPatch;
/** Rankable items of the group, and those not locked whose tier has a weight above 0. */
export function changeable(
  rows: readonly CategoryRow[],
  group: Group,
  weights: TierWeights,
): { canChange: number; total: number };
```

- Produces, in `categorize.ts`: a `tag` patch that changes the tag also sets `tier: 'B'` and
  `unranked: true`. The same tag again changes nothing.
- Produces, component props (each callback is required):
  - `Board`: `group: Group`, `rows: readonly CategoryRow[]`, `weights: TierWeights`,
    `selectedId: string | null`, `changedIds: ReadonlySet<string>`, `onselect(id: string)`,
    `onupdate(id: string, patch: CategoryPatch)`. It finds its items with `boardOf`.
  - `TierButtons`: `name: string`, `lane: Lane`, `onplace(lane: 'locked' | Tier)`
  - `MoveTo`: `name: string`, `from: Tag`, `onmove(tag: Tag)`, `oncancel()`
  - `ItemPanel`: `row: CategoryRow`, `preview: { proposal: GoalProposal | undefined; unit: Milli; onchange(value: Milli) }`,
    `onupdate(patch: CategoryPatch)`, `onclose()`
  - `ChangeList`: adds `onedit(categoryId: string)`

- [ ] **Step 1: Write the failing domain tests**

```ts
// board.test.ts
it('puts each rankable item of the group in its lane, in the order given', …);
it('puts balance goals and items with no goal in noTier, whatever their tier or lock', …);
it('leaves out items of other groups, excluded items and untagged items', …);
it('places in a tier and unlocks', () => {
  expect(placeIn('A')).toEqual({ tier: 'A', locked: false });
  expect(placeIn('locked')).toEqual({ locked: true });
});
it('counts the items that suggestions can change', () => {
  // Needs: one locked, one in S with weight 0, one in B, one unranked, one balance goal
  expect(changeable(rows, 'need', { ...DEFAULT_WEIGHTS, S: 0 })).toEqual({ canChange: 2, total: 4 });
});

// categorize.test.ts
it('makes an item unranked in tier B when its group changes, and keeps its lock and minimum', …);
it('keeps the tier when the item gets the group it already has', …);
it('makes a newly sorted item unranked', …);
```

- [ ] **Step 2: Run them and confirm that they fail**

Run: `pnpm vitest run src/lib/domain`
Expected: FAIL, because `board.ts` does not exist and a new group keeps the old tier.

- [ ] **Step 3: Implement `board.ts` and the `tag` rule in `withCategory`.** Run the command of Step 2.
      Expected: PASS.

- [ ] **Step 4: Write the failing component tests**

The main assertions, by accessible name:

```ts
// TierButtons.test.ts
expect(getByRole('button', { name: 'Tier A for Groceries' })).toHaveAttribute(
  'aria-pressed',
  'true',
);
expect(getByRole('button', { name: 'Lock Groceries' })).toHaveAttribute('aria-pressed', 'false');
// an ArrowRight key press on a tier button calls nothing; a click on it calls onplace('A') one time

// Board.test.ts
// each lane is a list named 'Locked', 'Tier S' … 'Tier D'; the tray is a list named 'To rank (2)'
// a balance goal shows 'Planning amount for Emergency fund' and each text of GoalRow's REASONS
// an item in changedIds is a button named 'Groceries, changed'
// a group with no item says 'No items in Needs yet.'

// ItemPanel.test.ts
// a repeating goal: goal text, Snoozed badge, 'too large per month', New goal, Minimum 'per week'
// a dated goal: New target 'by Jun 2027', Minimum 'per month'
// a balance goal, no goal or an excluded item: only the goal, 'Move to…' and 'Close'

// ChangeList.test.ts
// 'Edit Groceries' calls onedit('c1') and does not tick the entry; an entry done in YNAB has no Edit
```

`MoveTo` offers the other two groups and Excluded, never `from`, and never Untagged.

- [ ] **Step 5: Implement the four components and `onedit`.** Move the `REASONS` texts and the planning field
      from `GoalRow` to `Board`. Move the "New goal" and "Minimum" fields to `ItemPanel`, with their labels,
      suffixes and `checkHandEdit`. `GoalRow` keeps the name, the goal and the group select, because the
      Untagged list uses it until Task 3.

- [ ] **Step 6: Add the tier colours.** In `src/app.css`, set `--tier` on `[data-lane]` from the strengths of
      the design, section 10: `color-mix(in srgb, var(--group) 30%, var(--surface))` for A, then 22%, 14%
      and 7%. S is `var(--group)` with `--on-accent` text. In `src/theme.test.ts`, add a `mix(a, b, share)`
      helper. Check `--text` on each of the 4 mixes and `--on-accent` on S: at least 4.5:1, for the 3 groups,
      in both schemes.

- [ ] **Step 7: Write the failing `Workspace.test.ts` tests**

```ts
it('opens the item panel with the focus on the item name, and Close moves it back to the item', …);
it('moves an item to another group: opens that tab on a phone, keeps the panel, says "Vacation moved to Wants."', …);
it('says when an item is placed: "Phone placed in B." or "Phone locked."', …);
it('opens the panel of a change with Edit', …);
it('lists excluded items as buttons that open the panel', …);
it('closes the panel when a reload no longer has the item', …);
it('after a sort in the Untagged list, moves the focus to the item on its board', …); // on a phone, opens its tab
```

- [ ] **Step 8: Use the boards in `Workspace.svelte`.** Selection is `let selectedId = $state<string | null>(null)`.
      Below 1024 px the panel is `position: sticky; bottom: 0` only for `(min-height: 37.5rem)`, and its height
      goes into `scroll-padding-bottom`, as `scroll-padding-top` does for the summary. From 1024 px it is in the
      side panel, between the summary and Changes. Delete `GroupPanel`. _As built: a script scrolls the
      focused item clear of the panel, not `scroll-padding-bottom` (ADR 0019)._

- [ ] **Step 9: Update the e2e tests**, then add these:

```ts
// categorize.spec.ts (Review Focus 4)
test('a full board wraps at 320 px and the controls never cover the focused item', …);
// 40 rankable items in Needs, one named with 60 characters and no space; scrollWidth <= 320; Tab through
// the item buttons, and each focused button is fully above the panel
```

`a11y.spec.ts` opens the panel and checks axe in both colour schemes. `style.spec.ts` checks the pressed tier
button in forced colours, as it does for the radio button today.

- [ ] **Step 10: Replace the old tests.** Delete a test only when its replacement passes:

| Test of today                                                                        | Replacement                                            |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------ |
| `GroupPanel.test.ts` (3)                                                             | `Board.test.ts`, `ItemPanel.test.ts`                   |
| `GoalRow.test.ts`: tier (4), lock                                                    | `TierButtons.test.ts`. The arrow keys no longer apply. |
| `GoalRow.test.ts`: minimum (2), preview (7)                                          | `ItemPanel.test.ts`                                    |
| `GoalRow.test.ts`: planning amount (2), reasons (2)                                  | `Board.test.ts`                                        |
| `Workspace.test.ts`: tier, lock and minimum; focus after a move (2); planning amount | The same behaviour through the panel and the board     |
| `Workspace.test.ts`: "announces a move back to Untagged"                             | None. The design removes this move (section 6).        |
| `Workspace.test.ts`: hand edit (3)                                                   | The same, with `ItemPanel` opened first                |
| `categorize.spec.ts`: minimum; `preview.spec.ts`: New goal; `style.spec.ts`: tier    | The same, with `ItemPanel` opened first                |

- [ ] **Step 11: Run** `pnpm check` and `pnpm e2e`. Expected: PASS. Take screenshots of the phone and desktop
      main screens in both schemes for the PR.

- [ ] **Step 12: Commit** `feat: rank items on tier boards`, with ADR 0019 and the spec sections

---

### Task 3: Sort cards

Branch `feat/sort-cards` · Title `feat: sort items one at a time` · Reviews: both · Needs Task 2

**Files:**

- Create: `src/lib/domain/flow.ts`, `src/components/SortCard.svelte`, `Flow.svelte`, `tap-guard.svelte.ts`, and a test
  file next to each; `tests/e2e/sort.spec.ts`
- Modify: `src/components/Workspace.svelte`, `src/lib/domain/categorize.ts`
- Delete: `src/components/GoalRow.svelte`, `UntaggedList.svelte` and their tests
- Docs: `spec.md` §5.2, §5.10

**Interfaces:**

- Consumes: `CategoryRow.ynabGroup`, and `withCategory` with the unranked rule.
- Produces, in `flow.ts`:

```ts
export type Step =
  | { kind: 'sort'; at: number } // an index in FlowRun.queue
  | { kind: 'rank'; group: Group }
  | { kind: 'income' }
  | { kind: 'result' };

export interface FlowRun {
  /** Goes through sorted items too, and shows each board that has an item. */
  readonly review: boolean;
  /** Item IDs. Deferred items are at the end a second time, from index `firstPass`. */
  readonly queue: readonly string[];
  readonly firstPass: number;
}

/** `goals`: untagged items with a goal. `no-goals`: untagged items with none. `review`: all with a goal. */
export function startRun(
  rows: readonly CategoryRow[],
  what: 'goals' | 'no-goals' | 'review',
): FlowRun;
/** "Decide later" at `at`: adds the item at the end, unless it is there already. */
export function deferItem(run: FlowRun, at: number): FlowRun;
/** An answer at `at`: removes a later repeat of the item. */
export function answerItem(run: FlowRun, at: number): FlowRun;
/** "Item 6 of 17", or "Decide later: 1 of 2". */
export function sortPosition(run: FlowRun, at: number): string;
/** The step after `step` (`null`: the first), or `null` at the end. Skips items that are not in `rows`. */
export function nextStep(
  run: FlowRun,
  step: Step | null,
  rows: readonly CategoryRow[],
): Step | null;
```

- Produces, in `tap-guard.svelte.ts`: `createTapGuard(wait = 200): { readonly ready: boolean; start(): void }`.
  `ready` is `$state`: `start` sets it to `false`, and a timer sets it to `true` after `wait` ms. The buttons
  have `aria-disabled={!guard.ready}`. Playwright waits for that attribute, so the e2e tests need no delay.
- Produces, component props:
  - `SortCard`: `row: CategoryRow`, `onanswer(tag: Tag)`, `onlater()`
  - `Flow`: `store: AppStore`, `rows: readonly CategoryRow[]`, `what: 'goals' | 'no-goals' | 'review'`,
    `onclose()`. It holds `run`, the list of visited steps and the bar with Back, the position and
    "Finish later".

- [ ] **Step 1: Write the failing `flow.test.ts` and `tap-guard.svelte.test.ts` tests**

```ts
it('queues untagged items with a goal in the order of YNAB', …);
it('queues every item with a goal for a review', …);
it('puts a deferred item at the end one time', () => {
  const run = deferItem(startRun(rows, 'goals'), 0); // a, b, c → a, b, c, a
  expect(run.queue).toEqual(['a', 'b', 'c', 'a']);
  expect(run.firstPass).toBe(3);
  expect(deferItem(run, 3)).toBe(run);
  expect(deferItem(run, 0)).toBe(run); // after a step back to a
  expect(sortPosition(run, 1)).toBe('Item 2 of 3');
  expect(sortPosition(run, 3)).toBe('Decide later: 1 of 1');
});
it('removes the repeat of a deferred item that is answered in the first pass', …);
it('skips an item that YNAB no longer sends', …); // Review Focus 2
it('ends after the last item', …);                 // null in this task; Task 4 adds steps
it('is not ready for 200 ms after start', …);      // fake timers: false at 199 ms, true at 200 ms
```

- [ ] **Step 2: Run** `pnpm vitest run src/lib/domain/flow.test.ts src/components/tap-guard.svelte.test.ts`.
      Expected: FAIL (the modules do not exist).

- [ ] **Step 3: Implement `flow.ts` and `tap-guard.svelte.ts`.** Run Step 2 again. Expected: PASS.

- [ ] **Step 4: Write the failing component tests**

```ts
// SortCard.test.ts
// shows 'Everyday', the heading 'Groceries', '$60/week' and '$260.00 a month'
// shows no monthly line for a monthly goal, no YNAB group line for null, and 'Snoozed' when it applies
// says 'too large per month' past the safe integer range
// the four answers are buttons with the hints of the design; the saved one has aria-pressed and 'Your answer'

// Flow.test.ts
it('saves an answer, opens the next item and moves the focus to its name', …);
it('goes back with the earlier answer marked, and erases nothing', …);
it('hides Back on the first step', …);
it('answers one item for a double tap, and one for a key that is held down', …); // Review Focus 1
it('shows an answer that could not be saved, with the message above the step', …); // Review Focus 3
it('closes with Finish later and keeps the answers', …);

// Workspace.test.ts
it('offers "Sort 2 items" and "Sort 1 item with no goal" once the categories have loaded', …);
it('shows neither button when every item is sorted', …);
it('keeps the reconnect message above the step', …);
```

- [ ] **Step 5: Implement the components.** `Workspace` shows `<Flow>` in place of the summary and all sections
      below the banners while the flow is open. An answer calls `store.updateSetup` with `withCategory(s, id, { tag })`.
      Ignore a `keydown` with `event.repeat` on the answers. The answers have `touch-action: manipulation`. The card
      enters with a 200 ms slide only for `(prefers-reduced-motion: no-preference)`.

- [ ] **Step 6: Remove the Untagged list and `GoalRow`.** `CategoryPatch.tag` becomes `Tag` without `null`. In
      `categorize.test.ts`, remove only the `tag: null` part of "removes the tag or planning amount when given
      null". The `Workspace` tests above replace `UntaggedList.test.ts` (2) and "shows no Untagged list until
      the categories have loaded". `SortCard.test.ts` replaces the `GoalRow.test.ts` tests for the name, the badge,
      the large amount and the tag. The summary keeps its Untagged line and its tests.

- [ ] **Step 7: Write `tests/e2e/sort.spec.ts`:** sort three items, go back, change one answer, reload, and find the
      answers on the boards. Check axe on a card in both schemes. In `categorize.spec.ts`, `tag()` now uses a card.
      In `style.spec.ts`, the 320 px test includes a card.

- [ ] **Step 8: Run** `pnpm check` and `pnpm e2e`. Expected: PASS.

- [ ] **Step 9: Commit** `feat: sort items one at a time`

---

### Task 4: The guided flow

Branch `feat/guided-flow` · Title `feat: guide the first setup from sorting to the split` · Reviews: both · Needs Task 3

**Files:**

- Create: `src/components/RankStep.svelte`, `ResultStep.svelte`, and their tests; `tests/e2e/flow.spec.ts`
- Modify: `src/lib/domain/flow.ts`, `src/components/Flow.svelte`, `Workspace.svelte`, `SummaryBar.svelte`,
  `src/lib/state/app.svelte.ts`, `tests/e2e/fixtures.ts`
- Docs: `docs/adr/0020-guided-setup-flow.md`, `spec.md` §5.4, §5.5, §5.9, §5.10, `README.md` if it describes setup

**Interfaces:**

- Consumes: `Board`, `TierButtons`, `MoveTo`, `boardOf`, `placeIn`, `changeable` (Task 2); `FlowRun`, `Step`,
  `createTapGuard` (Task 3).
- Changes `nextStep` to `nextStep(run, step, rows, monthlyIncome: Milli): Step | null`. The order is sort, rank for
  each group in `GROUPS` that `showsBoard` accepts, income if `monthlyIncome` is 0, result, `null`.
- Produces, in `flow.ts`:

```ts
/** Design, section 5.2. An item with no goal never makes a board show. */
export function showsBoard(rows: readonly CategoryRow[], group: Group, review: boolean): boolean;
/** Whether the flow opens by itself (design, section 5.5). */
export function opensByItself(
  rows: readonly CategoryRow[],
  s: { categoriesLoaded: boolean; setupReadable: boolean; setupWaiting: boolean },
): boolean;
```

- Produces: `AppStore.setupWaiting: boolean` (getter). It is `true` while `pendingImport` is set or a share link
  is held, in `sessionStorage` or in memory. `linkWaiting` does not count a link held in memory, so it is not
  sufficient here. `#heldInMemory` becomes `$state.raw`, so that the getter is reactive.
- Produces, component props:
  - `RankStep`: `group: Group`, `rows`, `weights`, `position: string` ("Needs, board 1 of 3"),
    `nextLabel: string` ("Next: Wants", "Next: Income" or "Next: Your split"),
    `onupdate(id, patch)`, `onnext()`
  - `ResultStep`: `split: Split | 'too-large'`, `shares: TargetShares`, `rows`, `onrank(group: Group)`,
    `onsort(what: 'goals' | 'no-goals')`, `onincome()`, `onclose()`

- [ ] **Step 1: Write the failing `flow.test.ts` and `app.test.ts` tests**

```ts
it('goes from the last card to the first group with an unranked item', …);
it('shows a board for a balance goal until it has a planning amount', …);
it('shows no board for a group with no item', …);
it('in a review, shows the board of a group whose items are all ranked', …);
it('asks for income only when it is 0, then shows the result', …);
it('opens by itself only when nothing is sorted', …); // one case for each condition of section 5.5
// app.test.ts
it('says that an import waits from the start of a page load with a link until the user answers', …);
it('says so for a link that sessionStorage refused', …);
```

- [ ] **Step 2: Run** `pnpm vitest run src/lib/domain/flow.test.ts src/lib/state/app.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement the functions and the getter.** Run Step 2 again. Expected: PASS.

- [ ] **Step 4: Write the failing component tests**

```ts
// RankStep.test.ts
it('selects the first unranked item, and the next one after each placement', …);
it('says "Phone placed in B. Water selected."', …);
it('says "5 not ranked. Each counts as B." and still offers Next', …);
it('moves the focus to "All ranked" after the last placement', …);
it('shows only "Move to…" for an item that needs no tier', …);
it('keeps the board open when an item moves, and says "Vacation moved to Wants."', …);
it('places one item for a double tap', …);

// ResultStep.test.ts
it('lists the unranked items of each group, the items not sorted and the items with no goal', …);
it('asks for income in place of the split when there is none', …);

// Workspace.test.ts
it('opens the flow for a plan with nothing sorted, and not again after Finish later', …);
it('asks about a shared setup first, and opens the flow only after Cancel', …);
it('does not open the flow when the saved setup could not be read', …);
it('closes the flow when the user accepts a shared setup during it', …);
it('reviews all items from Setup', …);

// SummaryBar.test.ts
it('marks the target on each bar, hidden from screen readers', …);
```

- [ ] **Step 5: Implement the steps.** The income step is `IncomeCalculator` under the heading "What is your income?"
      with the buttons "Skip" and "Show my split". `ResultStep` uses `SummaryBar`. Set the position of the target
      mark with a `style:` directive. The CSP check of the e2e tests must stay green.

- [ ] **Step 6: Update the e2e fixtures.** Add `finishLater(page: Page): Promise<void>` to `fixtures.ts`. Call it in the
      tests that connect with an empty setup and then use the main screen. Do not change their assertions.

- [ ] **Step 7: Write `tests/e2e/flow.spec.ts`:** connect with an empty setup and sort every item. Move one item from
      Savings to Wants, enter income and read the split. Open the main screen, reload, and find it again. Check axe on the
      rank, income and result steps in both schemes.

- [ ] **Step 8: Run** `pnpm check` and `pnpm e2e`. Expected: PASS.

- [ ] **Step 9: Commit** `feat: guide the first setup from sorting to the split`, with ADR 0020 (why the flow saves no
      position, hides the split and opens by itself only for an empty setup)

---

### Task 5: The browser's Back

Branch `feat/flow-history` · Title `feat: go back one step with the browser's Back` · Reviews: both · Needs Task 4

**Files:**

- Create: `src/lib/state/flow-history.ts`, `flow-history.test.ts`
- Modify: `src/components/Flow.svelte`, `Workspace.svelte`, `src/lib/state/boot.ts`, `boot.test.ts`,
  `tests/e2e/flow.spec.ts`
- Docs: `docs/adr/0021-flow-steps-in-the-browser-history.md`, `spec.md` §5.10, §5.11, `privacy.html`

**Interfaces:**

- Consumes: the list of visited steps in `Flow.svelte` (Task 3). A depth is an index in that list.
- Produces:

```ts
export interface FlowHistory {
  /** Adds an entry for the step at the next depth. */
  push(): void;
  /** Goes back one entry; `onmove` reports the new depth. */
  back(): void;
  /** Goes back over all entries of the flow and stops listening. Calls `onmove` no more. */
  close(): void;
}
/** The state of an entry is `{ flow: depth }` and nothing else. The entry of the first step has no state. */
export function openFlowHistory(
  win: Pick<Window, 'history' | 'location' | 'addEventListener' | 'removeEventListener'>,
  onmove: (depth: number) => void,
): FlowHistory;
/** After a reload: if the current entry has a depth, goes back over the flow's old entries. */
export function clearFlowHistory(win: Pick<Window, 'history'>): void;
```

- [ ] **Step 1: Write the failing tests**

```ts
it('adds an entry with only its depth', …);            // pushState({ flow: 1 }, '')
it('reports the depth of the entry that the browser goes to', …); // { flow: 2 } → 2; null → 0
it('ignores an entry state that is not a depth', …);   // 'x', { flow: -1 }, { flow: 1.5 } → 0
it('goes back over its entries on close, and reports nothing more', …); // go(-3) at depth 3; no go at 0
it('clears old entries after a reload', …);            // state { flow: 3 } → go(-3); null → no call
it('stays at its depth when a share link arrives', …); // popstate, state null, hash '#setup=x' → no onmove,
                                                       // and replaceState({ flow: depth }, '')
```

- [ ] **Step 2: Run** `pnpm vitest run src/lib/state/flow-history.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement the module.** Read the entry state with a Valibot schema, because the browser gives it back
      as unknown data. A share link opened in the tab adds an entry with a `null` state and causes `popstate` before
      `hashchange` (measured in Chromium). Without the share link test above, the flow jumps to its first step. In
      `boot.ts`, `shareLinkArrived` then passes `history.state` to `replaceState`, not `null`, so that the depth
      stays. Run Step 2 again. Expected: PASS.

- [ ] **Step 4: Connect it to `Flow.svelte`.** The "Back" button calls `back()`, and `onmove` sets the step. An answer
      after a step back removes the later steps from the list. Forward to a step that is still in the list shows it.
      Closing or destroying the flow calls `close()`. `Workspace` calls `clearFlowHistory(window)` one time when it
      mounts, before it can open the flow.

- [ ] **Step 5: Add the e2e tests to `flow.spec.ts`**

```ts
test('the browser goes back one card, then one board', …);          // page.goBack()
test('after Finish later, the browser goes back out of the app', …); // the URL before the app
test('after a reload in the flow, the browser goes back out of the app', …); // Review Focus 5
test('a share link opened during the flow shows its question and keeps the step', …);
```

- [ ] **Step 6: Run** `pnpm check` and `pnpm e2e`. Expected: PASS. In the PR, ask the owner to test the back-swipe on an
      iPhone. Playwright cannot make that gesture.

- [ ] **Step 7: Write the documents.** Spec §5.11 and `privacy.html` say that the tab's history holds a step number and no
      plan data. ADR 0021 records the choice over a hash for each step, which could collide with share links and
      the sign-in fragment.

- [ ] **Step 8: Commit** `feat: go back one step with the browser's Back`

---

## After Task 5

Compare `spec.md` with the design. When each section of the design is in the spec, archive both files of
2026-12-23. Add a line at the top of each file, and change their entry in `CLAUDE.md`.
