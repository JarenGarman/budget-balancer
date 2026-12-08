<!--
  Settings that shape suggestions (spec §5.5–§5.7): tier weights, target shares and the rounding
  unit. Weights save as each field is committed. The three shares only make sense together, so
  they save with a button, and only when they total 100.
-->
<script lang="ts">
  import { checkShares, type SettingsPatch, type ShareTexts } from '../lib/domain/settings';
  import {
    ROUNDING_UNITS,
    type Group,
    type RoundingUnit,
    type TargetShares,
    type Tier,
    type TierWeights,
  } from '../lib/domain/types';
  import { formatGoalAmount } from '../lib/domain/goals';
  import { MAX_WEIGHT } from '../lib/setup/setup-schema';
  import WholeNumberField from './WholeNumberField.svelte';

  interface Props {
    weights: TierWeights;
    shares: TargetShares;
    roundingUnit: RoundingUnit;
    onchange: (patch: SettingsPatch) => void;
  }

  let { weights, shares, roundingUnit, onchange }: Props = $props();

  const TIERS: readonly Tier[] = ['S', 'A', 'B', 'C', 'D'];
  const GROUPS: readonly { id: Group; label: string }[] = [
    { id: 'need', label: 'Needs' },
    { id: 'want', label: 'Wants' },
    { id: 'savings', label: 'Savings' },
  ];

  const sameShares = (a: TargetShares, b: TargetShares) =>
    a.need === b.need && a.want === b.want && a.savings === b.savings;

  /**
   * What the user has typed for the shares, and the error from saving it, each recorded with the
   * saved shares it was typed over. When the saved shares change (an import, or a save), both
   * lapse, so the fields never hide what is now saved and Save cannot write old text over it.
   */
  let draft = $state.raw<{ over: TargetShares; texts: ShareTexts } | null>(null);
  let failed = $state.raw<{ over: TargetShares; message: string } | null>(null);

  let texts = $derived<ShareTexts>(
    draft !== null && sameShares(draft.over, shares)
      ? draft.texts
      : { need: String(shares.need), want: String(shares.want), savings: String(shares.savings) },
  );
  let sharesError = $derived(
    failed !== null && sameShares(failed.over, shares) ? failed.message : null,
  );

  /** The total of the shares typed so far, while each is a whole number. */
  let total = $derived.by(() => {
    const values = GROUPS.map((g) => texts[g.id].trim());
    return values.every((t) => /^\d+$/.test(t))
      ? values.reduce((sum, t) => sum + Number(t), 0)
      : null;
  });

  function typeShare(group: Group, text: string): void {
    draft = { over: shares, texts: { ...texts, [group]: text } };
  }

  function saveShares(event: SubmitEvent): void {
    event.preventDefault();
    const checked = checkShares(texts);
    if (!checked.ok) {
      failed = { over: shares, message: checked.error };
      return;
    }
    failed = null;
    onchange({ shares: checked.value });
    draft = null;
  }

  function chooseUnit(value: string): void {
    const unit = ROUNDING_UNITS.find((u) => String(u) === value);
    if (unit !== undefined) onchange({ roundingUnit: unit });
  }
</script>

<div class="settings">
  <fieldset>
    <legend>Tier weights</legend>
    <p class="help">Higher weights change more. Cuts follow the weights; raises reverse them.</p>
    <div class="row">
      {#each TIERS as tier (tier)}
        <WholeNumberField
          id="weight-{tier}"
          label="Tier {tier}"
          context="weight"
          value={weights[tier]}
          max={MAX_WEIGHT}
          onchange={(value: number) => {
            onchange({ weights: { ...weights, [tier]: value } });
          }}
        />
      {/each}
    </div>
  </fieldset>

  <form onsubmit={saveShares} novalidate>
    <fieldset>
      <legend>Target shares</legend>
      <div class="row">
        {#each GROUPS as group (group.id)}
          <div class="share">
            <label for="share-{group.id}">{group.label} share (%)</label>
            <input
              id="share-{group.id}"
              type="text"
              inputmode="numeric"
              autocomplete="off"
              value={texts[group.id]}
              aria-invalid={sharesError !== null}
              aria-describedby={sharesError === null ? undefined : 'shares-error'}
              oninput={(event) => {
                typeShare(group.id, event.currentTarget.value);
              }}
            />
          </div>
        {/each}
      </div>
      <p class="help">Total: {total === null ? '–' : `${String(total)}%`}</p>
      <!-- Always present, so screen readers announce the error. -->
      <p id="shares-error" class="error" aria-live="assertive">{sharesError ?? ''}</p>
      <button type="submit">Save shares</button>
    </fieldset>
  </form>

  <div class="rounding">
    <label for="rounding-unit">Round goals to</label>
    <select
      id="rounding-unit"
      aria-describedby="rounding-help"
      value={String(roundingUnit)}
      onchange={(event) => {
        chooseUnit(event.currentTarget.value);
      }}
    >
      {#each ROUNDING_UNITS as unit (unit)}
        <option value={String(unit)}>{formatGoalAmount(unit)}</option>
      {/each}
    </select>
    <p id="rounding-help" class="help">
      Suggestions and new edits use this unit. Goals already in the preview keep their amounts until
      you apply suggestions again; hand edits keep theirs until you reset the preview.
    </p>
  </div>
</div>

<style>
  .settings {
    display: grid;
    gap: var(--space-3);
  }

  fieldset {
    display: grid;
    gap: var(--space-2);
    margin: 0;
    border: 0;
    padding: 0;
  }

  legend {
    padding: 0;
    font-weight: 600;
    margin-block-end: var(--space-1);
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }

  .share,
  .rounding {
    display: grid;
    gap: var(--space-1);
  }

  .share input {
    width: 5rem;
  }

  .rounding select {
    justify-self: start;
  }

  .help,
  .error {
    margin: 0;
  }

  .help {
    color: var(--muted);
  }

  .error:empty {
    display: none;
  }

  button {
    justify-self: start;
  }
</style>
