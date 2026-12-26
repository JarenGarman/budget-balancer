<script lang="ts">
  import { tick } from 'svelte';

  interface Props {
    /** Deletes this app's data from the browser and signs out. */
    forget: () => void;
  }

  let { forget }: Props = $props();

  let confirming = $state(false);
  let openButton = $state<HTMLButtonElement>();
  let cancelButton = $state<HTMLButtonElement>();

  // An id per instance: the control appears on the Connect screen, in Setup and after an unfinished
  // deletion.
  const id = $props.id();

  async function ask(): Promise<void> {
    confirming = true;
    await tick();
    // Start on the safe choice: Enter or a stray tap must not delete.
    cancelButton?.focus();
  }

  async function cancel(): Promise<void> {
    confirming = false;
    await tick();
    openButton?.focus();
  }

  /** Closes the question first: the control can stay on screen after deleting (Connect screen). */
  function confirmed(): void {
    confirming = false;
    forget();
  }

  /** Escape on either button cancels, as it would close a dialog. */
  function onkeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') void cancel();
  }
</script>

{#if confirming}
  <div class="confirm" role="group" aria-labelledby="{id}-title">
    <p id="{id}-title" class="title">Delete your data on this device?</p>
    <p>
      This deletes the setup and preview of every plan, and your YNAB sign-in, from this browser. It
      cannot be undone. Nothing in YNAB changes.
    </p>
    <div class="actions">
      <button type="button" class="danger" onclick={confirmed} {onkeydown}>Delete</button>
      <button type="button" bind:this={cancelButton} onclick={() => void cancel()} {onkeydown}>
        Cancel
      </button>
    </div>
  </div>
{:else}
  <button type="button" class="danger" bind:this={openButton} onclick={() => void ask()}>
    Delete my data on this device
  </button>
{/if}

<style>
  .confirm {
    background: var(--surface);
    border: 2px solid var(--danger);
    border-radius: var(--radius);
    padding: var(--space-2) var(--space-3);
  }

  .title {
    font-weight: 600;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }

  .danger {
    border-color: var(--danger);
    color: var(--danger);
  }

  /* Stays red on hover: Mauve is the colour of a selection, not of deleting. The panel background
     stays too, because Latte's red text is only 4.46:1 on the raised hover colour; a thicker red
     edge is the hover cue instead. */
  .danger:hover:not(:disabled) {
    border-color: var(--danger);
    background: var(--surface);
    box-shadow: inset 0 0 0 1px var(--danger);
  }
</style>
