/**
 * Shared domain types. Types and shared constants only; logic lives in sibling modules.
 */

declare const milliBrand: unique symbol;

/**
 * Money as integer milliunits (1000 = one currency unit), as YNAB returns it. The brand exists
 * only in types: it stops a plain number, such as dollars, cents or a percent, from passing as
 * milliunits. Make one with `milli()` in `money.ts` or read one through a schema (ADR 0015).
 * A `Milli` is a whole number but not always a safe integer: a total of YNAB amounts can pass the
 * range, so code that needs a safe integer still checks.
 */
export type Milli = number & { readonly [milliBrand]: true };

/**
 * The three 50/30/20 groups, in the order the app shows them. The order also breaks ties when
 * `split.ts` divides income (a milliunit left in a tie goes to the earlier group), so a reorder
 * can move one.
 */
export const GROUPS = Object.freeze(['need', 'want', 'savings'] as const);

/** A 50/30/20 group. */
export type Group = (typeof GROUPS)[number];

/** Each group's name as the app shows it. */
export const GROUP_LABELS: Readonly<Record<Group, string>> = Object.freeze({
  need: 'Needs',
  want: 'Wants',
  savings: 'Savings',
});

/** What a category is tagged as. `excluded` categories stay out of the percentages. */
export type Tag = Group | 'excluded';

/** Each tag's name as the app shows it. */
export const TAG_LABELS: Readonly<Record<Tag, string>> = Object.freeze({
  ...GROUP_LABELS,
  excluded: 'Excluded',
});

/**
 * The flexibility tiers, from the one that changes least to the one that changes most.
 * `boostWeights` mirrors the weights by position in this list, so a new order can change the
 * suggested amounts.
 */
export const TIERS = Object.freeze(['S', 'A', 'B', 'C', 'D'] as const);

/** Flexibility tier: S changes least, D changes most. */
export type Tier = (typeof TIERS)[number];

/** Suggestion weight per tier. */
export type TierWeights = Record<Tier, number>;

/** The user's settings for one YNAB category. */
export interface CategorySetup {
  /** Absent means the category is untagged. */
  tag?: Tag;
  tier: Tier;
  /** Locked goals are never changed by suggestions. */
  locked: boolean;
  /** Lowest amount a suggestion may cut to, in the goal's own period. */
  minimumPerPeriod: Milli;
  /** Monthly amount to plan with for target-balance goals that have no natural rate. */
  planningMonthly?: Milli;
  /** Present while the user has not ranked the item. `tier` is then `B` (ADR 0018). */
  unranked?: true;
}

/**
 * A goal as the user sets it in YNAB, for a goal suggestions can change: a repeating goal's
 * amount and cadence, or a dated goal's target total and date. Funding progress is left out, so a
 * proposal means the same thing whenever it is read.
 */
export type GoalProposal =
  | { kind: 'repeating'; amount: Milli; unit: 'week' | 'month' | 'year'; every: number }
  | { kind: 'dated'; target: Milli; targetDate: string };

/** One source of household income. */
export interface IncomeSource {
  id: string;
  name: string;
  netPerPaycheck: Milli;
  paychecksPerYear: number;
  /** Subtracted from income: set aside now and spent later (for example summer pay). */
  smoothingSetAsidePerPaycheck: Milli;
  /** Added to income and counted as locked savings: taken out before the paycheck. */
  retirementPerPaycheck: Milli;
}

/** Target share per group, in percent. The values sum to 100. */
export type TargetShares = Record<Group, number>;

/** Everything the user configures for one plan; shared between devices. */
export interface Setup {
  version: 1;
  planId: string;
  /** Keyed by YNAB category ID. */
  categories: Record<string, CategorySetup>;
  incomeSources: IncomeSource[];
  weights: TierWeights;
  shares: TargetShares;
  /**
   * Proposed goals are rounded to a whole number of this many milliunits (spec §5.7). Stored and
   * shared data may leave it out (it was added within version 1); the setup schema then fills in
   * {@link DEFAULT_ROUNDING_UNIT}, so a parsed setup always has it.
   */
  roundingUnit: RoundingUnit;
}

/** The only rounding units the setup schema allows, in milliunits: $0.01, $1, $5 and $10. */
export const ROUNDING_UNITS = [10, 1000, 5000, 10_000] as const;

/** A rounding unit Settings offers. */
export type RoundingUnit = (typeof ROUNDING_UNITS)[number];

/** Whole currency units (spec §5.7). */
export const DEFAULT_ROUNDING_UNIT: RoundingUnit = 1000;

/** Default tier weights: each tier is twice as flexible as the one before. */
export const DEFAULT_WEIGHTS: Readonly<TierWeights> = Object.freeze({
  S: 1,
  A: 2,
  B: 4,
  C: 8,
  D: 16,
});

/** The 50/30/20 rule. */
export const DEFAULT_SHARES: Readonly<TargetShares> = Object.freeze({
  need: 50,
  want: 30,
  savings: 20,
});
