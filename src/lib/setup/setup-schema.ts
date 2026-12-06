/**
 * The setup schema (spec §5.9): what is saved per plan and shared between devices.
 *
 * Validation matches what the domain functions require (`planningIncome`, `computeSplit`,
 * `suggestForGroup`), so a setup that passes here never makes them throw on a bad value: money and
 * counts are non-negative safe integers, a set-aside is never larger than net pay, weights are
 * non-negative integers, and shares are non-negative integers that total 100.
 *
 * Objects drop keys they do not know. Category IDs `__proto__`, `prototype` and `constructor` are
 * dropped by Valibot's `record`, so stored or shared data cannot reach an object's prototype.
 */
import * as v from 'valibot';
import { DEFAULT_SHARES, DEFAULT_WEIGHTS, type Setup } from '../domain/types';
import type { Result } from '../result';

/** The only schema version this build reads and writes. */
export const SETUP_VERSION = 1;

/**
 * Why setup data was rejected.
 *
 * - `corrupt`: not readable at all (bad encoding, bad compression, or not JSON).
 * - `unsupported_version`: readable, but written with a schema version this build does not know.
 * - `invalid`: the right version, but a field is missing or out of range.
 */
export type SetupError = 'corrupt' | 'unsupported_version' | 'invalid';

const MilliSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(0));
const CountSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(0));
const TierSchema = v.picklist(['S', 'A', 'B', 'C', 'D']);

const CategorySetupSchema = v.object({
  tag: v.optional(v.picklist(['need', 'want', 'savings', 'excluded'])),
  tier: TierSchema,
  locked: v.boolean(),
  minimumPerPeriod: MilliSchema,
  planningMonthly: v.optional(MilliSchema),
});

const IncomeSourceSchema = v.pipe(
  v.object({
    id: v.string(),
    name: v.string(),
    netPerPaycheck: MilliSchema,
    paychecksPerYear: CountSchema,
    smoothingSetAsidePerPaycheck: MilliSchema,
    retirementPerPaycheck: MilliSchema,
  }),
  v.check(
    (s) => s.smoothingSetAsidePerPaycheck <= s.netPerPaycheck,
    'set-aside is larger than net pay',
  ),
);

const ShareSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(0), v.maxValue(100));

/** Validates a version-1 setup. Prefer {@link parseSetup}, which also reports the version. */
export const SetupSchema: v.GenericSchema<unknown, Setup> = v.object({
  version: v.literal(SETUP_VERSION),
  planId: v.pipe(v.string(), v.minLength(1)),
  categories: v.record(v.string(), CategorySetupSchema),
  incomeSources: v.array(IncomeSourceSchema),
  weights: v.object({
    S: CountSchema,
    A: CountSchema,
    B: CountSchema,
    C: CountSchema,
    D: CountSchema,
  }),
  shares: v.pipe(
    v.object({ need: ShareSchema, want: ShareSchema, savings: ShareSchema }),
    v.check((s) => s.need + s.want + s.savings === 100, 'shares must total 100'),
  ),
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
  };
}

/**
 * Checks parsed JSON against the setup schema.
 *
 * An object whose `version` is present but is not {@link SETUP_VERSION} is
 * `unsupported_version`, so a newer device's setup gets a clear message rather than a list of
 * field errors. Anything else that fails, including no `version`, is `invalid`.
 */
export function parseSetup(input: unknown): Result<Setup, SetupError> {
  if (
    typeof input === 'object' &&
    input !== null &&
    'version' in input &&
    input.version !== SETUP_VERSION
  ) {
    return { ok: false, error: 'unsupported_version' };
  }
  const result = v.safeParse(SetupSchema, input);
  return result.success ? { ok: true, value: result.output } : { ok: false, error: 'invalid' };
}
