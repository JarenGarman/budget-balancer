<!--
  The controls of the selected item on the main screen (spec §5.10): its goal, its tier and lock, a
  new goal, a minimum and "Move to…". An item whose goal suggestions cannot change, and an excluded
  item, have only the goal, "Move to…" and "Close".
-->
<script lang="ts">
  import { tick } from 'svelte';
  import { placeIn } from '../lib/domain/board';
  import {
    goalPeriod,
    isGroup,
    laneOf,
    type CategoryPatch,
    type CategoryRow,
  } from '../lib/domain/categorize';
  import { describeGoal, formatMonth, isChangeable } from '../lib/domain/goals';
  import { checkHandEdit, perPeriod } from '../lib/domain/preview';
  import type { GoalProposal, Milli, Tag, Tier } from '../lib/domain/types';
  import { formatMoney } from '../lib/money';
  import MoneyField from './MoneyField.svelte';
  import MoveTo from './MoveTo.svelte';
  import TierButtons from './TierButtons.svelte';

  interface Props {
    row: CategoryRow;
    preview: {
      /** The proposed goal for this item, if it has one. */
      proposal: GoalProposal | undefined;
      /** The rounding unit; a typed figure must be a whole number of them. */
      unit: Milli;
      /** Called with a valid figure in the goal's own terms. */
      onchange: (value: Milli) => void;
    };
    onupdate: (patch: CategoryPatch) => void;
    onclose: () => void;
  }

  let { row, preview, onupdate, onclose }: Props = $props();

  /** The goal and its period, while suggestions can change the item. */
  let rankable = $derived.by(() => {
    const period = goalPeriod(row.goal);
    return isGroup(row.place) && isChangeable(row.goal) && period !== null
      ? { goal: row.goal, period }
      : null;
  });
  let snoozed = $derived(row.goal.kind !== 'none' && row.goal.snoozed);

  let moving = $state(false);
  let section: HTMLElement;
  let heading: HTMLHeadingElement;
  let moveButton = $state<HTMLButtonElement>();

  /** Moves the focus to the item's name. */
  export function focusName(): void {
    heading.focus();
  }

  /** The refused amounts whose errors the user has seen. */
  let seen = '';

  function refusedInputs(): HTMLInputElement[] {
    return [...section.querySelectorAll<HTMLInputElement>('input[aria-invalid="true"]')];
  }

  const textsOf = (inputs: readonly HTMLInputElement[]) => inputs.map((i) => i.value).join('\n');

  /**
   * Whether the panel can go away. A refused amount goes away with it, and the press that closes
   * the panel can be what commits the amount. Then the user has not seen the error, so this moves
   * the focus to that field and answers `false`. The next try answers `true`: the user does not
   * have to correct an amount that they do not want.
   */
  export function canLeave(): boolean {
    const refused = refusedInputs();
    const [first] = refused;
    if (first === undefined || textsOf(refused) === seen) return true;
    seen = textsOf(refused);
    first.focus();
    return false;
  }

  function move(tag: Tag): void {
    moving = false;
    onupdate({ tag });
    focusName();
  }

  async function cancelMove(): Promise<void> {
    moving = false;
    await tick();
    moveButton?.focus();
  }

  const uid = $props.id();
</script>

<!-- A press starts before the field loses the focus, so errors that show now are not from it. -->
<svelte:document
  onpointerdown={() => {
    seen = textsOf(refusedInputs());
  }}
/>

<section aria-labelledby="{uid}-name" bind:this={section}>
  <div class="heading">
    <h3 id="{uid}-name" tabindex="-1" bind:this={heading}>{row.name}</h3>
    {#if snoozed}
      <span class="badge">Snoozed</span>
    {/if}
  </div>
  <p>
    {describeGoal(row.goal)} ·
    <!-- YNAB bounds amounts only to safe integers, so a monthly equivalent can be past them. -->
    {Number.isSafeInteger(row.monthly)
      ? `${formatMoney(row.monthly)}/month`
      : 'too large per month'}
  </p>

  {#if rankable !== null}
    {@const { goal, period } = rankable}
    <TierButtons
      name={row.name}
      lane={laneOf(row.setup)}
      onplace={(lane: 'locked' | Tier) => {
        onupdate(placeIn(lane));
      }}
    />
    <div class="fields">
      <MoneyField
        id="new-{row.id}"
        label={goal.kind === 'dated' ? 'New target' : 'New goal'}
        context="for {row.name}"
        suffix={goal.kind === 'dated' ? `by ${formatMonth(goal.targetDate)}` : period}
        value={perPeriod(goal, preview.proposal)}
        validate={(value: Milli) => checkHandEdit(value, preview.unit)}
        onchange={preview.onchange}
      />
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
    </div>
  {/if}

  {#if moving && row.place !== 'untagged'}
    <MoveTo
      name={row.name}
      from={row.place}
      onmove={move}
      oncancel={() => {
        void cancelMove();
      }}
    />
  {:else}
    <div class="buttons">
      <button
        type="button"
        bind:this={moveButton}
        onclick={() => {
          moving = true;
        }}
      >
        Move to…
      </button>
      <button
        type="button"
        onclick={() => {
          if (canLeave()) onclose();
        }}
      >
        Close
      </button>
    </div>
  {/if}
</section>

<style>
  section {
    display: grid;
    gap: var(--space-2);
  }

  .heading {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }

  h3 {
    margin: 0;
    overflow-wrap: anywhere;
  }

  .badge {
    background: var(--surface-raised);
    border-radius: var(--radius-pill);
    padding: 0 var(--space-2);
    font-size: 0.875rem;
  }

  p {
    margin: 0;
  }

  .fields,
  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2) var(--space-3);
  }

  .buttons {
    justify-content: space-between;
  }
</style>
