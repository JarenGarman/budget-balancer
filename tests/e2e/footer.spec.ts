/**
 * The footer with YNAB's attribution and the privacy policy link (issue #38, ADR 0010), on each
 * of the app's screens, the "needs storage" message and the privacy policy, in every viewport:
 * reachable by scrolling, with its links on top and the policy link at least 24 px tall, aligned
 * with the page's content column, below that content, and with no sideways scrolling.
 */
import type { Page } from '@playwright/test';
import { connect, expect, mockYnab, seedSetup, test } from './fixtures';

const NOT_AFFILIATED = /We are not affiliated, associated, or in any way officially connected/;
const GROCERIES_ID = '00000000-0000-4000-8000-000000000401';
const RENT_ID = '00000000-0000-4000-8000-000000000301';
const need = { tag: 'need', tier: 'B', locked: false, minimumPerPeriod: 0 } as const;

/** Scrolls to the footer and checks its text, its links and where it sits on the page. */
async function expectFooter(page: Page): Promise<void> {
  const footer = page.getByRole('contentinfo');
  await footer.scrollIntoViewIfNeeded();
  await expect(footer.getByText(NOT_AFFILIATED)).toBeVisible();
  await expect(footer.getByText(/registered trademarks of YNAB\./)).toBeVisible();
  const ynab = footer.getByRole('link', { name: 'https://www.ynab.com' });
  const policy = footer.getByRole('link', { name: 'Privacy policy' });
  await expect(policy).toHaveAttribute('href', '/privacy.html');
  // A trial click fails if anything, such as the pinned summary, is drawn over the link.
  await ynab.click({ trial: true });
  await policy.click({ trial: true });

  const policyBox = await policy.boundingBox();
  const box = await footer.boundingBox();
  // The app's screens render inside #app; the "needs storage" message has no <main>.
  const content = await page.locator('#app, body > main').first().boundingBox();
  if (policyBox === null || box === null || content === null) throw new Error('no layout');
  // Spec §5.10: 24×24 px minimum targets.
  expect(policyBox.height).toBeGreaterThanOrEqual(24);
  // Below all the content, the desktop side panel included.
  expect(box.y).toBeGreaterThanOrEqual(content.y + content.height);
  // In line with the content column: the app's main, or the policy's narrower one.
  const main = page.getByRole('main');
  if ((await main.count()) > 0) {
    const mainBox = await main.boundingBox();
    if (mainBox === null) throw new Error('no layout');
    expect(Math.abs(box.x - mainBox.x)).toBeLessThanOrEqual(1);
  }
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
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
  const changes = page.getByRole('region', { name: 'Changes' });
  await changes.getByRole('button', { name: 'Apply suggestions' }).click();
  await expect(changes.getByRole('checkbox').first()).toBeVisible();
  for (const name of ['Income', 'Setup']) {
    const button = page.getByRole('region', { name }).getByRole('heading').getByRole('button');
    if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click();
    await expect(button).toHaveAttribute('aria-expanded', 'true');
  }
  await expectFooter(page);
});

test('on the reconnect screen when the connection has expired', async ({ page }) => {
  const ynab = await mockYnab(page);
  await seedSetup(page, 1_000_000, { [GROCERIES_ID]: need });
  await connect(page);
  await expect(page.getByRole('heading', { level: 2, name: 'Household' })).toBeVisible();
  ynab.setExpired(true);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Reconnect YNAB' })).toBeVisible();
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

test('with the "needs storage" message, which replaces the app', async ({ page }) => {
  // As when site data is blocked: reading localStorage throws a SecurityError.
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('Site data is blocked', 'SecurityError');
      },
    });
  });
  await page.goto('/');
  await expect(page.getByText(/needs storage for this site/)).toBeVisible();
  await expectFooter(page);
});

test('on the privacy policy page', async ({ page }) => {
  await page.goto('/privacy.html');
  await expect(page.getByRole('heading', { level: 1, name: 'Privacy policy' })).toBeVisible();
  await expectFooter(page);
});
