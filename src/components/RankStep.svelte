<!--
  The tier board of one group as a step of the flow (spec §5.10): the board, and below it the controls
  of the selected item. A placement selects the next unranked item. `Flow` mounts a new one for each
  board.
-->
<script lang="ts">
  import { tick } from 'svelte';
  import { boardOf, placeIn } from '../lib/domain/board';
  import { laneOf, type CategoryPatch, type CategoryRow } from '../lib/domain/categorize';
  import { describeGoal, isChangeable } from '../lib/domain/goals';
  import {
    TAG_LABELS,
    type Group,
    type Tag,
    type Tier,
    type TierWeights,
  } from '../lib/domain/types';
  import Board from './Board.svelte';
  import { scrollAbove } from './dock';
  import MoveTo from './MoveTo.svelte';
  import { createTapGuard } from './tap-guard.svelte';
  import TierButtons from './TierButtons.svelte';

  interface Props {
    group: Group;
    /** All rows of the plan. The step shows those of its group. */
    rows: readonly CategoryRow[];
    weights: TierWeights;
    /** Which board this is, for screen readers: `Needs, board 1 of 3`. */
    position: string;
    /** The text of the button that goes on: `Next: Wants`. */
    nextLabel: string;
    /** Sets the text of the live region. */
    announce: (text: string) => void;
    onupdate: (id: string, patch: CategoryPatch) => void;
    onnext: () => void;
  }

  let { group, rows, weights, position, nextLabel, announce, onupdate, onnext }: Props = $props();

  let items = $derived(rows.filter((row) => row.place === group));
  let hasRankable = $derived(items.some((row) => isChangeable(row.goal)));
  let unranked = $derived(boardOf(rows, group).lanes.unranked);

  /** The item that the user selected on the board. A placement or a move clears it. */
  let picked = $state<string | null>(null);
  /** The item whose controls show: the one that the user selected, or the next one to rank. */
  let selected = $derived(items.find((row) => row.id === picked) ?? unranked[0] ?? null);
  /** The item whose "Move to…" is open. An ID, so that the choice never applies to another item. */
  let movingId = $state<string | null>(null);

  // Starts with the step and after each press that changes the controls, so that the second tap of a
  // double tap does not act on the next step, on another item or on another button.
  const guard = createTapGuard();
  guard.start();

  let title: HTMLElement;
  let moveButton = $state<HTMLButtonElement>();
  let controls: HTMLElement;

  async function focusTitle(): Promise<void> {
    await tick();
    title.focus();
  }

  function select(id: string): void {
    picked = id;
    movingId = null;
    // The controls can become higher and cover the item.
    guard.start();
    // A live region says only a change, and the same text can come again.
    announce('');
    void focusTitle();
  }

  function place({ id, name }: CategoryRow, lane: 'locked' | Tier): void {
    picked = null;
    onupdate(id, placeIn(lane));
    guard.start();
    const text = lane === 'locked' ? `${name} locked.` : `${name} placed in ${lane}.`;
    announce(selected === null ? text : `${text} ${selected.name} selected.`);
    // While an item is selected, the focus stays on the tier button for the next placement.
    if (selected === null) void focusTitle();
  }

  function move({ id, name }: CategoryRow, tag: Tag): void {
    picked = null;
    movingId = null;
    onupdate(id, { tag });
    guard.start();
    announce(`${name} moved to ${TAG_LABELS[tag]}.`);
    void focusTitle();
  }

  async function cancelMove(): Promise<void> {
    movingId = null;
    guard.start();
    await tick();
    moveButton?.focus();
  }

  /** Not for a press: a scroll between the press and the release would move the button away. */
  function onBoardFocus({ target }: FocusEvent): void {
    if (target instanceof Element && target.matches(':focus-visible')) {
      scrollAbove(target, controls);
    }
  }
</script>

<div class="rank">
  <div class="question">
    <h3
      tabindex="-1"
      {@attach (node: HTMLElement) => {
        node.focus();
      }}
    >
      <span class="visually-hidden">{position}:</span> Which would you protect most?
    </h3>
    <p>S gets the smallest cut and the largest raise. Locked items never change.</p>
  </div>

  <!-- No item is marked as changed: the change list is on the main screen. -->
  <div inert={!guard.ready} onfocusin={onBoardFocus}>
    <Board
      {group}
      {rows}
      {weights}
      selectedId={selected?.id ?? null}
      changedIds={new Set<string>()}
      onselect={select}
      {onupdate}
    />
  </div>

  <div class="controls" bind:this={controls}>
    <div class="item">
      <h4 tabindex="-1" bind:this={title}>
        {selected?.name ?? (hasRankable ? 'All ranked' : 'Nothing to rank here')}
      </h4>
      {#if selected !== null}
        <p>{describeGoal(selected.goal)}</p>
      {:else if hasRankable}
        <p>Select an item to change it.</p>
      {:else if items.length > 0}
        <p>Suggestions cannot change these goals.</p>
      {/if}
    </div>
    {#if selected !== null && isChangeable(selected.goal)}
      {const row = $derived(selected)}
      <TierButtons
        name={row.name}
        lane={laneOf(row.setup)}
        ready={guard.ready}
        onplace={(lane: 'locked' | Tier) => {
          place(row, lane);
        }}
      />
    {/if}
    {#if selected?.id === movingId}
      {const row = $derived(selected)}
      <MoveTo
        name={row.name}
        from={group}
        onmove={(tag: Tag) => {
          move(row, tag);
        }}
        oncancel={() => {
          void cancelMove();
        }}
      />
    {:else}
      <!-- `aria-disabled` and not `inert`, because "Move to…" takes the focus after "Cancel". -->
      <div class="buttons">
        {#if selected !== null}
          {const { id } = $derived(selected)}
          <button
            type="button"
            bind:this={moveButton}
            aria-disabled={!guard.ready}
            onclick={() => {
              if (guard.ready) movingId = id;
            }}
          >
            Move to…
          </button>
        {/if}
        <button
          type="button"
          class={['next', { primary: unranked.length === 0 }]}
          aria-disabled={!guard.ready}
          onclick={() => {
            if (guard.ready) onnext();
          }}
        >
          {nextLabel}
        </button>
      </div>
    {/if}
    {#if unranked.length > 0}
      <p>
        {unranked.length === 1
          ? '1 not ranked. It counts as B.'
          : `${String(unranked.length)} not ranked. Each counts as B.`}
      </p>
    {/if}
  </div>
</div>

<style>
  .rank {
    display: grid;
    gap: var(--space-3);
  }

  h3,
  h4,
  p {
    margin: 0;
  }

  h3 {
    font-size: 1.5rem;
    line-height: 1.25;
  }

  p {
    color: var(--muted);
  }

  .controls {
    display: grid;
    gap: var(--space-2);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: var(--space-2) var(--space-3);
  }

  .item {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0 var(--space-3);
  }

  h4 {
    font-size: 1.125rem;
    /* A name can be long and have no space to break at. */
    overflow-wrap: anywhere;
  }

  .buttons {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: var(--space-2);
  }

  .buttons button {
    /* No double-tap zoom, so that the browser does not hold back a tap to wait for a second one. */
    touch-action: manipulation;
  }

  .next {
    margin-inline-start: auto;
  }

  /* In view for the whole board, if the screen is high enough to leave room for the board. The height
     is in rem, so large text counts too. The controls take at most half of the screen, and leave 8rem
     for an item below what is pinned to the top (`--pinned`, from `Workspace`). */
  @media (min-height: 37.5rem) {
    .controls {
      position: sticky;
      inset-block-end: 0;
      z-index: 1;
      max-block-size: min(
        50dvh,
        100dvh - env(safe-area-inset-top, 0px) - var(--pinned, 0px) - 8rem
      );
      overflow-y: auto;
      padding-block-end: max(var(--space-2), env(safe-area-inset-bottom));
    }
  }

  /* Edge to edge where the flow takes the full width of the screen: 34rem and the page's padding. */
  @media (min-height: 37.5rem) and (max-width: 36rem) {
    .controls {
      margin-inline: calc(-1 * max(var(--space-3), env(safe-area-inset-left)))
        calc(-1 * max(var(--space-3), env(safe-area-inset-right)));
      border-inline: 0;
      border-block-end: 0;
      border-radius: 0;
    }
  }
</style>
