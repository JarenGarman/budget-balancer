import * as v from 'valibot';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CategoriesResponseSchema, type YnabCategory } from '../ynab/schemas';
import { createSampleClient, SAMPLE_PLAN_ID } from './client';
import samplePlan from './sample-plan.json';

/** The categories that the client gives at this time. */
async function categoriesAt(now: number): Promise<readonly YnabCategory[]> {
  const result = await createSampleClient(() => now).listCategories(SAMPLE_PLAN_ID);
  if (!result.ok) throw new Error('the sample client failed');
  expect(result.value.skipped).toEqual([]);
  return result.value.categories;
}

const dateOf = (categories: readonly YnabCategory[], name: string) =>
  categories.find((c) => c.name === name)?.goal_target_date;

describe('createSampleClient', () => {
  // YNAB counts months in UTC. In UTC, a test cannot see a client that uses the local month.
  beforeEach(() => {
    vi.stubEnv('TZ', 'America/Los_Angeles');
    expect(new Date(0).getTimezoneOffset()).toBe(480);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('lists one plan, so that the app opens it with no plan picker', async () => {
    const plans = await createSampleClient(() => 0).listPlans();
    expect(plans).toEqual({
      ok: true,
      value: [{ id: SAMPLE_PLAN_ID, name: 'Household', last_modified_on: null }],
    });
  });

  it('gives the plan as it is in the file in January 2027', async () => {
    const groups = v.parse(CategoriesResponseSchema, samplePlan).data.category_groups;
    expect(await categoriesAt(Date.UTC(2027, 0, 15))).toEqual(groups.flatMap((g) => g.categories));
  });

  // The number of months includes the current month, as in YNAB. Thus 6 months from January end in June.
  it.each([
    ['the first moment of a month', Date.UTC(2027, 0, 1), '2027-06-01'],
    ['the last moment of a month', Date.UTC(2027, 1, 1) - 1, '2027-06-01'],
    ['the last day of a long month', Date.UTC(2027, 7, 31), '2028-01-01'],
    ['the end of a year', Date.UTC(2026, 11, 26), '2027-05-01'],
    ['a later year', Date.UTC(2031, 8, 9), '2032-02-01'],
  ])('keeps 6 months until the vacation on %s', async (_, now, date) => {
    const categories = await categoriesAt(now);
    expect(dateOf(categories, 'Summer vacation')).toBe(date);
    expect(categories.find((c) => c.name === 'Summer vacation')?.goal_months_to_budget).toBe(6);
  });

  it('moves the date of each goal that has one, and gives no date to the others', async () => {
    const categories = await categoriesAt(Date.UTC(2028, 0, 1));
    expect(categories.flatMap((c) => (c.goal_target_date === null ? [] : [c.name]))).toEqual([
      'Car insurance',
      'Gifts',
      'Summer vacation',
    ]);
    expect(dateOf(categories, 'Gifts')).toBe('2028-12-01');
  });
});
