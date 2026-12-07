<!--
  "Apply suggestions" and "Reset preview" (spec §5.7), with what the last run could not reach.
  Suggestions are off while there is no planning income: every target would be 0.
-->
<script lang="ts">
  interface Props {
    /** Whether there is planning income to suggest against. */
    canSuggest: boolean;
    /** Whether the preview holds anything to reset. */
    hasPreview: boolean;
    /** What the last action did, read out, for example `Suggestions applied.` */
    status: string;
    /** Shortfall messages from the last suggestion run. */
    messages: readonly string[];
    onapply: () => void;
    onreset: () => void;
  }

  let { canSuggest, hasPreview, status, messages, onapply, onreset }: Props = $props();
</script>

<div class="controls">
  <div class="buttons">
    <button
      type="button"
      class="primary"
      disabled={!canSuggest}
      aria-describedby={canSuggest ? undefined : 'suggest-help'}
      onclick={onapply}
    >
      Apply suggestions
    </button>
    {#if hasPreview}
      <button type="button" onclick={onreset}>Reset preview</button>
    {/if}
  </div>
  {#if !canSuggest}
    <p id="suggest-help" class="help">Enter your income to get suggestions.</p>
  {/if}
  <!-- Always present, so screen readers announce what changed after each click. -->
  <div role="status" class="status">
    {#if status !== ''}<p>{status}</p>{/if}
    {#each messages as message (message)}
      <p class="shortfall">{message}</p>
    {/each}
  </div>
</div>

<style>
  .controls {
    display: grid;
    gap: var(--space-2);
    margin-block-end: var(--space-3);
  }

  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }

  p {
    margin: 0;
  }

  .help {
    color: var(--muted);
  }

  .status {
    display: grid;
    gap: var(--space-1);
  }

  .status:empty {
    display: none;
  }

  .shortfall {
    font-weight: 600;
  }
</style>
