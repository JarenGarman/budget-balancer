import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import fixture from '../../../tests/fixtures/categories.json';
import {
  CategoriesResponseSchema,
  PlansResponseSchema,
  YnabCategorySchema,
  type YnabCategory,
} from './schemas';

/** A fresh, valid category to mutate per test. */
function validCategory(): Record<string, unknown> {
  return {
    id: 'c1',
    category_group_id: 'g1',
    category_group_name: 'Bills',
    name: 'Rent',
    hidden: false,
    internal: false,
    deleted: false,
    budgeted: 1500000,
    activity: -1500000,
    balance: 0,
    goal_type: 'NEED',
    goal_target: 1500000,
    goal_target_date: '2026-12-01',
    goal_cadence: 1,
    goal_cadence_frequency: 1,
    goal_months_to_budget: 1,
    goal_overall_funded: 1500000,
    goal_overall_left: 0,
    goal_snoozed_at: null,
  };
}

/** A shallow copy of `object` without `keys`, to simulate fields YNAB leaves out. */
function without(object: Record<string, unknown>, ...keys: string[]): Record<string, unknown> {
  return Object.fromEntries(Object.entries(object).filter(([key]) => !keys.includes(key)));
}

function issuePaths(result: { issues?: readonly v.BaseIssue<unknown>[] | undefined }): string[] {
  return (result.issues ?? []).map((issue) => v.getDotPath(issue) ?? '');
}

function allCategories(): YnabCategory[] {
  return v
    .parse(CategoriesResponseSchema, fixture)
    .data.category_groups.flatMap((group) => group.categories);
}

describe('CategoriesResponseSchema', () => {
  it('parses the fixture', () => {
    const result = v.safeParse(CategoriesResponseSchema, fixture);
    expect(result.issues).toBeUndefined();
    expect(result.success).toBe(true);
  });

  it('covers every goal type and cadence the design converts', () => {
    const categories = allCategories();
    const goalTypes = new Set(categories.map((c) => c.goal_type));
    expect(goalTypes).toEqual(new Set(['TB', 'TBD', 'MF', 'NEED', 'DEBT', null]));
    const cadences = new Set(categories.map((c) => c.goal_cadence));
    for (const cadence of [0, 1, 2, 4, 13, 14]) {
      expect(cadences).toContain(cadence);
    }
    expect(categories.some((c) => c.goal_cadence === 1 && c.goal_cadence_frequency === 2)).toBe(
      true,
    );
    expect(categories.some((c) => c.goal_cadence === 2 && c.goal_cadence_frequency === 2)).toBe(
      true,
    );
  });

  it('keeps the categories the app must skip so it can recognise them', () => {
    const parsed = v.parse(CategoriesResponseSchema, fixture);
    const categories = allCategories();
    expect(categories.some((c) => c.hidden)).toBe(true);
    expect(categories.some((c) => c.deleted)).toBe(true);
    expect(categories.find((c) => c.name === 'Inflow: Ready to Assign')?.internal).toBe(true);
    expect(parsed.data.category_groups.map((g) => g.name)).toContain('Credit Card Payments');
    expect(parsed.data.category_groups.some((g) => g.hidden)).toBe(true);
  });

  it('keeps the snooze time of a snoozed goal', () => {
    expect(allCategories().find((c) => c.goal_snoozed_at !== null)?.goal_snoozed_at).toBe(
      '2026-11-28T17:04:12.000Z',
    );
  });

  /** A response with one visible group holding `categories`. */
  function oneGroup(categories: unknown[]): unknown {
    return {
      data: {
        category_groups: [
          { id: 'g1', name: 'Bills', hidden: false, internal: false, deleted: false, categories },
        ],
      },
    };
  }

  it.each([
    ['missing', undefined],
    ['not a boolean', 'yes'],
  ])('parses a group whose own internal flag is %s, and drops the flag', (_label, internal) => {
    // The app ignores a group's `internal` flag (issue #60), so it must not fail the call.
    const group = {
      id: 'g1',
      name: 'Bills',
      hidden: false,
      internal,
      deleted: false,
      categories: [],
    };
    const result = v.safeParse(CategoriesResponseSchema, { data: { category_groups: [group] } });
    expect(result.issues).toBeUndefined();
    if (!result.success) throw new Error('expected the group to parse');
    expect(result.output.data.category_groups[0]).not.toHaveProperty('internal');
  });

  it('skips a bad category and keeps the good ones in its group', () => {
    const bad = { ...validCategory(), id: 'c2', name: 'Groceries', goal_type: 'XYZ' };
    const parsed = v.parse(CategoriesResponseSchema, oneGroup([validCategory(), bad]));

    const group = parsed.data.category_groups[0];
    expect(group?.categories.map((c) => c.id)).toEqual(['c1']);
    expect(group?.skipped).toEqual([
      { id: 'c2', name: 'Groceries', field: 'goal_type', ignorable: false },
    ]);
  });

  it('records no name for a skipped category whose name is not text', () => {
    const parsed = v.parse(CategoriesResponseSchema, oneGroup([{ ...validCategory(), name: 42 }]));
    expect(parsed.data.category_groups[0]?.skipped).toEqual([
      { id: 'c1', name: null, field: 'name', ignorable: false },
    ]);
  });

  it('records no name for a skipped category that is not an object', () => {
    const parsed = v.parse(CategoriesResponseSchema, oneGroup([null]));
    expect(parsed.data.category_groups[0]?.skipped).toEqual([
      { id: null, name: null, field: null, ignorable: false },
    ]);
  });

  it.each(['hidden', 'deleted', 'internal'])(
    'marks a skipped category as ignorable when its raw %s flag is true',
    (flag) => {
      const bad = { ...validCategory(), budgeted: 1.5, [flag]: true };
      const parsed = v.parse(CategoriesResponseSchema, oneGroup([bad]));
      expect(parsed.data.category_groups[0]?.skipped).toEqual([
        { id: 'c1', name: 'Rent', field: 'budgeted', ignorable: true },
      ]);
    },
  );

  it('does not treat a non-boolean flag as true', () => {
    const bad = { ...validCategory(), hidden: 'yes' };
    const parsed = v.parse(CategoriesResponseSchema, oneGroup([bad]));
    expect(parsed.data.category_groups[0]?.skipped).toEqual([
      { id: 'c1', name: 'Rent', field: 'hidden', ignorable: false },
    ]);
  });

  it.each(['', '   '])('records no name for a skipped category named %o', (name) => {
    const bad = { ...validCategory(), name, budgeted: 1.5 };
    const parsed = v.parse(CategoriesResponseSchema, oneGroup([bad]));
    expect(parsed.data.category_groups[0]?.skipped[0]?.name).toBeNull();
  });

  it('records no id for a skipped category whose id is not text', () => {
    const parsed = v.parse(CategoriesResponseSchema, oneGroup([{ ...validCategory(), id: 7 }]));
    expect(parsed.data.category_groups[0]?.skipped).toEqual([
      { id: null, name: 'Rent', field: 'id', ignorable: false },
    ]);
  });

  it('gives the path of a nested field without its value', () => {
    const parsed = v.parse(
      CategoriesResponseSchema,
      oneGroup([without(validCategory(), 'budgeted')]),
    );
    const skipped = parsed.data.category_groups[0]?.skipped[0];
    expect(skipped?.field).toBe('budgeted');
    expect(JSON.stringify(skipped)).not.toContain('1500000');
  });

  it('skips nothing in the fixture', () => {
    const parsed = v.parse(CategoriesResponseSchema, fixture);
    expect(parsed.data.category_groups.flatMap((g) => g.skipped)).toEqual([]);
  });

  it('rejects a group whose categories are not a list', () => {
    const result = v.safeParse(CategoriesResponseSchema, {
      data: {
        category_groups: [
          {
            id: 'g1',
            name: 'Bills',
            hidden: false,
            internal: false,
            deleted: false,
            categories: {},
          },
        ],
      },
    });
    expect(result.success).toBe(false);
    expect(issuePaths(result)).toContain('data.category_groups.0.categories');
  });

  it('rejects a bad group even when its categories are valid', () => {
    const result = v.safeParse(CategoriesResponseSchema, {
      data: {
        category_groups: [
          {
            id: 'g1',
            hidden: false,
            internal: false,
            deleted: false,
            categories: [validCategory()],
          },
        ],
      },
    });
    expect(result.success).toBe(false);
    expect(issuePaths(result)).toContain('data.category_groups.0.name');
  });

  it('drops fields the app does not use', () => {
    const parsed = v.parse(CategoriesResponseSchema, fixture);
    expect(parsed.data).not.toHaveProperty('server_knowledge');
    const rent = allCategories().find((c) => c.id === '00000000-0000-4000-8000-000000000301');
    expect(rent).toBeDefined();
    expect(rent).not.toHaveProperty('activity');
    expect(rent).not.toHaveProperty('budgeted_formatted');
    expect(rent).not.toHaveProperty('note');
  });

  it('rejects a group without categories', () => {
    const result = v.safeParse(CategoriesResponseSchema, {
      data: {
        category_groups: [
          { id: 'g1', name: 'Bills', hidden: false, internal: false, deleted: false },
        ],
      },
    });
    expect(result.success).toBe(false);
    expect(issuePaths(result)).toContain('data.category_groups.0.categories');
  });

  it('rejects a response without data', () => {
    expect(v.safeParse(CategoriesResponseSchema, { category_groups: [] }).success).toBe(false);
  });
});

describe('YnabCategorySchema', () => {
  it('accepts a valid category', () => {
    expect(v.safeParse(YnabCategorySchema, validCategory()).success).toBe(true);
  });

  it('rejects an unknown goal type with an issue at goal_type', () => {
    const result = v.safeParse(YnabCategorySchema, { ...validCategory(), goal_type: 'XYZ' });
    expect(result.success).toBe(false);
    expect(issuePaths(result)).toContain('goal_type');
  });

  it('rejects a category without an id', () => {
    const result = v.safeParse(YnabCategorySchema, without(validCategory(), 'id'));
    expect(result.success).toBe(false);
    expect(issuePaths(result)).toContain('id');
  });

  it.each([
    ['budgeted', 1.5],
    ['budgeted', '1500'],
    ['goal_target', 0.1],
    ['goal_overall_left', Number.MAX_SAFE_INTEGER + 2],
  ])('rejects %s = %s because milliunits are safe integers', (field, value) => {
    const result = v.safeParse(YnabCategorySchema, { ...validCategory(), [field]: value });
    expect(result.success).toBe(false);
    expect(issuePaths(result)).toContain(field);
  });

  it.each([
    ['goal_cadence', -1],
    ['goal_cadence', 15],
    ['goal_cadence', 1.5],
    ['goal_cadence_frequency', 1.5],
    ['goal_months_to_budget', -1],
    ['goal_months_to_budget', 1.5],
  ])('rejects %s = %s as out of range', (field, value) => {
    const result = v.safeParse(YnabCategorySchema, { ...validCategory(), [field]: value });
    expect(result.success).toBe(false);
    expect(issuePaths(result)).toContain(field);
  });

  it.each([
    ['goal_cadence', 0],
    ['goal_cadence', 14],
    // The spec sets no bound, and ignores the frequency for cadences 3–12 and 14.
    ['goal_cadence_frequency', 0],
    ['goal_cadence_frequency', 1],
    // The last month of a goal period.
    ['goal_months_to_budget', 0],
    ['budgeted', Number.MAX_SAFE_INTEGER],
    // Money moved out of a category this month.
    ['budgeted', -250000],
    ['goal_overall_left', -1000],
  ])('accepts %s = %s', (field, value) => {
    const result = v.safeParse(YnabCategorySchema, { ...validCategory(), [field]: value });
    expect(result.issues).toBeUndefined();
    expect(result.output).toMatchObject({ [field]: value });
  });

  it.each([
    ['goal_target_date', '2026-13-01'],
    ['goal_target_date', '2026-12-01T00:00:00Z'],
    ['goal_snoozed_at', 'yesterday'],
  ])('rejects %s = %s as a malformed date', (field, value) => {
    const result = v.safeParse(YnabCategorySchema, { ...validCategory(), [field]: value });
    expect(result.success).toBe(false);
    expect(issuePaths(result)).toContain(field);
  });

  it('turns absent goal fields into null', () => {
    const goalFields = [
      'goal_type',
      'goal_target',
      'goal_target_date',
      'goal_cadence',
      'goal_cadence_frequency',
      'goal_months_to_budget',
      'goal_overall_funded',
      'goal_overall_left',
      'goal_snoozed_at',
    ];
    const parsed = v.parse(YnabCategorySchema, without(validCategory(), ...goalFields));
    expect(parsed).toMatchObject({
      goal_type: null,
      goal_target: null,
      goal_target_date: null,
      goal_cadence: null,
      goal_cadence_frequency: null,
      goal_months_to_budget: null,
      goal_overall_funded: null,
      goal_overall_left: null,
      goal_snoozed_at: null,
    });
  });

  it('allows the optional category_group_name to be absent', () => {
    const parsed = v.parse(YnabCategorySchema, without(validCategory(), 'category_group_name'));
    expect(parsed.category_group_name).toBeUndefined();
  });
});

describe('PlansResponseSchema', () => {
  const plan = {
    id: '00000000-0000-4000-8000-00000000aaaa',
    name: 'Household',
    last_modified_on: '2026-12-04T21:15:00.123Z',
    first_month: '2024-01-01',
  };

  it('parses a list of plans and drops unused fields', () => {
    const parsed = v.parse(PlansResponseSchema, {
      data: { plans: [plan], default_plan: null },
    });
    expect(parsed).toEqual({
      data: {
        plans: [
          {
            id: plan.id,
            name: 'Household',
            last_modified_on: '2026-12-04T21:15:00.123Z',
          },
        ],
      },
    });
  });

  it('turns an absent or null last_modified_on into null', () => {
    const parsed = v.parse(PlansResponseSchema, {
      data: { plans: [without(plan, 'last_modified_on'), { ...plan, last_modified_on: null }] },
    });
    expect(parsed.data.plans.map((p) => p.last_modified_on)).toEqual([null, null]);
  });

  it('rejects a plan without a name', () => {
    const result = v.safeParse(PlansResponseSchema, {
      data: { plans: [without(plan, 'name')] },
    });
    expect(result.success).toBe(false);
    expect(result.issues?.map((issue) => v.getDotPath(issue))).toContain('data.plans.0.name');
  });

  it('rejects a malformed last_modified_on', () => {
    const result = v.safeParse(PlansResponseSchema, {
      data: { plans: [{ ...plan, last_modified_on: 'last week' }] },
    });
    expect(result.success).toBe(false);
    expect(issuePaths(result)).toContain('data.plans.0.last_modified_on');
  });
});
