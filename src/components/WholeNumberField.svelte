<!--
  A whole-number field, for counts such as paychecks per year. Like MoneyField, it reads what the
  user typed when they commit it (blur or Enter) and calls `onchange` only with a whole number
  from 0 to `max` that `validate` accepts; anything else shows an inline error, announced
  through a live region. Rejected text behaves as in MoneyField (see CommittedInput).
-->
<script lang="ts">
  import { CommittedInput, type Checked } from './committed-input.svelte';

  interface Props {
    /** Unique within the page; the error text's id is derived from it. */
    id: string;
    /** Visible label, for example `Paychecks per year`. */
    label: string;
    /** Read by screen readers after the label, for example `for Job A`. */
    context: string;
    value: number;
    /** The largest number allowed, inclusive; the error message names it. */
    max: number;
    /** Called with a valid number when the user commits the field (blur or Enter). */
    onchange: (value: number) => void;
    /**
     * Rules beyond the field's own, run once the field's own checks pass: returns why `value` is
     * not allowed, or `null`. Run on commit, and again for rejected text whenever the state it
     * reads changes.
     */
    validate?: (value: number) => string | null;
  }

  let { id, label, context, value, max, onchange, validate }: Props = $props();

  function check(text: string): Checked<number> {
    const trimmed = text.trim();
    if (!/^\d+$/.test(trimmed) || Number(trimmed) > max) {
      return { ok: false, message: `Enter a whole number from 0 to ${String(max)}.` };
    }
    const parsed = Number(trimmed);
    const message = validate?.(parsed) ?? null;
    return message === null ? { ok: true, value: parsed } : { ok: false, message };
  }

  const input = new CommittedInput<number>({
    value: () => value,
    format: String,
    check,
    save: (v) => {
      onchange(v);
    },
  });
  let error = $derived(input.error);
</script>

<div class="whole-number-field">
  <label for={id}>{label} <span class="visually-hidden">{context}</span></label>
  <input
    {id}
    type="text"
    inputmode="numeric"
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
  <!-- Always present, so screen readers announce the error even after focus has left. -->
  <p id="{id}-error" class="error" aria-live="assertive">{error ?? ''}</p>
</div>

<style>
  .whole-number-field {
    display: grid;
    gap: var(--space-1);
  }

  input {
    width: 5rem;
  }

  .error {
    margin: 0;
  }

  .error:empty {
    display: none;
  }
</style>
