/**
 * The visual design (ADR 0013) as it renders: Manrope loads from the app itself, controls answer
 * hover and press, and motion stops when the user asks for less.
 */
import type { Locator, Page } from '@playwright/test';
import { connect, expect, mockYnab, seedSetup, test } from './fixtures';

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

/** The colour a token resolves to, as `getComputedStyle` reports colours (`rgb(…)`). */
async function tokenColour(page: Page, token: string): Promise<string> {
  return page.evaluate((name) => {
    const probe = document.createElement('span');
    probe.style.setProperty('color', `var(${name})`);
    document.body.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  }, token);
}

const RENT_ID = '00000000-0000-4000-8000-000000000301';
const CAR_LOAN_ID = '00000000-0000-4000-8000-000000000304';
const GROCERIES_ID = '00000000-0000-4000-8000-000000000401';
const settings = { tier: 'B', locked: false, minimumPerPeriod: 0 } as const;

/** The [r, g, b] of a screenshot's pixel 5% in from the left, halfway down. */
async function pixelNearStart(page: Page, png: Buffer): Promise<number[]> {
  return page.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d');
    if (context === null) throw new Error('No 2D canvas');
    context.drawImage(image, 0, 0);
    const x = Math.round(image.width * 0.05);
    const y = Math.floor(image.height / 2);
    return [...context.getImageData(x, y, 1, 1).data.slice(0, 3)];
  }, png.toString('base64'));
}

const GROUPS = [
  { name: 'Needs', token: '--need' },
  { name: 'Wants', token: '--want' },
  { name: 'Savings', token: '--savings' },
] as const;

test.describe('group colours', () => {
  // WebKit reports the <style> Playwright injects to take a screenshot as a CSP violation. The
  // app's own CSP compliance is checked by every other test; this one samples pixels.
  test.use({ bypassCSP: true });

  for (const scheme of ['light', 'dark'] as const) {
    test(`each group wears its own colour (${scheme})`, async ({ page, isMobile }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await mockYnab(page);
      // $2,000 a month, so each group's bar is long enough to sample: Rent $1,500 (Needs, 75%),
      // Groceries $650 (Wants, 32.5%), Car loan $350 (Savings, 17.5%).
      await seedSetup(page, 2_000_000, {
        [RENT_ID]: { ...settings, tag: 'need' },
        [GROCERIES_ID]: { ...settings, tag: 'want' },
        [CAR_LOAN_ID]: { ...settings, tag: 'savings' },
      });
      await connect(page);
      await expect(page.getByRole('heading', { level: 2, name: 'Household' })).toBeVisible();

      const summary = page.getByRole('region', { name: 'Summary' });
      for (const group of GROUPS) {
        const colour = await tokenColour(page, group.token);
        const label = summary.getByRole('listitem', { name: group.name }).locator('.name');
        expect(await styleOf(label, 'color')).toBe(colour);
        if (isMobile) {
          const tab = page.getByRole('tab', { name: group.name });
          expect(await styleOf(tab, 'border-bottom-color')).toBe(colour);
        } else {
          const heading = page.getByRole('heading', { level: 3, name: group.name, exact: true });
          expect(await styleOf(heading, 'color')).toBe(colour);
        }
        // The bar's fill is drawn by a meter pseudo-element that getComputedStyle cannot read, so
        // sample the drawn pixels near its start.
        const meter = summary.getByRole('listitem', { name: group.name }).locator('meter');
        const fill = await pixelNearStart(page, await meter.screenshot({ caret: 'initial' }));
        const [r, g, b] = (colour.match(/\d+/g) ?? []).map(Number);
        for (const [drawn, wanted] of [
          [fill[0], r],
          [fill[1], g],
          [fill[2], b],
        ]) {
          expect(Math.abs((drawn ?? -99) - (wanted ?? 99))).toBeLessThanOrEqual(3);
        }
      }
    });
  }
});

test('a selected tier stands out in forced colours', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Forced colours are a desktop (Windows) setting');
  await page.emulateMedia({ forcedColors: 'active' });
  await mockYnab(page);
  await seedSetup(page, 2_000_000, { [RENT_ID]: { ...settings, tag: 'need' } });
  await connect(page);
  const tiers = page.getByRole('radiogroup', { name: /Rent/ });
  const selected = tiers.getByRole('radio', { name: 'B', exact: true });
  const other = tiers.getByRole('radio', { name: 'A', exact: true });
  await expect(selected).toHaveAttribute('aria-checked', 'true');
  expect(await styleOf(selected, 'outline-style')).toBe('solid');
  expect(await styleOf(other, 'outline-style')).toBe('none');
});

test('nothing scrolls sideways at 320 px wide or at 200% text', async ({ page }) => {
  await mockYnab(page);
  await seedSetup(page, 2_000_000, { [RENT_ID]: { ...settings, tag: 'need' } });
  await page.setViewportSize({ width: 320, height: 640 });
  await connect(page);
  await expect(page.getByRole('heading', { level: 2, name: 'Household' })).toBeVisible();
  const overflow = (): Promise<number> =>
    page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(await overflow()).toBeLessThanOrEqual(0);

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
  expect(await overflow()).toBeLessThanOrEqual(0);
});
