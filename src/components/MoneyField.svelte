<script lang="ts">
  import type { Milli } from '../lib/domain/types';
  import { formatMoneyInput, parseMoneyInput } from '../lib/money';
  import { MAX_MILLI } from '../lib/setup/setup-schema';

  interface Props {
    /** Unique within the page; the error text's id is derived from it. */
    id: string;
    /** Visible label, for example `Minimum`. */
    label: string;
    /** Read by screen readers after the label, for example `for Groceries`. */
    context: string;
    /** The period, shown after the field, for example `per week`. */
    suffix: string;
    value: Milli;
    /** Called with a valid amount when the user commits the field (blur or Enter). */
    onchange: (value: Milli) => void;
  }

  let { id, label, context, suffix, value, onchange }: Props = $props();

  // What the user typed; follows `value` whenever it changes from outside.
  let text = $derived(formatMoneyInput(value));
  let invalid = $state(false);

  function commit(): void {
    const parsed = parseMoneyInput(text, MAX_MILLI);
    invalid = parsed === null;
    if (parsed !== null) onchange(parsed);
  }
</script>

<div class="money-field">
  <label for={id}>
    {label} <span class="visually-hidden">{context} (dollars {suffix})</span>
  </label>
  <span class="input">
    <span aria-hidden="true">$</span>
    <input
      {id}
      type="text"
      inputmode="decimal"
      autocomplete="off"
      value={text}
      aria-invalid={invalid}
      aria-describedby={invalid ? `${id}-error` : undefined}
      oninput={(event) => {
        text = event.currentTarget.value;
      }}
      onchange={commit}
    />
    <span aria-hidden="true">{suffix}</span>
  </span>
  {#if invalid}
    <p id="{id}-error" class="error">Enter an amount like 40 or 40.50.</p>
  {/if}
</div>

<style>
  .money-field {
    display: grid;
    gap: var(--space-1);
  }

  .input {
    display: flex;
    align-items: center;
    gap: var(--space-1);
  }

  input {
    width: 7rem;
  }

  .error {
    margin: 0;
  }
</style>
