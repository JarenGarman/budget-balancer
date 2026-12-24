import {
  connect,
  expect,
  finishLater,
  HOUSEHOLD_ID,
  mockYnab,
  sortCard,
  test,
  TOKEN,
} from './fixtures';

test('connects, picks a plan and opens its workspace', async ({ page }) => {
  const ynab = await mockYnab(page);
  await connect(page);

  await expect(page.getByRole('heading', { name: 'Choose a plan' })).toBeVisible();
  expect(page.url()).not.toContain('access_token');
  expect(page.url()).not.toContain('#');

  await page.getByRole('button', { name: 'Household' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Household' })).toBeVisible();
  await finishLater(page);
  await expect(page.getByText(/\d+ categories loaded/)).toBeVisible();

  for (const request of ynab.apiRequests.filter((r) => r.method() !== 'OPTIONS')) {
    expect(request.method()).toBe('GET');
    expect(request.headers().authorization).toBe(`Bearer ${TOKEN}`);
  }
  expect(ynab.apiRequests.map((r) => new URL(r.url()).pathname)).toContain(
    `/v1/plans/${HOUSEHOLD_ID}/categories`,
  );
  expect(ynab.otherHosts).toEqual([]);
});

test('signs in from a deep path through the registered root redirect URI', async ({
  page,
  baseURL,
}) => {
  await mockYnab(page);
  const authorize = page.waitForRequest('https://app.ynab.com/oauth/authorize?**');
  await page.goto('/some/deep/link');
  await page.getByRole('button', { name: 'Connect YNAB' }).click();

  const redirect = new URL((await authorize).url()).searchParams.get('redirect_uri');
  expect(redirect).toBe(new URL('/', baseURL).toString());
  await expect(page.getByRole('heading', { name: 'Choose a plan' })).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/');
});

test('keeps the token out of localStorage and the login state out of storage', async ({ page }) => {
  await mockYnab(page);
  await connect(page);
  await expect(page.getByRole('heading', { name: 'Choose a plan' })).toBeVisible();

  const stored = await page.evaluate(() => ({
    local: Object.keys(localStorage).map((key) => `${key}=${localStorage.getItem(key) ?? ''}`),
    state: sessionStorage.getItem('bb.oauth.state'),
  }));
  expect(stored.local.join('\n')).not.toContain(TOKEN);
  expect(stored.state).toBeNull();
});

test('reopens the last plan on reload', async ({ page }) => {
  await mockYnab(page);
  await connect(page);
  await page.getByRole('button', { name: 'Side business' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Side business' })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('heading', { level: 2, name: 'Side business' })).toBeVisible();
});

test('asks to reconnect and keeps the plan on screen when YNAB answers 401', async ({ page }) => {
  const ynab = await mockYnab(page);
  await connect(page);
  await page.getByRole('button', { name: 'Household' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Household' })).toBeVisible();

  ynab.setExpired(true);
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('connection to YNAB has expired');
  await expect(page.getByRole('heading', { level: 2, name: 'Household' })).toBeVisible();

  ynab.setExpired(false);
  await page.getByRole('button', { name: 'Reconnect YNAB' }).click();
  // The page before the login has the heading too. A card shows only after the categories load.
  await expect(sortCard(page)).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'Household' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('lays out the groups for the screen size', async ({ page }) => {
  await mockYnab(page);
  await connect(page);
  await page.getByRole('button', { name: 'Household' }).click();
  await finishLater(page);
  const changes = page.getByRole('region', { name: 'Changes' });
  await expect(changes).toBeVisible();

  const width = page.viewportSize()?.width ?? 0;
  if (width < 768) {
    const tabs = page.getByRole('tab');
    await expect(tabs).toHaveText(['Needs', 'Wants', 'Savings']);
    await page.getByRole('tab', { name: 'Needs' }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('tab', { name: 'Wants' })).toBeFocused();
    await expect(page.getByRole('tabpanel')).toContainText('No items in Wants yet.');
    await expect(page.getByRole('tabpanel')).toHaveCount(1);
  } else {
    await expect(page.getByRole('tablist')).toHaveCount(0);
    const summary = await page.getByRole('region', { name: 'Summary' }).boundingBox();
    const needs = await page.getByRole('region', { name: 'Needs' }).boundingBox();
    const savings = await page.getByRole('region', { name: 'Savings' }).boundingBox();
    const side = await changes.boundingBox();
    expect(needs && savings && side).toBeTruthy();
    // Three columns side by side, and the changes panel to their right.
    expect(savings?.x ?? 0).toBeGreaterThan(needs?.x ?? 0);
    expect(savings?.y).toBe(needs?.y);
    expect(side?.x ?? 0).toBeGreaterThan(savings?.x ?? 0);
    if (width >= 1024) {
      // Summary and changes share the side panel (spec §5.10).
      expect(summary?.x).toBe(side?.x);
      expect(summary?.y ?? 0).toBeLessThan(side?.y ?? 0);
    }
  }
});

test('says why when YNAB refuses the sign-in', async ({ page }) => {
  const ynab = await mockYnab(page);
  await page.goto('/');
  await page.evaluate(() => {
    sessionStorage.setItem('bb.oauth.state', 's');
  });
  await page.goto('/?refused#error=access_denied&state=s');
  await expect(page.getByRole('alert')).toContainText('YNAB access was not granted');
  await expect(page.getByRole('button', { name: 'Connect YNAB' })).toBeEnabled();
  expect(page.url()).not.toContain('#');
  expect(ynab.apiRequests).toEqual([]);
});
