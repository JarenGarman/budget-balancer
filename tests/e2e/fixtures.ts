/**
 * Playwright helpers that stand in for YNAB: its API answers from `tests/fixtures/*.json`, and its
 * OAuth authorize page redirects straight back with a fake token. Any other outside host is
 * refused and recorded, so a test can assert the app talks to no one else (spec §2).
 */
import { readFileSync } from 'node:fs';
import { expect, test as base, type Locator, type Page, type Request } from '@playwright/test';

export { expect };

/**
 * Waits until the browser has drawn a frame. The app corrects its layout in that frame: a
 * `ResizeObserver` gives it the height of the pinned summary. On a slow machine a test can act and
 * measure many times between two frames, and get a position that no user sees. WebKit can also scroll to
 * a focused control after `focus()` returns.
 */
export async function nextFrame(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          setTimeout(resolve, 0);
        });
      }),
  );
}

/**
 * Playwright's `test`, failing any test in which the page reports a Content-Security-Policy
 * violation. The preview server sends the production CSP (`public/_headers`), so a blocked inline
 * style or script, or a request to another host, fails the test that caused it.
 * `cspViolations` holds what was reported so far.
 *
 * It also fails any test in which the page has an uncaught error. `pageErrors` holds those errors.
 */
export const test = base.extend<{ cspViolations: string[]; pageErrors: string[] }>({
  pageErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => {
        errors.push(String(error));
      });
      await use(errors);
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
  cspViolations: [
    async ({ page }, use) => {
      const violations: string[] = [];
      // The init script runs again on each navigation and logs each violation; the page's
      // `console` listener collects them.
      await page.addInitScript(() => {
        document.addEventListener('securitypolicyviolation', (event) => {
          console.error(`CSP violation: ${event.violatedDirective} ${event.blockedURI}`);
        });
      });
      page.on('console', (message) => {
        if (message.text().startsWith('CSP violation:')) violations.push(message.text());
      });
      await use(violations);
      // The event is queued: give one caused by the last action a frame to reach the listener.
      if (!page.isClosed()) await nextFrame(page);
      expect(violations).toEqual([]);
    },
    { auto: true },
  ],
});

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
  /**
   * Adds a category to the categories endpoint's answers from now on: a copy of Rent with this ID and
   * name, and with these fields in place of its own.
   */
  addCategory(id: string, name: string, fields?: Record<string, unknown>): void;
}

/** The part of the categories endpoint's answer that `editCategory` and `addCategory` use. */
interface CategoriesBody {
  data: { category_groups: { categories: { id: string; name: string }[] }[] };
}

/** The answers of YNAB's API. The default is the fixture with a category for each kind of goal. */
export interface YnabAnswers {
  plans?: unknown;
  categories?: CategoriesBody;
}

/** The ID of Rent in each fixture. `addCategory` copies Rent. */
const RENT_ID = '00000000-0000-4000-8000-000000000301';

/** Routes YNAB's API and authorize page for `page`. Call before the first `goto`. */
export async function mockYnab(page: Page, answers: YnabAnswers = {}): Promise<YnabMock> {
  let expired = false;
  const plans = answers.plans ?? PLANS;
  // `CATEGORIES` comes from `JSON.parse`, so it has no type. It is our own fixture, not external data.
  const categories = structuredClone(answers.categories ?? (CATEGORIES as CategoriesBody));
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
    addCategory: (id, name, fields = {}) => {
      const bills = categories.data.category_groups.find((g) =>
        g.categories.some((c) => c.id === RENT_ID),
      );
      const rent = bills?.categories.find((c) => c.id === RENT_ID);
      if (bills === undefined || rent === undefined) throw new Error('no Rent in the fixture');
      bills.categories.push({ ...rent, ...fields, id, name });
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
      await route.fulfill({ json: plans, headers: cors });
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
 * Waits until the main screen shows with the plan's categories. Its headings show before that, and
 * it says "0 categories loaded" when the connection has expired.
 */
export async function categoriesLoaded(page: Page): Promise<void> {
  await expect(page.getByText(/[1-9]\d* categories loaded/)).toBeVisible();
}

/** Opens the panel of an item on a board or in the Excluded row, and gives the panel. */
export async function openItem(page: Page, name: string): Promise<Locator> {
  await page.getByRole('button', { name, exact: true }).click();
  const panel = page.getByRole('region', { name, exact: true });
  await expect(panel.getByRole('heading', { name })).toBeFocused();
  return panel;
}

/**
 * Leaves the flow and opens the main screen. The flow opens by itself while no item is sorted
 * (spec §5.10).
 */
export async function finishLater(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Finish later' }).click();
  await expect(page.getByRole('region', { name: 'Summary' })).toBeVisible();
  // The main screen ignores input at first. A click waits for that, but `focus()` does not.
  await expect(page.locator('[inert]')).toHaveCount(0);
}

/** The answers of a sort card. */
export type Answer = 'Need' | 'Want' | 'Savings' | 'Excluded';

/** The open sort card. */
export function sortCard(page: Page): Locator {
  return page.getByRole('region', { name: 'Sort items' });
}

/**
 * Opens the sort cards of the items with a goal from the main screen, and goes to the card of the item
 * `name` with "Decide later". The click waits while the card ignores input (`aria-disabled`).
 */
export async function openCard(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: /^Sort \d+ items?$/ }).click();
  const heading = sortCard(page).getByRole('heading');
  await expect(heading).toBeFocused();
  while ((await heading.textContent())?.trim() !== name) {
    const position = await sortCard(page)
      .getByText(/^Item \d+ of \d+$/)
      .textContent();
    await sortCard(page).getByRole('button', { name: 'Decide later' }).click();
    await expect(sortCard(page).getByText(position ?? '', { exact: true })).toHaveCount(0);
  }
}

/** Chooses an answer on the open sort card. */
export async function answerCard(page: Page, answer: Answer): Promise<void> {
  await sortCard(page)
    .getByRole('button', { name: new RegExp(`^${answer}`) })
    .click();
}

/**
 * Opens the first board from the main screen. The run of the items with no goal is the shortest way:
 * it has one card.
 */
export async function openBoard(page: Page): Promise<void> {
  await page.getByRole('button', { name: /with no goal$/ }).click();
  await expect(sortCard(page)).toBeVisible();
  while ((await sortCard(page).count()) > 0) {
    await sortCard(page).getByRole('button', { name: 'Decide later' }).click();
  }
  await expect(page.getByRole('region', { name: 'Rank items' })).toBeVisible();
}

/**
 * Saves `setup` on this device, and opens its plan on connect. Call after `mockYnab`. The app checks the
 * setup when it reads it, so a test can also save one that has no value for a newer field.
 */
export async function saveSetup(page: Page, setup: { planId: string }): Promise<void> {
  await page.goto('/');
  await page.evaluate(
    ({ planId, json }) => {
      localStorage.setItem('bb:last-plan', planId);
      localStorage.setItem(`bb:setup:${planId}`, json);
    },
    { planId: setup.planId, json: JSON.stringify(setup) },
  );
}

/** The setup of this plan that the app saved on this device. */
export async function savedSetup(page: Page, planId: string): Promise<unknown> {
  const json = await page.evaluate((id) => localStorage.getItem(`bb:setup:${id}`), planId);
  if (json === null) throw new Error(`no saved setup for the plan ${planId}`);
  return JSON.parse(json);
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
  const setup = {
    version: 1,
    planId: HOUSEHOLD_ID,
    categories,
    incomeSources: [
      {
        id: 's1',
        name: 'Pay',
        netPerPaycheck: monthlyIncome,
        paychecksPerYear: 12,
        smoothingSetAsidePerPaycheck: 0,
        retirementPerPaycheck: 0,
      },
    ],
    weights: { S: 1, A: 2, B: 4, C: 8, D: 16 },
    shares: { need: 50, want: 30, savings: 20 },
  };
  await saveSetup(page, setup);
}

/** The settings of a ranked item on the Needs board. */
export const need = { tag: 'need', tier: 'B', locked: false, minimumPerPeriod: 0 } as const;

/** The name of item 21 on the long board: 60 characters with no space. */
export const LONG_NAME = 'Household'.repeat(7).slice(0, 60);

/**
 * Opens the main screen with 40 items on the Needs board, each with the settings `item`. `prepare` runs
 * before the plan opens.
 */
export async function openLongBoard(
  page: Page,
  item: Record<string, unknown> = need,
  prepare: (page: Page) => Promise<void> = () => Promise.resolve(),
): Promise<void> {
  const ynab = await mockYnab(page);
  const ids = Array.from(
    { length: 40 },
    (_, i) => `00000000-0000-4000-8000-${String(9000 + i).padStart(12, '0')}`,
  );
  ids.forEach((id, i) => {
    ynab.addCategory(id, i === 20 ? LONG_NAME : `Item ${String(i + 1)}`);
  });
  await seedSetup(page, 10_000_000, Object.fromEntries(ids.map((id) => [id, item])));
  await prepare(page);
  await connect(page);
  await expect(page.getByRole('button', { name: 'Item 40', exact: true })).toBeVisible();
}

/** A place on the screen, in pixels from the top left. */
export type Place = readonly [x: number, y: number];

/** One press on this place, on whatever is there. */
export async function pressAt(page: Page, [x, y]: Place, hasTouch: boolean): Promise<void> {
  await (hasTouch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
}

/**
 * Two presses on one place, as near to each other as a double tap. `across` is where on the target,
 * from 0 (its left edge) to 1. Gives the place.
 */
export async function doubleTap(
  page: Page,
  target: Locator,
  hasTouch: boolean,
  across = 0.5,
): Promise<Place> {
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  if (box === null) throw new Error('the button is not on the page');
  const [x, y] = [box.x + box.width * across, box.y + box.height / 2];
  if (hasTouch) {
    await page.touchscreen.tap(x, y);
    await page.touchscreen.tap(x, y);
  } else {
    await page.mouse.dblclick(x, y);
  }
  return [x, y];
}
