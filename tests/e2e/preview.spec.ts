import AxeBuilder from '@axe-core/playwright';
import { connect, expect, mockYnab, openItem, seedSetup, test } from './fixtures';

const GROCERIES_ID = '00000000-0000-4000-8000-000000000401';
const GROCERIES = 'Groceries (weekly, cadence 2)';

test('suggests a goal change, ticks it off, and marks it done once made in YNAB', async ({
  page,
}) => {
  // $1,000 a month of income puts Needs' target at $500. Groceries, the only need, is $150/week
  // ($650 a month), so suggestions cut it to $500 a month: $115/week.
  const ynab = await mockYnab(page);
  await seedSetup(page, 1_000_000, {
    [GROCERIES_ID]: { tag: 'need', tier: 'B', locked: false, minimumPerPeriod: 0 },
  });
  await connect(page);

  const changes = page.getByRole('region', { name: 'Changes' });
  await expect(changes).toContainText('No goal changes yet.');
  await changes.getByRole('button', { name: 'Apply suggestions' }).click();

  const item = changes.getByRole('checkbox', { name: `${GROCERIES}: $150/week → $115/week` });
  await expect(item).not.toBeChecked();
  // $115/week rounds to $498.33 a month, so the preview shows the rounded goal: 49.8%.
  await expect(page.getByRole('region', { name: 'Summary' })).toContainText('Preview: 49.8%');
  await expect(
    page.getByRole('button', { name: `${GROCERIES}, changed`, exact: true }),
  ).toBeVisible();
  await changes.getByRole('button', { name: `Edit ${GROCERIES}` }).click();
  const panel = page.getByRole('region', { name: GROCERIES, exact: true });
  await expect(panel.getByRole('heading')).toBeFocused();
  await expect(
    panel.getByRole('textbox', { name: `New goal for ${GROCERIES} (dollars per week)` }),
  ).toHaveValue('115');
  await panel.getByRole('button', { name: 'Close' }).click();

  await item.check();
  await page.reload();
  await expect(item).toBeChecked();

  // The user changes the goal in YNAB, then comes back.
  ynab.editCategory(GROCERIES_ID, { goal_target: 115_000 });
  await page.reload();
  await expect(changes).toContainText(`${GROCERIES}: $150/week → $115/week`);
  await expect(changes).toContainText('Done in YNAB');
  await expect(changes.getByRole('checkbox')).toHaveCount(0);

  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(results.violations).toEqual([]);
  expect(ynab.otherHosts).toEqual([]);
});

test('a hand edit stays through suggestions until the preview is reset', async ({ page }) => {
  await mockYnab(page);
  await seedSetup(page, 1_000_000, {
    [GROCERIES_ID]: { tag: 'need', tier: 'B', locked: false, minimumPerPeriod: 0 },
  });
  await connect(page);

  await openItem(page, GROCERIES);
  const field = page.getByRole('textbox', {
    name: `New goal for ${GROCERIES} (dollars per week)`,
  });
  await field.fill('120');
  await field.press('Enter');
  const changes = page.getByRole('region', { name: 'Changes' });
  await expect(changes).toContainText(`${GROCERIES}: $150/week → $120/week`);

  await changes.getByRole('button', { name: 'Apply suggestions' }).click();
  await expect(changes).toContainText(`${GROCERIES}: $150/week → $120/week`);

  await changes.getByRole('button', { name: 'Reset preview' }).click();
  await expect(changes).toContainText('No goal changes yet.');
  await expect(field).toHaveValue('150');
});
