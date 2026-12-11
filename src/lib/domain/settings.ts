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

/**
 * The total of the shares typed so far, while each is a whole number from 0 to 100 (it need not
 * be 100); otherwise `null`. Settings shows it as the user types.
 */
export function shareTotal(texts: ShareTexts): number | null {
  const shares = GROUPS.map((g) => readShare(texts[g]));
  return shares.every((n) => n !== null) ? shares.reduce((sum, n) => sum + n, 0) : null;
}

/**
 * The shares as numbers, or why they cannot be saved: a share that is not a whole number from 0
 * to 100, or shares that do not total 100 (the message says what they total).
 */
export function checkShares(texts: ShareTexts): Result<TargetShares, string> {
  const [need, want, savings] = GROUPS.map((g) => readShare(texts[g]));
  if (need == null || want == null || savings == null) {
    return { ok: false, error: 'Enter a whole number from 0 to 100 for each group.' };
  }
  const total = need + want + savings;
  if (total !== 100) {
    return { ok: false, error: `The shares add up to ${String(total)}%. They must total 100%.` };
  }
  return { ok: true, value: { need, want, savings } };
}
