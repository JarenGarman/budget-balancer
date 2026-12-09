<script lang="ts">
  import type { CategoryPatch, CategoryRow } from '../lib/domain/categorize';
  import GoalRow from './GoalRow.svelte';

  interface Props {
    rows: readonly CategoryRow[];
    onupdate: (id: string, patch: CategoryPatch) => void;
  }

  let { rows, onupdate }: Props = $props();
</script>

<section class="untagged" aria-labelledby="untagged-heading">
  <h3 id="untagged-heading">Untagged ({rows.length})</h3>
  {#if rows.length === 0}
    <p class="empty">Every category is tagged.</p>
  {:else}
    <p>Choose a group for each category. Goals here still count against your income.</p>
    <ul>
      {#each rows as row (row.id)}
        <GoalRow
          {row}
          attention={row.goal.kind !== 'none'}
          onupdate={(patch: CategoryPatch) => {
            onupdate(row.id, patch);
          }}
        />
      {/each}
    </ul>
  {/if}
</section>

<style>
  .untagged {
    background: var(--surface);
    border: 1px solid var(--surface-raised);
    border-radius: var(--radius);
    padding: var(--space-3);
  }

  h3 {
    margin-block-start: 0;
  }

  ul {
    margin: 0;
    padding: 0;
  }

  .empty {
    color: var(--muted);
  }
</style>
