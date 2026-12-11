/**
 * Valibot schemas for the YNAB API responses the app reads.
 *
 * Checked against the YNAB API OpenAPI spec v1.95.0 (https://api.ynab.com/papi/open_api_spec.yaml,
 * 2026-12-05): `GET /plans` and `GET /plans/{plan_id}/categories`.
 *
 * Objects use `v.object`, so fields YNAB adds or the app does not use are dropped rather than
 * rejected. Optional plan and goal fields accept a value, `null` or no key, and parse to `null`
 * when there is no value, so callers deal with one "no value" case. `category_group_name` is the
 * exception: it stays `undefined` when absent (filter on the category's own flags and its group,
 * not on it).
 *
 * Categories are validated one at a time: a category that fails {@link YnabCategorySchema} is left
 * out of its group's `categories` and recorded in its `skipped`, so one malformed category does not
 * fail the whole plan. Anything outside a category (the envelope, a group's own fields) still
 * fails the parse.
 *
 * Bounds are only those the spec states, plus `goal_months_to_budget >= 0`, which a count of
 * months left cannot break. Code that divides by a goal field checks it there.
 */
import * as v from 'valibot';
import { milli } from '../money';

/**
 * An amount in milliunits. Must be a safe integer so integer arithmetic stays exact; then typed
 * as `Milli` (ADR 0015).
 */
// `v.transform(milli)` stays after the integer check, so a bad amount fails the parse rather than
// throwing out of it.
const MilliSchema = v.pipe(v.number(), v.safeInteger(), v.transform(milli));

/** A date such as `2027-06-30` (OpenAPI `format: date`). */
const DateSchema = v.pipe(v.string(), v.isoDate());

/** A date and time such as `2026-11-28T17:04:12.000Z` (OpenAPI `format: date-time`). */
const DateTimeSchema = v.pipe(v.string(), v.isoTimestamp());

/** One plan (formerly "budget") in the plans list. */
export const PlanSummarySchema = v.object({
  id: v.string(),
  name: v.string(),
  last_modified_on: v.nullish(DateTimeSchema, null),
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
 * YNAB goal types. The spec describes TB (target category balance), TBD (target balance by date),
 * MF (monthly funding) and NEED (plan your spending). DEBT is in its enum without a description.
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
  /** Whether YNAB treats the category as internal ("Inflow: Ready to Assign" is, in practice). */
  internal: v.boolean(),
  deleted: v.boolean(),
  /** Assigned this month, in milliunits. */
  budgeted: MilliSchema,
  goal_type: v.nullish(GoalTypeSchema, null),
  goal_target: v.nullish(MilliSchema, null),
  goal_target_date: v.nullish(DateSchema, null),
  /**
   * 0 = none, 1 = monthly, 2 = weekly, 13 = yearly (each repeats every `goal_cadence_frequency`
   * periods); 3–12 = every 2–11 months, 14 = every 2 years (frequency ignored).
   */
  goal_cadence: v.nullish(v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(14)), null),
  /** Ignored by YNAB for cadences 3–12 and 14, where it may hold any value. */
  goal_cadence_frequency: v.nullish(v.pipe(v.number(), v.integer()), null),
  /** Months left in the current goal period, including this month. */
  goal_months_to_budget: v.nullish(v.pipe(v.number(), v.integer(), v.minValue(0)), null),
  goal_overall_funded: v.nullish(MilliSchema, null),
  goal_overall_left: v.nullish(MilliSchema, null),
  goal_snoozed_at: v.nullish(DateTimeSchema, null),
});
export type YnabCategory = v.InferOutput<typeof YnabCategorySchema>;

/**
 * A category that failed {@link YnabCategorySchema}. It holds no field values but its ID and
 * name, since a failing value may be an amount.
 */
export interface SkippedCategory {
  /** The raw `id` if it is text, else `null`. Lets settings saved for it be kept. */
  readonly id: string | null;
  /**
   * The raw `name` if it is text that is not blank, else `null`. The user's own text: show it,
   * never log it.
   */
  readonly name: string | null;
  /**
   * Where the first problem is, as a dot path inside the category (for example `goal_type`);
   * `null` when the category is not an object. Never holds a value.
   */
  readonly field: string | null;
  /**
   * Whether the raw value has `hidden`, `deleted` or `internal` set to `true`: a category the app
   * would drop even if it were valid, so its loss need not be reported. Keep this in step with the
   * category filter in `budgetCategories` (`client.ts`).
   */
  readonly ignorable: boolean;
}

/**
 * A category group as received, before its categories are checked one by one. YNAB's `internal`
 * flag is left out on purpose: YNAB sets it on ordinary groups, so the app must not filter on it
 * (issue #60), and an odd value must not fail the call.
 */
const RawCategoryGroupSchema = v.object({
  id: v.string(),
  name: v.string(),
  hidden: v.boolean(),
  deleted: v.boolean(),
  categories: v.array(v.unknown()),
});

/** One category group: the categories that parsed, and those that did not. */
export const YnabCategoryGroupSchema = v.pipe(
  RawCategoryGroupSchema,
  v.transform(
    ({
      categories,
      ...group
    }): Omit<v.InferOutput<typeof RawCategoryGroupSchema>, 'categories'> & {
      categories: YnabCategory[];
      skipped: SkippedCategory[];
    } => {
      const parsed: YnabCategory[] = [];
      const skipped: SkippedCategory[] = [];
      for (const raw of categories) {
        const result = v.safeParse(YnabCategorySchema, raw);
        if (result.success) parsed.push(result.output);
        else skipped.push(describeSkipped(raw, result.issues[0]));
      }
      return { ...group, categories: parsed, skipped };
    },
  ),
);
export type YnabCategoryGroup = v.InferOutput<typeof YnabCategoryGroupSchema>;

/** Response of `GET /plans/{plan_id}/categories`. */
export const CategoriesResponseSchema = v.object({
  data: v.object({
    category_groups: v.array(YnabCategoryGroupSchema),
  }),
});
export type CategoriesResponse = v.InferOutput<typeof CategoriesResponseSchema>;

function describeSkipped(raw: unknown, issue: v.BaseIssue<unknown>): SkippedCategory {
  const field = issue.path?.map((item) => String(item.key)).join('.') ?? null;
  if (typeof raw !== 'object' || raw === null) {
    return { id: null, name: null, field, ignorable: false };
  }
  const fields: Record<string, unknown> = Object.fromEntries(Object.entries(raw));
  return {
    id: typeof fields.id === 'string' ? fields.id : null,
    name: typeof fields.name === 'string' && fields.name.trim() !== '' ? fields.name : null,
    field,
    ignorable: fields.hidden === true || fields.deleted === true || fields.internal === true,
  };
}
