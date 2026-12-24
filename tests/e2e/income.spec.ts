import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { connect, expect, finishLater, HOUSEHOLD_ID, mockYnab, test } from './fixtures';

/** Opens the Household plan on connect, with no saved setup. */
async function openHousehold(page: Page): Promise<void> {
  await page.goto('/');
  await page.evaluate((planId) => {
    localStorage.setItem('bb:last-plan', planId);
  }, HOUSEHOLD_ID);
  await connect(page);
  await expect(page.getByRole('heading', { level: 2, name: 'Household' })).toBeVisible();
}

/** Fails the test on any WCAG 2.2 AA violation that axe finds on the page as it is now. */
async function expectAccessible(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(results.violations).toEqual([]);
}

/** Types into a field and commits it, as leaving the field does. */
async function enter(page: Page, name: string, text: string): Promise<void> {
  const field = page.getByRole('textbox', { name });
  await field.fill(text);
  await field.press('Enter');
  await field.blur();
}

test('entering income sources updates the planning income and the split', async ({ page }) => {
  const ynab = await mockYnab(page);
  await openHousehold(page);
  await finishLater(page);
  const income = page.getByRole('region', { name: 'Income' });
  const summary = page.getByRole('region', { name: 'Summary' });
  await expect(summary).toContainText('Enter your income');

  const add = income.getByRole('button', { name: 'Add income source' });
  await add.click();
  await enter(page, 'Name of income source 1', 'Job A');
  await enter(page, 'Net pay for Job A (dollars per paycheck)', '2,400');

  await add.click();
  await enter(page, 'Name of income source 2', 'Job B');
  await enter(page, 'Net pay for Job B (dollars per paycheck)', '2000');
  await enter(page, 'Paychecks per year for Job B', '20');
  await enter(page, 'Summer set-aside for Job B (dollars per paycheck)', '300');
  await enter(page, 'Retirement for Job B (dollars per paycheck)', '150');

  await expect(income).toContainText('$8,283.33');
  await expect(summary).not.toContainText('Enter your income');
  // Nothing is tagged yet, so Needs is short of its whole 50% target.
  await expect(summary.getByRole('listitem', { name: 'Needs' })).toContainText(
    '$4,141.67 under target',
  );

  // A bad value is flagged and not saved.
  await enter(page, 'Paychecks per year for Job B', '-3');
  await expect(income.getByText('Enter a whole number from 0 to 366.')).toBeVisible();
  await expectAccessible(page);

  // The sources survive a reload; the section then starts closed, showing the total.
  await page.reload();
  await finishLater(page);
  const toggle = income.getByRole('heading', { level: 3 }).getByRole('button');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle).toContainText('$8,283.33 a month');
  await toggle.click();
  await expect(page.getByRole('textbox', { name: 'Paychecks per year for Job B' })).toHaveValue(
    '20',
  );

  await income.getByRole('button', { name: 'Remove Job A' }).click();
  await expect(toggle).toContainText('$3,083.33 a month');

  await expectAccessible(page);
  expect(ynab.otherHosts).toEqual([]);
});
