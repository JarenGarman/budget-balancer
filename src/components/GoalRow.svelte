<script lang="ts">
  import { goalPeriod, type CategoryPatch, type CategoryRow } from '../lib/domain/categorize';
  import { describeGoal, formatMonth, isChangeable, type BalanceReason } from '../lib/domain/goals';
  import { checkHandEdit, perPeriod } from '../lib/domain/preview';
  import type { GoalProposal, Milli, Tag, Tier } from '../lib/domain/types';
  import { formatMoney, milli } from '../lib/money';
  import MoneyField from './MoneyField.svelte';

  interface Props {
    row: CategoryRow;
    onupdate: (patch: CategoryPatch) => void;
    /** Marks the row as needing a tag (an untagged category whose goal counts). */
    attention?: boolean;
    /**
     * Shows a field for the goal's proposed figure, for goals suggestions can change: an amount
     * per period, or a dated goal's target total. Rows outside the groups have none.
     */
    preview?: {
      /** The proposed goal for this category, if it has one. */
      proposal: GoalProposal | undefined;
      /** The rounding unit; a typed figure must be a whole number of them. */
      unit: Milli;
      /** Called with a valid figure in the goal's own terms. */
      onchange: (value: Milli) => void;
    };
  }

  let { row, onupdate, attention = false, preview }: Props = $props();

  const TIERS: readonly Tier[] = ['S', 'A', 'B', 'C', 'D'];
  const TAGS: readonly { value: Tag | ''; label: string }[] = [
    { value: '', label: 'Untagged' },
    { value: 'need', label: 'Need' },
    { value: 'want', label: 'Want' },
    { value: 'savings', label: 'Savings' },
    { value: 'excluded', label: 'Excluded' },
  ];

  /** Why a balance goal has no monthly amount of its own. */
  const REASONS: Record<BalanceReason, string> = {
    'target-balance': 'No monthly rate in YNAB.',
    'no-date': 'YNAB goal has no target date.',
    'no-months': 'YNAB goal has no months left in its period.',
    'no-target': 'YNAB goal has no target amount.',
    'negative-target': 'YNAB goal has a negative target.',
  };

  const radios: Partial<Record<Tier, HTMLButtonElement>> = {};

  let period = $derived(goalPeriod(row.goal));
  /** The goal, while it is one the preview can change and the row shows a preview. */
  let previewGoal = $derived(preview !== undefined && isChangeable(row.goal) ? row.goal : null);
  let snoozed = $derived(row.goal.kind !== 'none' && row.goal.snoozed);

  /** The select's value as a tag: `''` is Untagged (`null`); anything else must be a tag. */
  function toTag(value: string): Tag | null {
    if (value === '') return null;
    const tag = TAGS.find((t) => t.value === value)?.value;
    if (tag === undefined || tag === '') throw new RangeError(`unknown tag ${value}`);
    return tag;
  }

  /** Arrow keys move and select, wrapping; Home and End go to S and D (WAI-ARIA radio group). */
  function onTierKey(event: KeyboardEvent): void {
    const index = TIERS.indexOf(row.setup.tier);
    const last = TIERS.length - 1;
    const next = {
      ArrowRight: index === last ? 0 : index + 1,
      ArrowDown: index === last ? 0 : index + 1,
      ArrowLeft: index === 0 ? last : index - 1,
      ArrowUp: index === 0 ? last : index - 1,
      Home: 0,
      End: last,
    }[event.key];
    const tier = next === undefined ? undefined : TIERS[next];
    if (tier === undefined) return;
    event.preventDefault();
    onupdate({ tier });
    radios[tier]?.focus();
  }
</script>

<li class="row" class:attention>
  <div class="heading">
    <strong>{row.name}</strong>
    {#if attention}
      <span class="badge">Needs a tag</span>
    {/if}
    {#if snoozed}
      <span class="badge">Snoozed</span>
    {/if}
  </div>
  <p class="goal">
    {describeGoal(row.goal)} ·
    <!-- YNAB bounds amounts only to safe integers, so a monthly equivalent can be past them. -->
    {Number.isSafeInteger(row.monthly)
      ? `${formatMoney(row.monthly)}/month`
      : 'too large per month'}
  </p>
  {#if row.goal.kind === 'balance'}
    <p class="flag">
      {REASONS[row.goal.reason]}
      {row.setup.planningMonthly === undefined
        ? 'Enter a planning amount to count it.'
        : 'Counted at your planning amount.'}
    </p>
  {/if}

  <div class="controls">
    <div class="field">
      <label for="tag-{row.id}">
        Group <span class="visually-hidden">for {row.name}</span>
      </label>
      <select
        id="tag-{row.id}"
        value={row.setup.tag ?? ''}
        onchange={(event) => {
          const value = event.currentTarget.value;
          onupdate({ tag: toTag(value) });
        }}
      >
        {#each TAGS as tag (tag.value)}
          <option value={tag.value}>{tag.label}</option>
        {/each}
      </select>
    </div>

    <!-- A goal with a period is one suggestions can change, so only it has tier, lock and minimum. -->
    {#if period !== null}
      <div class="field">
        <span id="tier-{row.id}">Tier <span class="visually-hidden">for {row.name}</span></span>
        <div class="tiers" role="radiogroup" aria-labelledby="tier-{row.id}">
          {#each TIERS as tier (tier)}
            <button
              type="button"
              role="radio"
              aria-checked={row.setup.tier === tier}
              tabindex={row.setup.tier === tier ? 0 : -1}
              bind:this={radios[tier]}
              onclick={() => {
                onupdate({ tier });
              }}
              onkeydown={onTierKey}
            >
              {tier}
            </button>
          {/each}
        </div>
      </div>

      <button
        type="button"
        class="lock"
        aria-pressed={row.setup.locked}
        onclick={() => {
          onupdate({ locked: !row.setup.locked });
        }}
      >
        {#if row.setup.locked}<span aria-hidden="true">✓</span>{/if}
        Lock <span class="visually-hidden">{row.name}</span>
      </button>

      <MoneyField
        id="min-{row.id}"
        label="Minimum"
        context="for {row.name}"
        suffix={period}
        value={row.setup.minimumPerPeriod}
        onchange={(minimumPerPeriod: Milli) => {
          onupdate({ minimumPerPeriod });
        }}
      />
      {#if previewGoal !== null && preview !== undefined}
        {@const unit = preview.unit}
        {@const goal = previewGoal}
        <MoneyField
          id="new-{row.id}"
          label={goal.kind === 'dated' ? 'New target' : 'New goal'}
          context="for {row.name}"
          suffix={goal.kind === 'dated' ? `by ${formatMonth(goal.targetDate)}` : period}
          value={perPeriod(goal, preview.proposal)}
          validate={(value: Milli) => checkHandEdit(value, unit)}
          onchange={preview.onchange}
        />
      {/if}
    {:else if row.goal.kind === 'balance'}
      <MoneyField
        id="plan-{row.id}"
        label="Planning amount"
        context="for {row.name}"
        suffix="per month"
        value={row.setup.planningMonthly ?? milli(0)}
        onchange={(planningMonthly: Milli) => {
          onupdate({ planningMonthly });
        }}
      />
    {/if}
  </div>
</li>

<style>
  .row {
    list-style: none;
    display: grid;
    gap: var(--space-1);
    padding: var(--space-2) 0;
    border-block-end: 1px solid var(--surface-raised);
  }

  .attention {
    border-inline-start: 4px solid var(--accent);
    padding-inline-start: var(--space-2);
  }

  .heading {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }

  .badge {
    background: var(--surface-raised);
    border-radius: var(--radius-pill);
    padding: 0 var(--space-2);
    font-size: 0.875rem;
  }

  .goal,
  .flag {
    margin: 0;
  }

  .flag {
    font-weight: 600;
  }

  .controls {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: var(--space-2) var(--space-3);
  }

  .field {
    display: grid;
    gap: var(--space-1);
  }

  .tiers {
    display: flex;
  }

  .tiers button {
    padding-inline: var(--space-2);
    border-radius: 0;
  }

  .tiers button:first-child {
    border-start-start-radius: var(--radius);
    border-end-start-radius: var(--radius);
  }

  .tiers button:last-child {
    border-start-end-radius: var(--radius);
    border-end-end-radius: var(--radius);
  }

  .tiers [aria-checked='true'],
  .lock[aria-pressed='true'] {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--on-accent);
    font-weight: 700;
  }
  /* Forced colours (Windows High Contrast) drop the Mauve fill, so the selection would look like
     the rest. Fill it with the user's own Highlight colours instead. An outline would hide the
     focus ring, which in the tier group sits on the selected item. */
  @media (forced-colors: active) {
    .tiers [aria-checked='true'],
    .lock[aria-pressed='true'] {
      forced-color-adjust: none;
      background: Highlight;
      border-color: Highlight;
      color: HighlightText;
    }

    .tiers [aria-checked='true']:focus-visible,
    .lock[aria-pressed='true']:focus-visible {
      outline-color: CanvasText;
    }
  }
</style>
