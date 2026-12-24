<!--
  The flow that asks for one item at a time (spec §5.10). It holds the run and the steps that the user
  went through; each answer is saved at once. Mount a new one for each run.
-->
<script lang="ts">
  import { untrack } from 'svelte';
  import { withCategory, type CategoryRow } from '../lib/domain/categorize';
  import {
    answerItem,
    deferItem,
    nextStep,
    sortPosition,
    sortProgress,
    startRun,
    type FlowItems,
    type Step,
  } from '../lib/domain/flow';
  import { TAG_LABELS, type Tag } from '../lib/domain/types';
  import type { AppStore } from '../lib/state/app.svelte';
  import SortCard from './SortCard.svelte';

  interface Props {
    store: AppStore;
    /** All rows of the plan, as they are now. */
    rows: readonly CategoryRow[];
    /** The items to go through. Read one time, when the flow opens. */
    what: FlowItems;
    /** Sets the text of the live region. The region is outside, because it must outlast the flow. */
    announce: (text: string) => void;
    /** Called at the end, and for "Finish later". */
    onclose: () => void;
  }

  let { store, rows, what, announce, onclose }: Props = $props();

  let run = $state.raw(untrack(() => startRun(rows, what)));

  /** The steps that the user went through, in order. The last one is open. Empty at the start. */
  let visited = $state.raw<readonly Step[]>([]);

  function rowOf(step: Step | null): CategoryRow | undefined {
    return step?.kind === 'sort' ? rows.find((r) => r.id === run.queue[step.at]) : undefined;
  }

  /** The open step. If YNAB no longer sends its item, this is the step after it. */
  let step = $derived.by(() => {
    const last = visited.at(-1) ?? null;
    return rowOf(last) === undefined ? nextStep(run, last, rows) : last;
  });
  let row = $derived(rowOf(step));

  /** The steps before the open one that "Back" can still open. */
  let earlier = $derived(visited.slice(0, -1).filter((s) => rowOf(s) !== undefined));

  // YNAB can stop sending the last items while the flow is open. Then no step is left.
  $effect(() => {
    if (step !== null) return;
    announce('YNAB no longer has the items to sort.');
    onclose();
  });

  let bar = $state<HTMLElement | null>(null);

  /** The index of the open card. A number, so that the effect below hears only of another card. */
  let openAt = $derived(step?.kind === 'sort' ? step.at : null);

  /** Gap kept above the bar when the page scrolls to it. */
  const BAR_GAP = 8;

  // Each card takes the focus, but the browser scrolls only if the item's name is out of view. The bar
  // above the name can then still be out of view, with the position and "Back" in it.
  $effect(() => {
    if (openAt === null || bar === null) return;
    const { top } = bar.getBoundingClientRect();
    if (top < 0) window.scrollBy(0, top - BAR_GAP);
  });

  function goOn(): void {
    const next = nextStep(run, step, rows);
    if (step === null || next === null) onclose();
    else visited = [...earlier, step, next];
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
</script>

<section class="flow" aria-label="Sort items">
  <div class="bar" bind:this={bar}>
    {#if earlier.length > 0}
      <button
        type="button"
        class="back"
        onclick={() => {
          visited = earlier;
          // A live region says only a change, and the same answer can come again.
          announce('');
        }}
      >
        Back
      </button>
    {/if}
    {#if step?.kind === 'sort'}
      <p>{sortPosition(run, step.at)}</p>
    {/if}
    <button type="button" class="finish" onclick={onclose}>Finish later</button>
  </div>

  {#if step?.kind === 'sort' && row !== undefined}
    {@const { at } = step}
    {@const { item, total } = sortProgress(run, at)}
    <!-- Hidden, because the position above says the same. -->
    <progress aria-hidden="true" max={total} value={item}></progress>
    <!-- Keyed, so that each step is a new card: it takes the focus and ignores input for a moment. -->
    {#key at}
      <SortCard
        {row}
        onanswer={(tag: Tag) => {
          answer(at, row, tag);
        }}
        onlater={() => {
          decideLater(at);
        }}
      />
    {/key}
  {/if}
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
