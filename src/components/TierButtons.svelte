<!--
  The buttons that place one item on its tier board: the five tiers and the lock. They are plain
  buttons, not a radio group, because an arrow key in a radio group selects at once and would place
  the item on each key press (ADR 0019).
-->
<script lang="ts">
  import type { Lane } from '../lib/domain/categorize';
  import { TIERS, type Tier } from '../lib/domain/types';
  import LockIcon from './LockIcon.svelte';
  import { ignoreHeldEnter } from './tap-guard.svelte';

  interface Props {
    /** The item's name, for screen readers. */
    name: string;
    /** Where the item is now. */
    lane: Lane;
    /** `false` to ignore presses. The buttons keep the focus and their look for that time. */
    ready?: boolean;
    onplace: (lane: 'locked' | Tier) => void;
  }

  let { name, lane, ready = true, onplace }: Props = $props();

  function place(to: 'locked' | Tier): void {
    if (ready) onplace(to);
  }
</script>

<div class="tiers">
  {#each TIERS as tier (tier)}
    <button
      type="button"
      aria-pressed={lane === tier}
      aria-disabled={!ready}
      onkeydown={ignoreHeldEnter}
      onclick={() => {
        place(tier);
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
    aria-disabled={!ready}
    onkeydown={ignoreHeldEnter}
    onclick={() => {
      place('locked');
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
    /* No double-tap zoom, so that the browser does not hold back a tap to wait for a second one. */
    touch-action: manipulation;
  }

  /* Also while presses are ignored: the look of a button must not change for that moment. */
  .tiers [aria-pressed='false']:hover {
    background: var(--surface-raised);
    border-color: var(--hover-border);
  }

  /* A touch screen keeps :hover on the last button that was tapped. In the flow, that button would
     look selected for the next item. */
  @media (hover: none) {
    .tiers [aria-pressed='false']:hover {
      background: var(--surface);
      border-color: var(--border);
    }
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
