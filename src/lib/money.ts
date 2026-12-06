/**
 * Helpers for money held as integer milliunits (1000 = one currency unit).
 * All arithmetic stays in milliunits; conversion to currency happens only for display.
 */
import type { Milli } from './domain/types';

const MILLI_PER_UNIT = 1000;

/**
 * Formats milliunits as a currency string in US English, for example `$123.93`.
 *
 * @param milli - Amount in milliunits.
 * @param currency - ISO 4217 currency code. Defaults to `USD`.
 */
export function formatMoney(milli: Milli, currency = 'USD'): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(
    milli / MILLI_PER_UNIT,
  );
}

/**
 * Rounds milliunits to the nearest multiple of `unit`, halves away from zero.
 *
 * @param milli - Amount in milliunits.
 * @param unit - Rounding step in milliunits; a positive integer. Defaults to one whole unit.
 * @throws RangeError if `unit` is not a positive integer.
 */
export function roundToUnit(milli: Milli, unit: Milli = MILLI_PER_UNIT): Milli {
  if (!Number.isInteger(unit) || unit <= 0) {
    throw new RangeError(`unit must be a positive integer, got ${String(unit)}`);
  }
  const rounded = Math.round(Math.abs(milli) / unit) * unit;
  // `+ 0` turns a possible -0 into 0.
  return milli < 0 ? -rounded + 0 : rounded;
}

/**
 * Splits `total` into integer shares in proportion to `weights`, using the largest-remainder
 * method so the shares always sum exactly to `total`. Ties go to the earlier entry.
 * A negative total is split as its absolute value and negated.
 *
 * @param total - Integer amount in milliunits.
 * @param weights - Non-negative, finite weights; one share is returned per weight.
 * @returns One share per weight. All zeros if every weight is zero.
 * @throws RangeError if `total` is not an integer or a weight is negative or not finite.
 */
export function distribute(total: Milli, weights: readonly number[]): Milli[] {
  if (!Number.isInteger(total)) {
    throw new RangeError(`total must be an integer, got ${String(total)}`);
  }
  if (weights.some((w) => !Number.isFinite(w) || w < 0)) {
    throw new RangeError('weights must be finite and non-negative');
  }

  const totalWeight = weights.reduce((a, b) => a + b, 0);
  if (totalWeight === 0) {
    return weights.map(() => 0);
  }

  const magnitude = Math.abs(total);
  const exact = weights.map((w) => (magnitude * w) / totalWeight);
  const shares = exact.map(Math.floor);
  let left = magnitude - shares.reduce((a, b) => a + b, 0);

  // Hand the leftover units to the largest fractional parts; a stable sort keeps ties in order.
  const byRemainder = exact
    .map((value, index) => ({ index, remainder: value - Math.floor(value) }))
    .sort((a, b) => b.remainder - a.remainder);
  for (const { index } of byRemainder) {
    if (left === 0) break;
    shares[index] = (shares[index] ?? 0) + 1;
    left -= 1;
  }

  return total < 0 ? shares.map((s) => -s + 0) : shares;
}
