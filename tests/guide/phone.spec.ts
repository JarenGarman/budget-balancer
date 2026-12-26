/** The images of the user guide on a phone. Each test is one part of the guide. */
import { encodeShareFragment } from '../../src/lib/setup/share';
import { savedSetup } from '../e2e/fixtures';
import {
  applySuggestions,
  changesOf,
  expectSplit,
  setMinimum,
  sortRankAndAddIncome,
} from '../e2e/tutorial';
import { sampleId, sampleSetup } from '../fixtures/sample-household';
import { expect, openMainScreen, openSetup, test } from './fixtures';

test('the tutorial, in the sample plan', async ({ page, saveImage }) => {
  test.slow();
  // The table of the tutorial has the dates that the sample shows in this month.
  await page.clock.setFixedTime(new Date('2027-01-15T12:00:00Z'));
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Connect YNAB' })).toBeEnabled();
  await saveImage('connect');
  await page.getByRole('button', { name: 'Try a sample plan' }).click();
  await sortRankAndAddIncome(page, saveImage);
  await setMinimum(page);

  const changes = changesOf(page);
  const title = changes.getByRole('heading', { name: 'Changes' });
  await expectSplit(page.getByRole('region', { name: 'Summary' }), ['54.0%', '34.0%', '12.0%']);
  await expect(changes).toContainText('No goal changes yet.');
  await saveImage('before-suggestions', title);
  await applySuggestions(page);
  await saveImage('after-suggestions', title);
});

// The tests below start with `sampleSetup()`, so the app must save the same setup for the answers of the
// tutorial. The sample saves nothing, so this test uses the stand-in for YNAB.
test('the setup that the app saves for the answers of the tutorial', async ({ page }) => {
  test.slow();
  await page.goto('/');
  await page.getByRole('button', { name: 'Connect YNAB' }).click();
  await sortRankAndAddIncome(page);
  const setup = sampleSetup();
  const phone = sampleId('Phone');
  expect(await savedSetup(page, setup.planId)).toEqual({
    ...setup,
    // The household gives Phone its minimum later, in the item panel.
    categories: {
      ...setup.categories,
      [phone]: { ...setup.categories[phone], minimumPerPeriod: 0 },
    },
    // The app makes an ID for each source.
    incomeSources: setup.incomeSources.map((s) => ({ ...s, id: expect.any(String) })),
  });
});

test('the changes', async ({ page, ynab, saveImage }) => {
  await openMainScreen(page);
  const summary = page.getByRole('region', { name: 'Summary' });
  const changes = changesOf(page);
  await applySuggestions(page);
  await changes.getByRole('button', { name: 'Edit Phone' }).click();
  const panel = page.getByRole('region', { name: 'Phone', exact: true });
  await expect(panel.getByRole('heading')).toBeFocused();
  await expect(panel.getByRole('textbox', { name: /^New goal for Phone/ })).toHaveValue('70');
  await expect(panel.getByRole('textbox', { name: /^Minimum for Phone/ })).toHaveValue('70');
  await saveImage('item-panel', page.getByRole('button', { name: 'Phone, changed' }));
  await panel.getByRole('button', { name: 'Close' }).click();

  const groceries = 'Groceries: $150/week → $122/week';
  await changes.getByRole('checkbox', { name: groceries }).check();
  const count = changes.getByText('1 of 13 done');
  await saveImage('change-ticked', count);

  // The user changes the goal in YNAB, and then comes back.
  ynab.editCategory(sampleId('Groceries'), { goal_target: 122_000 });
  await page.reload();
  await expect(changes.getByText('Done in YNAB')).toBeVisible();
  await expect(changes.getByRole('checkbox', { name: groceries })).toHaveCount(0);
  await expectSplit(summary, ['52.0%', '34.0%', '12.0%'], ['50.0%', '30.0%', '20.0%']);
  await saveImage('done-in-ynab', count);
});

test('the setup on a second device: send it', async ({ page, saveImage }) => {
  await openMainScreen(page);
  await openSetup(page);
  await saveImage('share-setup', page.getByRole('heading', { name: 'Share with another device' }));
});

test('the setup on a second device: replace the setup there', async ({ page, saveImage }) => {
  await page.goto(`/#${await encodeShareFragment(sampleSetup())}`);
  await page.getByRole('button', { name: 'Connect YNAB' }).click();
  await expect(page.getByText('Replace this device’s setup?')).toBeVisible();
  await saveImage('replace-setup');
});

test('a new category', async ({ page, ynab, saveImage }) => {
  ynab.addCategory('00000000-0000-4000-8000-000000000306', 'Pet insurance', {
    goal_target: 45_000,
  });
  await openMainScreen(page);
  await expect(page.getByRole('button', { name: 'Sort 1 item', exact: true })).toBeVisible();
  await saveImage('new-category');
});

test('the data on this device', async ({ page, saveImage }) => {
  await openMainScreen(page);
  await openSetup(page);
  await page.getByRole('button', { name: 'Delete my data on this device' }).click();
  await expect(page.getByText('Delete your data on this device?')).toBeVisible();
  await saveImage('delete-data', page.getByRole('heading', { name: 'Your data' }));
});
