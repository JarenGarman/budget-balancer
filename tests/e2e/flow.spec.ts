/** The flow from the first card to the split (spec §5.10). */
import type { Locator, Page } from '@playwright/test';
import { encodeShareFragment } from '../../src/lib/setup/share';
import {
  answerCard,
  connect,
  expect,
  finishLater,
  HOUSEHOLD_ID,
  mockYnab,
  nextFrame,
  openBoard,
  openItem,
  seedSetup,
  sortCard,
  test,
  type Answer,
} from './fixtures';
import { milli } from '../../src/lib/money';

const RENT_ID = '00000000-0000-4000-8000-000000000301';
const FUND_ID = '00000000-0000-4000-8000-000000000602';
const RENT = 'Rent (monthly, NEED)';
const VACATION = 'Vacation (TBD)';

/** The items with a goal, in the order of the cards. */
const ANSWERS: readonly (readonly [string, Answer])[] = [
  [RENT, 'Need'],
  ['Water (every 2 months, NEED cadence 1 frequency 2)', 'Need'],
  ['Phone (monthly, MF)', 'Need'],
  ['Car loan (monthly, DEBT)', 'Need'],
  ['Insurance (every 3 months, cadence 4)', 'Need'],
  ['Groceries (weekly, cadence 2)', 'Need'],
  ['Fuel (every 2 weeks, cadence 2 frequency 2)', 'Need'],
  ['Dining out (monthly, snoozed)', 'Want'],
  ['Subscriptions (yearly, cadence 13)', 'Excluded'],
  ['Passport renewal (every 2 years, cadence 14)', 'Savings'],
  ['New laptop (NEED, target date, no repeat)', 'Savings'],
  [VACATION, 'Savings'],
  ['Emergency fund (TB, no date)', 'Savings'],
];

const need = { tag: 'need', tier: 'B', locked: false, minimumPerPeriod: milli(0) } as const;

const step = (page: Page, name: 'Rank items' | 'Income' | 'Result'): Locator =>
  page.locator('.flow').and(page.getByRole('region', { name }));

const QUESTION = /Which would you protect most\?$/;

/** Ranks every item of the open board in the tier, and gives how many. */
async function rankAll(board: Locator, tier: 'S' | 'A' | 'B' | 'C' | 'D'): Promise<number> {
  const button = board.getByRole('button', { name: new RegExp(`^Tier ${tier} for `) });
  let placed = 0;
  while ((await button.count()) > 0) {
    const name = ((await button.textContent()) ?? '').replace(/\s+/g, ' ').trim();
    await button.click();
    await expect(board.getByRole('button', { name, exact: true })).toHaveCount(0);
    placed += 1;
  }
  return placed;
}

/**
 * Two presses on one place, as near to each other as a double tap. `across` is where on the target,
 * from 0 (its left edge) to 1.
 */
async function doubleTap(
  page: Page,
  target: Locator,
  hasTouch: boolean,
  across = 0.5,
): Promise<void> {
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
}

test('takes a new user from the first card to the split, and keeps every answer', async ({
  page,
}) => {
  const ynab = await mockYnab(page);
  await connect(page);
  await page.getByRole('button', { name: 'Household' }).click();

  for (const [i, [name, answer]] of ANSWERS.entries()) {
    await expect(sortCard(page).getByRole('heading', { name })).toBeFocused();
    await expect(page.getByText(`Item ${String(i + 1)} of 13`)).toBeVisible();
    // The split does not show before the result.
    await expect(page.getByRole('region', { name: 'Summary' })).toHaveCount(0);
    await answerCard(page, answer);
  }

  const board = step(page, 'Rank items');
  await expect(board.getByText('Needs, board 1 of 3', { exact: true })).toBeVisible();
  await expect(board.getByRole('heading', { name: QUESTION })).toBeFocused();
  expect(await rankAll(board, 'A')).toBe(7);
  await expect(board.getByRole('heading', { name: 'All ranked' })).toBeFocused();
  await board.getByRole('button', { name: 'Next: Wants' }).click();

  // Not all items need a place: this one counts as B.
  await expect(board.getByText('Wants, board 2 of 3', { exact: true })).toBeVisible();
  await expect(board.getByText('1 not ranked. It counts as B.')).toBeVisible();
  await board.getByRole('button', { name: 'Next: Savings' }).click();

  await expect(board.getByText('Savings, board 3 of 3', { exact: true })).toBeVisible();
  await board.getByRole('button', { name: VACATION, exact: true }).click();
  await expect(board.getByRole('heading', { name: VACATION })).toBeFocused();
  await board.getByRole('button', { name: 'Move to…' }).click();
  await board
    .getByRole('group', { name: /^Move Vacation/ })
    .getByRole('button', { name: 'Wants' })
    .click();
  await expect(page.getByText(`${VACATION} moved to Wants.`)).toBeAttached();
  await expect(board.getByRole('button', { name: VACATION, exact: true })).toHaveCount(0);
  await rankAll(board, 'C');
  // This goal has no monthly amount in YNAB, so the board asks for one.
  const amount = board.getByRole('textbox', { name: 'Planning amount for Emergency fund' });
  await amount.fill('100');
  await board.getByRole('button', { name: 'Next: Income' }).click();

  const income = step(page, 'Income');
  await expect(income.getByRole('heading', { name: 'What is your income?' })).toBeFocused();
  await income.getByRole('button', { name: 'Add income source' }).click();
  await income.getByRole('textbox', { name: /^Net pay/ }).fill('5000');
  await income.getByRole('textbox', { name: /^Paychecks per year/ }).fill('12');
  await income.getByRole('button', { name: 'Show my split' }).click();

  const result = step(page, 'Result');
  await expect(result.getByRole('heading', { name: 'Your split' })).toBeFocused();
  const needs = result.getByRole('listitem', { name: 'Needs' });
  await expect(needs).toContainText('target 50% ($2,500.00)');
  // Without the text that CSS removes. Phones remove the line above, also for screen readers.
  await expect(needs).toContainText(/target 50%/i, { useInnerText: true });
  await expect(result.getByRole('listitem').filter({ hasText: 'to rank' })).toHaveText([
    /Wants: 2 to rank/,
  ]);
  await result.getByRole('button', { name: 'Rank Wants' }).click();
  expect(await rankAll(board, 'S')).toBe(2);
  await board.getByRole('button', { name: 'Next: Your split' }).click();
  await expect(result.getByText('to rank')).toHaveCount(0);
  const shown = (await needs.textContent()) ?? '';
  await result.getByRole('button', { name: 'Open main screen' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Household' })).toBeFocused();

  // The flow does not open again, and the main screen has every answer.
  await page.reload();
  const summary = page.getByRole('region', { name: 'Summary' });
  await expect(summary.getByRole('listitem', { name: 'Needs' })).toHaveText(shown);
  await expect(page.getByRole('button', { name: /^Sort \d+ items?$/ })).toHaveCount(0);
  await expect(page.getByText(/^To rank/)).toHaveCount(0);
  for (const [group, tier, item] of [
    ['need', 'A', RENT],
    ['want', 'S', VACATION],
    ['savings', 'C', 'New laptop (NEED, target date, no repeat)'],
  ] as const) {
    await expect(
      page.locator(`#panel-${group}`).getByRole('list', {
        name: `Tier ${tier}`,
        includeHidden: true,
      }),
    ).toContainText(item);
  }
  expect(ynab.otherHosts).toEqual([]);
});

test('asks about a shared setup first, and opens the flow only after Cancel', async ({ page }) => {
  await mockYnab(page);
  const fragment = await encodeShareFragment({
    version: 1,
    planId: HOUSEHOLD_ID,
    categories: { [RENT_ID]: need },
    incomeSources: [],
    weights: { S: 1, A: 2, B: 4, C: 8, D: 16 },
    shares: { need: 60, want: 20, savings: 20 },
    roundingUnit: 1000,
  });
  const openLink = async (): Promise<Locator> => {
    await page.goto(`/#${fragment}`);
    return page.getByRole('region', { name: 'Setup from a link' });
  };

  const prompt = await openLink();
  await page.getByRole('button', { name: 'Connect YNAB' }).click();
  await page.getByRole('button', { name: 'Household' }).click();
  await expect(prompt).toBeVisible();
  await expect(page.getByRole('region', { name: 'Summary' })).toBeVisible();
  await expect(sortCard(page)).toHaveCount(0);
  await prompt.getByRole('button', { name: 'Cancel' }).click();
  await expect(sortCard(page).getByRole('heading', { name: RENT })).toBeFocused();

  // The same link again, during the flow. The user takes it, and one of its items is sorted.
  await openLink();
  await prompt.getByRole('button', { name: 'Replace setup' }).click();
  await expect(sortCard(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Sort 12 items' })).toBeVisible();
});

test('goes through every item again from Setup', async ({ page }) => {
  await mockYnab(page);
  await seedSetup(page, 1_000_000, { [RENT_ID]: { ...need, tier: 'S' } });
  await connect(page);
  await page.getByRole('button', { name: /^Setup/ }).click();
  await page.getByRole('button', { name: 'Review all items' }).click();
  await expect(sortCard(page).getByRole('heading', { name: RENT })).toBeFocused();
  await expect(page.getByText('Item 1 of 13')).toBeVisible();
  await expect(sortCard(page).getByRole('button', { pressed: true })).toHaveText(
    /Need.*Your answer/,
  );
  await answerCard(page, 'Need');
  await expect(page.getByText('Item 2 of 13')).toBeVisible();
  await finishLater(page);
  // The same answer keeps the tier.
  await openItem(page, RENT);
  await expect(page.getByRole('button', { name: `Tier S for ${RENT}` })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('a double tap acts on one step, up to the main screen', async ({ page, hasTouch }) => {
  await mockYnab(page);
  await seedSetup(page, 0, { [RENT_ID]: { ...need, unranked: true } });
  await connect(page);
  await page.getByRole('button', { name: /with no goal$/ }).click();
  await answerCard(page, 'Excluded');
  await page.evaluate(() => {
    document.addEventListener('click', ({ target }) => {
      const button = target instanceof Element ? target.closest('button') : null;
      if (button !== null) document.body.dataset.presses = button.textContent.trim();
    });
  });
  while ((await sortCard(page).count()) > 0) {
    await sortCard(page).getByRole('button', { name: 'Decide later' }).click();
  }
  const ready = () => expect(page.locator('[inert]')).toHaveCount(0);
  for (const [name, button, next] of [
    ['Rank items', 'Next: Income', 'Income'],
    ['Income', 'Show my split', 'Result'],
  ] as const) {
    await ready();
    await doubleTap(page, step(page, name).getByRole('button', { name: button }), hasTouch);
    await expect(step(page, next)).toBeVisible();
    await ready();
    await expect(page.locator('body')).toHaveAttribute('data-presses', button);
    await expect(step(page, next)).toBeVisible();
  }
  const close = page.getByRole('button', { name: 'Open main screen' });
  await doubleTap(page, close, hasTouch);
  await expect(page.getByRole('region', { name: 'Summary' })).toBeVisible();
  await ready();
  await expect(page.locator('body')).toHaveAttribute('data-presses', 'Open main screen');
});

test('goes from the result to a planning amount that the user skipped, and counts it', async ({
  page,
}) => {
  await mockYnab(page);
  await seedSetup(page, 5_000_000, { [FUND_ID]: { ...need, tag: 'savings' } });
  await connect(page);
  await openBoard(page);
  const board = step(page, 'Rank items');
  const result = step(page, 'Result');
  await board.getByRole('button', { name: 'Next: Your split' }).click();

  const missing = result.getByText('Savings: 1 goal with no planning amount');
  const savings = result.getByRole('listitem', { name: 'Savings' });
  await expect(missing).toBeVisible();
  // Not the end of a larger share, such as 10.0%.
  await expect(savings).toContainText(/(?<!\d)0\.0%/);

  await result.getByRole('button', { name: 'Add amount for Savings' }).click();
  await expect(board.getByText('Savings, board 1 of 1', { exact: true })).toBeVisible();
  const amount = board.getByRole('textbox', { name: 'Planning amount for Emergency fund' });
  await amount.fill('500');
  await board.getByRole('button', { name: 'Next: Your split' }).click();
  await expect(savings).toContainText('10.0%');
  await expect(missing).toHaveCount(0);
});

test('takes 0 as a planning amount', async ({ page }) => {
  await mockYnab(page);
  await seedSetup(page, 5_000_000, { [FUND_ID]: { ...need, tag: 'savings' } });
  await connect(page);
  await openBoard(page);
  const board = step(page, 'Rank items');
  const amount = board.getByRole('textbox', { name: 'Planning amount for Emergency fund' });
  // The click waits until the step takes input. The browser reports the 0 only if the field did not
  // show a 0 before.
  await amount.click();
  await amount.fill('0');
  await amount.press('Tab');
  await expect(board.getByText('Counted at your planning amount.')).toBeVisible();
  await expect(amount).toHaveValue('0');
});

test('a double tap on "Move to…" or "Cancel" moves nothing and stays on the board', async ({
  page,
  hasTouch,
}) => {
  await mockYnab(page);
  await seedSetup(page, 0, { [RENT_ID]: { ...need, unranked: true } });
  await connect(page);
  await openBoard(page);
  const board = step(page, 'Rank items');
  const move = board.getByRole('button', { name: 'Move to…' });
  const places = board.getByRole('group', { name: /^Move Rent/ });
  const ready = () => expect(board.locator('[inert], [aria-disabled="true"]')).toHaveCount(0);
  // Another place is under each part of the button.
  for (const across of [0.1, 0.5, 0.9]) {
    await ready();
    await doubleTap(page, move, hasTouch, across);
    await expect(places).toBeFocused();
    await ready();
    await expect(places).toBeFocused();
    await expect(board.getByRole('button', { name: RENT, exact: true })).toBeVisible();

    // The second press can move the focus, because it is on another button or on none.
    await doubleTap(page, places.getByRole('button', { name: 'Cancel' }), hasTouch, across);
    await expect(move).toBeVisible();
    await ready();
    await expect(move).toBeVisible();
    await expect(places).toHaveCount(0);
  }
  await move.click();
  await places.getByRole('button', { name: 'Cancel' }).click();
  await expect(move).toBeFocused();
});

test('a double tap on an item that the controls then cover does not place it', async ({
  page,
  hasTouch,
}) => {
  const ynab = await mockYnab(page);
  const ids = Array.from(
    { length: 40 },
    (_, i) => `00000000-0000-4000-8000-${String(9000 + i).padStart(12, '0')}`,
  );
  ids.forEach((id, i) => {
    ynab.addCategory(id, `Item ${String(i + 1)}`);
  });
  await seedSetup(page, 0, {
    [RENT_ID]: { ...need, unranked: true },
    ...Object.fromEntries(ids.map((id) => [id, need])),
  });
  await page.setViewportSize({ width: 402, height: 640 });
  await connect(page);
  await openBoard(page);
  const board = step(page, 'Rank items');
  const ready = () => expect(board.locator('[inert], [aria-disabled="true"]')).toHaveCount(0);
  await board.getByRole('button', { name: `Tier S for ${RENT}` }).click();
  // The controls are low while no item is selected.
  await expect(board.getByRole('heading', { name: 'All ranked' })).toBeVisible();
  await ready();
  // Scroll until only the top 8 px of an item shows above the controls, then press there.
  const at = await board
    .getByRole('button', { name: 'Item 21', exact: true })
    .evaluate((item: HTMLElement) => {
      const controls = document.querySelector('.flow .controls') ?? item;
      const top = (element: Element) => element.getBoundingClientRect().top;
      // Two times: the controls can move with the first scroll.
      for (let i = 0; i < 2; i += 1) window.scrollBy(0, top(item) - top(controls) + 8);
      return { x: item.getBoundingClientRect().left + 20, y: top(item) + 4 };
    });
  if (hasTouch) {
    await page.touchscreen.tap(at.x, at.y);
    await page.touchscreen.tap(at.x, at.y);
  } else {
    await page.mouse.dblclick(at.x, at.y);
  }
  await expect(board.getByRole('heading', { name: 'Item 21', exact: true })).toBeVisible();
  await ready();
  // This is the case to test: a tier button is now where the presses were.
  const under = await page.evaluate(
    ({ x, y }) => document.elementFromPoint(x, y)?.closest('button')?.hasAttribute('aria-pressed'),
    at,
  );
  expect(under).toBe(true);
  await expect(board.getByRole('button', { name: 'Tier B for Item 21' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('fits a small screen, and the controls never cover the focused item', async ({ page }) => {
  const ynab = await mockYnab(page);
  const ids = Array.from(
    { length: 30 },
    (_, i) => `00000000-0000-4000-8000-${String(9000 + i).padStart(12, '0')}`,
  );
  const longName = 'Household'.repeat(7).slice(0, 60);
  ids.forEach((id, i) => {
    ynab.addCategory(id, i === 20 ? longName : `Item ${String(i + 1)}`);
  });
  await seedSetup(
    page,
    0,
    Object.fromEntries(ids.map((id, i) => [id, i < 15 ? need : { ...need, unranked: true }])),
  );
  await page.setViewportSize({ width: 320, height: 640 });
  await connect(page);
  await openBoard(page);
  const overflow = (): Promise<number> =>
    page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
  const board = step(page, 'Rank items');
  await expect(board).toBeVisible();
  await expect(page.locator('.flow [inert]')).toHaveCount(0);
  expect(await overflow()).toBeLessThanOrEqual(0);
  const controls = board.locator('.controls');
  await expect(controls).toHaveCSS('position', 'sticky');
  const tiers = board.getByRole('button', { name: /^(Tier [SABCD] for|Lock) / });
  await expect(tiers).toHaveCount(6);
  const tops = await tiers.evaluateAll((all) => all.map((b) => b.getBoundingClientRect().top));
  expect(new Set(tops).size).toBe(1);

  const items = board.locator('.board').getByRole('button');
  await expect(items).toHaveCount(30);
  // With the keyboard, because the page scrolls an item clear only for keyboard focus.
  await items.first().press('Enter');
  await expect(board.getByRole('heading', { name: 'Item 1', exact: true })).toBeFocused();
  await expect(page.locator('.flow [inert]')).toHaveCount(0);
  for (let at = 0; at < 30; at += 1) {
    await items.nth(at).focus();
    await nextFrame(page);
    const room = await controls.evaluate(
      (dock) =>
        dock.getBoundingClientRect().top -
        (document.activeElement?.getBoundingClientRect().bottom ?? 0),
    );
    expect(room, `item ${String(at)}, above the controls`).toBeGreaterThanOrEqual(0);
  }

  await board.getByRole('button', { name: 'Next: Income' }).click();
  await step(page, 'Income').getByRole('button', { name: 'Add income source' }).click();
  await step(page, 'Income')
    .getByRole('textbox', { name: /^Net pay/ })
    .last()
    .fill('4000');
  expect(await overflow()).toBeLessThanOrEqual(0);
  // This press commits the amount. The new total must not move the button away from under it.
  await page.getByRole('button', { name: 'Show my split' }).click();
  await expect(step(page, 'Result').getByRole('listitem', { name: 'Needs' })).toBeVisible();
  expect(await overflow()).toBeLessThanOrEqual(0);
});

test.describe("the browser's Back", () => {
  /**
   * Opens the app after another page, connected to YNAB, with nothing sorted. The page before the app
   * is the privacy policy.
   */
  async function openAfterPrivacyPage(page: Page): Promise<void> {
    await connect(page);
    await page.getByRole('button', { name: 'Household' }).click();
    await expect(sortCard(page)).toBeVisible();
    await page.goto('/privacy.html');
    await page.goto('/');
    await expect(sortCard(page).getByRole('heading', { name: RENT })).toBeFocused();
  }

  /** Waits until the browser is on this entry of the flow. The first one is 0. */
  const atEntry = (page: Page, position: number) =>
    expect
      .poll(() => page.evaluate((): unknown => history.state))
      .toEqual(position === 0 ? null : { flow: position });

  /** Waits until the browser keeps the scroll position again, as it does outside the flow. */
  const keepsScroll = (page: Page) =>
    expect.poll(() => page.evaluate(() => history.scrollRestoration)).toBe('auto');

  /** Opens a share link in the tab of the app, and gives its prompt. */
  async function openShareLink(page: Page): Promise<Locator> {
    const fragment = await encodeShareFragment({
      version: 1,
      planId: HOUSEHOLD_ID,
      categories: { [RENT_ID]: need },
      incomeSources: [],
      weights: { S: 1, A: 2, B: 4, C: 8, D: 16 },
      shares: { need: 60, want: 20, savings: 20 },
      roundingUnit: 1000,
    });
    await page.goto(`/#${fragment}`);
    const prompt = page.getByRole('region', { name: 'Setup from a link' });
    await expect(prompt).toBeVisible();
    await expect(page).toHaveURL('/');
    return prompt;
  }

  /** Whether the position, "Back" and the heading of the step are in view. */
  async function expectInView(page: Page): Promise<void> {
    await expect(page.locator('.flow .bar')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.flow').getByRole('heading', { level: 3 })).toBeInViewport();
  }

  test('goes back one card, then one board, and forward again', async ({ page }) => {
    await mockYnab(page);
    await seedSetup(page, 0, { [RENT_ID]: { ...need, unranked: true } });
    await connect(page);
    await page.getByRole('button', { name: 'Sort 12 items' }).click();
    const heading = sortCard(page).getByRole('heading');
    await expect(heading).toHaveText('Water (every 2 months, NEED cadence 1 frequency 2)');
    await answerCard(page, 'Want');
    await expect(heading).toHaveText('Phone (monthly, MF)');
    await page.goBack();
    await expect(heading).toHaveText('Water (every 2 months, NEED cadence 1 frequency 2)');
    await expect(heading).toBeFocused();
    await expect(sortCard(page).getByRole('button', { pressed: true })).toHaveText(
      /Want.*Your answer/,
    );
    await finishLater(page);

    await openBoard(page);
    const board = step(page, 'Rank items');
    await expect(board.getByText('Needs, board 1 of 2', { exact: true })).toBeVisible();
    await board.getByRole('button', { name: 'Next: Wants' }).click();
    await expect(board.getByText('Wants, board 2 of 2', { exact: true })).toBeVisible();
    await page.goBack();
    await expect(board.getByText('Needs, board 1 of 2', { exact: true })).toBeVisible();
    await expect(board.getByRole('heading', { name: QUESTION })).toBeFocused();
    await page.goForward();
    await expect(board.getByText('Wants, board 2 of 2', { exact: true })).toBeVisible();
    // "Back" on the screen goes through the same steps.
    await board.getByRole('button', { name: 'Back' }).click();
    await expect(board.getByText('Needs, board 1 of 2', { exact: true })).toBeVisible();
    await page.goBack();
    await expect(sortCard(page)).toBeVisible();
  });

  test('opens the step in view, not where the page was scrolled before', async ({ page }) => {
    const ynab = await mockYnab(page);
    const ids = Array.from(
      { length: 40 },
      (_, i) => `00000000-0000-4000-8000-${String(9000 + i).padStart(12, '0')}`,
    );
    ids.forEach((id, i) => {
      ynab.addCategory(id, `Item ${String(i + 1)}`);
    });
    await seedSetup(
      page,
      0,
      Object.fromEntries(ids.map((id) => [id, { ...need, unranked: true }])),
    );
    await page.setViewportSize({ width: 402, height: 640 });
    await connect(page);
    await openBoard(page);
    const board = step(page, 'Rank items');
    const toEnd = () =>
      page.evaluate(() => {
        window.scrollTo(0, document.body.scrollHeight);
        return window.scrollY;
      });
    expect(await toEnd()).toBeGreaterThan(200);
    await board.getByRole('button', { name: 'Next: Income' }).click();
    await expect(step(page, 'Income')).toBeVisible();
    await page.goBack();
    await expect(board.getByRole('heading', { name: QUESTION })).toBeFocused();
    // The browser scrolls after the event, so wait before the check.
    await page.waitForTimeout(300);
    await expectInView(page);

    // Also after a share link. WebKit lets the browser scroll on the entry that a link adds.
    await (await openShareLink(page)).getByRole('button', { name: 'Cancel' }).click();
    await toEnd();
    await board.getByRole('button', { name: 'Next: Income' }).click();
    await expect(step(page, 'Income')).toBeVisible();
    await page.goBack();
    await expect(board.getByRole('heading', { name: QUESTION })).toBeFocused();
    await page.waitForTimeout(300);
    await expectInView(page);

    // The same when the flow closes: the browser goes back to the entry of the first step.
    await toEnd();
    await finishLater(page);
    await atEntry(page, 0);
    await page.waitForTimeout(300);
    const plan = page.getByRole('heading', { level: 2, name: 'Household' });
    await expect(plan).toBeFocused();
    await expect(plan).toBeInViewport();
    // The main screen keeps its position after a reload, as before.
    await keepsScroll(page);
  });

  test('leaves the app at once after Finish later', async ({ page }) => {
    await mockYnab(page);
    await openAfterPrivacyPage(page);
    await answerCard(page, 'Need');
    await answerCard(page, 'Need');
    await answerCard(page, 'Need');
    await atEntry(page, 3);
    await finishLater(page);
    await atEntry(page, 0);
    // Forward opens an entry of the flow, but the app does not stay on it.
    await page.goForward();
    await atEntry(page, 0);
    await expect(page.getByRole('region', { name: 'Summary' })).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL('/privacy.html');
  });

  // Review Focus 5 of the build plan.
  for (const [title, answer, opened] of [
    ['with an item sorted', 'Need', 'Summary'],
    ['with nothing sorted', 'Decide later', 'Sort items'],
  ] as const) {
    test(`leaves the app at once after a reload in the flow, ${title}`, async ({ page }) => {
      await mockYnab(page);
      await openAfterPrivacyPage(page);
      for (const position of [1, 2, 3]) {
        await sortCard(page)
          .getByRole('button', { name: new RegExp(`^${answer}`) })
          .click();
        await atEntry(page, position);
      }
      await page.reload();
      await expect(page.getByRole('region', { name: opened })).toBeVisible();
      await atEntry(page, 0);
      if (opened === 'Summary') await keepsScroll(page);
      await page.goBack();
      await expect(page).toHaveURL('/privacy.html');
    });
  }

  // The plan is not open yet when the browser goes back over the entries.
  test('leaves the app at once after a share link and a reload in the flow', async ({ page }) => {
    await mockYnab(page);
    await openAfterPrivacyPage(page);
    await answerCard(page, 'Need');
    await answerCard(page, 'Need');
    await (await openShareLink(page)).getByRole('button', { name: 'Cancel' }).click();
    await atEntry(page, 3);
    await page.reload();
    await expect(page.getByRole('region', { name: 'Summary' })).toBeVisible();
    await atEntry(page, 0);
    await page.goBack();
    await expect(page).toHaveURL('/privacy.html');
  });

  test('goes back to the first card after another address was opened on it', async ({ page }) => {
    await mockYnab(page);
    await openAfterPrivacyPage(page);
    const heading = sortCard(page).getByRole('heading');
    await page.goto('/#notes');
    await atEntry(page, 1);
    await expect(heading).toHaveText(RENT);
    for (let i = 0; i < 2; i += 1) {
      await answerCard(page, 'Need');
      await expect(heading).not.toHaveText(RENT);
      await page.getByRole('button', { name: 'Back', exact: true }).click();
      await expect(heading).toHaveText(RENT);
    }
  });

  test('keeps the step when a share link opens during the flow', async ({ page }) => {
    await mockYnab(page);
    await openAfterPrivacyPage(page);
    await answerCard(page, 'Need');
    await answerCard(page, 'Need');
    await atEntry(page, 2);
    const heading = sortCard(page).getByRole('heading');
    const third = 'Phone (monthly, MF)';
    await expect(heading).toHaveText(third);

    const prompt = await openShareLink(page);
    await expect(heading).toHaveText(third);
    await prompt.getByRole('button', { name: 'Cancel' }).click();
    await expect(heading).toHaveText(third);

    // The link added an entry, so the same step shows one more time, in both directions.
    await page.goBack();
    await atEntry(page, 2);
    await expect(heading).toHaveText(third);
    await page.goForward();
    await atEntry(page, 3);
    await expect(heading).toHaveText(third);
    await page.goBack();
    await page.goBack();
    await expect(heading).toHaveText('Water (every 2 months, NEED cadence 1 frequency 2)');

    // Again, and now the flow closes: the browser leaves the app from the main screen at once.
    await openShareLink(page);
    await prompt.getByRole('button', { name: 'Replace setup' }).click();
    await expect(page.getByRole('region', { name: 'Summary' })).toBeVisible();
    await atEntry(page, 0);
    await page.goBack();
    await expect(page).toHaveURL('/privacy.html');
  });

  test('saves an amount that is typed, and shows one that is refused before it goes', async ({
    page,
  }) => {
    await mockYnab(page);
    await seedSetup(page, 0, { [FUND_ID]: { ...need, tag: 'savings' } });
    await connect(page);
    await openBoard(page);
    const amount = page.getByRole('textbox', { name: 'Planning amount for Emergency fund' });
    await amount.fill('x');
    await page.goBack();
    await expect(page.getByText('Enter an amount like 40 or 40.50.')).toBeVisible();
    await expect(amount).toBeFocused();

    await amount.fill('75');
    await page.goBack();
    await expect(sortCard(page)).toBeVisible();
    await page.goForward();
    await expect(amount).toHaveValue('75');

    // The second Back drops a refused amount.
    await amount.fill('x');
    await page.goBack();
    await expect(amount).toBeFocused();
    await page.goBack();
    await expect(sortCard(page)).toBeVisible();
  });
});
