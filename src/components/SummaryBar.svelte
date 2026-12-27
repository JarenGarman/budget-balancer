<script lang="ts">
  import type { Split } from '../lib/domain/split';
  import { GROUP_LABELS, GROUPS, type Milli, type TargetShares } from '../lib/domain/types';
  import { formatMoney, milli } from '../lib/money';

  interface Props {
    split: Split;
    shares: TargetShares;
    /** How many untagged categories have a goal; their line shows even when they total $0. */
    untaggedGoals: number;
    /** The split with the preview's amounts, shown beside the current one; omit for none. */
    preview?: Split;
  }

  let { split, shares, untaggedGoals, preview }: Props = $props();

  let hasIncome = $derived(split.income > 0);

  function gapText(gap: Milli): string {
    if (gap === 0) return 'on target';
    return gap > 0
      ? `${formatMoney(gap)} under target`
      : `${formatMoney(milli(gap * -1))} over target`;
  }

  // The flow and the main screen can both have a summary in the page, so the ids need a prefix.
  const uid = $props.id();
</script>

<!-- Every figure is in text; the bars only repeat the percent and the target for sighted users (spec
     §5.10). -->
{#if !hasIncome}
  <p class="notice">Enter your income to compare your goals with your target shares.</p>
{/if}
<ul class="groups">
  {#each GROUPS as group (group)}
    {const summary = $derived(split.groups[group])}
    <li aria-labelledby="{uid}-{group}" data-group={group}>
      <div class="line">
        <span id="{uid}-{group}" class="name">{GROUP_LABELS[group]}</span>
        {#if summary.percent !== null}
          <span class="percent">{summary.percent.toFixed(1)}%</span>
        {/if}
      </div>
      {#if summary.percent !== null}
        <div class="bar">
          <meter aria-hidden="true" min="0" max="100" value={summary.percent}></meter>
          <span class="target" aria-hidden="true" style:--target="{String(shares[group])}%"></span>
        </div>
        <!-- Phones show the percent and gap only, so the pinned summary stays short. Screen readers
             also get the target there, because the mark is hidden from them. -->
        <p class="brief">
          <span class="visually-hidden">Target {shares[group]}%,</span>
          {gapText(summary.gap)}
        </p>
        <p class="detail">
          {formatMoney(summary.monthly)}/month · target {shares[group]}% ({formatMoney(
            summary.target,
          )}) · {gapText(summary.gap)}
        </p>
      {:else}
        <p>{formatMoney(summary.monthly)}/month</p>
      {/if}
      {#if preview !== undefined}
        {const after = $derived(preview.groups[group])}
        {#if after.percent !== null}
          <p class="brief preview">Preview: {after.percent.toFixed(1)}%</p>
          <p class="detail preview">
            Preview: {after.percent.toFixed(1)}% · {formatMoney(after.monthly)}/month · {gapText(
              after.gap,
            )}
          </p>
        {:else}
          <p class="preview">Preview: {formatMoney(after.monthly)}/month</p>
        {/if}
      {/if}
    </li>
  {/each}
</ul>
<ul class="totals">
  {#if hasIncome}
    {#if split.unplanned >= 0}
      <li>Unplanned: {formatMoney(split.unplanned)}/month</li>
    {:else}
      <li class="over">Overcommitted by {formatMoney(milli(split.unplanned * -1))}/month</li>
    {/if}
    {#if preview !== undefined}
      {#if preview.unplanned >= 0}
        <li>Preview unplanned: {formatMoney(preview.unplanned)}/month</li>
      {:else}
        <li class="over">
          Preview overcommitted by {formatMoney(milli(preview.unplanned * -1))}/month
        </li>
      {/if}
    {/if}
  {/if}
  {#if untaggedGoals > 0}
    <li class="over">
      Untagged: {formatMoney(split.untagged)}/month across {untaggedGoals}
      {untaggedGoals === 1 ? 'category with a goal' : 'categories with goals'}, in no group until
      tagged
    </li>
  {/if}
  {#if split.excluded > 0}
    <li>Excluded: {formatMoney(split.excluded)}/month, not in the percentages</li>
  {/if}
</ul>

<style>
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: var(--space-2);
  }

  .totals {
    margin-block-start: var(--space-2);
    gap: var(--space-1);
  }

  .line {
    display: flex;
    justify-content: space-between;
    font-weight: 700;
  }

  .name {
    color: var(--group);
  }

  .bar {
    position: relative;
  }

  /* The target, as a line that is higher than the bar. It is a border, because forced colours keep
     a border and drop a background. */
  .target {
    position: absolute;
    inset-block: -0.1875rem;
    inset-inline-start: var(--target);
    margin-inline-start: -1px;
    border-inline-start: 2px solid var(--text);
  }

  /* The bar in the group's colour on a raised track. The -webkit- rules draw it in WebKit and
     Chromium (both tested); ::-moz-meter-bar is for Firefox, which no test runs. */
  meter {
    display: block;
    width: 100%;
    height: 0.625rem;
    appearance: none;
    border: 0;
    border-radius: var(--radius-pill);
    background: var(--surface-raised);
    overflow: hidden;
  }

  meter::-webkit-meter-bar {
    height: 0.625rem;
    border: 0;
    border-radius: var(--radius-pill);
    background: var(--surface-raised);
  }

  meter::-webkit-meter-optimum-value,
  meter::-webkit-meter-suboptimum-value,
  meter::-webkit-meter-even-less-good-value {
    border-radius: var(--radius-pill);
    background: var(--group);
  }

  meter::-moz-meter-bar {
    border-radius: var(--radius-pill);
    background: var(--group);
  }

  p {
    margin: 0;
  }

  .notice,
  .over {
    font-weight: 600;
  }

  .preview {
    font-style: italic;
  }

  /* Phones: the three groups side by side, so the pinned summary takes little height. */
  @media (max-width: 767.98px) {
    .groups {
      grid-template-columns: repeat(3, minmax(0, 1fr));
      font-size: 0.875rem;
    }

    .line {
      flex-direction: column;
    }

    .detail {
      display: none;
    }
  }

  @media (min-width: 768px) {
    .brief {
      display: none;
    }
  }
</style>
