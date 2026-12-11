<!--
  Asks "Replace this device's setup?" for a setup from a share link or file (spec §5.9), with a
  summary of what it holds, how many of its categories this plan no longer has, and a warning when
  it was made on another plan. A link or file that cannot be read is explained instead. Focus
  moves to the prompt's heading when it appears, so keyboard and screen reader users meet it.
-->
<script lang="ts">
  import { formatGoalAmount } from '../lib/domain/goals';
  import { planningIncome } from '../lib/domain/income';
  import { formatMoney, milli } from '../lib/money';
  import type { PendingImport } from '../lib/state/app.svelte';
  import { shareErrorMessage } from '../lib/state/messages';

  interface Props {
    pending: PendingImport;
    onconfirm: () => void;
    ondismiss: () => void;
  }

  let { pending, onconfirm, ondismiss }: Props = $props();

  const plural = (n: number, one: string, many: string) => `${String(n)} ${n === 1 ? one : many}`;

  let heading = $state<HTMLElement>();
  $effect(() => {
    heading?.focus();
  });

  let summary = $derived.by(() => {
    if (!pending.ok) return null;
    const { setup } = pending;
    const sources = setup.incomeSources.length;
    return [
      `Settings for ${plural(Object.keys(setup.categories).length, 'category', 'categories')}`,
      `${plural(sources, 'income source', 'income sources')}: ${formatMoney(planningIncome(setup.incomeSources).monthly)} a month`,
      `Target shares: ${String(setup.shares.need)}/${String(setup.shares.want)}/${String(setup.shares.savings)}`,
      `Goals rounded to ${formatGoalAmount(milli(setup.roundingUnit))}`,
    ];
  });

  let dropped = $derived.by(() => {
    if (!pending.ok || pending.dropped === 0) return null;
    const n = pending.dropped;
    // A setup from this plan names categories since deleted; one from another plan, categories
    // this plan never had.
    if (pending.otherPlan) {
      return n === 1
        ? '1 category in this setup is not in this plan, so its settings are skipped.'
        : `${String(n)} categories in this setup are not in this plan, so their settings are skipped.`;
    }
    return n === 1
      ? '1 category in this setup no longer exists in this plan, so its settings are skipped.'
      : `${String(n)} categories in this setup no longer exist in this plan, so their settings are skipped.`;
  });
</script>

<section class="import" aria-labelledby="import-heading">
  <h3 id="import-heading" tabindex="-1" bind:this={heading}>Setup from a {pending.source}</h3>
  {#if pending.ok}
    <ul>
      {#each summary ?? [] as line (line)}
        <li>{line}</li>
      {/each}
    </ul>
    {#if dropped !== null}
      <p>{dropped}</p>
    {/if}
    {#if pending.otherPlan}
      <p class="warning">
        This setup was made for a different YNAB plan. Only categories this plan also has will keep
        their settings.
      </p>
    {/if}
    <p class="question">Replace this device’s setup?</p>
    <p class="help">
      Your proposed goal changes are kept. The summary and change list follow the new setup’s
      groups.
    </p>
    <div class="buttons">
      <button type="button" class="primary" onclick={onconfirm}>Replace setup</button>
      <button type="button" onclick={ondismiss}>Cancel</button>
    </div>
  {:else}
    <p>{shareErrorMessage(pending.error, pending.source)}</p>
    <div class="buttons">
      <button type="button" onclick={ondismiss}>Dismiss</button>
    </div>
  {/if}
</section>

<style>
  .import {
    display: grid;
    gap: var(--space-2);
    background: var(--surface);
    border: 2px solid var(--accent);
    border-radius: var(--radius);
    padding: var(--space-3);
  }

  h3,
  p,
  ul {
    margin: 0;
  }

  .question,
  .warning {
    font-weight: 700;
  }

  .help {
    color: var(--muted);
  }

  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
</style>
