/**
 * The invented household of the user guide (ADR 0024), as the app opens it for a visitor (ADR 0025). The
 * guide prints these goals and splits, so a change to the sample or to the suggestions that moves one of
 * them must fail here first.
 */
import { describe, expect, it } from 'vitest';
import { SAMPLE_ITEMS, sampleSetup } from '../../../tests/fixtures/sample-household';
import { milli } from '../money';
import { createSampleClient, SAMPLE_PLAN_ID } from '../sample/client';
import { emptyPreview } from '../setup/storage';
import { categoryRows, currentSplit } from './categorize';
import { buildChangeList } from './changes';
import { describeGoal } from './goals';
import { planningIncome } from './income';
import { previewRows, suggest } from './preview';
import type { Split } from './split';
import { GROUPS } from './types';

/**
 * Each item with its goal in YNAB, and its goal after the suggestions if that is different. `vacation` is
 * the month of the vacation. Only that depends on the date.
 */
const goalsWith = (
  vacation: string,
): Readonly<Record<string, readonly [now: string, after?: string]>> => ({
  Rent: ['$1,800/month'],
  'Car payment': ['$240/month'],
  'Car insurance': ['$600 every 6 months'],
  'Electric and water': ['$190/month', '$160/month'],
  Phone: ['$100/month', '$70/month'],
  Groceries: ['$150/week', '$122/week'],
  Gas: ['$160/month', '$100/month'],
  'Dining out': ['$560/month', '$466/month'],
  Concerts: ['$240/month', '$193/month'],
  Clothes: ['$280/month', '$233/month'],
  Hobbies: ['$300/month', '$277/month'],
  Streaming: ['$60/month', '$54/month'],
  Gifts: ['$1,200/year', '$1,060/year'],
  'Summer vacation': [`$3,000 by ${vacation}`, `$2,930 by ${vacation}`],
  'Emergency fund': ['$18,000 balance'],
  'Roth IRA': ['$250/month', '$634/month'],
  'Next car': ['$170/month', '$266/month'],
});

const percents = (split: Split) => GROUPS.map((g) => split.groups[g].percent);

describe.each([
  ['January 2027, as in the guide', Date.UTC(2027, 0, 15), 'Jun 2027'],
  ['the end of 2026', Date.UTC(2026, 11, 31), 'May 2027'],
  ['a later year', Date.UTC(2031, 8, 9), 'Feb 2032'],
])('the sample household of the user guide in %s', async (_, now, vacation) => {
  const list = await createSampleClient(() => now).listCategories(SAMPLE_PLAN_ID);
  if (!list.ok) throw new Error('the sample client failed');
  const { categories, skipped } = list.value;
  const setup = sampleSetup();
  const rows = categoryRows(categories, setup);

  it('is a plan that the app can read in full', () => {
    expect(skipped).toEqual([]);
    expect(rows.map((r) => r.name)).toEqual(SAMPLE_ITEMS.map((i) => i.name));
    expect(rows.filter((r) => r.place === 'untagged')).toEqual([]);
  });

  it('starts at 54% Needs, 34% Wants and 12% Savings of $6,000 a month', () => {
    expect(planningIncome(setup.incomeSources).monthly).toBe(6_000_000);
    expect(percents(currentSplit(rows, setup))).toEqual([54, 34, 12]);
  });

  it('gets to 50%, 30% and 20% with the goals that the guide shows', () => {
    const { preview, shortfalls } = suggest(rows, setup, emptyPreview(), milli(setup.roundingUnit));

    expect(shortfalls).toEqual([]);
    expect(percents(currentSplit(previewRows(rows, preview), setup))).toEqual([50, 30, 20]);

    const after = new Map(buildChangeList(rows, preview).map((c) => [c.name, c.to]));
    const goals = rows.map((r) => {
      const to = after.get(r.name);
      return [r.name, to === undefined ? [describeGoal(r.goal)] : [describeGoal(r.goal), to]];
    });
    expect(Object.fromEntries(goals)).toEqual(goalsWith(vacation));
  });
});
