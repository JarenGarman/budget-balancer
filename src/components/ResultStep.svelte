<!--
  The last step of the flow (spec §5.10): the split, which the flow does not show before, and what is
  not finished, each part with a button that opens it.
-->
<script lang="ts">
  import { boardOf } from '../lib/domain/board';
  import type { CategoryRow } from '../lib/domain/categorize';
  import { needsAmount, startRun } from '../lib/domain/flow';
  import type { Split } from '../lib/domain/split';
  import { GROUP_LABELS, GROUPS, type Group, type TargetShares } from '../lib/domain/types';
  import { SPLIT_TOO_LARGE } from '../lib/state/messages';
  import SummaryBar from './SummaryBar.svelte';
  import { createTapGuard } from './tap-guard.svelte';

  interface Props {
    /** The split as it is now, or `too-large` if the goals do not add up. */
    split: Split | 'too-large';
    shares: TargetShares;
    /** All rows of the plan. */
    rows: readonly CategoryRow[];
    /** Opens the board of the group, for its items to rank and its missing planning amounts. */
    onrank: (group: Group) => void;
    onsort: (what: 'goals' | 'no-goals') => void;
    onincome: () => void;
    onclose: () => void;
  }

  let { split, shares, rows, onrank, onsort, onincome, onclose }: Props = $props();

  let boards = $derived(
    GROUPS.map((group) => ({
      group,
      toRank: boardOf(rows, group).lanes.unranked.length,
      noAmount: rows.filter((row) => row.place === group && needsAmount(row)).length,
    })).filter(({ toRank, noAmount }) => toRank > 0 || noAmount > 0),
  );
  let goals = $derived(startRun(rows, 'goals').firstPass);
  let noGoals = $derived(startRun(rows, 'no-goals').firstPass);

  function countOf(count: number, noun: 'item' | 'goal' = 'item'): string {
    return count === 1 ? `1 ${noun}` : `${String(count)} ${noun}s`;
  }

  // The second tap of a double tap on the step before must not press anything here.
  const guard = createTapGuard();
  guard.start();

  const uid = $props.id();
</script>

<div class="step">
  <h3
    tabindex="-1"
    {@attach (node: HTMLElement) => {
      node.focus();
    }}
  >
    Your split
  </h3>
  {#if split === 'too-large'}
    <!-- Not in the inert part, so that it is read out when it shows. -->
    <p role="alert" class="banner">{SPLIT_TOO_LARGE}</p>
  {/if}

  <div class="step" inert={!guard.ready}>
    {#if split !== 'too-large'}
      <div class="panel">
        {#if split.income > 0}
          <SummaryBar {split} {shares} untaggedGoals={goals} />
        {:else}
          <p>Add your income to see the split.</p>
          <button type="button" onclick={onincome}>Add income</button>
        {/if}
      </div>
    {/if}

    {#if boards.length > 0 || goals > 0 || noGoals > 0}
      <div class="panel">
        <p id="{uid}-todo" class="title">Not finished</p>
        <ul aria-labelledby="{uid}-todo">
          {#each boards as { group, toRank, noAmount } (group)}
            {#if toRank > 0}
              <li>
                <span>{GROUP_LABELS[group]}: {toRank} to rank</span>
                <button
                  type="button"
                  onclick={() => {
                    onrank(group);
                  }}
                >
                  Rank <span class="visually-hidden">{GROUP_LABELS[group]}</span>
                </button>
              </li>
            {/if}
            {#if noAmount > 0}
              <li>
                <span>
                  {GROUP_LABELS[group]}: {countOf(noAmount, 'goal')} with no planning amount
                </span>
                <button
                  type="button"
                  onclick={() => {
                    onrank(group);
                  }}
                >
                  {noAmount === 1 ? 'Add amount' : 'Add amounts'}
                  <span class="visually-hidden">for {GROUP_LABELS[group]}</span>
                </button>
              </li>
            {/if}
          {/each}
          {#if goals > 0}
            <li>
              <span>{countOf(goals)} not sorted yet</span>
              <button
                type="button"
                onclick={() => {
                  onsort('goals');
                }}
              >
                Sort <span class="visually-hidden">{countOf(goals)}</span>
              </button>
            </li>
          {/if}
          {#if noGoals > 0}
            <li>
              <span>{countOf(noGoals)} {noGoals === 1 ? 'has' : 'have'} no goal in YNAB</span>
              <button
                type="button"
                onclick={() => {
                  onsort('no-goals');
                }}
              >
                Sort <span class="visually-hidden">{countOf(noGoals)} with no goal</span>
              </button>
            </li>
          {/if}
        </ul>
      </div>
    {/if}

    <button type="button" class="primary" onclick={onclose}>Open main screen</button>
  </div>
</div>

<style>
  .step {
    display: grid;
    gap: var(--space-3);
  }

  h3,
  p {
    margin: 0;
  }

  h3 {
    font-size: 1.5rem;
    line-height: 1.25;
  }

  .panel {
    display: grid;
    /* Not `auto`: a column does not shrink below its content by default. */
    grid-template-columns: minmax(0, 1fr);
    gap: var(--space-2);
    background: var(--surface);
    border: 1px solid var(--surface-raised);
    border-radius: var(--radius);
    padding: var(--space-3);
  }

  .panel > button {
    justify-self: start;
  }

  .title {
    font-weight: 700;
  }

  ul {
    display: grid;
    gap: var(--space-2);
    list-style: none;
    margin: 0;
    padding: 0;
  }

  li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
  }

  /* On a narrow screen the text wraps, and not the button. */
  li > button {
    flex: none;
  }
</style>
