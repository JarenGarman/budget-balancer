/**
 * Every screen, in every Playwright project, under the production security headers: axe finds no
 * WCAG 2.2 AA violation and the browser reports no Content-Security-Policy violation. The preview
 * server sends the headers from `public/_headers`, as Cloudflare does (see vite.config.ts).
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test as base, type Page } from '@playwright/test';
import { encodeShareFragment } from '../../src/lib/setup/share';
import { connect, HOUSEHOLD_ID, mockYnab, seedSetup } from './fixtures';

const GROCERIES_ID = '00000000-0000-4000-8000-000000000401';
const RENT_ID = '00000000-0000-4000-8000-000000000301';

const test = base.extend<{ cspViolations: string[] }>({
  cspViolations: async ({ page }, use) => {
    const violations: string[] = [];
    // The event names the blocked directive; logging it lets one listener catch it on every page.
    await page.addInitScript(() => {
      document.addEventListener('securitypolicyviolation', (event) => {
        console.error(`CSP violation: ${event.violatedDirective} ${event.blockedURI}`);
      });
    });
    page.on('console', (message) => {
      if (message.text().startsWith('CSP violation:')) violations.push(message.text());
    });
    await use(violations);
    expect(violations).toEqual([]);
  },
});

/** Fails the test on any WCAG 2.2 AA violation that axe finds on the page as it is now. */
async function expectAccessible(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(results.violations).toEqual([]);
}

const need = { tag: 'need', tier: 'B', locked: false, minimumPerPeriod: 0 } as const;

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
        'form-action https://app.ynab.com',
    );
    expect(headers['referrer-policy']).toBe('no-referrer');
    expect(headers['x-content-type-options']).toBe('nosniff');
  }
});

test('the connect screen and plan picker', async ({ page, cspViolations }) => {
  await mockYnab(page);
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Connect YNAB' })).toBeVisible();
  await expectAccessible(page);

  await page.getByRole('button', { name: 'Connect YNAB' }).click();
  await expect(page.getByRole('heading', { name: 'Choose a plan' })).toBeVisible();
  await expectAccessible(page);
  expect(cspViolations).toEqual([]);
});

test('the error screen when YNAB cannot list plans', async ({ page, cspViolations }) => {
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
  expect(cspViolations).toEqual([]);
});

test('the workspace with every section open and a change listed', async ({
  page,
  cspViolations,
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

  // Phones show one group at a time.
  const tabs = page.getByRole('tab');
  for (let i = 0; i < (await tabs.count()); i += 1) {
    await tabs.nth(i).click();
    await expect(tabs.nth(i)).toHaveAttribute('aria-selected', 'true');
    await expectAccessible(page);
  }
  expect(cspViolations).toEqual([]);
});

test('the workspace when the connection has expired', async ({ page, cspViolations }) => {
  const ynab = await mockYnab(page);
  await seedSetup(page, 1_000_000, { [GROCERIES_ID]: need });
  await connect(page);
  await expect(page.getByRole('heading', { level: 2, name: 'Household' })).toBeVisible();

  ynab.setExpired(true);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Reconnect YNAB' })).toBeVisible();
  await expectAccessible(page);
  expect(cspViolations).toEqual([]);
});

test('the prompt for a setup from a link', async ({ page, cspViolations }) => {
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
  expect(cspViolations).toEqual([]);
});
