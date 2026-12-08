/**
 * The footer with YNAB's attribution and the privacy policy link (issue #38, ADR 0010): on every
 * screen and viewport, reachable by scrolling, inside the viewport's width, and below the page's
 * content, so it never sits under the desktop side panel or the pinned summary.
 */
import type { Page } from '@playwright/test';
import { connect, expect, mockYnab, seedSetup, test } from './fixtures';

const NOT_AFFILIATED = /We are not affiliated, associated, or in any way officially connected/;
const GROCERIES_ID = '00000000-0000-4000-8000-000000000401';
const RENT_ID = '00000000-0000-4000-8000-000000000301';
const need = { tag: 'need', tier: 'B', locked: false, minimumPerPeriod: 0 } as const;

/** Scrolls to the footer and checks that it is shown in full, after all of the main content. */
async function expectFooter(page: Page): Promise<void> {
  const footer = page.getByRole('contentinfo');
  await footer.scrollIntoViewIfNeeded();
  await expect(footer.getByText(NOT_AFFILIATED)).toBeVisible();
  await expect(footer.getByText(/registered trademarks of YNAB\./)).toBeVisible();
  await expect(footer.getByRole('link', { name: 'https://www.ynab.com' })).toBeVisible();
  await expect(footer.getByRole('link', { name: 'Privacy policy' })).toHaveAttribute(
    'href',
    '/privacy.html',
  );

  const box = await footer.boundingBox();
  const main = await page.getByRole('main').boundingBox();
  const width = page.viewportSize()?.width;
  if (box === null || main === null || width === undefined) throw new Error('no layout');
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width);
  // Below everything in main, the desktop side panel included.
  expect(box.y).toBeGreaterThanOrEqual(main.y + main.height);
}

test('on the connect screen and the plan picker', async ({ page }) => {
  await mockYnab(page);
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Connect YNAB' })).toBeVisible();
  await expectFooter(page);

  await page.getByRole('button', { name: 'Connect YNAB' }).click();
  await expect(page.getByRole('heading', { name: 'Choose a plan' })).toBeVisible();
  await expectFooter(page);
});

test('below the workspace with every section open', async ({ page }) => {
  await mockYnab(page);
  await seedSetup(page, 1_000_000, { [GROCERIES_ID]: need, [RENT_ID]: need });
  await connect(page);
  await expect(page.getByRole('heading', { level: 2, name: 'Household' })).toBeVisible();
  await page
    .getByRole('region', { name: 'Changes' })
    .getByRole('button', { name: 'Apply suggestions' })
    .click();
  for (const name of ['Income', 'Setup']) {
    const button = page.getByRole('region', { name }).getByRole('heading').getByRole('button');
    if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click();
  }
  await expectFooter(page);
});

test('on the error screen', async ({ page }) => {
  await mockYnab(page);
  await page.route('https://api.ynab.com/v1/plans', (route) =>
    route.fulfill({
      status: 500,
      json: { error: { id: '500' } },
      headers: { 'access-control-allow-origin': '*' },
    }),
  );
  await connect(page);
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  await expectFooter(page);
});

test('on the privacy policy page', async ({ page }) => {
  await page.goto('/privacy.html');
  await expect(page.getByRole('heading', { level: 1, name: 'Privacy policy' })).toBeVisible();
  await expectFooter(page);
});
