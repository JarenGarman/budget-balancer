/**
 * Helpers for money held as integer milliunits (1000 = one currency unit).
 * All arithmetic stays in milliunits; conversion to currency happens only for display.
 */
import type { Milli } from './domain/types';

const MILLI_PER_UNIT = 1000;

/** Fails loudly when an upstream bug hands us a NaN, fraction or imprecise amount. */
function assertMilli(name: string, value: number): void {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${name} must be a safe integer, got ${String(value)}`);
  }
}

/**
 * Checks that `value` is a whole number and types it as milliunits. The only place app code
 * turns a plain number into a {@link Milli} (ADR 0015; tests may also use `uncheckedMilli`): use
 * it for amounts written in code and for arithmetic results kept or returned as an amount, which
 * TypeScript leaves as a plain `number`.
 *
 * It does not check the safe integer range. The schemas already refuse amounts past it, and a
 * total of YNAB amounts can still pass it; the guards that turn that into a notice (such as the
 * income, split and suggestion total checks, and the "too large per month" of a goal) stay where
 * they are.
 *
 * @param value - An amount in milliunits.
 * @returns `value`, unchanged.
 * @throws RangeError if `value` is NaN, infinite or has a fraction.
 */
export function milli(value: number): Milli {
  if (!Number.isInteger(value)) {
    throw new RangeError(`milli must be a whole number, got ${String(value)}`);
  }
  return value as Milli;
}

/**
 * Throws unless `value` is a non-negative safe integer: an amount in milliunits or a count.
 * One shared check, so every domain module rejects bad input the same way.
 *
 * @param name - The field name, used in the error message.
 * @param value - The value to check.
 * @throws RangeError if `value` is not a non-negative safe integer.
 */
export function assertNonNegativeInteger(name: string, value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative safe integer, got ${String(value)}`);
  }
}

/**
 * Formats milliunits as a currency string in US English, for example `$123.93`.
 * Amounts that round to zero show without a minus sign.
 *
 * @param amount - Amount in milliunits; a safe integer.
 * @param currency - ISO 4217 currency code. Defaults to `USD`.
 * @throws RangeError if `amount` is not a safe integer or `currency` is not a valid ISO 4217 code.
 */
export function formatMoney(amount: Milli, currency = 'USD'): string {
  assertMilli('amount', amount);
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    signDisplay: 'negative',
  }).format(amount / MILLI_PER_UNIT);
}

/**
 * Rounds milliunits to the nearest multiple of `unit`, halves away from zero.
 *
 * @param amount - Amount in milliunits; a safe integer.
 * @param unit - Rounding step in milliunits; a positive integer. Defaults to one whole unit.
 * @throws RangeError if `amount` is not a safe integer or `unit` is not a positive integer.
 */
export function roundToUnit(amount: Milli, unit: Milli = milli(MILLI_PER_UNIT)): Milli {
  assertMilli('amount', amount);
  if (!Number.isSafeInteger(unit) || unit <= 0) {
    throw new RangeError(`unit must be a positive integer, got ${String(unit)}`);
  }
  const rounded = Math.round(Math.abs(amount) / unit) * unit;
  // `+ 0` turns a possible -0 into 0.
  return milli(amount < 0 ? -rounded + 0 : rounded);
}

/**
 * Splits `total` into integer shares in proportion to `weights`, using the largest-remainder
 * method. Ties go to the earlier entry. A negative total is split as its absolute value and
 * negated. Arithmetic is exact (BigInt), so ties and very large totals are never misjudged.
 *
 * When at least one weight is positive, the shares sum exactly to `total`. Otherwise (every
 * weight is zero, or `weights` is empty) every share is 0 and the caller must treat the whole
 * total as unallocated.
 *
 * @param total - Amount in milliunits; a safe integer.
 * @param weights - Non-negative safe integers whose sum is a safe integer; one share per weight.
 * @returns One share per weight.
 * @throws RangeError if `total` is not a safe integer, a weight is not a non-negative safe
 * integer, or the weights sum past `Number.MAX_SAFE_INTEGER`.
 */
export function distribute(total: Milli, weights: readonly number[]): Milli[] {
  assertMilli('total', total);
  if (weights.some((w) => !Number.isSafeInteger(w) || w < 0)) {
    throw new RangeError('weights must be non-negative safe integers');
  }
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  if (!Number.isSafeInteger(totalWeight)) {
    throw new RangeError('the sum of weights must be a safe integer');
  }
  if (totalWeight === 0) {
    return weights.map(() => milli(0));
  }

  const magnitude = BigInt(Math.abs(total));
  const divisor = BigInt(totalWeight);
  const parts = weights.map((w, index) => {
    const scaled = magnitude * BigInt(w);
    return { index, share: scaled / divisor, remainder: scaled % divisor };
  });

  // Each floored share loses less than one unit, so fewer units are left than there are shares.
  let left = magnitude - parts.reduce((sum, p) => sum + p.share, 0n);
  // Largest remainder first; Array.prototype.sort is stable, so ties keep index order.
  const byRemainder = [...parts].sort((a, b) =>
    a.remainder === b.remainder ? 0 : a.remainder > b.remainder ? -1 : 1,
  );
  for (const part of byRemainder) {
    if (left === 0n) break;
    part.share += 1n;
    left -= 1n;
  }

  // Shares never exceed `total`, so converting back to number is exact.
  return parts.map((p) => milli(total < 0 ? -Number(p.share) + 0 : Number(p.share)));
}

/**
 * A non-negative amount with at most two decimals and optional `$` and thousands commas. A
 * trailing point (`40.`) is allowed, as the iOS decimal keypad leaves one.
 */
const MONEY_INPUT = /^\$?(?:\d{1,3}(?:,\d{3})+|\d+)?(?:\.(\d{0,2}))?$/;

/**
 * Reads an amount the user typed, such as `40`, `40.`, `40.5` or `$1,200.25`, as milliunits.
 *
 * @param text - What the user typed; surrounding spaces are ignored.
 * @param max - Largest amount accepted, in milliunits. Defaults to no limit beyond a safe integer.
 * @returns The amount, or `null` if the text is not a non-negative amount with at most two
 * decimals, or is above `max`.
 */
export function parseMoneyInput(
  text: string,
  max: Milli = milli(Number.MAX_SAFE_INTEGER),
): Milli | null {
  const trimmed = text.trim();
  const match = MONEY_INPUT.exec(trimmed);
  // The pattern also matches text with no digits at all: "", "$", "." and "$.".
  if (match === null || !/\d/.test(trimmed)) return null;
  const [whole = '', cents = ''] = trimmed.replace(/[$,]/g, '').split('.');
  const amount =
    Number(whole === '' ? '0' : whole) * MILLI_PER_UNIT + Number(cents.padEnd(2, '0')) * 10;
  return Number.isSafeInteger(amount) && amount <= max ? milli(amount) : null;
}

/**
 * Writes milliunits for an input field: `40` for whole amounts, `40.50` otherwise. No currency
 * sign or thousands commas. Amounts that are not whole cents (possible in a shared or hand-edited
 * setup) are rounded to the nearest cent, halves up, with integer arithmetic so the result does
 * not depend on float error; only whole-cent amounts read back exactly with
 * {@link parseMoneyInput}.
 *
 * @throws RangeError if `amount` is not a non-negative safe integer.
 */
export function formatMoneyInput(amount: Milli): string {
  assertNonNegativeInteger('amount', amount);
  const cents = Math.floor((amount + 5) / 10);
  const whole = Math.floor(cents / 100);
  const rest = cents % 100;
  return rest === 0 ? String(whole) : `${String(whole)}.${String(rest).padStart(2, '0')}`;
}
