/**
 * The suggestion engine (spec §5.7): moves one group's goals toward its target, spreading the
 * change by tier weight and never touching locked goals or cutting below a minimum.
 * See ADR 0003.
 */
import { assertNonNegativeInteger, distribute, milli } from '../money';
import type { Milli, Tier, TierWeights } from './types';

/** One goal of a group, with the user's tier, lock and minimum. */
export interface SuggestItem {
  id: string;
  /** Current monthly equivalent of the goal. */
  monthly: Milli;
  tier: Tier;
  /** Locked goals never change. */
  locked: boolean;
  /** Lowest monthly amount a cut may reach. A goal already below it is not cut. */
  minimumMonthly: Milli;
}

/** The engine's answer for one group. */
export interface Suggestion {
  /** Suggested monthly amount for every item, keyed by id; locked items keep their amount. */
  amounts: Record<string, Milli>;
  /** The part of the needed change that locks, minimums or zero weights left unmet; ≥ 0. */
  shortfall: Milli;
}

const TIERS: readonly Tier[] = ['S', 'A', 'B', 'C', 'D'];

/**
 * Mirrors the positive tier weights in tier order (with all positive, S↔D, A↔C, B stays), so a
 * boost gives the most to the goals a cut spares the most. A tier weighted 0 keeps 0: it means
 * "never move this tier" (ADR 0003), and a plain mirror would instead move it and freeze the
 * opposite tier.
 *
 * @param w - Weights used for cuts.
 * @returns Weights for boosts.
 */
export function boostWeights(w: TierWeights): TierWeights {
  const movable = TIERS.filter((t) => w[t] > 0);
  const result: TierWeights = { S: 0, A: 0, B: 0, C: 0, D: 0 };
  movable.forEach((t, k) => {
    // `movable` is non-empty inside this callback, so the mirrored index is in range.
    result[t] = w[movable[movable.length - 1 - k] ?? t];
  });
  return result;
}

function weightOf(weights: TierWeights, item: SuggestItem): number {
  // The type rules out an unknown tier, but items and weights come from stored setup data.
  // Checked against TIERS, not the weights' keys, so a stray key in stored weights cannot
  // admit a tier that the rest of the app does not know.
  if (!TIERS.includes(item.tier)) {
    throw new RangeError(`item ${item.id} has unknown tier ${item.tier}`);
  }
  return weights[item.tier];
}

/** Throws unless the items' weights sum to a safe integer, as `distribute` requires. */
function assertSafeWeightSum(items: readonly SuggestItem[], weights: TierWeights): void {
  const total = items.reduce((sum, i) => sum + weightOf(weights, i), 0);
  if (!Number.isSafeInteger(total)) {
    throw new RangeError("the group's weights sum past the safe integer range");
  }
}

function validate(items: readonly SuggestItem[], target: Milli, weights: TierWeights): void {
  assertNonNegativeInteger('target', target);
  for (const t of TIERS) assertNonNegativeInteger(`weights.${t}`, weights[t]);
  const ids = new Set<string>();
  let total = 0;
  for (const i of items) {
    if (ids.has(i.id)) throw new RangeError(`duplicate item id ${i.id}`);
    ids.add(i.id);
    assertNonNegativeInteger(`monthly of ${i.id}`, i.monthly);
    assertNonNegativeInteger(`minimumMonthly of ${i.id}`, i.minimumMonthly);
    total += i.monthly;
    if (!Number.isSafeInteger(total)) {
      throw new RangeError('group total is past the safe integer range');
    }
  }
  // Checked for both directions up front: a boost moves weights between tiers, so a sum that
  // is safe for cuts can still overflow for boosts.
  assertSafeWeightSum(items, weights);
  assertSafeWeightSum(items, boostWeights(weights));
}

/** Spreads `amount` over `items` by weight with no cap; returns what could not be placed. */
function boost(
  items: readonly SuggestItem[],
  amount: Milli,
  weights: TierWeights,
  amounts: Record<string, Milli>,
): Milli {
  const shares = distribute(
    amount,
    items.map((i) => weightOf(weights, i)),
  );
  // `distribute` places everything unless there are no items or every weight is 0, when it
  // places nothing.
  if (shares.every((s) => s === 0)) return amount;
  items.forEach((i, k) => {
    amounts[i.id] = milli(i.monthly + (shares[k] ?? 0));
  });
  return milli(0);
}

/**
 * Water-filling cut: spreads `amount` by weight; any goal whose share would take it below its
 * minimum is held at its minimum and dropped, and the rest is spread again over the others.
 * Returns what could not be cut.
 */
function cut(
  items: readonly SuggestItem[],
  amount: Milli,
  weights: TierWeights,
  amounts: Record<string, Milli>,
): Milli {
  let eligible = items.filter((i) => i.monthly > i.minimumMonthly);
  let remaining = amount;
  // Each round either finishes or drops at least one goal, so this ends.
  while (remaining > 0 && eligible.length > 0) {
    const shares = distribute(
      remaining,
      eligible.map((i) => weightOf(weights, i)),
    );
    if (shares.every((s) => s === 0)) break;
    const overflowing = eligible.filter((i, k) => (shares[k] ?? 0) > i.monthly - i.minimumMonthly);
    if (overflowing.length === 0) {
      eligible.forEach((i, k) => {
        amounts[i.id] = milli(i.monthly - (shares[k] ?? 0));
      });
      return milli(0);
    }
    for (const i of overflowing) {
      amounts[i.id] = i.minimumMonthly;
      remaining = milli(remaining - (i.monthly - i.minimumMonthly));
    }
    eligible = eligible.filter((i) => !overflowing.includes(i));
  }
  return remaining;
}

/**
 * Suggests monthly amounts that move one group's goals to its target.
 *
 * A cut spreads over unlocked goals by `weights` (higher weight, bigger cut) and holds each
 * goal at its minimum. A boost spreads over unlocked goals by `boostWeights(weights)` with no
 * cap. Whatever cannot be placed because of locks, minimums or zero weights is the
 * shortfall, so `Σ amounts − shortfall = target` on a cut and `Σ amounts + shortfall = target`
 * on a boost.
 *
 * @param items - The group's goals, with unique ids.
 * @param target - The group's target monthly total.
 * @param weights - Cut weights per tier, non-negative integers.
 * @throws RangeError if an amount, minimum, target or weight is not a non-negative safe
 * integer, an id repeats, a tier is not one of S–D, or the group total or the items' cut or
 * boost weights sum past the safe integer range.
 */
export function suggestForGroup(
  items: readonly SuggestItem[],
  target: Milli,
  weights: TierWeights,
): Suggestion {
  validate(items, target, weights);
  // No prototype, so an id such as "__proto__" is stored as an ordinary key.
  const amounts = Object.create(null) as Record<string, Milli>;
  for (const i of items) amounts[i.id] = i.monthly;

  const delta = target - items.reduce((sum, i) => sum + i.monthly, 0);
  const unlocked = items.filter((i) => !i.locked);
  const shortfall =
    delta < 0
      ? cut(unlocked, milli(-delta), weights, amounts)
      : delta > 0
        ? boost(unlocked, milli(delta), boostWeights(weights), amounts)
        : milli(0);
  return { amounts, shortfall };
}
