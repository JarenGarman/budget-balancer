<!--
  A whole-number field, for counts such as paychecks per year. Like MoneyField, it reads what the
  user typed when they commit it (blur or Enter) and calls `onchange` only with a whole number
  from 0 to `max` that `validate` accepts; anything else shows an inline error, announced through a live region.
-->
<script lang="ts">
  interface Props {
    /** Unique within the page; the error text's id is derived from it. */
    id: string;
    /** Visible label, for example `Paychecks per year`. */
    label: string;
    /** Read by screen readers after the label, for example `for Job A`. */
    context: string;
    value: number;
    max: number;
    /** Called with a valid number when the user commits the field (blur or Enter). */
    onchange: (value: number) => void;
    /** Rules beyond the field's own: returns why `value` is not allowed, or `null`. */
    validate?: (value: number) => string | null;
  }

  let { id, label, context, value, max, onchange, validate }: Props = $props();

  // What the user typed; follows `value` whenever it changes from outside.
  let text = $derived(String(value));

  /** Keyed by `value`, as in MoneyField, so an outside change clears the error. */
  let failure = $state<{ message: string; value: number } | null>(null);
  let error = $derived(failure !== null && failure.value === value ? failure.message : null);

  function commit(): void {
    const trimmed = text.trim();
    const parsed = /^\d+$/.test(trimmed) ? Number(trimmed) : Number.NaN;
    if (!(parsed <= max)) {
      failure = { message: `Enter a whole number from 0 to ${String(max)}.`, value };
    } else {
      const message = validate?.(parsed) ?? null;
      failure = message === null ? null : { message, value };
      if (message === null) onchange(parsed);
    }
  }
</script>

<div class="whole-number-field">
  <label for={id}>{label} <span class="visually-hidden">{context}</span></label>
  <input
    {id}
    type="text"
    inputmode="numeric"
    autocomplete="off"
    value={text}
    aria-invalid={error !== null}
    aria-describedby={error === null ? undefined : `${id}-error`}
    oninput={(event) => {
      text = event.currentTarget.value;
    }}
    onchange={commit}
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
