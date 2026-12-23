<!-- One untagged item: its name, its goal and the select that sorts it into a group. -->
<script lang="ts">
  import type { CategoryPatch, CategoryRow } from '../lib/domain/categorize';
  import { describeGoal } from '../lib/domain/goals';
  import type { Tag } from '../lib/domain/types';
  import { formatMoney } from '../lib/money';

  interface Props {
    row: CategoryRow;
    onupdate: (patch: CategoryPatch) => void;
    /** Marks the row as needing a tag (an untagged category whose goal counts). */
    attention?: boolean;
  }

  let { row, onupdate, attention = false }: Props = $props();

  const TAGS: readonly { value: Tag | ''; label: string }[] = [
    { value: '', label: 'Untagged' },
    { value: 'need', label: 'Need' },
    { value: 'want', label: 'Want' },
    { value: 'savings', label: 'Savings' },
    { value: 'excluded', label: 'Excluded' },
  ];

  let snoozed = $derived(row.goal.kind !== 'none' && row.goal.snoozed);

  /** The select's value as a tag: `''` is Untagged (`null`); anything else must be a tag. */
  function toTag(value: string): Tag | null {
    if (value === '') return null;
    const tag = TAGS.find((t) => t.value === value)?.value;
    if (tag === undefined || tag === '') throw new RangeError(`unknown tag ${value}`);
    return tag;
  }
</script>

<li class="row" class:attention>
  <div class="heading">
    <strong>{row.name}</strong>
    {#if attention}
      <span class="badge">Needs a tag</span>
    {/if}
    {#if snoozed}
      <span class="badge">Snoozed</span>
    {/if}
  </div>
  <p class="goal">
    {describeGoal(row.goal)} ·
    <!-- YNAB bounds amounts only to safe integers, so a monthly equivalent can be past them. -->
    {Number.isSafeInteger(row.monthly)
      ? `${formatMoney(row.monthly)}/month`
      : 'too large per month'}
  </p>

  <div class="field">
    <label for="tag-{row.id}">
      Group <span class="visually-hidden">for {row.name}</span>
    </label>
    <select
      id="tag-{row.id}"
      value={row.setup.tag ?? ''}
      onchange={(event) => {
        const value = event.currentTarget.value;
        onupdate({ tag: toTag(value) });
      }}
    >
      {#each TAGS as tag (tag.value)}
        <option value={tag.value}>{tag.label}</option>
      {/each}
    </select>
  </div>
</li>

<style>
  .row {
    list-style: none;
    display: grid;
    gap: var(--space-1);
    padding: var(--space-2) 0;
    border-block-end: 1px solid var(--surface-raised);
  }

  .attention {
    border-inline-start: 4px solid var(--accent);
    padding-inline-start: var(--space-2);
  }

  .heading {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }

  .badge {
    background: var(--surface-raised);
    border-radius: var(--radius-pill);
    padding: 0 var(--space-2);
    font-size: 0.875rem;
  }

  .goal {
    margin: 0;
  }

  .field {
    display: grid;
    justify-items: start;
    gap: var(--space-1);
  }
</style>
