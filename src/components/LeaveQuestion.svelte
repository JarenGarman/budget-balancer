<!--
  Asks before "Switch plan" or "Reconnect YNAB" drops changes that are not saved (spec §5.10). It is
  part of the page and not a dialog, as the question of `ForgetDevice` is.
-->
<script lang="ts">
  import type { LeaveQuestionText } from '../lib/state/messages';
  import { createTapGuard, ignoreHeldEnter } from './tap-guard.svelte';

  interface Props {
    question: LeaveQuestionText;
    onconfirm: () => void;
    onstay: () => void;
  }

  let { question, onconfirm, onstay }: Props = $props();

  const id = $props.id();
  let stayButton = $state<HTMLButtonElement>();

  // If the page scrolls to the question, a button of it can come under the finger. Without the guard,
  // the second tap of a double tap would then answer.
  const guard = createTapGuard();
  guard.start();

  function press(action: () => void): void {
    if (guard.ready) action();
  }

  /**
   * Moves the focus to "Stay", the safe choice: a stray Enter must not drop the changes. The guard
   * starts again, because the page can scroll while the question is already open.
   */
  export function focusStay(): void {
    guard.start();
    stayButton?.focus();
  }

  /** Escape on either button stays, as it would close a dialog. */
  function onkeydown(event: KeyboardEvent): void {
    ignoreHeldEnter(event);
    if (event.key === 'Escape') onstay();
  }
</script>

<div class="banner" role="group" aria-labelledby="{id}-title" aria-describedby="{id}-text">
  <p id="{id}-title" class="title">{question.title}</p>
  <p id="{id}-text">{question.text}</p>
  <div class="actions">
    <button
      type="button"
      aria-disabled={!guard.ready}
      {onkeydown}
      onclick={() => {
        press(onconfirm);
      }}
    >
      {question.confirm}
    </button>
    <button
      type="button"
      class="primary"
      aria-disabled={!guard.ready}
      bind:this={stayButton}
      {onkeydown}
      onclick={() => {
        press(onstay);
      }}
    >
      Stay
    </button>
  </div>
</div>

<style>
  .title {
    font-weight: 600;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
</style>
