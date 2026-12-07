<!--
  "Apply suggestions" and "Reset preview" (spec §5.7), with what the last run could not reach.
  Suggestions are off while there is no planning income (every target would be 0) or while the
  goals are too large to add up.
-->
<script lang="ts">
  interface Props {
    /** Why suggestions are off, or `null` when they can run. */
    blocked: 'no-income' | 'too-large' | null;
    /** Whether the preview holds anything to reset. */
    hasPreview: boolean;
    /** What the last action did, read out, for example `Suggestions applied.` */
    status: string;
    /** Shortfall messages from the last suggestion run. */
    messages: readonly string[];
    onapply: () => void;
    onreset: () => void;
  }

  let { blocked, hasPreview, status, messages, onapply, onreset }: Props = $props();

  const HELP = {
    'no-income': 'Enter your income to get suggestions.',
    'too-large': 'Suggestions are off: these goals are too large to add up.',
  } as const;
</script>

<div class="controls">
  <div class="buttons">
    <button
      type="button"
      class="primary"
      disabled={blocked !== null}
      aria-describedby={blocked === null ? undefined : 'suggest-help'}
      onclick={onapply}
    >
      Apply suggestions
    </button>
    <!-- aria-disabled, not disabled, so focus stays on it after a reset (WCAG 2.4.3). -->
    <button
      type="button"
      aria-disabled={!hasPreview}
      onclick={() => {
        if (hasPreview) onreset();
      }}
    >
      Reset preview
    </button>
  </div>
  {#if blocked !== null}
    <p id="suggest-help" class="help">{HELP[blocked]}</p>
  {/if}
  <!-- Always in the page, even empty, so screen readers announce its first message. -->
  <div role="status" class="status">
    {#if status !== ''}<p>{status}</p>{/if}
    {#each messages as message, index (index)}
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

  [aria-disabled='true'] {
    opacity: 0.6;
    cursor: not-allowed;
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

  .shortfall {
    font-weight: 600;
  }
</style>
