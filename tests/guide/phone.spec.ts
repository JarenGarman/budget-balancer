/** The images of the user guide on a phone. Each test is one part of the guide. */
import { encodeShareFragment } from '../../src/lib/setup/share';
import { answerCard, savedSetup, sortCard, type Answer } from '../e2e/fixtures';
import { SAMPLE_INCOMES, SAMPLE_ITEMS, sampleId, sampleSetup } from '../fixtures/sample-household';
import { changesOf, expect, expectSplit, openMainScreen, openSetup, test } from './fixtures';

const ANSWERS = { need: 'Need', want: 'Want', savings: 'Savings' } as const satisfies Record<
  string,
  Answer
>;

/** An amount as a user types it: `1800` for 1,800,000 milliunits. */
const dollars = (milliunits: number): string => String(milliunits / 1000);

test('from the first card to the split', async ({ page, saveImage }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Connect YNAB' })).toBeEnabled();
  await saveImage('connect');
  await page.getByRole('button', { name: 'Connect YNAB' }).click();

  for (const { name, group } of SAMPLE_ITEMS) {
    await expect(sortCard(page).getByRole('heading', { name, exact: true })).toBeFocused();
    if (name === 'Groceries') await saveImage('sort-card');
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
        await saveImage('needs-board');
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
  await saveImage('income');
  await income.getByRole('button', { name: 'Show my split' }).click();

  const result = page.getByRole('region', { name: 'Result' });
  await expect(result.getByRole('heading', { name: 'Your split' })).toBeFocused();
  await expectSplit(result, ['54.0%', '34.0%', '12.0%']);
  await expect(result.getByText('Not finished')).toHaveCount(0);

  // The other tests start with `sampleSetup()`, so the app must save the same setup for these answers.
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
  await saveImage('result');
});

test('the suggestions and the changes', async ({ page, ynab, saveImage }) => {
  await openMainScreen(page);
  const summary = page.getByRole('region', { name: 'Summary' });
  const changes = changesOf(page);
  const title = changes.getByRole('heading', { name: 'Changes' });
  await expectSplit(summary, ['54.0%', '34.0%', '12.0%']);
  await expect(changes).toContainText('No goal changes yet.');
  await saveImage('before-suggestions', title);

  await changes.getByRole('button', { name: 'Apply suggestions' }).click();
  await expectSplit(summary, ['54.0%', '34.0%', '12.0%'], ['50.0%', '30.0%', '20.0%']);
  await saveImage('after-suggestions', title);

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
