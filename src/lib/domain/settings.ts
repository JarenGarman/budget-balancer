/** Rules for the Settings form (spec §5.5): target shares are whole percentages totalling 100. */
import type { Result } from '../result';
import {
  GROUPS,
  type Group,
  type RoundingUnit,
  type TargetShares,
  type TierWeights,
} from './types';

/** One setting changed in the Settings form, to merge into the setup. */
export type SettingsPatch =
  { weights: TierWeights } | { shares: TargetShares } | { roundingUnit: RoundingUnit };

/** What the user typed for each group's share. */
export type ShareTexts = Record<Group, string>;

/** Reads one share: a whole number from 0 to 100, or `null`. */
function readShare(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const n = Number(trimmed);
  return n <= 100 ? n : null;
}

/** Reads every share by its group, or `null` if any is not a whole number from 0 to 100. */
function readShares(texts: ShareTexts): TargetShares | null {
  const shares: Partial<Record<Group, number>> = {};
  for (const g of GROUPS) {
    const n = readShare(texts[g]);
    if (n === null) return null;
    shares[g] = n;
  }
  return shares as TargetShares;
}

function sum(shares: TargetShares): number {
  return GROUPS.reduce((total, g) => total + shares[g], 0);
}

/**
 * The total of the shares typed so far, while each is a whole number from 0 to 100 (it need not
 * be 100); otherwise `null`. Settings shows it as the user types.
 */
export function shareTotal(texts: ShareTexts): number | null {
  const shares = readShares(texts);
  return shares === null ? null : sum(shares);
}

/**
 * The shares as numbers, or why they cannot be saved: a share that is not a whole number from 0
 * to 100, or shares that do not total 100 (the message says what they total).
 */
export function checkShares(texts: ShareTexts): Result<TargetShares, string> {
  const shares = readShares(texts);
  if (shares === null) {
    return { ok: false, error: 'Enter a whole number from 0 to 100 for each group.' };
  }
  const total = sum(shares);
  if (total !== 100) {
    return { ok: false, error: `The shares add up to ${String(total)}%. They must total 100%.` };
  }
  return { ok: true, value: shares };
}
