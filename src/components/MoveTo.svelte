<!--
  The places an item can move to: the other groups and Excluded. An item cannot go back to Untagged
  (design, section 6). The group takes the focus when it opens, and not its first button, so that an
  Enter key that is held down does not also choose a place.
-->
<script lang="ts">
  import { GROUP_LABELS, GROUPS, type Tag } from '../lib/domain/types';

  interface Props {
    /** The item's name, for screen readers. */
    name: string;
    /** Where the item is now. */
    from: Tag;
    onmove: (tag: Tag) => void;
    oncancel: () => void;
  }

  let { name, from, onmove, oncancel }: Props = $props();

  const LABELS: Readonly<Record<Tag, string>> = { ...GROUP_LABELS, excluded: 'Excluded' };

  let places = $derived(([...GROUPS, 'excluded'] as const).filter((tag) => tag !== from));

  const uid = $props.id();
</script>

<div
  class="move"
  role="group"
  aria-labelledby="{uid}-label"
  tabindex="-1"
  {@attach (node: HTMLElement) => {
    node.focus();
  }}
>
  <p id="{uid}-label">Move <span class="visually-hidden">{name}</span> to</p>
  <div class="places">
    {#each places as tag (tag)}
      <button
        type="button"
        onclick={() => {
          onmove(tag);
        }}
      >
        {LABELS[tag]}
      </button>
    {/each}
    <button type="button" onclick={oncancel}>Cancel</button>
  </div>
</div>

<style>
  .move {
    display: grid;
    gap: var(--space-1);
  }

  p {
    margin: 0;
    font-weight: 600;
  }

  .places {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }

  button {
    padding-inline: var(--space-2);
  }
</style>
