<!--
  A dollar amount field. It reads what the user typed when they commit it (blur or Enter) and
  calls `onchange` only with a valid amount of at most MAX_MILLI (the setup schema's limit) that
  `validate` accepts; anything else shows an inline error, announced through a live region, and
  changes nothing.
-->
<script lang="ts">
  import type { Milli } from '../lib/domain/types';
  import { formatMoney, formatMoneyInput, parseMoneyInput } from '../lib/money';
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
    /** Rules beyond the field's own: returns why `value` is not allowed, or `null`. */
    validate?: (value: Milli) => string | null;
  }

  let { id, label, context, suffix, value, onchange, validate }: Props = $props();

  // What the user typed; follows `value` whenever it changes from outside.
  let text = $derived(formatMoneyInput(value));

  /**
   * The error and the `value` it was raised against. Keyed by `value` so that when the amount
   * changes from outside (an import, say) the field's new text is not shown as invalid.
   */
  let failure = $state<{ message: string; value: Milli } | null>(null);
  let error = $derived(failure !== null && failure.value === value ? failure.message : null);

  function commit(): void {
    const parsed = parseMoneyInput(text);
    if (parsed === null) {
      failure = { message: 'Enter an amount like 40 or 40.50.', value };
    } else if (parsed > MAX_MILLI) {
      failure = { message: `Enter ${formatMoney(MAX_MILLI).replace(/\.00$/, '')} or less.`, value };
    } else {
      const message = validate?.(parsed) ?? null;
      failure = message === null ? null : { message, value };
      if (message === null) onchange(parsed);
    }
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
      aria-invalid={error !== null}
      aria-describedby={error === null ? undefined : `${id}-error`}
      oninput={(event) => {
        text = event.currentTarget.value;
      }}
      onchange={commit}
    />
    <span aria-hidden="true">{suffix}</span>
  </span>
  <!-- Always present, so screen readers announce the error even after focus has left. -->
  <p id="{id}-error" class="error" aria-live="assertive">{error ?? ''}</p>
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

  .error:empty {
    display: none;
  }
</style>
