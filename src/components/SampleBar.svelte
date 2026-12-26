<!--
  Says on each screen of the sample that the plan is not a real one, and closes the sample (spec §5.10,
  ADR 0025).
-->
<script lang="ts">
  interface Props {
    /** A share link is held, to be offered after the user connects to YNAB (spec §5.9). */
    linkWaiting: boolean;
    /** Closes the sample. */
    leave: () => void;
  }

  let { linkWaiting, leave }: Props = $props();
</script>

<div class="sample">
  <p class="label">Sample plan</p>
  <button type="button" onclick={leave}>Leave sample</button>
  <!-- Always on the page and filled when a link is held: see the same status in ConnectScreen. -->
  <div role="status" class="waiting">
    {#if linkWaiting}
      <p>A shared setup is waiting. To see it, leave the sample and connect to YNAB.</p>
    {/if}
  </div>
</div>

<style>
  .sample {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    column-gap: var(--space-2);
    max-width: 90rem;
    margin-inline: auto;
    margin-block-end: var(--space-3);
    padding: var(--space-2) var(--space-3);
    background: var(--surface);
    border: 1px solid var(--accent);
    border-radius: var(--radius);
  }

  p {
    margin: 0;
  }

  .label {
    font-weight: 600;
  }

  /* The space is on the text, so that the empty status takes none. */
  .waiting {
    flex-basis: 100%;
  }

  .waiting p {
    margin-block-start: var(--space-2);
  }
</style>
