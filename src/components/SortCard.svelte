<!--
  One item to sort (spec §5.10): its goal, the four answers and "Decide later". `Flow` mounts a new
  card for each step.
-->
<script lang="ts">
  import type { CategoryRow } from '../lib/domain/categorize';
  import { describeGoal } from '../lib/domain/goals';
  import type { Tag } from '../lib/domain/types';
  import { formatMoney } from '../lib/money';
  import { createTapGuard } from './tap-guard.svelte';

  interface Props {
    row: CategoryRow;
    onanswer: (tag: Tag) => void;
    onlater: () => void;
  }

  let { row, onanswer, onlater }: Props = $props();

  const ANSWERS: readonly { tag: Tag; label: string; hint: string }[] = [
    { tag: 'need', label: 'Need', hint: 'You must pay it' },
    { tag: 'want', label: 'Want', hint: 'You could live without it' },
    { tag: 'savings', label: 'Savings', hint: 'Money for later' },
    { tag: 'excluded', label: 'Excluded', hint: 'Left out of the percentages' },
  ];

  let snoozed = $derived(row.goal.kind !== 'none' && row.goal.snoozed);

  /** Whether the item has a monthly amount that its goal does not already say. */
  let showMonthly = $derived.by(() => {
    switch (row.goal.kind) {
      case 'repeating':
        return row.goal.unit !== 'month' || row.goal.every !== 1;
      case 'dated':
        return true;
      case 'balance':
        return row.setup.planningMonthly !== undefined;
      case 'none':
        return false;
    }
  });

  // Starts with the card, and not with the answer, so that it also stops the second tap of a double
  // tap on the button that opened the flow.
  const guard = createTapGuard();
  guard.start();

  function press(action: () => void): void {
    if (guard.ready) action();
  }

  /** The browser clicks a button on each repeated keydown of Enter. Space clicks on release. */
  function ignoreHeldEnter(event: KeyboardEvent): void {
    if (event.repeat && event.key === 'Enter') event.preventDefault();
  }

  const uid = $props.id();
</script>

<div class="card">
  <div class="item">
    {#if row.ynabGroup !== null}
      <p class="ynab-group">{row.ynabGroup}</p>
    {/if}
    <div class="heading">
      <h3
        id="{uid}-name"
        tabindex="-1"
        {@attach (node: HTMLElement) => {
          node.focus();
        }}
      >
        {row.name}
      </h3>
      {#if snoozed}
        <span class="badge">Snoozed</span>
      {/if}
    </div>
    <p class="goal">{describeGoal(row.goal)}</p>
    {#if showMonthly}
      <!-- YNAB bounds amounts only to safe integers, so a monthly equivalent can be past them. -->
      <p>
        {Number.isSafeInteger(row.monthly)
          ? `${formatMoney(row.monthly)} a month`
          : 'too large per month'}
      </p>
    {/if}
  </div>

  <div class="answers" role="group" aria-labelledby="{uid}-name">
    {#each ANSWERS as { tag, label, hint } (tag)}
      <button
        type="button"
        aria-pressed={row.setup.tag === tag}
        aria-disabled={!guard.ready}
        onkeydown={ignoreHeldEnter}
        onclick={() => {
          press(() => {
            onanswer(tag);
          });
        }}
      >
        <span class="label">{label}</span>
        <span class="hint">{hint}</span>
        {#if row.setup.tag === tag}
          <!-- Hidden, because aria-pressed says the same. -->
          <span class="saved" aria-hidden="true">Your answer</span>
        {/if}
      </button>
    {/each}
  </div>

  <button
    type="button"
    class="later"
    aria-disabled={!guard.ready}
    onkeydown={ignoreHeldEnter}
    onclick={() => {
      press(onlater);
    }}
  >
    Decide later
  </button>
</div>

<style>
  .card {
    display: grid;
    gap: var(--space-3);
    background: var(--surface);
    border: 1px solid var(--surface-raised);
    border-radius: var(--radius);
    padding: var(--space-3);
  }

  /* It moves by the page's own padding, so nothing scrolls sideways. */
  @media (prefers-reduced-motion: no-preference) {
    .card {
      animation: enter 200ms var(--ease);
    }
  }

  @keyframes enter {
    from {
      opacity: 0;
      transform: translateX(var(--space-3));
    }
  }

  /* Room for four lines, so that the answers are in the same place on most cards. */
  .item {
    min-block-size: 6.5rem;
  }

  p {
    margin: 0;
  }

  .ynab-group {
    color: var(--muted);
  }

  .heading {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }

  h3 {
    margin: 0;
    font-size: 1.5rem;
    line-height: 1.25;
    /* A name can be long and have no space to break at. */
    overflow-wrap: anywhere;
  }

  .badge {
    background: var(--surface-raised);
    border-radius: var(--radius-pill);
    padding: 0 var(--space-2);
    font-size: 0.875rem;
  }

  .goal {
    font-weight: 600;
  }

  .answers {
    display: grid;
    gap: var(--space-2);
  }

  button {
    /* No double-tap zoom, so that the browser does not hold back a tap to wait for a second one. */
    touch-action: manipulation;
  }

  .answers button {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0 var(--space-3);
    min-height: 3.5rem;
    align-content: center;
    text-align: start;
  }

  /* Also while the guard ignores input: the look of a button must not change for that moment. */
  .answers button:hover,
  .later:hover {
    background: var(--surface-raised);
    border-color: var(--hover-border);
  }

  .label {
    min-inline-size: 5rem;
    font-weight: 700;
  }

  .hint {
    color: var(--muted);
  }

  /* The wider border takes the space from the padding, so the text does not move. */
  .answers [aria-pressed='true'] {
    border: 3px solid var(--accent);
    padding: calc(var(--space-2) - 2px) calc(var(--space-3) - 2px);
  }

  .saved {
    margin-inline-start: auto;
    font-weight: 600;
  }

  .later {
    justify-self: center;
  }
</style>
