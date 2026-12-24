<!-- One item as a button that selects it: on a tier board, and in the Excluded row. -->
<script lang="ts">
  import type { CategoryRow } from '../lib/domain/categorize';

  interface Props {
    row: CategoryRow;
    /** Whether this is the item whose controls are open. */
    selected: boolean;
    /** Whether the item has a proposed goal which YNAB does not have yet. */
    changed?: boolean;
    onselect: () => void;
  }

  let { row, selected, changed = false, onselect }: Props = $props();
</script>

<!-- aria-current, not aria-pressed: a second press does not undo the selection. `data-item`, not an
     id: the flow and the main screen can both have a button for the item in the page. -->
<button
  type="button"
  data-item={row.id}
  class="item"
  aria-current={selected ? 'true' : undefined}
  onclick={onselect}
>
  {row.name}{#if changed}<span class="changed">, changed</span>{/if}
</button>

<style>
  .item {
    max-inline-size: 100%;
    padding: var(--space-1) var(--space-2);
    /* A name can be long and have no space to break at. */
    overflow-wrap: anywhere;
    text-align: start;
  }

  .changed {
    font-style: italic;
  }

  .item[aria-current='true'] {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--on-accent);
    font-weight: 700;
  }

  /* Forced colours drop the Mauve fill, so the selection would look like the rest. */
  @media (forced-colors: active) {
    .item[aria-current='true'] {
      forced-color-adjust: none;
      background: Highlight;
      border-color: Highlight;
      color: HighlightText;
    }

    .item[aria-current='true']:focus-visible {
      outline-color: CanvasText;
    }
  }
</style>
