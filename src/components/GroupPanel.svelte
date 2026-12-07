<script lang="ts">
  import type { CategoryPatch, CategoryRow } from '../lib/domain/categorize';
  import type { GoalProposal, Milli } from '../lib/domain/types';
  import GoalRow from './GoalRow.svelte';

  interface Props {
    /** The group's name, for the empty message, for example `Needs`. */
    label: string;
    rows: readonly CategoryRow[];
    onupdate: (id: string, patch: CategoryPatch) => void;
    /** The preview, for groups whose goals it can change; see GoalRow's `preview`. */
    preview?: {
      proposed: Readonly<Record<string, GoalProposal>>;
      unit: Milli;
      onchange: (id: string, value: Milli) => void;
    };
  }

  let { label, rows, onupdate, preview }: Props = $props();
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
        preview={preview === undefined
          ? undefined
          : {
              proposal: Object.hasOwn(preview.proposed, row.id)
                ? preview.proposed[row.id]
                : undefined,
              unit: preview.unit,
              onchange: (value: Milli) => {
                preview.onchange(row.id, value);
              },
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
