<!--
  The buttons that place one item on its tier board: the five tiers and the lock. They are plain
  buttons, not a radio group, because an arrow key in a radio group selects at once and would place
  the item on each key press (ADR 0019).
-->
<script lang="ts">
  import type { Lane } from '../lib/domain/categorize';
  import { TIERS, type Tier } from '../lib/domain/types';
  import LockIcon from './LockIcon.svelte';

  interface Props {
    /** The item's name, for screen readers. */
    name: string;
    /** Where the item is now. */
    lane: Lane;
    onplace: (lane: 'locked' | Tier) => void;
  }

  let { name, lane, onplace }: Props = $props();
</script>

<div class="tiers">
  {#each TIERS as tier (tier)}
    <button
      type="button"
      aria-pressed={lane === tier}
      onclick={() => {
        onplace(tier);
      }}
    >
      <span class="visually-hidden">Tier</span>
      {tier}
      <span class="visually-hidden">for {name}</span>
    </button>
  {/each}
  <button
    type="button"
    aria-pressed={lane === 'locked'}
    onclick={() => {
      onplace('locked');
    }}
  >
    <LockIcon />
    <span class="visually-hidden">Lock {name}</span>
  </button>
</div>

<style>
  /* Six buttons of 44 px and five gaps of 4 px fit in one row of the docked panel at 320 px. They
     wrap at large text, and at 320 px if the panel is not docked. */
  .tiers {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
  }

  button {
    display: grid;
    flex: 1 1 2.75rem;
    place-items: center;
    max-inline-size: 4.5rem;
    padding-inline: 0;
  }

  /* With the class, these rules win over the hover colours of all buttons in app.css. */
  .tiers [aria-pressed='true'] {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--on-accent);
    font-weight: 700;
  }

  /* Forced colours (Windows High Contrast) drop the Mauve fill, so the selection would look like
     the rest. Fill it with the user's own Highlight colours instead. An outline would hide the
     focus ring, which the pressed button can also have. */
  @media (forced-colors: active) {
    .tiers [aria-pressed='true'] {
      forced-color-adjust: none;
      background: Highlight;
      border-color: Highlight;
      color: HighlightText;
    }

    .tiers [aria-pressed='true']:focus-visible {
      outline-color: CanvasText;
    }
  }
</style>
