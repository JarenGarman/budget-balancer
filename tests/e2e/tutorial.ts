/**
 * The steps of the tutorial in the user guide, with the answers of the invented household. The e2e tests and
 * the script of the images (ADR 0024) both do them.
 */
import type { Locator, Page } from '@playwright/test';
import { SAMPLE_INCOMES, SAMPLE_ITEMS } from '../fixtures/sample-household';
import { answerCard, expect, openItem, sortCard, type Answer } from './fixtures';

const ANSWERS = { need: 'Need', want: 'Want', savings: 'Savings' } as const satisfies Record<
  string,
  Answer
>;

/** An amount as a user types it: `1800` for 1,800,000 milliunits. */
const dollars = (milliunits: number): string => String(milliunits / 1000);

/** A moment in the steps at which the guide has an image. */
export type Moment = 'sort-card' | 'needs-board' | 'income' | 'result';

/** Goes from the first card to the split: steps 2 to 5 of the tutorial. */
export async function sortRankAndAddIncome(
  page: Page,
  at: (moment: Moment) => Promise<void> = () => Promise.resolve(),
): Promise<void> {
  for (const { name, group } of SAMPLE_ITEMS) {
    await expect(sortCard(page).getByRole('heading', { name, exact: true })).toBeFocused();
    if (name === 'Groceries') await at('sort-card');
    await answerCard(page, ANSWERS[group]);
  }

  const board = page.getByRole('region', { name: 'Rank items' });
  for (const [group, next] of [
    ['need', 'Next: Wants'],
    ['want', 'Next: Savings'],
    ['savings', 'Next: Income'],
  ] as const) {
    for (const { name, lane } of SAMPLE_ITEMS.filter((item) => item.group === group)) {
      if (lane === undefined) continue;
      // The board selects the next item by itself.
      await expect(board.getByRole('heading', { name, exact: true })).toBeVisible();
      const place = lane === 'locked' ? `Lock ${name}` : `Tier ${lane} for ${name}`;
      await board.getByRole('button', { name: place, exact: true }).click();
      if (name === 'Rent') {
        await expect(board.getByRole('heading', { name: 'Electric and water' })).toBeVisible();
        await at('needs-board');
      }
    }
    await expect(board.getByRole('heading', { name: 'All ranked' })).toBeFocused();
    if (group === 'savings') {
      const amount = board.getByRole('textbox', { name: 'Planning amount for Emergency fund' });
      await amount.fill('300');
    }
    await board.getByRole('button', { name: next, exact: true }).click();
  }

  const income = page.locator('.flow').and(page.getByRole('region', { name: 'Income' }));
  for (const { name, netPerPaycheck, paychecksPerYear } of SAMPLE_INCOMES) {
    await income.getByRole('button', { name: 'Add income source' }).click();
    await income
      .getByRole('textbox', { name: /^Name of/ })
      .last()
      .fill(name);
    await income
      .getByRole('textbox', { name: /^Net pay/ })
      .last()
      .fill(dollars(netPerPaycheck));
    const paychecks = income.getByRole('textbox', { name: `Paychecks per year for ${name}` });
    await paychecks.fill(String(paychecksPerYear));
    // The field saves its text when the text cursor leaves it.
    await paychecks.blur();
  }
  await expect(income).toContainText('$6,000.00');
  await at('income');
  await income.getByRole('button', { name: 'Show my split' }).click();

  const result = page.getByRole('region', { name: 'Result' });
  await expect(result.getByRole('heading', { name: 'Your split' })).toBeFocused();
  await expectSplit(result, ['54.0%', '34.0%', '12.0%']);
  await expect(result.getByText('Not finished')).toHaveCount(0);
  await at('result');
}

/** Opens the main screen and gives Phone its minimum: the end of step 5, and step 6. */
export async function setMinimum(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Open main screen' }).click();
  const panel = await openItem(page, 'Phone');
  await panel.getByRole('textbox', { name: /^Minimum for Phone/ }).fill('70');
  await panel.getByRole('button', { name: 'Close' }).click();
  await expect(panel).toHaveCount(0);
}

/** Applies the suggestions and checks the result: step 7. */
export async function applySuggestions(page: Page): Promise<void> {
  const changes = changesOf(page);
  await changes.getByRole('button', { name: 'Apply suggestions' }).click();
  await expectSplit(
    page.getByRole('region', { name: 'Summary' }),
    ['54.0%', '34.0%', '12.0%'],
    ['50.0%', '30.0%', '20.0%'],
  );
  await expect(changes).toContainText('0 of 13 done');
}

/** The Changes section of the main screen. */
export function changesOf(page: Page): Locator {
  return page.getByRole('region', { name: 'Changes' });
}

/**
 * Checks the percent of each group in `within`: Needs, Wants and Savings. `preview` is for the percents
 * after the suggestions.
 */
export async function expectSplit(
  within: Locator,
  now: readonly [need: string, want: string, savings: string],
  preview?: readonly [need: string, want: string, savings: string],
): Promise<void> {
  for (const [i, name] of ['Needs', 'Wants', 'Savings'].entries()) {
    const group = within.getByRole('listitem', { name });
    await expect(group.getByText(now[i] ?? '', { exact: true })).toBeVisible();
    const after = group.getByText(/^Preview: /).filter({ visible: true });
    if (preview === undefined) await expect(after).toHaveCount(0);
    else await expect(after).toContainText(`Preview: ${preview[i] ?? ''}`);
  }
}
