<!--
  The tier board of one group (spec §5.6): a lane for locked items and for each tier, a tray of the
  items to rank, and a part for the items that suggestions cannot change. Each item is a button that
  selects it; its controls are elsewhere (`ItemPanel`), except "Planning amount".
-->
<script lang="ts">
  import { boardOf, changeable } from '../lib/domain/board';
  import type { CategoryPatch, CategoryRow } from '../lib/domain/categorize';
  import type { BalanceReason } from '../lib/domain/goals';
  import {
    GROUP_LABELS,
    TIERS,
    type Group,
    type Milli,
    type TierWeights,
  } from '../lib/domain/types';
  import ItemButton from './ItemButton.svelte';
  import LockIcon from './LockIcon.svelte';
  import MoneyField from './MoneyField.svelte';

  interface Props {
    group: Group;
    /** All rows of the plan. The board shows those of its group. */
    rows: readonly CategoryRow[];
    /** The tier weights, to say how many items suggestions can change. */
    weights: TierWeights;
    selectedId: string | null;
    /** The items that have a proposed goal which YNAB does not have yet. */
    changedIds: ReadonlySet<string>;
    onselect: (id: string) => void;
    onupdate: (id: string, patch: CategoryPatch) => void;
  }

  let { group, rows, weights, selectedId, changedIds, onselect, onupdate }: Props = $props();

  /** Why a balance goal has no monthly amount of its own. */
  const REASONS: Record<BalanceReason, string> = {
    'target-balance': 'No monthly rate in YNAB.',
    'no-date': 'YNAB goal has no target date.',
    'no-months': 'YNAB goal has no months left in its period.',
    'no-target': 'YNAB goal has no target amount.',
    'negative-target': 'YNAB goal has a negative target.',
  };

  let board = $derived(boardOf(rows, group));
  let count = $derived(changeable(rows, group, weights));

  // The flow and the main screen can both have this board in the page, so the ids need a prefix.
  const uid = $props.id();
</script>

{#snippet item(row: CategoryRow)}
  <ItemButton
    {row}
    selected={row.id === selectedId}
    changed={changedIds.has(row.id)}
    onselect={() => {
      onselect(row.id);
    }}
  />
{/snippet}

<div class="board" data-group={group}>
  {#if count.total === 0 && board.noTier.length === 0}
    <p class="note">No items in {GROUP_LABELS[group]} yet.</p>
  {/if}

  {#if count.total > 0}
    <p class="note">{count.canChange} of {count.total} can change.</p>
    <div class="lanes">
      {#each ['locked', ...TIERS] as const as lane (lane)}
        <div class="lane" data-lane={lane}>
          <!-- The name is text and not only the name of the list, which VoiceOver on iOS often does not
               read. It is in one element, so that VoiceOver reads "Tier S" in one step. -->
          <span class="label">
            <span id="{uid}-lane-{lane}" class="visually-hidden">
              {lane === 'locked' ? 'Locked' : `Tier ${lane}`}
            </span>
            {#if lane === 'locked'}<LockIcon />{:else}<span aria-hidden="true">{lane}</span>{/if}
          </span>
          <ul aria-labelledby="{uid}-lane-{lane}">
            {#each board.lanes[lane] as row (row.id)}
              <li>{@render item(row)}</li>
            {/each}
          </ul>
        </div>
      {/each}
    </div>

    {#if board.lanes.unranked.length > 0}
      <div class="part">
        <p id="{uid}-rank" class="title">To rank ({board.lanes.unranked.length})</p>
        <ul aria-labelledby="{uid}-rank">
          {#each board.lanes.unranked as row (row.id)}
            <li>{@render item(row)}</li>
          {/each}
        </ul>
      </div>
    {/if}
  {/if}

  {#if board.noTier.length > 0}
    <div class="part">
      <p id="{uid}-no-tier" class="title">No tier needed</p>
      <ul aria-labelledby="{uid}-no-tier">
        {#each board.noTier as row (row.id)}
          <li class={{ balance: row.goal.kind === 'balance' }}>
            {@render item(row)}
            {#if row.goal.kind === 'balance'}
              <p>
                {REASONS[row.goal.reason]}
                {row.setup.planningMonthly === undefined
                  ? 'Enter a planning amount to count it.'
                  : 'Counted at your planning amount.'}
              </p>
              <MoneyField
                id="{uid}-plan-{row.id}"
                label="Planning amount"
                context="for {row.name}"
                suffix="per month"
                value={row.setup.planningMonthly ?? null}
                onchange={(planningMonthly: Milli) => {
                  onupdate(row.id, { planningMonthly });
                }}
              />
            {/if}
          </li>
        {/each}
      </ul>
    </div>
  {/if}
</div>

<style>
  .board {
    display: grid;
    gap: var(--space-3);
  }

  p {
    margin: 0;
  }

  .note {
    color: var(--muted);
  }

  .lanes {
    display: grid;
    gap: var(--space-1);
  }

  .lane {
    display: grid;
    grid-template-columns: 2.75rem minmax(0, 1fr);
    border: 1px solid var(--surface-raised);
    border-radius: var(--radius);
    overflow: clip;
  }

  /* The letter and the position say which tier it is; the colour only supports them. */
  .label {
    display: grid;
    place-items: center;
    background: var(--tier);
    color: var(--on-tier);
    font-weight: 700;
  }

  ul {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
    list-style: none;
    margin: 0;
    padding: 0;
  }

  .lane ul {
    /* The height of one item, so an empty lane does not grow when an item comes in. */
    min-block-size: calc(2.75rem + 2 * var(--space-1));
    padding: var(--space-1);
  }

  li {
    max-inline-size: 100%;
  }

  .part {
    display: grid;
    gap: var(--space-1);
  }

  .title {
    font-weight: 700;
  }

  .balance {
    display: grid;
    justify-items: start;
    gap: var(--space-1);
    inline-size: 100%;
  }
</style>
