/**
 * Saves the setup and the preview in `localStorage`, one entry each per plan (spec §5.11).
 *
 * Keys: `bb:setup:<planId>` and `bb:preview:<planId>`. The app passes `localStorage`; tests pass
 * a fake. Saving throws what `Storage` throws (for example `QuotaExceededError`), so the caller
 * can tell the user the change was not kept.
 *
 * Loading never throws on bad data: an entry that is missing, not JSON or not valid loads as the
 * default. The bad entry is left in place, not removed: it may be the only copy of the user's
 * setup (written by a newer build, say), and the next save replaces it anyway.
 */
import * as v from 'valibot';
import type { Milli, Setup } from '../domain/types';
import { defaultSetup, parseSetup } from './setup-schema';

/** Proposed goal changes for one plan. Not part of the shared setup. */
export interface Preview {
  /** Proposed monthly goal amount per category ID, in milliunits. */
  amounts: Record<string, Milli>;
  /** Category IDs edited by hand; later suggestion runs leave them alone. */
  handEdited: string[];
  /** Category IDs whose change-list item is ticked off. */
  done: string[];
}

const PreviewSchema = v.object({
  amounts: v.record(v.string(), v.pipe(v.number(), v.safeInteger(), v.minValue(0))),
  handEdited: v.array(v.string()),
  done: v.array(v.string()),
});

const setupKey = (planId: string): string => `bb:setup:${planId}`;
const previewKey = (planId: string): string => `bb:preview:${planId}`;

/** Reads JSON from storage; `undefined` when the entry is missing or not JSON. */
function readJson(storage: Storage, key: string): unknown {
  const raw = storage.getItem(key);
  if (raw === null) return undefined;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    // A corrupt entry loads as the default; the module comment says why it is kept.
    return undefined;
  }
}

/** A preview with no proposed changes. */
export function emptyPreview(): Preview {
  return { amounts: {}, handEdited: [], done: [] };
}

/**
 * The saved setup for `planId`, or {@link defaultSetup} when none is saved, the entry is not a
 * valid setup of this version, or it belongs to another plan.
 */
export function loadSetup(storage: Storage, planId: string): Setup {
  const result = parseSetup(readJson(storage, setupKey(planId)));
  return result.ok && result.value.planId === planId ? result.value : defaultSetup(planId);
}

/** Saves a setup under its own plan ID. */
export function saveSetup(storage: Storage, s: Setup): void {
  storage.setItem(setupKey(s.planId), JSON.stringify(s));
}

/** The saved preview for `planId`, or {@link emptyPreview} when none is saved or it is invalid. */
export function loadPreview(storage: Storage, planId: string): Preview {
  const result = v.safeParse(PreviewSchema, readJson(storage, previewKey(planId)));
  return result.success ? result.output : emptyPreview();
}

/** Saves the preview for `planId`. */
export function savePreview(storage: Storage, planId: string, p: Preview): void {
  storage.setItem(previewKey(planId), JSON.stringify(p));
}
