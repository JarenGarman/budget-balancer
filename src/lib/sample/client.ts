/** The sample plan as YNAB would send it (ADR 0025). */
import * as v from 'valibot';
import type { YnabClient } from '../ynab/client';
import { CategoriesResponseSchema, type YnabCategory } from '../ynab/schemas';
import samplePlan from './sample-plan.json' with { type: 'json' };

/** The ID of the sample plan. It is not the ID of a plan in YNAB. */
export const SAMPLE_PLAN_ID = '11111111-1111-4111-8111-111111111111';

/**
 * A client that answers from the sample plan, which is part of the app. It sends no request.
 *
 * The plan in the file is fixed in January 2027. The client moves the date of each goal, so that the number
 * of months until that date is always the same. Thus the amounts of the tutorial stay correct.
 *
 * @param now - The current time in epoch milliseconds.
 */
export function createSampleClient(now: () => number): YnabClient {
  return {
    listPlans: () =>
      Promise.resolve({
        ok: true,
        value: [{ id: SAMPLE_PLAN_ID, name: 'Household', last_modified_on: null }],
      }),
    listCategories: () => {
      const groups = v.parse(CategoriesResponseSchema, samplePlan).data.category_groups;
      return Promise.resolve({
        ok: true,
        value: {
          categories: groups.flatMap((g) => g.categories).map((c) => withDateFrom(c, now())),
          skipped: groups.flatMap((g) => g.skipped),
        },
      });
    },
  };
}

/** The category with the date of its goal counted from the current month. */
function withDateFrom(category: YnabCategory, now: number): YnabCategory {
  const { goal_target_date: date, goal_months_to_budget: months } = category;
  if (date === null || months === null) return category;
  // The number of months includes the current month (see `YnabCategorySchema`).
  return { ...category, goal_target_date: firstOfMonth(now, months - 1) };
}

/** The first day of the month that is `later` months after the month of `now`, in UTC as in YNAB. */
function firstOfMonth(now: number, later: number): string {
  const today = new Date(now);
  const first = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + later, 1));
  return first.toISOString().slice(0, 10);
}
