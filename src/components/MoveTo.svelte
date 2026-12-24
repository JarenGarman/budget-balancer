<!--
  The places an item can move to: the other groups and Excluded. An item cannot go back to Untagged
  (design, section 6). The group takes the focus when it opens, and not its first button, so that an
  Enter key that is held down does not also choose a place.
-->
<script lang="ts">
  import { GROUPS, TAG_LABELS, type Tag } from '../lib/domain/types';
  import { createTapGuard } from './tap-guard.svelte';

  interface Props {
    /** The item's name, for screen readers. */
    name: string;
    /** Where the item is now. */
    from: Tag;
    onmove: (tag: Tag) => void;
    oncancel: () => void;
  }

  let { name, from, onmove, oncancel }: Props = $props();

  let places = $derived(([...GROUPS, 'excluded'] as const).filter((tag) => tag !== from));

  // It opens where the button "Move to…" was, so the second tap of a double tap would choose a place.
  const guard = createTapGuard();
  guard.start();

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
  <!-- Not the group, which takes the focus when it opens. -->
  <div class="places" inert={!guard.ready}>
    {#each places as tag (tag)}
      <button
        type="button"
        onclick={() => {
          onmove(tag);
        }}
      >
        {TAG_LABELS[tag]}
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
