<!--
  A dollar amount field. It reads what the user typed when they commit it (blur or Enter) and
  calls `onchange` only with a valid amount of at most MAX_MILLI (the setup schema's limit) that
  `validate` accepts; anything else shows an inline error, announced through a live region, and
  changes nothing. Rejected text stays until `value` changes, and is saved once `validate`
  allows it (see CommittedInput).

  With no amount (`null`) the field is empty, and empty text is not an error. The field does not show
  `0`, because the user could then not enter 0. A browser reports no change if the new text is the
  same as the old text.
-->
<script lang="ts">
  import type { Milli } from '../lib/domain/types';
  import { formatMoney, formatMoneyInput, parseMoneyInput } from '../lib/money';
  import { MAX_MILLI } from '../lib/setup/setup-schema';
  import { CommittedInput, type Checked } from './committed-input.svelte';

  interface Props {
    /** Unique within the page; the error text's id is derived from it. */
    id: string;
    /** Visible label, for example `Minimum`. */
    label: string;
    /** Read by screen readers after the label, for example `for Groceries`. */
    context: string;
    /** The period, shown after the field, for example `per week`. */
    suffix: string;
    /** The saved amount, or `null` if there is none yet. */
    value: Milli | null;
    /** Called with a valid amount when the user commits the field (blur or Enter). */
    onchange: (value: Milli) => void;
    /**
     * Rules beyond the field's own, run once the field's own checks pass: returns why `value` is
     * not allowed, or `null`. Run on commit, and again for rejected text whenever the state it
     * reads changes.
     */
    validate?: (value: Milli) => string | null;
  }

  let { id, label, context, suffix, value, onchange, validate }: Props = $props();

  function check(text: string): Checked<Milli | null> {
    // The field is as it was before the user typed, so an error from then goes away.
    if (value === null && text.trim() === '') return { ok: true, value };
    const parsed = parseMoneyInput(text);
    if (parsed === null) return { ok: false, message: 'Enter an amount like 40 or 40.50.' };
    if (parsed > MAX_MILLI) {
      return {
        ok: false,
        message: `Enter ${formatMoney(MAX_MILLI).replace(/\.00$/, '')} or less.`,
      };
    }
    const message = validate?.(parsed) ?? null;
    return message === null ? { ok: true, value: parsed } : { ok: false, message };
  }

  const input = new CommittedInput<Milli | null>({
    value: () => value,
    format: (v) => (v === null ? '' : formatMoneyInput(v)),
    check,
    save: (v) => {
      if (v !== null) onchange(v);
    },
  });
  let error = $derived(input.error);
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
      value={input.text}
      aria-invalid={error !== null}
      aria-describedby={error === null ? undefined : `${id}-error`}
      oninput={(event) => {
        input.text = event.currentTarget.value;
      }}
      onchange={() => {
        input.commit();
      }}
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
