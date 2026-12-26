/**
 * A press can make the page shorter, and a link can then move under the finger (spec §5.10, ADR 0026).
 * The second tap of a double tap must not open it, because the user would leave the app.
 */
import type { Locator, Page } from '@playwright/test';
import { connect, doubleTap, expect, mockYnab, need, openBoard, seedSetup, test } from './fixtures';

const RENT_ID = '00000000-0000-4000-8000-000000000301';

const button = (page: Page, name: string): Locator =>
  page.getByRole('button', { name, exact: true });

/** Opens the Connect screen with the question about the deletion. */
async function askToDelete(page: Page): Promise<void> {
  await page.goto('/');
  await button(page, 'Delete my data on this device').click();
}

const CASES = [
  {
    press: 'Show my split',
    link: 'https://www.ynab.com',
    open: async (page: Page) => {
      await seedSetup(page, 0, { [RENT_ID]: { ...need, unranked: true } });
      await connect(page);
      await openBoard(page);
      await button(page, 'Next: Income').click();
    },
    after: (page: Page) => page.getByRole('heading', { name: 'Your split' }),
  },
  {
    press: 'Cancel',
    link: 'https://www.ynab.com',
    open: askToDelete,
    after: (page: Page) => button(page, 'Delete my data on this device'),
  },
  {
    // This link is in the app and not in the footer.
    press: 'Delete',
    link: 'GitHub repo',
    open: askToDelete,
    after: (page: Page) => button(page, 'Delete my data on this device'),
  },
] as const;

/**
 * Moves the middle of the link to the place of the next press. Thus the result does not depend on the
 * size of the screen.
 */
async function moveUnderNextPress(link: Locator): Promise<void> {
  await link.evaluate((element: HTMLElement) => {
    document.addEventListener(
      'click',
      ({ clientX, clientY }) => {
        Object.assign(element.style, { position: 'fixed', zIndex: '9' });
        const { width, height } = element.getBoundingClientRect();
        element.style.left = `${String(clientX - width / 2)}px`;
        element.style.top = `${String(clientY - height / 2)}px`;
      },
      { once: true },
    );
  });
}

/** Answers for the sites that the links open. Gives how many times the page opened one. */
async function mockOtherSites(page: Page): Promise<() => number> {
  let visits = 0;
  for (const url of ['https://www.ynab.com/**', 'https://github.com/**']) {
    await page.route(url, (route) => {
      visits += 1;
      return route.fulfill({ contentType: 'text/html', body: '<h1>Another site</h1>' });
    });
  }
  return () => visits;
}

for (const { press, link: name, open, after } of CASES) {
  test(`a double tap on "${press}" does not open the link "${name}"`, async ({
    page,
    hasTouch,
  }) => {
    await mockYnab(page);
    const visits = await mockOtherSites(page);
    await open(page);
    // The button must be ready. If not, the first tap does nothing.
    await expect(page.locator('[inert]')).toHaveCount(0);
    const link = page.getByRole('link', { name });
    await moveUnderNextPress(link);
    await doubleTap(page, button(page, press), hasTouch);

    // The usual tap waits until the link takes presses. It is on the place of the double tap, so it also
    // shows that the second tap was on the link.
    const otherSite = page.getByRole('heading', { name: 'Another site' });
    await expect(after(page).or(otherSite)).toBeVisible();
    await expect(after(page)).toBeVisible();
    await (hasTouch ? link.tap() : link.click());
    await expect(otherSite).toBeVisible();
    // Not 2, which is a second tap whose page did not show before the usual tap.
    expect(visits()).toBe(1);
  });
}

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true });

  test('a second tap that ends after the short time does not open a link', async ({
    page,
    browserName,
  }) => {
    // Playwright cannot hold a tap. Only Chromium has a protocol for the start and the end of a touch.
    test.skip(browserName !== 'chromium', 'needs the Chrome DevTools Protocol');
    await mockYnab(page);
    const visits = await mockOtherSites(page);
    await askToDelete(page);
    const link = page.getByRole('link', { name: 'https://www.ynab.com' });
    await moveUnderNextPress(link);
    const cancel = button(page, 'Cancel');
    await cancel.scrollIntoViewIfNeeded();
    const box = await cancel.boundingBox();
    if (box === null) throw new Error('the button is not on the page');
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];

    // The second tap starts in the 200 ms after the first one, and ends after it. The browser finds the
    // target of a touch when the finger lifts.
    const touch = await page.context().newCDPSession(page);
    await page.touchscreen.tap(x, y);
    await page.waitForTimeout(100);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await page.waitForTimeout(140);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

    const otherSite = page.getByRole('heading', { name: 'Another site' });
    await expect(button(page, 'Delete my data on this device').or(otherSite)).toBeVisible();
    await expect(button(page, 'Delete my data on this device')).toBeVisible();
    await link.tap();
    await expect(otherSite).toBeVisible();
    expect(visits()).toBe(1);
  });
});
