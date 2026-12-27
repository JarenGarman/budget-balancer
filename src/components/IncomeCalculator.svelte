<!--
  Edits the income sources and shows the monthly planning income they add up to (spec §5.4).
  It reports only valid lists: a value the setup schema would reject (a set-aside above net pay,
  or a total past the safe integer range) is flagged on its field and not reported.
-->
<script lang="ts">
  import { planningIncome } from '../lib/domain/income';
  import type { IncomeSource, Milli } from '../lib/domain/types';
  import { formatMoney, milli } from '../lib/money';
  import { MAX_PAYCHECKS_PER_YEAR } from '../lib/setup/setup-schema';
  import MoneyField from './MoneyField.svelte';
  import WholeNumberField from './WholeNumberField.svelte';

  interface Props {
    /** A valid list, as the setup schema allows. */
    sources: readonly IncomeSource[];
    /** Called with the whole new list after each committed edit, add or remove. */
    onchange: (sources: IncomeSource[]) => void;
  }

  let { sources, onchange }: Props = $props();

  let income = $derived(planningIncome(sources));

  let addButton = $state<HTMLButtonElement>();

  // The flow and the main screen can both have a calculator in the page, so the ids need a prefix.
  const uid = $props.id();

  const DEFAULT_PAYCHECKS_PER_YEAR = 26;

  /** An edit to one source. Never its id, which keys the source's row. */
  type SourcePatch = Partial<Omit<IncomeSource, 'id'>>;

  /**
   * How labels name each source: its name, with its position when another source has the same
   * name (so screen reader users can tell the fields apart), or only its position while it has
   * no name.
   */
  let names = $derived.by(() => {
    const trimmed = sources.map((s) => s.name.trim());
    return trimmed.map((name, index) => {
      const position = String(index + 1);
      if (name === '') return `income source ${position}`;
      return trimmed.indexOf(name) === trimmed.lastIndexOf(name) ? name : `${name} (${position})`;
    });
  });

  function patched(index: number, patch: SourcePatch): IncomeSource[] {
    return sources.map((s, i) => (i === index ? { ...s, ...patch } : s));
  }

  /** Why the patch is not allowed, in the words of the field it changes; `null` if it is. */
  function problem(index: number, patch: SourcePatch): string | null {
    const next = patched(index, patch);
    const source = next[index];
    if (source === undefined) throw new RangeError(`no income source at ${String(index)}`);
    if (source.smoothingSetAsidePerPaycheck > source.netPerPaycheck) {
      return patch.netPerPaycheck === undefined
        ? 'The set-aside can’t be more than net pay.'
        : `Net pay can’t be less than the set-aside (${formatMoney(source.smoothingSetAsidePerPaycheck)}).`;
    }
    try {
      planningIncome(next);
      return null;
    } catch (error) {
      // Each value is already in range, so a RangeError here means the total overflowed.
      if (error instanceof RangeError) return 'That makes the total income too large to add up.';
      throw error;
    }
  }

  function update(index: number, patch: SourcePatch): void {
    onchange(patched(index, patch));
  }

  /** The first `s<n>` no source uses; the setup schema requires unique ids. */
  function freshId(): string {
    const used = new Set(sources.map((s) => s.id));
    let n = 1;
    while (used.has(`s${String(n)}`)) n += 1;
    return `s${String(n)}`;
  }

  /**
   * The id of a source just added, whose name field gets focus once the parent shows it. The
   * parent may update `sources` later, or not at all; until it does, focus stays on Add.
   */
  let focusId = $state<string | null>(null);
  $effect(() => {
    if (focusId === null) return;
    const index = sources.findIndex((s) => s.id === focusId);
    if (index === -1) return;
    focusId = null;
    document.getElementById(`${uid}-${String(index)}-name`)?.focus();
  });

  function add(): void {
    const id = freshId();
    focusId = id;
    onchange([
      ...sources,
      {
        id,
        name: '',
        netPerPaycheck: milli(0),
        paychecksPerYear: DEFAULT_PAYCHECKS_PER_YEAR,
        smoothingSetAsidePerPaycheck: milli(0),
        retirementPerPaycheck: milli(0),
      },
    ]);
  }

  function remove(index: number): void {
    onchange(sources.filter((_, i) => i !== index));
    // The removed row's button is about to go; keep keyboard users in the calculator.
    addButton?.focus();
  }
</script>

<div class="income">
  {#if sources.length === 0}
    <p class="empty">No income sources yet.</p>
  {/if}

  {#each sources as source, index (source.id)}
    {const name = $derived(names[index] ?? '')}
    {const id = $derived(`${uid}-${String(index)}`)}
    <fieldset class="source">
      <legend>{name}</legend>
      <div class="fields">
        <div class="name">
          <label for="{id}-name">
            Name <span class="visually-hidden">of income source {index + 1}</span>
          </label>
          <input
            id="{id}-name"
            type="text"
            autocomplete="off"
            value={source.name}
            onchange={(event) => {
              update(index, { name: event.currentTarget.value });
            }}
          />
        </div>
        <MoneyField
          id="{id}-net"
          label="Net pay"
          context="for {name}"
          suffix="per paycheck"
          value={source.netPerPaycheck}
          validate={(v: Milli) => problem(index, { netPerPaycheck: v })}
          onchange={(v: Milli) => {
            update(index, { netPerPaycheck: v });
          }}
        />
        <WholeNumberField
          id="{id}-paychecks"
          label="Paychecks per year"
          context="for {name}"
          value={source.paychecksPerYear}
          max={MAX_PAYCHECKS_PER_YEAR}
          validate={(v: number) => problem(index, { paychecksPerYear: v })}
          onchange={(v: number) => {
            update(index, { paychecksPerYear: v });
          }}
        />
        <MoneyField
          id="{id}-set-aside"
          label="Summer set-aside"
          context="for {name}"
          suffix="per paycheck"
          value={source.smoothingSetAsidePerPaycheck}
          validate={(v: Milli) => problem(index, { smoothingSetAsidePerPaycheck: v })}
          onchange={(v: Milli) => {
            update(index, { smoothingSetAsidePerPaycheck: v });
          }}
        />
        <MoneyField
          id="{id}-retirement"
          label="Retirement"
          context="for {name}"
          suffix="per paycheck"
          value={source.retirementPerPaycheck}
          validate={(v: Milli) => problem(index, { retirementPerPaycheck: v })}
          onchange={(v: Milli) => {
            update(index, { retirementPerPaycheck: v });
          }}
        />
      </div>
      <p class="hint">
        The set-aside is subtracted now and spent later. Retirement is withheld before your
        paycheck, so it is added back in and counted as locked savings.
      </p>
      <button
        type="button"
        onclick={() => {
          remove(index);
        }}
      >
        Remove {name}
      </button>
    </fieldset>
  {/each}

  <button type="button" bind:this={addButton} onclick={add}>Add income source</button>

  <dl class="totals" aria-live="polite">
    <dt>Monthly planning income</dt>
    <dd>{formatMoney(income.monthly)}</dd>
    <dt>Retirement (pre-paycheck)</dt>
    <dd>{formatMoney(income.retirementMonthly)}</dd>
  </dl>
</div>

<style>
  .income {
    display: grid;
    gap: var(--space-3);
    justify-items: start;
  }

  .source {
    display: grid;
    gap: var(--space-2);
    justify-items: start;
    background: var(--canvas);
    border: 1px solid var(--surface-raised);
    border-radius: var(--radius);
    padding: var(--space-3);
    margin: 0;
    inline-size: 100%;
    /* A fieldset does not shrink below its content by default. */
    min-inline-size: 0;
    box-sizing: border-box;
  }

  .fields {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
  }

  /* The browser sets the width of this field. In WebKit, it is too wide for a 320 px screen, so let
     the field and its column shrink. */
  .name {
    display: grid;
    grid-template-columns: minmax(0, auto);
    gap: var(--space-1);
    max-inline-size: 100%;
  }

  .name input {
    max-inline-size: 100%;
  }

  .hint,
  .empty {
    color: var(--muted);
    margin: 0;
  }

  /* The columns do not follow the amounts. If a longer amount made a label wrap, the button below would
     move away from under the press that commits the amount, and the press would do nothing. */
  .totals {
    display: grid;
    grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
    gap: var(--space-1) var(--space-3);
    margin: 0;
  }

  .totals dd {
    margin: 0;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
</style>
