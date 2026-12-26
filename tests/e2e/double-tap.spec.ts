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

for (const { press, link: name, open, after } of CASES) {
  test(`a double tap on "${press}" does not open the link "${name}"`, async ({
    page,
    hasTouch,
  }) => {
    await mockYnab(page);
    let visits = 0;
    for (const url of ['https://www.ynab.com/**', 'https://github.com/**']) {
      await page.route(url, (route) => {
        visits += 1;
        return route.fulfill({ contentType: 'text/html', body: '<h1>Another site</h1>' });
      });
    }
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
    expect(visits).toBe(1);
  });
}
