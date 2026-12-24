/**
 * Keeps a screen open for one more press if it would take away an amount that was refused just now.
 *
 * The press that closes a screen can be what commits the amount in a field. Then the user has not
 * seen the error, and the amount would go away with the screen. The item panel and the flow use this.
 */

export interface RefusedAmount {
  /**
   * Whether the screen can go away. If the current press made a field show an error, this moves the
   * focus to that field and answers `false`. The next try answers `true`: the user does not have to
   * correct an amount that they do not want.
   */
  readonly canLeave: () => boolean;
  /** For `change` events of the fields on the screen. */
  readonly onchange: (event: Event) => void;
  /** For each `pointerdown` and `keydown` in the document. */
  readonly onpress: () => void;
}

/** Starts with no refused amount. Connect the two handlers for as long as the screen is open. */
export function trackRefusedAmount(): RefusedAmount {
  /** The field that the current press or key committed. */
  let committed: HTMLInputElement | null = null;
  return {
    canLeave: () => {
      const field = committed;
      committed = null;
      if (field?.getAttribute('aria-invalid') !== 'true') return true;
      field.focus();
      return false;
    },
    onchange: ({ target }) => {
      if (target instanceof HTMLInputElement) committed = target;
    },
    // A press or a key starts before a field commits, so errors that show now are not from it.
    onpress: () => {
      committed = null;
    },
  };
}
