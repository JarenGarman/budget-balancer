<!--
  Edits the income sources and shows the monthly planning income they add up to (spec §5.4).
  It reports only valid lists: a value the setup schema would reject (a set-aside above net pay,
  or a total past the safe integer range) is flagged on its field and not reported.
-->
<script lang="ts">
  import { tick } from 'svelte';
  import { planningIncome } from '../lib/domain/income';
  import type { IncomeSource, Milli } from '../lib/domain/types';
  import { formatMoney } from '../lib/money';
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

  const DEFAULT_PAYCHECKS_PER_YEAR = 26;

  /** The source's name, or its position while it has none, for labels read with each field. */
  function nameOf(source: IncomeSource, index: number): string {
    const name = source.name.trim();
    return name === '' ? `income source ${String(index + 1)}` : name;
  }

  function patched(index: number, patch: Partial<IncomeSource>): IncomeSource[] {
    return sources.map((s, i) => (i === index ? { ...s, ...patch } : s));
  }

  /** Why the patch is not allowed, in the words of the field it changes; `null` if it is. */
  function problem(index: number, patch: Partial<IncomeSource>): string | null {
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

  function update(index: number, patch: Partial<IncomeSource>): void {
    onchange(patched(index, patch));
  }

  /** The first `s<n>` no source uses; the setup schema requires unique ids. */
  function freshId(): string {
    const used = new Set(sources.map((s) => s.id));
    let n = 1;
    while (used.has(`s${String(n)}`)) n += 1;
    return `s${String(n)}`;
  }

  async function add(): Promise<void> {
    onchange([
      ...sources,
      {
        id: freshId(),
        name: '',
        netPerPaycheck: 0,
        paychecksPerYear: DEFAULT_PAYCHECKS_PER_YEAR,
        smoothingSetAsidePerPaycheck: 0,
        retirementPerPaycheck: 0,
      },
    ]);
    await tick();
    document.getElementById(`income-${String(sources.length - 1)}-name`)?.focus();
  }

  async function remove(index: number): Promise<void> {
    onchange(sources.filter((_, i) => i !== index));
    // The removed row's button is gone; keep keyboard users in the calculator.
    await tick();
    addButton?.focus();
  }
</script>

<div class="income">
  {#if sources.length === 0}
    <p class="empty">No income sources yet.</p>
  {/if}

  {#each sources as source, index (source.id)}
    {@const name = nameOf(source, index)}
    {@const id = `income-${String(index)}`}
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
        The set-aside is subtracted now and spent later. Retirement taken out before the paycheck is
        added, and counted as locked savings.
      </p>
      <button
        type="button"
        onclick={() => {
          void remove(index);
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
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: var(--space-3);
    margin: 0;
    inline-size: 100%;
    box-sizing: border-box;
  }

  .fields {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
  }

  .name {
    display: grid;
    gap: var(--space-1);
  }

  .hint,
  .empty {
    color: var(--muted);
    margin: 0;
  }

  .totals {
    display: grid;
    grid-template-columns: auto auto;
    gap: var(--space-1) var(--space-3);
    margin: 0;
  }

  .totals dd {
    margin: 0;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
</style>
