/** The sample plan, for a visitor with no YNAB account (spec §5.1 and §5.10, ADR 0025). */
import type { Page } from '@playwright/test';
import { encodeShareFragment } from '../../src/lib/setup/share';
import { sampleSetup } from '../fixtures/sample-household';
import {
  answerCard,
  connect,
  doubleTap,
  expect,
  finishLater,
  mockYnab,
  nextFrame,
  sortCard,
  test,
  type YnabMock,
} from './fixtures';
import { applySuggestions, changesOf, setMinimum, sortRankAndAddIncome } from './tutorial';

/** Opens the sample from the Connect screen. The flow opens by itself, on the first card. */
async function trySample(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Try a sample plan' }).click();
  await expect(sortCard(page).getByRole('heading', { name: 'Rent' })).toBeFocused();
}

const leave = (page: Page) => page.getByRole('button', { name: 'Leave sample' });
const label = (page: Page) => page.getByRole('banner').getByText('Sample plan', { exact: true });

/** What the browser keeps for this site. */
const saved = (page: Page): Promise<unknown> =>
  page.evaluate(() => [Object.entries(localStorage).sort(), Object.entries(sessionStorage).sort()]);

/** Checks that the page sent no request, except for the files of the app. */
function expectNoRequest(ynab: YnabMock): void {
  expect(ynab.apiRequests).toEqual([]);
  expect(ynab.otherHosts).toEqual([]);
}

test('a visitor does the tutorial in the sample, with no network and nothing saved', async ({
  page,
  context,
}) => {
  // It goes through 17 cards and 3 boards, and each step ignores its buttons for a moment.
  test.slow();
  const ynab = await mockYnab(page);
  await page.goto('/');
  // This device also has a real setup, for a plan with the same ID. The sample must not touch it.
  await page.evaluate((json) => {
    localStorage.setItem('bb:setup:11111111-1111-4111-8111-111111111111', json);
    localStorage.setItem('bb:last-plan', 'another-plan');
  }, JSON.stringify(sampleSetup()));
  const before = await saved(page);

  // Thus the sample cannot load a file of the app late either. `expectNoRequest` does not see those files.
  await context.setOffline(true);
  await trySample(page);
  await expect(sortCard(page).getByText('Item 1 of 17')).toBeVisible();
  await sortRankAndAddIncome(page, async () => {
    await expect(label(page)).toBeVisible();
    await expect(leave(page)).toBeVisible();
  });
  await setMinimum(page);
  await applySuggestions(page);
  await expect(label(page)).toBeVisible();
  await expect(
    changesOf(page).getByRole('checkbox', { name: 'Groceries: $150/week → $122/week' }),
  ).toBeVisible();
  expect(await saved(page)).toEqual(before);

  await leave(page).click();
  await expect(page.getByRole('heading', { name: 'Connect to YNAB' })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Connect YNAB' })).toBeVisible();
  await expect(label(page)).toHaveCount(0);
  expect(await saved(page)).toEqual(before);
  expectNoRequest(ynab);
});

test('a reload ends the sample and forgets its answers', async ({ page }) => {
  await mockYnab(page);
  await page.goto('/');
  await trySample(page);
  await answerCard(page, 'Need');
  await expect(sortCard(page).getByText('Item 2 of 17')).toBeVisible();

  await page.reload();
  await expect(page.getByRole('button', { name: 'Connect YNAB' })).toBeVisible();
  await expect(label(page)).toHaveCount(0);
  await trySample(page);
  await expect(sortCard(page).getByText('Item 1 of 17')).toBeVisible();
});

test('a real plan opens as usual after the sample', async ({ page }) => {
  await mockYnab(page);
  await page.goto('/');
  await trySample(page);
  await answerCard(page, 'Need');
  await leave(page).click();

  await connect(page);
  await page.getByRole('button', { name: 'Household' }).click();
  await expect(sortCard(page).getByText('Item 1 of 13')).toBeVisible();
  await expect(label(page)).toHaveCount(0);
});

test("the browser's Back leaves the app at once after the visitor leaves the sample", async ({
  page,
}) => {
  await mockYnab(page);
  await page.goto('/privacy.html');
  await page.goto('/');
  await trySample(page);
  await answerCard(page, 'Need');
  await answerCard(page, 'Need');
  await expect(sortCard(page).getByText('Item 3 of 17')).toBeVisible();
  await leave(page).click();
  await expect(page.getByRole('heading', { name: 'Connect to YNAB' })).toBeFocused();
  await expect.poll(() => page.evaluate(() => history.state as unknown)).toBeNull();

  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Privacy policy' })).toBeVisible();
});

test('a share link that opens in the sample waits for a real plan', async ({ page }) => {
  await mockYnab(page);
  await page.goto('/');
  await trySample(page);
  await answerCard(page, 'Need');
  const fragment = await encodeShareFragment(sampleSetup());
  await page.evaluate((hash) => {
    location.hash = hash;
  }, fragment);

  await expect(page.getByText('A shared setup is waiting. To see it, leave')).toBeVisible();
  await expect(sortCard(page).getByText('Item 2 of 17')).toBeVisible();
  await expect.poll(() => page.url()).not.toContain('setup=');
  await leave(page).click();
  await expect(page.getByText('It will be shown after you connect')).toBeVisible();

  await page.getByRole('button', { name: 'Connect YNAB' }).click();
  await page.getByRole('button', { name: 'Household' }).click();
  await expect(page.getByRole('region', { name: 'Setup from a link' })).toBeVisible();
});

for (const [place, role] of [
  ['Setup', 'main'],
  ['the footer', 'contentinfo'],
] as const) {
  test(`a link in ${place} opens a new tab, so that the sample stays`, async ({ page }) => {
    await mockYnab(page);
    await page.goto('/');
    await trySample(page);
    await answerCard(page, 'Need');
    await finishLater(page);
    await page.getByRole('button', { name: /^Setup/ }).click();
    const [tab] = await Promise.all([
      page.waitForEvent('popup'),
      page.getByRole(role).getByRole('link', { name: 'Privacy policy' }).click(),
    ]);
    await expect(tab.getByRole('heading', { name: 'Privacy policy' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sort 16 items' })).toBeVisible();
    await expect(label(page)).toBeVisible();
  });
}

test('a double tap opens or leaves the sample, and presses nothing after that', async ({
  page,
  hasTouch,
}) => {
  await mockYnab(page);
  await page.goto('/');
  await doubleTap(page, page.getByRole('button', { name: 'Try a sample plan' }), hasTouch);
  await expect(sortCard(page).getByRole('button', { name: 'Decide later' })).toHaveAttribute(
    'aria-disabled',
    'false',
  );
  await expect(sortCard(page).getByText('Item 1 of 17')).toBeVisible();

  await doubleTap(page, leave(page), hasTouch);
  // The second tap is on text, so it takes the focus from the heading.
  await expect(page.getByRole('heading', { name: 'Connect to YNAB' })).toBeVisible();
  await nextFrame(page);
  await expect(label(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Connect YNAB' })).toBeVisible();
});

test('the sample bar fits a small screen and 200% text', async ({ page }) => {
  await mockYnab(page);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/');
  const overflow = async (): Promise<number> => {
    await nextFrame(page);
    return page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
  };
  expect(await overflow()).toBeLessThanOrEqual(0);
  await trySample(page);
  expect(await overflow()).toBeLessThanOrEqual(0);
  // WCAG 1.4.10 asks for 320 px at the normal text size, and 1.4.4 for 200% text at a usual width.
  await page.setViewportSize({ width: 640, height: 800 });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
  expect(await overflow()).toBeLessThanOrEqual(0);
});
