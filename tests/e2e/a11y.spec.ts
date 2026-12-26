/**
 * Every screen, in every Playwright project, under the production security headers: axe finds no
 * WCAG 2.2 AA violation, and (as in every e2e test, through `test` in fixtures.ts) the browser
 * reports no Content-Security-Policy violation. The preview server sends the headers from
 * `public/_headers`, as Cloudflare does (see vite.config.ts).
 */
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { encodeShareFragment } from '../../src/lib/setup/share';
import {
  answerCard,
  connect,
  expect,
  finishLater,
  HOUSEHOLD_ID,
  mockYnab,
  openCard,
  openItem,
  seedSetup,
  sortCard,
  test,
} from './fixtures';
import { milli } from '../../src/lib/money';
import { sampleSetup } from '../fixtures/sample-household';

const GROCERIES_ID = '00000000-0000-4000-8000-000000000401';
const RENT_ID = '00000000-0000-4000-8000-000000000301';
const PHONE_ID = '00000000-0000-4000-8000-000000000303';
const COFFEE_ID = '00000000-0000-4000-8000-000000000404';
const FUND_ID = '00000000-0000-4000-8000-000000000602';

/** Fails the test on any WCAG 2.2 AA violation that axe finds on the page as it is now. */
async function expectAccessible(page: Page): Promise<void> {
  // Controls fade between states (ADR 0013); check the colours they settle on, not a frame
  // halfway through a fade.
  await page.waitForFunction(() =>
    document.getAnimations().every((animation) => animation.playState !== 'running'),
  );
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(results.violations).toEqual([]);
}

const need = { tag: 'need', tier: 'B', locked: false, minimumPerPeriod: milli(0) } as const;

test('every response carries the security headers, including the app fallback', async ({
  page,
}) => {
  // Cloudflare reads _headers and does not serve it, so that path gets the app too.
  const rules = await page.request.get('/_headers');
  expect(await rules.text()).toContain('<div id="app">');

  for (const path of ['/', '/some/deep/link', '/_headers']) {
    const response = await page.request.get(path);
    expect(response.status()).toBe(200);
    const headers = response.headers();
    expect(headers['content-security-policy']).toBe(
      "default-src 'self'; connect-src https://api.ynab.com; img-src 'self' data:; " +
        "style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; " +
        "form-action 'none'",
    );
    expect(headers['referrer-policy']).toBe('no-referrer');
    expect(headers['x-content-type-options']).toBe('nosniff');
  }
});

// Every screen in both colour schemes (ADR 0013): Catppuccin Latte and Mocha.
for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`${colorScheme} scheme`, () => {
    test.use({ colorScheme });

    test('the connect screen and plan picker', async ({ page }) => {
      await mockYnab(page);
      await page.goto('/');
      await expect(page.getByRole('button', { name: 'Connect YNAB' })).toBeVisible();
      await expectAccessible(page);

      await page.getByRole('button', { name: 'Connect YNAB' }).click();
      await expect(page.getByRole('heading', { name: 'Choose a plan' })).toBeVisible();
      await expectAccessible(page);
    });

    test('the error screen when YNAB cannot list plans', async ({ page }) => {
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
      await expectAccessible(page);
    });

    test('the workspace with every section open and a change listed', async ({
      page,
      isMobile,
    }) => {
      await mockYnab(page);
      await seedSetup(page, 1_000_000, { [GROCERIES_ID]: need, [RENT_ID]: need });
      await connect(page);
      await expect(page.getByRole('heading', { level: 2, name: 'Household' })).toBeVisible();

      const changes = page.getByRole('region', { name: 'Changes' });
      await changes.getByRole('button', { name: 'Apply suggestions' }).click();
      await expect(changes.getByRole('checkbox').first()).toBeVisible();

      for (const name of ['Income', 'Setup']) {
        const toggle = page.getByRole('region', { name }).getByRole('heading', { level: 3 });
        const button = toggle.getByRole('button');
        if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click();
        await expect(button).toHaveAttribute('aria-expanded', 'true');
      }
      await expectAccessible(page);

      // Phones show one group at a time; wider screens have no tabs.
      const tabs = page.getByRole('tab');
      expect(await tabs.count()).toBe(isMobile ? 3 : 0);
      for (let i = 0; i < (await tabs.count()); i += 1) {
        await tabs.nth(i).click();
        await expect(tabs.nth(i)).toHaveAttribute('aria-selected', 'true');
        await expectAccessible(page);
      }
    });

    test('the boards with an item of each kind, and the item panel', async ({ page }) => {
      await mockYnab(page);
      await seedSetup(page, 1_000_000, {
        [RENT_ID]: { ...need, locked: true },
        [GROCERIES_ID]: { ...need, tier: 'S' },
        [PHONE_ID]: { ...need, unranked: true },
        [FUND_ID]: need,
        [COFFEE_ID]: { ...need, tag: 'excluded' },
      });
      await connect(page);
      // Place the selected item in each tier. One check is sufficient: all lanes are on screen each
      // time, and style.spec.ts checks the colours of their labels.
      const panel = await openItem(page, 'Phone (monthly, MF)');
      for (const tier of ['S', 'A', 'B', 'C', 'D']) {
        await panel.getByRole('button', { name: `Tier ${tier} for Phone` }).click();
        await expect(page.getByRole('list', { name: `Tier ${tier}` })).toContainText('Phone');
      }
      await expectAccessible(page);

      await panel.getByRole('button', { name: 'Move to…' }).click();
      await expect(panel.getByRole('group', { name: 'Move Phone' })).toBeFocused();
      await expectAccessible(page);

      await openItem(page, 'Coffee (no goal)');
      await expectAccessible(page);
    });

    test('a sort card, open and with its answer marked', async ({ page }) => {
      await mockYnab(page);
      await seedSetup(page, 1_000_000);
      await connect(page);
      await finishLater(page);
      await page.getByRole('button', { name: 'Sort 13 items' }).click();
      await answerCard(page, 'Want');
      const back = sortCard(page).getByRole('button', { name: 'Back' });
      const later = sortCard(page).getByRole('button', { name: 'Decide later' });
      await expect(back).toBeVisible();
      await expect(later).toHaveAttribute('aria-disabled', 'false');
      await expectAccessible(page);

      await back.click();
      await expect(sortCard(page).getByRole('button', { pressed: true })).toContainText('Want');
      await expect(later).toHaveAttribute('aria-disabled', 'false');
      await expectAccessible(page);
    });

    test('the board, the income and the result of the flow', async ({ page }) => {
      await mockYnab(page);
      await seedSetup(page, 0, {
        [RENT_ID]: { ...need, unranked: true },
        [GROCERIES_ID]: { ...need, tier: 'S' },
        [FUND_ID]: need,
      });
      await connect(page);
      await openCard(page, 'Water (every 2 months, NEED cadence 1 frequency 2)');
      // The cards of the other items can wait. Each asks two times.
      while ((await sortCard(page).count()) > 0) {
        await sortCard(page).getByRole('button', { name: 'Decide later' }).click();
      }
      const board = page.getByRole('region', { name: 'Rank items' });
      const next = board.getByRole('button', { name: 'Next: Income' });
      await expect(next).toBeVisible();
      await expect(page.locator('.flow [inert]')).toHaveCount(0);
      await expectAccessible(page);
      await board.getByRole('button', { name: 'Move to…' }).click();
      await expect(board.getByRole('group', { name: /^Move Rent/ })).toBeFocused();
      await expectAccessible(page);
      await board.getByRole('button', { name: 'Cancel' }).click();
      await next.click();

      const income = page.locator('.flow').getByRole('button', { name: 'Add income source' });
      await income.click();
      await expect(page.locator('.flow [inert]')).toHaveCount(0);
      await expectAccessible(page);
      await page.getByRole('button', { name: 'Skip' }).click();

      const result = page.getByRole('region', { name: 'Result' });
      await expect(result).toContainText('Add your income to see the split.');
      await expect(result).toContainText('Needs: 1 goal with no planning amount');
      await expect(page.locator('.flow [inert]')).toHaveCount(0);
      await expectAccessible(page);
      await result.getByRole('button', { name: 'Add income' }).click();
      const pay = page.locator('.flow').getByRole('textbox', { name: /^Net pay/ });
      await pay.last().fill('4000');
      await page.getByRole('button', { name: 'Show my split' }).click();
      await expect(result.getByRole('listitem', { name: 'Needs' })).toBeVisible();
      await expect(page.locator('.flow [inert]')).toHaveCount(0);
      await expectAccessible(page);
    });

    test('the workspace when the connection has expired', async ({ page }) => {
      const ynab = await mockYnab(page);
      await seedSetup(page, 1_000_000, { [GROCERIES_ID]: need });
      await connect(page);
      await expect(page.getByRole('heading', { level: 2, name: 'Household' })).toBeVisible();

      ynab.setExpired(true);
      await page.reload();
      await expect(page.getByRole('button', { name: 'Reconnect YNAB' })).toBeVisible();
      await expectAccessible(page);
    });

    test('the question before changes that are not saved are lost', async ({ page }) => {
      await mockYnab(page);
      await seedSetup(page, 0);
      await page.evaluate((planId) => {
        localStorage.setItem(`bb:setup:${planId}`, '{not json');
      }, HOUSEHOLD_ID);
      await connect(page);
      await page.getByRole('button', { name: 'Add income source' }).click();
      await page.getByRole('button', { name: 'Switch plan' }).click();
      const stay = page.getByRole('button', { name: 'Stay' });
      await expect(stay).toBeFocused();
      await expect(stay).toHaveAttribute('aria-disabled', 'false');
      await expectAccessible(page);
    });

    test('the sample plan: a card, and the main screen with Setup open', async ({ page }) => {
      await mockYnab(page);
      await page.goto('/');
      await page.getByRole('button', { name: 'Try a sample plan' }).click();
      await expect(page.getByRole('button', { name: 'Leave sample' })).toBeVisible();
      const later = sortCard(page).getByRole('button', { name: 'Decide later' });
      await expect(later).toHaveAttribute('aria-disabled', 'false');
      await expectAccessible(page);

      const fragment = await encodeShareFragment(sampleSetup());
      await page.evaluate((hash) => {
        location.hash = hash;
      }, fragment);
      await expect(page.getByText('A shared setup is waiting.')).toBeVisible();
      await finishLater(page);
      await page.getByRole('button', { name: /^Setup/ }).click();
      await expect(page.getByRole('button', { name: 'Save shares' })).toBeVisible();
      await expectAccessible(page);
    });

    test('the prompt for a setup from a link', async ({ page }) => {
      await mockYnab(page);
      await seedSetup(page, 1_000_000);
      const fragment = await encodeShareFragment({
        version: 1,
        planId: HOUSEHOLD_ID,
        categories: { [GROCERIES_ID]: need },
        incomeSources: [],
        weights: { S: 1, A: 2, B: 4, C: 8, D: 16 },
        shares: { need: 50, want: 30, savings: 20 },
        roundingUnit: 1000,
      });
      await page.goto(`/#${fragment}`);
      await page.getByRole('button', { name: 'Connect YNAB' }).click();
      await expect(page.getByRole('region', { name: 'Setup from a link' })).toBeVisible();
      await expectAccessible(page);
    });
  });
}

// Not a colour check: run it once, outside the scheme loop.
test('the CSP check catches a blocked inline script', async ({ page, cspViolations }) => {
  await page.goto('/');
  await page.evaluate(() => {
    const script = document.createElement('script');
    script.textContent = 'void 0';
    document.body.append(script);
  });
  await expect
    .poll(() => [...cspViolations])
    .toEqual([expect.stringMatching(/^CSP violation: script-src/)]);
  // The violation is what this test checks for, so the fixture's own check must not fail on it.
  cspViolations.length = 0;
});
