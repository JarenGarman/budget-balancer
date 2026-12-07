/**
 * Playwright helpers that stand in for YNAB: its API answers from `tests/fixtures/*.json`, and its
 * OAuth authorize page redirects straight back with a fake token. Any other outside host is
 * refused and recorded, so a test can assert the app talks to no one else (spec §2).
 */
import { readFileSync } from 'node:fs';
import type { Page, Request } from '@playwright/test';

const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8'));

export const PLANS = fixture('plans.json');
export const CATEGORIES = fixture('categories.json');
export const HOUSEHOLD_ID = '11111111-1111-4111-8111-111111111111';

/** The fake token the authorize page hands back. */
export const TOKEN = 'e2e-token';

export interface YnabMock {
  /** Every request sent to `api.ynab.com`. */
  apiRequests: Request[];
  /** Requests to any host other than the app, YNAB's API and YNAB's authorize page. */
  otherHosts: string[];
  /** Makes the categories endpoint answer 401 (`true`) or normally (`false`) from now on. */
  setExpired(expired: boolean): void;
  /**
   * Changes a category's fields in the categories endpoint's answers from now on. Throws if the
   * fixture has no category with that id.
   */
  editCategory(id: string, fields: Record<string, unknown>): void;
}

interface CategoriesBody {
  data: { category_groups: { categories: { id: string }[] }[] };
}

/** Routes YNAB's API and authorize page for `page`. Call before the first `goto`. */
export async function mockYnab(page: Page): Promise<YnabMock> {
  let expired = false;
  const categories = structuredClone(CATEGORIES) as CategoriesBody;
  const mock: YnabMock = {
    apiRequests: [],
    otherHosts: [],
    setExpired: (value) => {
      expired = value;
    },
    editCategory: (id, fields) => {
      const found = categories.data.category_groups
        .flatMap((g) => g.categories)
        .find((c) => c.id === id);
      if (found === undefined) throw new Error(`no category ${id} in the fixture`);
      Object.assign(found, fields);
    },
  };

  // Playwright runs the most recently added matching route first, so the YNAB routes below win
  // over this catch-all for their hosts; everything else outside localhost is refused.
  await page.route(
    (url) => url.hostname !== 'localhost',
    async (route) => {
      mock.otherHosts.push(new URL(route.request().url()).host);
      await route.abort('blockedbyclient');
    },
  );

  await page.route('https://api.ynab.com/**', async (route) => {
    const request = route.request();
    mock.apiRequests.push(request);
    const path = new URL(request.url()).pathname;
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: cors });
    } else if (path === '/v1/plans') {
      await route.fulfill({ json: PLANS, headers: cors });
    } else if (/^\/v1\/plans\/[^/]+\/categories$/.test(path)) {
      await (expired
        ? route.fulfill({ status: 401, json: { error: { id: '401' } }, headers: cors })
        : route.fulfill({ json: categories, headers: cors }));
    } else {
      await route.fulfill({ status: 404, json: {}, headers: cors });
    }
  });

  // YNAB's authorize page: send the browser straight back with a token and the same state.
  await page.route('https://app.ynab.com/oauth/authorize?**', async (route) => {
    const url = new URL(route.request().url());
    const back = new URL(url.searchParams.get('redirect_uri') ?? '');
    back.hash = new URLSearchParams({
      access_token: TOKEN,
      token_type: 'bearer',
      expires_in: '7200',
      state: url.searchParams.get('state') ?? '',
    }).toString();
    // A page that redirects, not a 302: Playwright cannot fulfill a redirect status in WebKit.
    await route.fulfill({
      contentType: 'text/html',
      body: `<script>location.replace(${JSON.stringify(back.toString())})</script>`,
    });
  });

  return mock;
}

/** Opens the app and connects through the fake YNAB login. */
export async function connect(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: 'Connect YNAB' }).click();
}

/**
 * Saves a setup for the Household plan with `monthlyIncome` milliunits of income a month and the
 * given category settings, and opens that plan on connect. Call after `mockYnab`.
 */
export async function seedSetup(
  page: Page,
  monthlyIncome: number,
  categories: Record<string, unknown> = {},
): Promise<void> {
  await page.goto('/');
  await page.evaluate(
    ({ planId, income, cats }) => {
      localStorage.setItem('bb:last-plan', planId);
      localStorage.setItem(
        `bb:setup:${planId}`,
        JSON.stringify({
          version: 1,
          planId,
          categories: cats,
          incomeSources: [
            {
              id: 's1',
              name: 'Pay',
              netPerPaycheck: income,
              paychecksPerYear: 12,
              smoothingSetAsidePerPaycheck: 0,
              retirementPerPaycheck: 0,
            },
          ],
          weights: { S: 1, A: 2, B: 4, C: 8, D: 16 },
          shares: { need: 50, want: 30, savings: 20 },
        }),
      );
    },
    { planId: HOUSEHOLD_ID, income: monthlyIncome, cats: categories },
  );
}
