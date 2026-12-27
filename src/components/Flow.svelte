<!--
  The flow that takes the user from the cards to the split (spec §5.10): one item at a time, then the
  tier boards, the income and the result. It holds the run and the steps that the user went through;
  each answer is saved at once. The browser's history has an entry for each step (ADR 0021). Mount a
  new one each time that the flow opens.
-->
<script lang="ts">
  import { flushSync, onDestroy, untrack } from 'svelte';
  import { withCategory, type CategoryPatch, type CategoryRow } from '../lib/domain/categorize';
  import {
    answerItem,
    boardPosition,
    deferItem,
    nextStep,
    sortPosition,
    sortProgress,
    startRun,
    type FlowItems,
    type Step,
  } from '../lib/domain/flow';
  import type { Split } from '../lib/domain/split';
  import {
    GROUP_LABELS,
    TAG_LABELS,
    type Group,
    type IncomeSource,
    type Milli,
    type Setup,
    type Tag,
  } from '../lib/domain/types';
  import type { AppStore } from '../lib/state/app.svelte';
  import { openFlowHistory } from '../lib/state/flow-history';
  import { scrollBelow } from './dock';
  import IncomeStep from './IncomeStep.svelte';
  import RankStep from './RankStep.svelte';
  import { trackRefusedAmount } from './refused-amount';
  import ResultStep from './ResultStep.svelte';
  import SortCard from './SortCard.svelte';

  interface Props {
    store: AppStore;
    /** The setup of the plan, as it is now. */
    setup: Setup;
    /** All rows of the plan, as they are now. */
    rows: readonly CategoryRow[];
    /** The current split, for the result, or `too-large` if the goals do not add up. */
    split: Split | 'too-large';
    /** The planning income. The flow asks for it only if it is 0. */
    monthlyIncome: Milli;
    /** The items to go through first. Read one time, when the flow opens. */
    what: FlowItems;
    /** Gives where the part that is pinned to the top ends, in pixels from the top of the screen. */
    pinnedEdge: () => number;
    /** Saves the income sources that the user changed. */
    onincome: (sources: IncomeSource[]) => void;
    /** Sets the text of the live region. The region is outside, because it must outlast the flow. */
    announce: (text: string) => void;
    /** Called at the end, and for "Finish later". */
    onclose: () => void;
  }

  let {
    store,
    setup,
    rows,
    split,
    monthlyIncome,
    what,
    pinnedEdge,
    onincome,
    announce,
    onclose,
  }: Props = $props();

  let run = $state.raw(untrack(() => startRun(rows, what)));

  const first = untrack(() => nextStep(run, null, rows, monthlyIncome));
  /**
   * The steps that the user went through, in order. After a step back, the later ones stay until the
   * next answer. `null` is a card of a run that is over.
   */
  let visited = $state.raw<readonly (Step | null)[]>(first === null ? [] : [first]);
  /** The index of the open step. */
  let depth = $state(0);
  let step = $derived(visited[depth] ?? null);

  function rowOf(card: Step & { kind: 'sort' }): CategoryRow | undefined {
    return rows.find((r) => r.id === run.queue[card.at]);
  }

  /** The item of the open card, if YNAB still sends it. */
  let row = $derived(step?.kind === 'sort' ? rowOf(step) : undefined);

  /** Whether the flow can still open the step at this index: not a card whose item is gone. */
  function canOpen(at: number): boolean {
    const there = visited[at] ?? null;
    return there !== null && (there.kind !== 'sort' || rowOf(there) !== undefined);
  }

  /** The index of the last step before `at` that the flow can still open, or -1. */
  function lastBefore(at: number): number {
    return visited.findLastIndex((_, i) => i < at && canOpen(i));
  }

  /** The step that "Back" opens. */
  let before = $derived(lastBefore(depth));

  const flowHistory = openFlowHistory(window, onmove);
  onDestroy(() => {
    flowHistory.close();
  });

  // YNAB can stop sending the item of the open card. The step after it opens then. This is not
  // derived, because the step must stay when the user gives it its answer: a board with its last item
  // ranked, for example, is no longer a step that `nextStep` gives.
  $effect(() => {
    if (step?.kind !== 'sort' || row !== undefined) return;
    const next = rows.some((r) => run.queue.includes(r.id))
      ? nextStep(run, step, rows, monthlyIncome)
      : null;
    if (next === null) {
      announce('YNAB no longer has the items to sort.');
      onclose();
    } else {
      visited = [...visited.slice(0, depth), next];
    }
  });

  let bar = $state<HTMLElement | null>(null);

  /** Names the open step. A string, so that its readers hear only of another step. */
  let openKey = $derived.by(() => {
    switch (step?.kind) {
      case 'sort':
        return `sort-${String(step.at)}`;
      case 'rank':
        return `rank-${step.group}`;
      default:
        return step?.kind ?? '';
    }
  });

  // Each step takes the focus, but the browser scrolls only if the heading is out of view. The bar
  // above the heading can then still be out of view, with the position and "Back" in it. Only for a new
  // step: a "not saved" message that appears later must not move the page away from the user's item.
  $effect(() => {
    if (openKey === '' || bar === null) return;
    scrollBelow(bar, untrack(pinnedEdge));
  });

  const LABELS: Record<Step['kind'], string> = {
    sort: 'Sort items',
    rank: 'Rank items',
    income: 'Income',
    result: 'Result',
  };

  let position = $derived.by(() => {
    if (step === null) return '';
    switch (step.kind) {
      case 'sort':
        return sortPosition(run, step.at);
      case 'rank':
        return boardPosition(rows, step.group);
      default:
        return LABELS[step.kind];
    }
  });

  /** The text of "Next" on a board. */
  let nextLabel = $derived.by(() => {
    const next = nextStep(run, step, rows, monthlyIncome);
    if (next?.kind === 'rank') return `Next: ${GROUP_LABELS[next.group]}`;
    return next?.kind === 'income' ? 'Next: Income' : 'Next: Your split';
  });

  const refused = trackRefusedAmount();

  /** Whether the flow can go away; if not, the focus moves to an amount that was refused just now. */
  export function canLeave(): boolean {
    return refused.canLeave();
  }

  /** Leaves the open step, but not while it has a refused amount that the user has not seen. */
  function leave(action: () => void): void {
    if (canLeave()) action();
  }

  function open(next: Step | null): void {
    if (step === null || next === null) {
      onclose();
      return;
    }
    visited = [...visited.slice(0, depth + 1), next];
    depth += 1;
    flowHistory.push();
  }

  /** Opens the step that comes after `from`. */
  function goOn(from: Step | null = step): void {
    open(nextStep(run, from, rows, monthlyIncome));
  }

  /**
   * Commits the field that has the focus, as a press on "Back" does: the browser's Back does not take
   * the focus away. Returns whether the step can go away.
   */
  function commitField(): boolean {
    refused.onpress();
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    // The error of the field must be in the page before `canLeave` looks for it.
    flushSync();
    return canLeave();
  }

  /**
   * The browser went to the entry at `to`, for "Back" on the screen or for its own Back or Forward. If
   * the flow cannot open that step, the browser goes on to one that it can open.
   */
  function onmove(to: number): void {
    // Also after a share link: its entry has the same step.
    if (to === depth) return;
    const focused = document.activeElement;
    if (!commitField()) {
      flowHistory.go(depth);
      return;
    }
    if (canOpen(to)) {
      depth = to;
      // A live region says only a change, and the same answer can come again.
      announce('');
      return;
    }
    // The open step can stay, and then nothing else gives the focus back (WCAG 2.2 SC 2.4.3).
    if (focused instanceof HTMLElement) focused.focus({ preventScroll: true });
    if (to > 0) {
      flowHistory.go(Math.max(lastBefore(to), 0));
    } else {
      // The browser is on the first entry. The first step that can still open takes it.
      visited = visited.slice(visited.findIndex((_, i) => canOpen(i)));
      depth = 0;
    }
  }

  function answer(at: number, { id, name }: CategoryRow, tag: Tag): void {
    store.updateSetup((s) => withCategory(s, id, { tag }));
    announce(`${name} moved to ${TAG_LABELS[tag]}.`);
    run = answerItem(run, at);
    goOn();
  }

  function decideLater(at: number): void {
    run = deferItem(run, at);
    goOn();
  }

  /** Starts a new run from the result. "Back" skips the cards of the run before: they are not in it. */
  function sortMore(items: FlowItems): void {
    run = startRun(rows, items);
    visited = visited.slice(0, depth + 1).map((s) => (s?.kind === 'sort' ? null : s));
    goOn(null);
  }
</script>

<svelte:document onpointerdown={refused.onpress} onkeydown={refused.onpress} />

<section
  class="flow"
  aria-label={step === null ? undefined : LABELS[step.kind]}
  onchange={refused.onchange}
>
  <div class="bar" bind:this={bar}>
    {#if before !== -1}
      <button
        type="button"
        class="back"
        onclick={() => {
          leave(() => {
            flowHistory.go(before);
          });
        }}
      >
        Back
      </button>
    {/if}
    <p>{position}</p>
    <button
      type="button"
      class="finish"
      onclick={() => {
        leave(onclose);
      }}
    >
      Finish later
    </button>
  </div>

  <!-- Keyed, so that each step is new: it takes the focus and ignores input for a moment. -->
  {#key openKey}
    {#if step?.kind === 'sort' && row !== undefined}
      {const { at } = $derived(step)}
      {const { item, total } = $derived(sortProgress(run, at))}
      <!-- Hidden, because the position above says the same. -->
      <progress aria-hidden="true" max={total} value={item}></progress>
      <SortCard
        {row}
        onanswer={(tag: Tag) => {
          answer(at, row, tag);
        }}
        onlater={() => {
          decideLater(at);
        }}
      />
    {:else if step?.kind === 'rank'}
      <RankStep
        group={step.group}
        {rows}
        weights={setup.weights}
        {position}
        {nextLabel}
        {announce}
        onupdate={(id: string, patch: CategoryPatch) => {
          store.updateSetup((s) => withCategory(s, id, patch));
        }}
        onnext={() => {
          leave(goOn);
        }}
      />
    {:else if step?.kind === 'income'}
      <IncomeStep
        sources={setup.incomeSources}
        onchange={onincome}
        onnext={() => {
          leave(goOn);
        }}
      />
    {:else if step?.kind === 'result'}
      <ResultStep
        {split}
        shares={setup.shares}
        {rows}
        onrank={(group: Group) => {
          open({ kind: 'rank', group });
        }}
        onsort={sortMore}
        onincome={() => {
          open({ kind: 'income' });
        }}
        {onclose}
      />
    {/if}
  {/key}
</section>

<style>
  .flow {
    display: grid;
    gap: var(--space-2);
    inline-size: 100%;
    max-inline-size: 34rem;
    margin-inline: auto;
  }

  /* The position is in the middle if there is room. If not, it wraps between the two buttons. */
  .bar {
    display: grid;
    grid-template-columns: minmax(max-content, 1fr) auto minmax(max-content, 1fr);
    align-items: center;
    gap: var(--space-2);
  }

  .bar button {
    padding-inline: var(--space-2);
  }

  .back {
    grid-column: 1;
    justify-self: start;
  }

  p {
    grid-column: 2;
    margin: 0;
    text-align: center;
  }

  .finish {
    grid-column: 3;
    justify-self: end;
  }

  /* One colour in all browsers: a rule for the bar and one for its fill, as in SummaryBar. */
  progress {
    display: block;
    inline-size: 100%;
    block-size: 0.375rem;
    appearance: none;
    border: 0;
    border-radius: var(--radius-pill);
    background: var(--surface-raised);
    overflow: hidden;
  }

  progress::-webkit-progress-bar {
    background: var(--surface-raised);
  }

  progress::-webkit-progress-value {
    background: var(--accent);
  }

  progress::-moz-progress-bar {
    background: var(--accent);
  }
</style>
