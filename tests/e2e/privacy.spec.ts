/** Deleting this device's data, as the privacy policy promises (spec §5.11). */
import { connect, expect, mockYnab, test } from './fixtures';

test("deletes this device's data from Setup and signs out", async ({ page }) => {
  await mockYnab(page);
  await connect(page);
  await page.getByRole('button', { name: 'Household' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Household' })).toBeVisible();
  expect(await page.evaluate(() => localStorage.length)).toBeGreaterThan(0);

  await page.getByRole('button', { name: /^Setup/ }).click();
  await page.getByRole('button', { name: 'Delete my data on this device' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();

  await expect(page.getByRole('status')).toHaveText('Your data on this device has been deleted.');
  await expect(page.getByRole('button', { name: 'Connect YNAB' })).toBeVisible();
  const left = await page.evaluate(() => [
    ...Object.keys(localStorage),
    ...Object.keys(sessionStorage),
  ]);
  expect(left.filter((key) => /^bb[.:]/.test(key))).toEqual([]);

  // Nothing comes back on reload: the app starts signed out with no plan.
  await page.reload();
  await expect(page.getByRole('button', { name: 'Connect YNAB' })).toBeVisible();
});
