/** The privacy policy page and deleting this device's data, as it promises (spec §5.11). */
import AxeBuilder from '@axe-core/playwright';
import { connect, expect, finishLater, mockYnab, test } from './fixtures';

test('links the privacy policy from the Connect screen, before sign-in', async ({ page }) => {
  await mockYnab(page);
  await page.goto('/');
  // The footer links it too; this is the link above Connect.
  await page
    .getByRole('region', { name: 'Connect to YNAB' })
    .getByRole('link', { name: 'Privacy policy' })
    .click();

  await expect(page).toHaveURL(/\/privacy(\.html)?$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Privacy policy' })).toBeVisible();
  await expect(page.getByText(/^Last updated:/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'privacy@garman.one' })).toHaveAttribute(
    'href',
    'mailto:privacy@garman.one',
  );
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(results.violations).toEqual([]);

  await page.getByRole('link', { name: 'Back to Budget Balancer' }).click();
  await expect(page.getByRole('button', { name: 'Connect YNAB' })).toBeVisible();
});

test('serves the policy with the security headers and no script', async ({ page }) => {
  const response = await page.request.get('/privacy.html');
  expect(response.status()).toBe(200);
  expect(response.headers()['content-security-policy']).toContain("script-src 'self'");
  const html = await response.text();
  expect(html).toContain('Privacy policy');
  expect(html).not.toContain('<script');
});

test('links the privacy policy from Setup', async ({ page }) => {
  await mockYnab(page);
  await connect(page);
  await page.getByRole('button', { name: 'Household' }).click();
  await finishLater(page);
  await page.getByRole('button', { name: /^Setup/ }).click();
  await expect(
    page.getByRole('region', { name: 'Setup' }).getByRole('link', { name: 'Privacy policy' }),
  ).toHaveAttribute('href', '/privacy.html');
});

test("deletes this device's data from Setup and signs out", async ({ page }) => {
  await mockYnab(page);
  await connect(page);
  await page.getByRole('button', { name: 'Household' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Household' })).toBeVisible();
  await finishLater(page);
  expect(await page.evaluate(() => localStorage.length)).toBeGreaterThan(0);

  await page.getByRole('button', { name: /^Setup/ }).click();
  await page.getByRole('button', { name: 'Delete my data on this device' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();

  await expect(page.getByRole('status').filter({ hasText: 'has been deleted' })).toHaveText(
    'Your data on this device has been deleted.',
  );
  await expect(page.getByRole('button', { name: 'Connect YNAB' })).toBeVisible();
  // The app is alone on its origin, so nothing at all may be left.
  const left = await page.evaluate(() => [
    ...Object.keys(localStorage),
    ...Object.keys(sessionStorage),
  ]);
  expect(left).toEqual([]);

  // Nothing comes back on reload: the app starts signed out with no plan.
  await page.reload();
  await expect(page.getByRole('button', { name: 'Connect YNAB' })).toBeVisible();
});

test('an unfinished deletion offers it again and signs out the other tabs with no "deleted" notice', async ({
  page,
  context,
}) => {
  await mockYnab(page);
  await connect(page);
  await page.getByRole('button', { name: 'Household' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Household' })).toBeVisible();
  await finishLater(page);

  const other = await context.newPage();
  await mockYnab(other);
  await connect(other);
  await expect(other.getByRole('heading', { level: 2, name: 'Household' })).toBeVisible();

  // The first tab's browser refuses every deletion; the other tab's does not.
  await page.evaluate(() => {
    Storage.prototype.removeItem = () => {
      throw new DOMException('refused', 'SecurityError');
    };
  });
  await page.getByRole('button', { name: /^Setup/ }).click();
  await page.getByRole('button', { name: 'Delete my data on this device' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();

  await expect(page.getByRole('alert')).toContainText('could not be deleted');
  await expect(page.getByRole('alert')).toBeFocused();
  await expect(page.getByRole('button', { name: 'Delete my data on this device' })).toBeVisible();
  await expect(other.getByRole('button', { name: 'Connect YNAB' })).toBeVisible();
  await expect(other.getByText('has been deleted')).toHaveCount(0);
  const left = await other.evaluate(() => [
    ...Object.keys(localStorage),
    ...Object.keys(sessionStorage),
  ]);
  expect(left).toEqual([]);

  // A second failure shows the same message, so the focus is what tells the user.
  await page.getByRole('button', { name: 'Delete my data on this device' }).click();
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByRole('alert')).toBeFocused();
});

test('deleting in one tab signs out the other tabs too', async ({ page, context }) => {
  await mockYnab(page);
  await connect(page);
  await page.getByRole('button', { name: 'Household' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Household' })).toBeVisible();
  await finishLater(page);

  const other = await context.newPage();
  await mockYnab(other);
  await connect(other);
  await expect(other.getByRole('heading', { level: 2, name: 'Household' })).toBeVisible();

  await page.getByRole('button', { name: /^Setup/ }).click();
  await page.getByRole('button', { name: 'Delete my data on this device' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();

  await expect(other.getByRole('status').filter({ hasText: 'has been deleted' })).toHaveText(
    'Your data on this device has been deleted.',
  );
  await expect(other.getByRole('button', { name: 'Connect YNAB' })).toBeVisible();
  const left = await other.evaluate(() => [
    ...Object.keys(localStorage),
    ...Object.keys(sessionStorage),
  ]);
  expect(left).toEqual([]);
});
