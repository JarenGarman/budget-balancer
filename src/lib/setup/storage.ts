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
import type { Milli, Setup } from '../domain/types';
import {
  defaultSetup,
  parseSetup,
  setupToJson,
  validOrThrow,
  type SetupError,
} from './setup-schema';

/** Proposed goal changes for one plan. Not part of the shared setup. */
export interface Preview {
  /** Proposed monthly goal amount per category ID, in milliunits. */
  amounts: Record<string, Milli>;
  /** Category IDs edited by hand; later suggestion runs leave them alone until reset. */
  handEdited: string[];
  /** Category IDs whose change-list item is ticked off. */
  done: string[];
  /**
   * The YNAB goal each change-list item started from, in YNAB's terms (`$60/week`), by category
   * ID. Kept so that an item still shows, as done, once the goal in YNAB matches the preview and
   * the change itself is no longer needed. Previews saved before this field load with none.
   */
  listed: Record<string, string>;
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

/** A valid {@link Preview}: whole, non-negative amounts. */
export const PreviewSchema: v.GenericSchema<unknown, Preview> = v.object({
  amounts: v.record(v.string(), v.pipe(v.number(), v.safeInteger(), v.minValue(0))),
  handEdited: v.array(v.string()),
  done: v.array(v.string()),
  listed: v.optional(v.record(v.string(), v.string()), () => ({})),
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
  return { amounts: {}, handEdited: [], done: [], listed: {} };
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
