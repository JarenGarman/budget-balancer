/**
 * The state behind a text field that saves on commit (blur or Enter), shared by MoneyField and
 * WholeNumberField. Create it while a component initialises: it sets up an effect.
 */

/** What a field makes of its text: a value to save, or why it cannot. */
export type Checked<T> = { ok: true; value: T } | { ok: false; message: string };

export interface CommittedInputOptions<T> {
  /** The saved value. Read reactively. */
  value: () => T;
  /** The text shown for a saved value. */
  format: (value: T) => string;
  /**
   * The field's own rules, then its caller's. Reactive: when the rules it reads change (a sibling
   * field saved), rejected text is checked again.
   */
  check: (text: string) => Checked<T>;
  /** Saves a value. A throw is shown on the field and rethrown. */
  save: (value: T) => void;
}

/** Shown when `save` throws: the value passed the field's checks, so this is unexpected. */
export const NOT_SAVED = 'This could not be saved. Reload the page and try again.';

export class CommittedInput<T> {
  readonly #options: CommittedInputOptions<T>;

  /**
   * The saved value, through a derived so that dependents hear only of a change to the value
   * itself, not of a new parent object that holds the same value (a sibling field saved).
   */
  readonly #saved = $derived.by(() => this.#options.value());

  /** What the field shows: the user's typing, or the saved value once it changes. */
  text = $derived.by(() => this.#options.format(this.#saved));

  /** Committed text that was not saved, and the saved value it was rejected against. */
  #rejected = $state<{ text: string; value: T; saveFailed: boolean } | null>(null);

  /**
   * The rejected text checked again against the current rules. `null` once the saved value
   * changes from outside, which replaces the text.
   */
  readonly #recheck = $derived.by((): Checked<T> | null => {
    const rejected = this.#rejected;
    if (rejected === null || rejected.value !== this.#saved) return null;
    if (rejected.saveFailed) return { ok: false, message: NOT_SAVED };
    return this.#options.check(rejected.text);
  });

  /** Why the committed text was not saved, or `null`. */
  readonly error = $derived(
    this.#recheck === null || this.#recheck.ok ? null : this.#recheck.message,
  );

  constructor(options: CommittedInputOptions<T>) {
    this.#options = options;
    // Rejected text that the current rules now allow is saved, as if committed again: the user
    // has not changed it, so it is still what they mean.
    $effect(() => {
      const recheck = this.#recheck;
      if (recheck?.ok === true) this.#save(recheck.value);
    });
  }

  /** Checks the field's text and saves it, or shows why not. */
  commit(): void {
    const checked = this.#options.check(this.text);
    if (checked.ok) {
      this.#save(checked.value);
    } else {
      this.#rejected = { text: this.text, value: this.#saved, saveFailed: false };
    }
  }

  #save(value: T): void {
    const text = this.text;
    const before = this.#saved;
    try {
      this.#options.save(value);
    } catch (error) {
      this.#rejected = { text, value: before, saveFailed: true };
      throw error;
    }
    this.#rejected = null;
  }
}
