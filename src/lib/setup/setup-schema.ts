/**
 * The setup schema (spec §5.9): what is saved per plan and shared between devices.
 *
 * Validation matches what the domain functions require (`planningIncome`, `computeSplit`,
 * `suggestForGroup`): money and counts are non-negative integers, a set-aside is never larger
 * than net pay, and shares are non-negative integers that total 100. Each value also has an upper
 * bound far above any real household's, so the totals those functions build stay exact: income is
 * checked with `planningIncome` itself, and weights and amounts stay safe in any plan of fewer
 * than 90,000 categories. A setup that passes here therefore never makes them throw.
 *
 * The rounding unit must be one of `ROUNDING_UNITS`; a setup without one (saved before it was a
 * setting, still version 1) is given `DEFAULT_ROUNDING_UNIT`.
 *
 * A category's `unranked` mark was also added within version 1 (ADR 0018). A category without the
 * mark counts as ranked.
 *
 * Objects drop keys they do not know. Category IDs `__proto__`, `prototype` and `constructor` are
 * dropped by Valibot's `record`, so stored or shared data cannot reach an object's prototype.
 */
import * as v from 'valibot';
import { planningIncome } from '../domain/income';
import {
  DEFAULT_ROUNDING_UNIT,
  DEFAULT_SHARES,
  DEFAULT_WEIGHTS,
  GROUPS,
  ROUNDING_UNITS,
  TIERS,
  type IncomeSource,
  type Setup,
} from '../domain/types';
import { milli } from '../money';
import type { Result } from '../result';

/** The only schema version this build reads and writes. */
export const SETUP_VERSION = 1;

/**
 * Why setup data was rejected.
 *
 * - `corrupt`: not readable at all (bad encoding, bad compression, too large once inflated, not
 *   UTF-8, or not JSON).
 * - `unsupported_version`: readable, but written by a newer build (a higher schema version).
 * - `invalid`: anything else that fails: not an object, a missing or malformed version, or a
 *   field that is missing or out of range.
 */
export type SetupError = 'corrupt' | 'unsupported_version' | 'invalid';

/** Largest amount in milliunits: 100 million currency units. */
export const MAX_MILLI = milli(100_000_000_000);
/** Largest paycheck count per year: one a day. */
export const MAX_PAYCHECKS_PER_YEAR = 366;
/** Largest tier weight. */
export const MAX_WEIGHT = 1_000_000;

const boundedInteger = (max: number) =>
  v.pipe(v.number(), v.safeInteger(), v.minValue(0), v.maxValue(max));
/**
 * An amount in milliunits, typed as `Milli` once its bounds pass (ADR 0015). `v.transform(milli)`
 * stays after the integer check, so a bad amount fails the parse rather than throwing out of it.
 */
export const MilliSchema = v.pipe(boundedInteger(MAX_MILLI), v.transform(milli));
const WeightSchema = boundedInteger(MAX_WEIGHT);
const TierSchema = v.picklist(TIERS);

const CategorySetupSchema = v.object({
  tag: v.optional(v.picklist([...GROUPS, 'excluded'])),
  tier: TierSchema,
  locked: v.boolean(),
  minimumPerPeriod: MilliSchema,
  planningMonthly: v.optional(MilliSchema),
  unranked: v.optional(v.literal(true)),
});

const IncomeSourceSchema = v.pipe(
  v.object({
    id: v.pipe(v.string(), v.minLength(1)),
    name: v.string(),
    netPerPaycheck: MilliSchema,
    paychecksPerYear: boundedInteger(MAX_PAYCHECKS_PER_YEAR),
    smoothingSetAsidePerPaycheck: MilliSchema,
    retirementPerPaycheck: MilliSchema,
  }),
  v.check(
    (s) => s.smoothingSetAsidePerPaycheck <= s.netPerPaycheck,
    'set-aside is larger than net pay',
  ),
);

/** Whether `planningIncome` can sum the sources without leaving the safe integer range. */
function incomeIsExact(sources: readonly IncomeSource[]): boolean {
  try {
    planningIncome(sources);
    return true;
  } catch (e) {
    // Per-source values are already checked, so a RangeError here means a total overflowed.
    if (e instanceof RangeError) return false;
    throw e;
  }
}

const IncomeSourcesSchema = v.pipe(
  v.array(IncomeSourceSchema),
  // The income editor keys its rows by id, as `suggestForGroup` does its items.
  v.check((list) => new Set(list.map((s) => s.id)).size === list.length, 'ids must be unique'),
  v.check((list) => incomeIsExact(list), 'income totals past the safe integer range'),
);

const ShareSchema = boundedInteger(100);

/**
 * Validates a version-1 setup. Prefer {@link parseSetup}, which tells a newer version apart from
 * invalid data.
 */
export const SetupSchema: v.GenericSchema<unknown, Setup> = v.object({
  version: v.literal(SETUP_VERSION),
  planId: v.pipe(v.string(), v.minLength(1)),
  categories: v.record(v.string(), CategorySetupSchema),
  incomeSources: IncomeSourcesSchema,
  weights: v.object({
    S: WeightSchema,
    A: WeightSchema,
    B: WeightSchema,
    C: WeightSchema,
    D: WeightSchema,
  }),
  shares: v.pipe(
    v.object({ need: ShareSchema, want: ShareSchema, savings: ShareSchema }),
    v.check((s) => s.need + s.want + s.savings === 100, 'shares must total 100'),
  ),
  // Optional on input only: setups saved before the setting existed get whole dollars.
  roundingUnit: v.optional(v.picklist(ROUNDING_UNITS), DEFAULT_ROUNDING_UNIT),
});

/** An empty setup for a plan: nothing tagged, no income, default weights and 50/30/20 shares. */
export function defaultSetup(planId: string): Setup {
  return {
    version: SETUP_VERSION,
    planId,
    categories: {},
    incomeSources: [],
    weights: { ...DEFAULT_WEIGHTS },
    shares: { ...DEFAULT_SHARES },
    roundingUnit: DEFAULT_ROUNDING_UNIT,
  };
}

/**
 * Checks parsed JSON against the setup schema. Never returns `corrupt`: the JSON has already been
 * read.
 *
 * An object whose `version` is a whole number above {@link SETUP_VERSION} is
 * `unsupported_version`: a newer build wrote it, and updating the app is the fix. Anything else
 * that fails, including a missing or malformed `version`, is `invalid`.
 */
export function parseSetup(input: unknown): Result<Setup, SetupError> {
  if (
    typeof input === 'object' &&
    input !== null &&
    'version' in input &&
    typeof input.version === 'number' &&
    Number.isInteger(input.version) &&
    input.version > SETUP_VERSION
  ) {
    return { ok: false, error: 'unsupported_version' };
  }
  const result = v.safeParse(SetupSchema, input);
  return result.success ? { ok: true, value: result.output } : { ok: false, error: 'invalid' };
}

/**
 * Checks `value` against `schema` and returns the parsed output, which has only the schema's
 * fields, so nothing extra (such as a token) is ever written or shared.
 *
 * @throws RangeError naming the paths of the invalid fields, never their values (they may be
 * amounts).
 */
export function validOrThrow<T>(
  schema: v.GenericSchema<unknown, T>,
  value: unknown,
  what: string,
): T {
  const result = v.safeParse(schema, value);
  if (result.success) return result.output;
  const paths = result.issues.map((i) => v.getDotPath(i) ?? '(root)');
  throw new RangeError(`${what} is not valid at ${[...new Set(paths)].join(', ')}`);
}

/**
 * The setup as JSON, for storage, a share link or a file.
 *
 * @param space - Indentation for `JSON.stringify`; omit for compact JSON.
 * @throws RangeError if `s` is not a valid setup, so an invalid setup is caught when it is
 * written rather than when it is next read.
 */
export function setupToJson(s: Setup, space?: number): string {
  return JSON.stringify(validOrThrow(SetupSchema, s, 'setup'), null, space);
}
