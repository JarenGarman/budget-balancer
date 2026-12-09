/**
 * The visual design (ADR 0013) as it renders: Manrope loads from the app itself, controls answer
 * hover and press, and motion stops when the user asks for less.
 */
import type { Locator } from '@playwright/test';
import { expect, mockYnab, test } from './fixtures';

/** One computed style property of the element. */
async function styleOf(locator: Locator, property: string): Promise<string> {
  return locator.evaluate(
    (element, name) => getComputedStyle(element).getPropertyValue(name),
    property,
  );
}

test('uses Manrope, served by the app', async ({ page }) => {
  await mockYnab(page);
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.fonts.check('16px "Manrope Variable"'))).toBe(true);
  expect(await styleOf(page.locator('body'), 'font-family')).toMatch(/^"?Manrope Variable"?,/);
});

test.describe('with a mouse', () => {
  test.skip(({ isMobile }) => isMobile, 'Touch screens have no hover');

  test('buttons respond to hover', async ({ page }) => {
    await mockYnab(page);
    await page.goto('/');
    const connect = page.getByRole('button', { name: 'Connect YNAB' });
    const before = await styleOf(connect, 'box-shadow');
    await connect.hover();
    await expect.poll(() => styleOf(connect, 'box-shadow')).not.toBe(before);
  });

  test('a disabled button does not respond to hover', async ({ page }) => {
    await mockYnab(page);
    await page.goto('/');
    const connect = page.getByRole('button', { name: 'Connect YNAB' });
    await connect.evaluate((button) => {
      button.setAttribute('disabled', '');
    });
    const border = await styleOf(connect, 'border-color');
    await connect.hover({ force: true });
    // Longer than the 150 ms transition, so a wrongly applied hover style would have settled.
    await page.waitForTimeout(300);
    expect(await styleOf(connect, 'box-shadow')).toBe('none');
    expect(await styleOf(connect, 'border-color')).toBe(border);
  });
});

test('controls move only when motion is welcome', async ({ page }) => {
  await mockYnab(page);
  await page.goto('/');
  const connect = page.getByRole('button', { name: 'Connect YNAB' });
  expect(await styleOf(connect, 'transition-duration')).not.toMatch(/^0s(, 0s)*$/);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await styleOf(connect, 'transition-duration')).toMatch(/^0s(, 0s)*$/);
});
