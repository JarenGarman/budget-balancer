import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { TOKEN_KEY } from '../../src/lib/auth/oauth';
import { encodeShareFragment } from '../../src/lib/setup/share';
import type { Setup } from '../../src/lib/domain/types';
import {
  categoriesLoaded,
  connect,
  expect,
  finishLater,
  HOUSEHOLD_ID,
  mockYnab,
  seedSetup,
  sortCard,
  test,
} from './fixtures';
import { milli } from '../../src/lib/money';

const RENT = '00000000-0000-4000-8000-000000000301';
const GROCERIES = '00000000-0000-4000-8000-000000000401';
/** Hidden in YNAB, so the app does not list it. */
const OLD_HOBBY = '00000000-0000-4000-8000-000000000405';

const need = { tag: 'need', tier: 'B', locked: false, minimumPerPeriod: milli(0) } as const;

/** A setup for the Household plan with 60/20/20 shares, tagging Rent and Groceries as needs. */
function sharedSetup(categories: Setup['categories'] = {}): Setup {
  return {
    version: 1,
    planId: HOUSEHOLD_ID,
    categories: { [RENT]: need, [GROCERIES]: need, ...categories },
    incomeSources: [
      {
        id: 's1',
        name: 'Pay',
        netPerPaycheck: milli(5_000_000),
        paychecksPerYear: 12,
        smoothingSetAsidePerPaycheck: milli(0),
        retirementPerPaycheck: milli(0),
      },
    ],
    weights: { S: 1, A: 2, B: 4, C: 8, D: 16 },
    shares: { need: 60, want: 20, savings: 20 },
    roundingUnit: 5000,
  };
}

/** Fails the test on any WCAG 2.2 AA violation that axe finds on the page as it is now. */
async function expectAccessible(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(results.violations).toEqual([]);
}

async function openSetup(page: Page): Promise<void> {
  const setup = page.getByRole('region', { name: 'Setup' });
  await setup.getByRole('heading', { level: 3 }).getByRole('button').click();
  await expect(page.getByRole('button', { name: 'Send setup' })).toBeVisible();
}

const share = (page: Page, group: string) =>
  page.getByRole('textbox', { name: `${group} share (%)` });

/**
 * Opens a share link on a device that is not connected yet, then connects and opens Household
 * (from the plan picker, unless the device already remembers that plan).
 */
async function openLinkAndConnect(page: Page, link: string, pick = true): Promise<void> {
  await page.goto(link);
  await expect(page).toHaveURL(/\/$/);
  await page.getByRole('button', { name: 'Connect YNAB' }).click();
  if (pick) await page.getByRole('button', { name: 'Household' }).click();
}

test('a setup sent from one phone imports on another after confirming', async ({
  page,
  browser,
  baseURL,
}) => {
  // The first phone: its setup, sent through a share sheet the test stands in for.
  const sender = await browser.newContext({ baseURL });
  const first = await sender.newPage();
  await mockYnab(first);
  await first.addInitScript(() => {
    Object.defineProperty(navigator, 'share', {
      value: (data: { url: string }) => {
        sessionStorage.setItem('e2e-shared', data.url);
        return Promise.resolve();
      },
    });
  });
  await seedSetup(first, 5_000_000, {
    [RENT]: need,
    [GROCERIES]: need,
    'deleted-in-ynab': need,
    [OLD_HOBBY]: need,
  });
  await connect(first);
  await openSetup(first);
  await share(first, 'Needs').fill('60');
  await share(first, 'Wants').fill('20');
  await first.getByRole('button', { name: 'Save shares' }).click();
  await first.getByRole('button', { name: 'Send setup' }).click();
  await expect.poll(() => first.evaluate(() => sessionStorage.getItem('e2e-shared'))).toBeTruthy();
  const link = (await first.evaluate(() => sessionStorage.getItem('e2e-shared'))) ?? '';
  expect(link).toMatch(/#setup=/);
  await sender.close();

  // The second phone: a fresh browser, not connected to YNAB.
  const ynab = await mockYnab(page);
  await openLinkAndConnect(page, link);
  const prompt = page.getByRole('region', { name: 'Setup from a link' });
  await expect(prompt).toContainText('Target shares: 60/20/20');
  await expect(prompt).toContainText(
    '2 categories in this setup no longer exist in this plan, so their settings are skipped.',
  );
  await expectAccessible(page);

  await prompt.getByRole('button', { name: 'Replace setup' }).click();
  await expect(prompt).toBeHidden();
  await openSetup(page);
  await expect(share(page, 'Needs')).toHaveValue('60');
  expect(page.url()).not.toContain('#');
  expect(ynab.otherHosts).toEqual([]);

  // The choice is kept: reloading neither asks again nor loses the setup.
  await page.reload();
  await openSetup(page);
  await expect(share(page, 'Needs')).toHaveValue('60');
  // The app asks about a link only after the categories load.
  await categoriesLoaded(page);
  await expect(page.getByRole('region', { name: 'Setup from a link' })).toBeHidden();
});

test('cancelling a share link leaves this device’s setup unchanged', async ({ page }) => {
  await mockYnab(page);
  await seedSetup(page, 5_000_000);
  await openLinkAndConnect(page, `/#${await encodeShareFragment(sharedSetup())}`, false);
  const prompt = page.getByRole('region', { name: 'Setup from a link' });
  await prompt.getByRole('button', { name: 'Cancel' }).click();
  await expect(prompt).toBeHidden();

  await finishLater(page);
  await openSetup(page);
  await expect(share(page, 'Needs')).toHaveValue('50');
  await page.reload();
  await expect(page.getByRole('heading', { level: 2, name: 'Household' })).toBeVisible();
  // The app asks about a link only after the categories load, and then the first card shows.
  await expect(sortCard(page)).toBeVisible();
  await expect(page.getByRole('region', { name: 'Setup from a link' })).toBeHidden();
});

test('a link made on another plan warns before importing', async ({ page }) => {
  await mockYnab(page);
  const other = { ...sharedSetup(), planId: 'another-plan' };
  await openLinkAndConnect(page, `/#${await encodeShareFragment(other)}`);
  await expect(page.getByRole('region', { name: 'Setup from a link' })).toContainText(
    'This setup was made for a different YNAB plan.',
  );
});

test('a setup file imports after confirming, and exports again', async ({ page }) => {
  await mockYnab(page);
  await seedSetup(page, 5_000_000);
  await connect(page);
  await finishLater(page);
  await openSetup(page);

  await page.getByLabel('Import file').setInputFiles({
    name: 'budget-balancer-setup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(sharedSetup())),
  });
  const prompt = page.getByRole('region', { name: 'Setup from a file' });
  await prompt.getByRole('button', { name: 'Replace setup' }).click();
  await expect(share(page, 'Needs')).toHaveValue('60');

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export file' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('budget-balancer-setup.json');
});

/** Imports a setup file with 40/40/20 shares, and then opens a link with 60/20/20 shares. */
async function openFileThenLink(page: Page): Promise<{ file: Locator; link: Locator }> {
  await mockYnab(page);
  await seedSetup(page, 5_000_000);
  await connect(page);
  await finishLater(page);
  await openSetup(page);
  const shares = { need: 40, want: 40, savings: 20 };
  await page.getByLabel('Import file').setInputFiles({
    name: 'budget-balancer-setup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ ...sharedSetup(), shares })),
  });
  const file = page.getByRole('region', { name: 'Setup from a file' });
  await expect(file).toContainText('Target shares: 40/40/20');
  const fragment = await encodeShareFragment(sharedSetup());
  await page.evaluate((hash) => {
    location.hash = hash;
  }, fragment);
  // The app removes the fragment when it takes the link.
  await expect(page).toHaveURL(/\/$/);
  await expect(file).toBeVisible();
  return { file, link: page.getByRole('region', { name: 'Setup from a link' }) };
}

for (const [answer, needs] of [
  ['Cancel', '50'],
  ['Replace setup', '40'],
] as const) {
  test(`a link behind a setup file gets its question after "${answer}", also for a double tap`, async ({
    page,
    hasTouch,
  }) => {
    const { file, link } = await openFileThenLink(page);
    const button = file.getByRole('button', { name: answer });
    await button.scrollIntoViewIfNeeded();
    const box = await button.boundingBox();
    if (box === null) throw new Error('the button is not on the page');
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    if (hasTouch) {
      await page.touchscreen.tap(x, y);
      await page.touchscreen.tap(x, y);
    } else {
      await page.mouse.dblclick(x, y);
    }

    await expect(link).toContainText('Target shares: 60/20/20');
    await expect(share(page, 'Needs')).toHaveValue(needs);
    await link.getByRole('button', { name: 'Replace setup' }).click();
    await expect(link).toHaveCount(0);
    await expect(share(page, 'Needs')).toHaveValue('60');
  });
}

test('the question about a link behind a setup file takes the focus', async ({ page }) => {
  const { file, link } = await openFileThenLink(page);
  await file.getByRole('button', { name: 'Cancel' }).press('Enter');
  await expect(link.getByRole('heading')).toBeFocused();
  await expectAccessible(page);
});

test('shares that do not total 100 are not saved', async ({ page }) => {
  await mockYnab(page);
  await seedSetup(page, 5_000_000);
  await connect(page);
  await finishLater(page);
  await openSetup(page);
  await share(page, 'Needs').fill('60');
  await page.getByRole('button', { name: 'Save shares' }).click();
  await expect(page.getByText('The shares add up to 110%. They must total 100%.')).toBeVisible();
  await expect(share(page, 'Needs')).toHaveAttribute('aria-invalid', 'true');
  await expectAccessible(page);

  await page.reload();
  await finishLater(page);
  await openSetup(page);
  await expect(share(page, 'Needs')).toHaveValue('50');
});

test('a share link opened in a tab that already has the app is offered and stripped', async ({
  page,
}) => {
  await mockYnab(page);
  await seedSetup(page, 5_000_000);
  await connect(page);
  await expect(page.getByRole('heading', { level: 2, name: 'Household' })).toBeVisible();

  const fragment = await encodeShareFragment(sharedSetup());
  await page.evaluate((hash) => {
    location.hash = hash;
  }, fragment);
  await expect(page.getByRole('region', { name: 'Setup from a link' })).toContainText(
    'Target shares: 60/20/20',
  );
  expect(page.url()).not.toContain('#');
});

test('a signed-out device says a shared setup is waiting, until the link is answered', async ({
  page,
}) => {
  await mockYnab(page);
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Connect YNAB' })).toBeVisible();
  const notice = page.getByText('A shared setup is waiting.');
  await expect(notice).toBeHidden();

  // A link that arrives while the connect screen is open.
  const fragment = await encodeShareFragment(sharedSetup());
  await page.evaluate((hash) => {
    location.hash = hash;
  }, fragment);
  await expect(
    page.getByRole('status').filter({ hasText: 'A shared setup is waiting.' }),
  ).toBeVisible();
  expect(page.url()).not.toContain('#');
  await expectAccessible(page);

  await page.getByRole('button', { name: 'Connect YNAB' }).click();
  await page.getByRole('button', { name: 'Household' }).click();
  const prompt = page.getByRole('region', { name: 'Setup from a link' });
  await prompt.getByRole('button', { name: 'Cancel' }).click();
  await expect(prompt).toBeHidden();

  // Signed out again in the same tab: the answered link is not waiting any more.
  await page.evaluate((key) => {
    sessionStorage.removeItem(key);
  }, TOKEN_KEY);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Connect YNAB' })).toBeVisible();
  await expect(notice).toBeHidden();
});
