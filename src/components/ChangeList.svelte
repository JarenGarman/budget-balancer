<!--
  The goal changes to make by hand in YNAB (spec §5.8), each ticked off with a checkbox, with an
  Edit button that opens the item. An item whose YNAB goal already matches says so in words and has
  neither: it is done whatever was ticked.
-->
<script lang="ts">
  import type { Change } from '../lib/domain/changes';

  interface Props {
    changes: readonly Change[];
    /** Called when the user ticks an item off (`true`) or back (`false`). */
    ontoggle: (categoryId: string, done: boolean) => void;
    /** Called when the user wants to edit an entry's item. */
    onedit: (categoryId: string) => void;
  }

  let { changes, ontoggle, onedit }: Props = $props();

  let doneCount = $derived(changes.filter((c) => c.status !== 'todo').length);
</script>

{#if changes.length === 0}
  <p class="empty">No goal changes yet.</p>
{:else}
  <p class="count">{doneCount} of {changes.length} done</p>
  <ul>
    {#each changes as change (change.categoryId)}
      {const text = $derived(`${change.name}: ${change.from} → ${change.to}`)}
      <li class={{ done: change.status !== 'todo' }}>
        {#if change.status === 'inYnab'}
          <span class="text">{text}</span>
          <span class="badge"><span aria-hidden="true">✓</span> Done in YNAB</span>
        {:else}
          <label>
            <input
              type="checkbox"
              checked={change.status === 'ticked'}
              onchange={(event) => {
                ontoggle(change.categoryId, event.currentTarget.checked);
              }}
            />
            <span class="text">{text}</span>
          </label>
          <button
            type="button"
            onclick={() => {
              onedit(change.categoryId);
            }}
          >
            Edit <span class="visually-hidden">{change.name}</span>
          </button>
        {/if}
      </li>
    {/each}
  </ul>
{/if}

<style>
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: var(--space-2);
  }

  li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-2);
  }

  label {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-block-size: 24px;
  }

  /* At the end of the line, clear of the checkbox's label. */
  button {
    margin-inline-start: auto;
  }

  input {
    inline-size: 1.25rem;
    block-size: 1.25rem;
    margin: 0;
  }

  /* Done in text as well (checkbox state or the badge), so the strike-through is not the only signal. */
  .done .text {
    text-decoration: line-through;
  }

  .badge {
    background: var(--surface-raised);
    border-radius: var(--radius-pill);
    padding: 0 var(--space-2);
    font-size: 0.875rem;
  }

  .empty,
  .count {
    color: var(--muted);
    margin-block: 0 var(--space-2);
  }
</style>
