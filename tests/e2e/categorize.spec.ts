import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { connect, HOUSEHOLD_ID, mockYnab } from './fixtures';

/**
 * Saves a setup with $10,000 a month of income for the Household plan, and opens that plan on
 * connect. The income calculator UI comes in Task 12; until then the setup is seeded here.
 */
async function seedIncome(page: Page): Promise<void> {
  await page.goto('/');
  await page.evaluate((planId) => {
    localStorage.setItem('bb:last-plan', planId);
    localStorage.setItem(
      `bb:setup:${planId}`,
      JSON.stringify({
        version: 1,
        planId,
        categories: {},
        incomeSources: [
          {
            id: 's1',
            name: 'Pay',
            netPerPaycheck: 10_000_000,
            paychecksPerYear: 12,
            smoothingSetAsidePerPaycheck: 0,
            retirementPerPaycheck: 0,
          },
        ],
        weights: { S: 1, A: 2, B: 4, C: 8, D: 16 },
        shares: { need: 50, want: 30, savings: 20 },
      }),
    );
  }, HOUSEHOLD_ID);
}

async function tag(page: Page, category: string, group: string): Promise<void> {
  await page.getByRole('combobox', { name: `Group for ${category}` }).selectOption(group);
}

test('tagging categories updates the split', async ({ page }) => {
  const ynab = await mockYnab(page);
  await seedIncome(page);
  await connect(page);
  await expect(page.getByRole('heading', { level: 2, name: 'Household' })).toBeVisible();

  const summary = page.getByRole('region', { name: 'Summary' });
  const needs = summary.getByRole('listitem', { name: 'Needs' });
  const wants = summary.getByRole('listitem', { name: 'Wants' });
  await expect(needs).toContainText('0.0%');

  // Rent $1,500/month, Groceries $150/week (= $650/month), Dining out $200/month.
  await tag(page, 'Rent (monthly, NEED)', 'Need');
  await expect(needs).toContainText('15.0%');
  await tag(page, 'Groceries (weekly, cadence 2)', 'Need');
  await expect(needs).toContainText('21.5%');
  await expect(needs).toContainText('$2,850.00 under target');
  await tag(page, 'Dining out (monthly, snoozed)', 'Want');
  await expect(wants).toContainText('2.0%');

  await expect(page.getByText('Dining out (monthly, snoozed) moved to Wants.')).toBeAttached();

  // The tags survive a reload.
  await page.reload();
  await expect(needs).toContainText('21.5%');

  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(results.violations).toEqual([]);
  expect(ynab.otherHosts).toEqual([]);
});

test('asks for income when there is none', async ({ page }) => {
  await mockYnab(page);
  await connect(page);
  await page.getByRole('button', { name: 'Household' }).click();
  await expect(page.getByRole('region', { name: 'Summary' })).toContainText('Enter your income');

  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(results.violations).toEqual([]);
});
