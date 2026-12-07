import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { connect, HOUSEHOLD_ID, mockYnab } from './fixtures';

/** Opens the Household plan on connect, with no saved setup. */
async function openHousehold(page: Page): Promise<void> {
  await page.goto('/');
  await page.evaluate((planId) => {
    localStorage.setItem('bb:last-plan', planId);
  }, HOUSEHOLD_ID);
  await connect(page);
  await expect(page.getByRole('heading', { level: 2, name: 'Household' })).toBeVisible();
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

  // A bad value is flagged and not saved.
  await enter(page, 'Paychecks per year for Job B', '-3');
  await expect(income.getByText('Enter a whole number from 0 to 366.')).toBeVisible();

  // The sources survive a reload; the section then starts closed, showing the total.
  await page.reload();
  await expect(income.locator('summary')).toContainText('$8,283.33 a month');
  await income.locator('summary').click();
  await expect(page.getByRole('textbox', { name: 'Paychecks per year for Job B' })).toHaveValue(
    '20',
  );

  await income.getByRole('button', { name: 'Remove Job A' }).click();
  await expect(income.locator('summary')).toContainText('$3,083.33 a month');

  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(results.violations).toEqual([]);
  expect(ynab.otherHosts).toEqual([]);
});
