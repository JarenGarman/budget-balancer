/**
 * The invented household of the user guide (ADR 0024): Sam and Robin. `src/lib/sample/sample-plan.json`
 * has their plan as YNAB sends it, in January 2027 with nothing assigned yet. This file has the answers
 * that they give in the app.
 */
import { placeIn } from '../../src/lib/domain/board';
import { withCategory } from '../../src/lib/domain/categorize';
import type { Group, IncomeSource, Milli, Setup, Tier } from '../../src/lib/domain/types';
import { milli } from '../../src/lib/money';
import { defaultSetup } from '../../src/lib/setup/setup-schema';
import { SAMPLE_PLAN_ID } from '../../src/lib/sample/client';
import samplePlan from '../../src/lib/sample/sample-plan.json' with { type: 'json' };

/** The answer of `GET /plans`. With one plan, the app opens it and shows no plan picker. */
export const SAMPLE_PLANS = {
  data: {
    plans: [
      { id: SAMPLE_PLAN_ID, name: 'Household', last_modified_on: '2027-01-01T12:00:00.000Z' },
    ],
    default_plan: null,
  },
};

/** The answers for one item of the sample plan. */
export interface SampleItem {
  /** The name of the category in `sample-plan.json`. */
  name: string;
  group: Group;
  /** Where the item goes on its board. Not for a goal that suggestions cannot change. */
  lane?: 'locked' | Tier;
  /** In the goal's own period, as the item panel asks for it. */
  minimumPerPeriod?: Milli;
  /** The monthly amount for a goal that has none in YNAB. */
  planningMonthly?: Milli;
}

/** The items in the order of the sort cards, which is the order that YNAB sends. */
export const SAMPLE_ITEMS: readonly SampleItem[] = [
  { name: 'Rent', group: 'need', lane: 'locked' },
  { name: 'Electric and water', group: 'need', lane: 'A' },
  { name: 'Phone', group: 'need', lane: 'B', minimumPerPeriod: milli(70_000) },
  { name: 'Car payment', group: 'need', lane: 'locked' },
  { name: 'Car insurance', group: 'need', lane: 'locked' },
  { name: 'Groceries', group: 'need', lane: 'C' },
  { name: 'Gas', group: 'need', lane: 'B' },
  { name: 'Dining out', group: 'want', lane: 'D' },
  { name: 'Clothes', group: 'want', lane: 'C' },
  { name: 'Concerts', group: 'want', lane: 'C' },
  { name: 'Hobbies', group: 'want', lane: 'B' },
  { name: 'Streaming', group: 'want', lane: 'S' },
  { name: 'Gifts', group: 'want', lane: 'A' },
  { name: 'Summer vacation', group: 'want', lane: 'A' },
  { name: 'Emergency fund', group: 'savings', planningMonthly: milli(300_000) },
  { name: 'Roth IRA', group: 'savings', lane: 'S' },
  { name: 'Next car', group: 'savings', lane: 'B' },
];

const income = (id: string, name: string, netPerPaycheck: Milli): IncomeSource => ({
  id,
  name,
  netPerPaycheck,
  paychecksPerYear: 24,
  smoothingSetAsidePerPaycheck: milli(0),
  retirementPerPaycheck: milli(0),
});

/** Two paychecks a month each: $6,000 a month in total. */
export const SAMPLE_INCOMES: readonly IncomeSource[] = [
  income('s1', 'Sam', milli(1_800_000)),
  income('s2', 'Robin', milli(1_200_000)),
];

/** The ID of the category with this name in the sample plan. */
export function sampleId(name: string): string {
  const found = samplePlan.data.category_groups
    .flatMap((group): { id: string; name: string }[] => group.categories)
    .find((category) => category.name === name);
  if (found === undefined) throw new Error(`the sample plan has no category ${name}`);
  return found.id;
}

/** The setup that the app saves for these answers. The script of the guide checks this in the app. */
export function sampleSetup(): Setup {
  return SAMPLE_ITEMS.reduce<Setup>(
    (setup, { name, group, lane, minimumPerPeriod, planningMonthly }) =>
      withCategory(setup, sampleId(name), {
        tag: group,
        ...(lane === undefined ? {} : placeIn(lane)),
        minimumPerPeriod,
        planningMonthly,
      }),
    { ...defaultSetup(SAMPLE_PLAN_ID), incomeSources: [...SAMPLE_INCOMES] },
  );
}
