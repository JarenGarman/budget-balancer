/**
 * Saves the setup and the preview in `localStorage`, one entry each per plan (spec §5.11).
 *
 * Keys: `bb:setup:<planId>` and `bb:preview:<planId>`. The app passes `localStorage`; tests pass
 * a fake. Every function throws what `Storage` throws (for example `QuotaExceededError` on a
 * save, or `SecurityError` when storage is blocked), so the caller can tell the user.
 *
 * Saving validates first and writes nothing if the value is invalid, so a bad value fails where
 * it is written, not as a lost setup on the next load.
 *
 * Loading never throws on bad data. An entry that cannot be used loads as the default, with a
 * `problem` saying why. The entry is left in place: it may be the only copy of the user's setup
 * (written by a newer build, say). The next save replaces it, so when `problem` is not `null`
 * the caller must warn the user before saving.
 */
import * as v from 'valibot';
import type { GoalProposal, Setup } from '../domain/types';
import { milli } from '../money';
import {
  defaultSetup,
  MAX_MILLI,
  parseSetup,
  setupToJson,
  validOrThrow,
  type SetupError,
} from './setup-schema';

/** Proposed goal changes for one plan. Not part of the shared setup. */
export interface Preview {
  /** The proposed goal per category ID, in YNAB's terms. */
  proposed: Record<string, GoalProposal>;
  /**
   * The YNAB goal each proposal started from, by category ID. Kept so that a change made in YNAB
   * still shows, as done, once the goal matches its proposal (ADR 0006), and so a tick counts only
   * while YNAB still has the goal the change starts from.
   */
  from: Record<string, GoalProposal>;
  /** Category IDs edited by hand; later suggestion runs leave them alone until reset. */
  handEdited: string[];
  /** Category IDs whose change-list item is ticked off. */
  done: string[];
}

/**
 * Why a saved entry could not be used: a {@link SetupError}, or `other_plan` when the entry holds
 * a setup for a different plan than its key. `null` when the entry loaded or none was saved.
 */
export type LoadProblem = SetupError | 'other_plan';

/** What a load returns: the value to use, and why the saved entry was not used, if it was not. */
export interface Loaded<T> {
  value: T;
  problem: LoadProblem | null;
}

/** An amount in milliunits, typed as `Milli` once its bounds pass (ADR 0015). */
const MilliSchema = v.pipe(
  v.number(),
  v.safeInteger(),
  v.minValue(0),
  v.maxValue(MAX_MILLI),
  v.transform(milli),
);

const ProposalSchema: v.GenericSchema<unknown, GoalProposal> = v.variant('kind', [
  v.object({
    kind: v.literal('repeating'),
    amount: MilliSchema,
    unit: v.picklist(['week', 'month', 'year']),
    every: v.pipe(v.number(), v.safeInteger(), v.minValue(1)),
  }),
  v.object({
    kind: v.literal('dated'),
    target: MilliSchema,
    targetDate: v.pipe(v.string(), v.isoDate()),
  }),
]);

/** A valid {@link Preview}: proposals within the setup's amount limit. */
export const PreviewSchema: v.GenericSchema<unknown, Preview> = v.object({
  proposed: v.record(v.string(), ProposalSchema),
  from: v.record(v.string(), ProposalSchema),
  handEdited: v.array(v.string()),
  done: v.array(v.string()),
});

const setupKey = (planId: string): string => `bb:setup:${planId}`;
const previewKey = (planId: string): string => `bb:preview:${planId}`;

/** The saved JSON under `key`: `undefined` when none is saved, `corrupt` when it is not JSON. */
function readJson(storage: Storage, key: string): { json: unknown } | 'corrupt' | undefined {
  const raw = storage.getItem(key);
  if (raw === null) return undefined;
  try {
    return { json: JSON.parse(raw) as unknown };
  } catch {
    // Reported to the caller as `corrupt`; the module comment says why the entry is kept.
    return 'corrupt';
  }
}

/** A preview with no proposed changes. */
export function emptyPreview(): Preview {
  return { proposed: {}, from: {}, handEdited: [], done: [] };
}

/**
 * The saved setup for `planId`. When none is saved, or the entry is not a valid setup of this
 * version for this plan, the value is {@link defaultSetup} and `problem` says why (`null` when
 * nothing was saved).
 */
export function loadSetup(storage: Storage, planId: string): Loaded<Setup> {
  const fallback = (problem: LoadProblem | null): Loaded<Setup> => ({
    value: defaultSetup(planId),
    problem,
  });
  const read = readJson(storage, setupKey(planId));
  if (read === undefined) return fallback(null);
  if (read === 'corrupt') return fallback('corrupt');
  const result = parseSetup(read.json);
  if (!result.ok) return fallback(result.error);
  if (result.value.planId !== planId) return fallback('other_plan');
  return { value: result.value, problem: null };
}

/**
 * Saves a setup under its own plan ID.
 *
 * @throws RangeError if `s` is not a valid setup; nothing is written.
 */
export function saveSetup(storage: Storage, s: Setup): void {
  storage.setItem(setupKey(s.planId), setupToJson(s));
}

/**
 * The saved preview for `planId`. When none is saved or the entry is invalid, the value is
 * {@link emptyPreview} and `problem` says why (`null` when nothing was saved).
 */
export function loadPreview(storage: Storage, planId: string): Loaded<Preview> {
  const read = readJson(storage, previewKey(planId));
  if (read === undefined) return { value: emptyPreview(), problem: null };
  if (read === 'corrupt') return { value: emptyPreview(), problem: 'corrupt' };
  const result = v.safeParse(PreviewSchema, read.json);
  return result.success
    ? { value: result.output, problem: null }
    : { value: emptyPreview(), problem: 'invalid' };
}

/**
 * Saves the preview for `planId`.
 *
 * @throws RangeError if `p` is not a valid preview; nothing is written.
 */
export function savePreview(storage: Storage, planId: string, p: Preview): void {
  storage.setItem(previewKey(planId), JSON.stringify(validOrThrow(PreviewSchema, p, 'preview')));
}
