<script lang="ts">
  import type { CategoryPatch, CategoryRow } from '../lib/domain/categorize';
  import GoalRow from './GoalRow.svelte';

  interface Props {
    /** The group's name, for the empty message, for example `Needs`. */
    label: string;
    rows: readonly CategoryRow[];
    onupdate: (id: string, patch: CategoryPatch) => void;
  }

  let { label, rows, onupdate }: Props = $props();
</script>

{#if rows.length === 0}
  <p class="empty">No categories in {label} yet.</p>
{:else}
  <ul>
    {#each rows as row (row.id)}
      <GoalRow
        {row}
        onupdate={(patch: CategoryPatch) => {
          onupdate(row.id, patch);
        }}
      />
    {/each}
  </ul>
{/if}

<style>
  ul {
    margin: 0;
    padding: 0;
  }

  .empty {
    color: var(--muted);
  }
</style>
