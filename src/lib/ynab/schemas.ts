/**
 * Valibot schemas for the YNAB API responses the app reads.
 *
 * Checked against the YNAB API OpenAPI spec v1.95.0 (https://api.ynab.com/papi/open_api_spec.yaml,
 * 2026-12-05): `GET /plans` and `GET /plans/{plan_id}/categories`.
 *
 * Objects use `v.object`, so fields YNAB adds or the app does not use are dropped rather than
 * rejected. Fields the spec marks optional and nullable parse to `null` when absent, so callers
 * deal with one "no value" case.
 */
import * as v from 'valibot';

/** An amount in milliunits. Must be a safe integer so integer arithmetic stays exact. */
const MilliSchema = v.pipe(v.number(), v.safeInteger());

/** An optional, nullable field; absent becomes `null`. */
function nullable<const T extends v.GenericSchema>(schema: T) {
  return v.optional(v.nullable(schema), null);
}

/** A date such as `2027-06-30` (OpenAPI `format: date`). */
const DateSchema = v.pipe(v.string(), v.isoDate());

/** A date and time such as `2026-11-28T17:04:12.000Z` (OpenAPI `format: date-time`). */
const DateTimeSchema = v.pipe(v.string(), v.isoTimestamp());

/** One plan (formerly "budget") in the plans list. */
export const PlanSummarySchema = v.object({
  id: v.string(),
  name: v.string(),
  last_modified_on: nullable(DateTimeSchema),
});
export type PlanSummary = v.InferOutput<typeof PlanSummarySchema>;

/** Response of `GET /plans`. */
export const PlansResponseSchema = v.object({
  data: v.object({
    plans: v.array(PlanSummarySchema),
  }),
});
export type PlansResponse = v.InferOutput<typeof PlansResponseSchema>;

/**
 * YNAB goal types: TB = target balance, TBD = target balance by date, MF = monthly funding,
 * NEED = plan your spending, DEBT = debt payment.
 */
export const GoalTypeSchema = v.picklist(['TB', 'TBD', 'MF', 'NEED', 'DEBT']);
export type GoalType = v.InferOutput<typeof GoalTypeSchema>;

/** One category. Amounts are for the current plan month (UTC). */
export const YnabCategorySchema = v.object({
  id: v.string(),
  category_group_id: v.string(),
  /** Optional in the spec; the group's own `name` is always present. */
  category_group_name: v.optional(v.string()),
  name: v.string(),
  hidden: v.boolean(),
  /** True for YNAB's own categories, such as "Inflow: Ready to Assign". */
  internal: v.boolean(),
  deleted: v.boolean(),
  /** Assigned this month, in milliunits. */
  budgeted: MilliSchema,
  goal_type: nullable(GoalTypeSchema),
  goal_target: nullable(MilliSchema),
  goal_target_date: nullable(DateSchema),
  /**
   * 0 = none, 1 = monthly, 2 = weekly, 13 = yearly (each repeats every `goal_cadence_frequency`
   * periods); 3–12 = every 2–11 months, 14 = every 2 years (frequency ignored).
   */
  goal_cadence: nullable(v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(14))),
  goal_cadence_frequency: nullable(v.pipe(v.number(), v.integer(), v.minValue(1))),
  /** Months left in the current goal period, including this month. */
  goal_months_to_budget: nullable(v.pipe(v.number(), v.integer(), v.minValue(0))),
  goal_overall_funded: nullable(MilliSchema),
  goal_overall_left: nullable(MilliSchema),
  goal_snoozed_at: nullable(DateTimeSchema),
});
export type YnabCategory = v.InferOutput<typeof YnabCategorySchema>;

/** One category group with its categories. */
export const YnabCategoryGroupSchema = v.object({
  id: v.string(),
  name: v.string(),
  hidden: v.boolean(),
  internal: v.boolean(),
  deleted: v.boolean(),
  categories: v.array(YnabCategorySchema),
});
export type YnabCategoryGroup = v.InferOutput<typeof YnabCategoryGroupSchema>;

/** Response of `GET /plans/{plan_id}/categories`. */
export const CategoriesResponseSchema = v.object({
  data: v.object({
    category_groups: v.array(YnabCategoryGroupSchema),
  }),
});
export type CategoriesResponse = v.InferOutput<typeof CategoriesResponseSchema>;
