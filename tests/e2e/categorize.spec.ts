import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import {
  answerCard,
  connect,
  expect,
  finishLater,
  HOUSEHOLD_ID,
  mockYnab,
  need,
  nextFrame,
  openCard,
  openItem,
  openLongBoard,
  seedSetup,
  test,
  type Answer,
} from './fixtures';

/**
 * Saves a setup with $10,000 a month of income for the Household plan, and opens that plan on
 * connect. Seeded rather than typed: `income.spec.ts` covers the income calculator.
 */
async function seedIncome(page: Page): Promise<void> {
  await page.goto('/');
  await page.evaluate((planId) => {
    localStorage.setItem('bb:last-plan', planId);
    localStorage.setItem(
      `bb:setup:${planId}`,
      JSON.stringify({
        version: 1,
        planId,
        categories: {},
        incomeSources: [
          {
            id: 's1',
            name: 'Pay',
            netPerPaycheck: 10_000_000,
            paychecksPerYear: 12,
            smoothingSetAsidePerPaycheck: 0,
            retirementPerPaycheck: 0,
          },
        ],
        weights: { S: 1, A: 2, B: 4, C: 8, D: 16 },
        shares: { need: 50, want: 30, savings: 20 },
      }),
    );
  }, HOUSEHOLD_ID);
}

/** Sorts one category on its card, and goes back to the main screen. */
async function tag(page: Page, category: string, answer: Answer): Promise<void> {
  await openCard(page, category);
  await answerCard(page, answer);
  await finishLater(page);
}

test('tagging categories updates the split', async ({ page }) => {
  const ynab = await mockYnab(page);
  await seedIncome(page);
  await connect(page);
  await expect(page.getByRole('heading', { level: 2, name: 'Household' })).toBeVisible();
  await finishLater(page);

  const summary = page.getByRole('region', { name: 'Summary' });
  const needs = summary.getByRole('listitem', { name: 'Needs' });
  const wants = summary.getByRole('listitem', { name: 'Wants' });
  await expect(needs).toContainText('0.0%');

  // Rent $1,500/month, Groceries $150/week (= $650/month), Dining out $200/month.
  await tag(page, 'Rent (monthly, NEED)', 'Need');
  await expect(needs).toContainText('15.0%');
  await tag(page, 'Groceries (weekly, cadence 2)', 'Need');
  await expect(needs).toContainText('21.5%');
  await expect(needs).toContainText('$2,850.00 under target');
  await tag(page, 'Dining out (monthly, snoozed)', 'Want');
  await expect(wants).toContainText('2.0%');

  await expect(page.getByText('Dining out (monthly, snoozed) moved to Wants.')).toBeAttached();

  // The tags survive a reload.
  await page.reload();
  await expect(needs).toContainText('21.5%');

  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(results.violations).toEqual([]);
  expect(ynab.otherHosts).toEqual([]);
});

test('asks for income when there is none', async ({ page }) => {
  await mockYnab(page);
  await connect(page);
  await page.getByRole('button', { name: 'Household' }).click();
  await finishLater(page);
  await expect(page.getByRole('region', { name: 'Summary' })).toContainText('Enter your income');

  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(results.violations).toEqual([]);
});

test('keeps a focused control clear of the pinned summary (WCAG 2.4.11)', async ({ page }) => {
  await mockYnab(page);
  await seedIncome(page);
  await connect(page);
  await finishLater(page);
  const summary = page.getByRole('region', { name: 'Summary' });
  await expect(summary).toContainText('Unplanned');

  // WebKit's Tab order has only the fields, so open the two sections that have them.
  await page.getByRole('button', { name: /^Income/ }).click();
  await page.getByRole('button', { name: /^Setup/ }).click();
  // Scroll to the end, then Shift+Tab back up through the controls; each one the browser scrolls
  // into view must not sit under the summary, which is pinned to the top on phones.
  await page.evaluate(() => {
    window.scrollTo(0, document.body.scrollHeight);
  });
  await page.getByRole('textbox').last().focus();
  for (let step = 0; step < 40; step += 1) {
    await page.keyboard.press('Shift+Tab');
    await nextFrame(page);
    const state = await page.evaluate(() => {
      const box = (el: Element | null) => el?.getBoundingClientRect();
      return {
        // WebKit's Tab order skips buttons, so Shift+Tab eventually leaves for <body>.
        inPage: document.activeElement !== document.body,
        focusedTop: box(document.activeElement)?.top ?? 0,
        // From 768 px the summary is not pinned: it scrolls past the top with the page.
        pins: [...document.querySelectorAll('.summary')].some(
          (el) => getComputedStyle(el).position === 'sticky',
        ),
        pinnedTop: box(document.querySelector('.summary'))?.top ?? 0,
        pinnedBottom: box(document.querySelector('.summary'))?.bottom ?? 0,
      };
    });
    if (!state.inPage) break;
    const pinned = state.pins && state.pinnedTop <= 1 && state.pinnedBottom > 0;
    if (pinned) expect(state.focusedTop).toBeGreaterThanOrEqual(state.pinnedBottom - 1);
  }
});

const GROCERIES_ID = '00000000-0000-4000-8000-000000000401';
const GROCERIES = 'Groceries (weekly, cadence 2)';

test('saves a minimum typed in the goal’s own period', async ({ page }) => {
  await mockYnab(page);
  await seedSetup(page, 10_000_000, { [GROCERIES_ID]: need });
  await connect(page);
  const minimum = page.getByRole('textbox', {
    name: `Minimum for ${GROCERIES} (dollars per week)`,
  });
  await openItem(page, GROCERIES);
  await minimum.fill('40.');
  await minimum.press('Enter');
  await minimum.blur();
  await expect(minimum).toHaveAttribute('aria-invalid', 'false');

  await page.reload();
  await openItem(page, GROCERIES);
  await expect(minimum).toHaveValue('40');
});

test('ranks an item, moves it to another group and finds it there after a reload', async ({
  page,
}) => {
  await mockYnab(page);
  await seedSetup(page, 10_000_000, { [GROCERIES_ID]: { ...need, unranked: true } });
  await connect(page);
  const item = page.getByRole('button', { name: GROCERIES, exact: true });
  const list = (name: string) => page.getByRole('list', { name });
  await expect(list('To rank (1)').getByRole('button')).toHaveText(GROCERIES);

  const panel = await openItem(page, GROCERIES);
  await panel.getByRole('button', { name: `Tier S for ${GROCERIES}` }).click();
  await expect(list('Tier S').getByRole('button')).toHaveText(GROCERIES);
  await expect(page.getByText(`${GROCERIES} placed in S.`)).toBeAttached();

  // A tier compares the items of one group, so the item is unranked in its new group.
  await panel.getByRole('button', { name: 'Move to…' }).click();
  await panel.getByRole('button', { name: 'Wants' }).click();
  await expect(panel.getByRole('heading')).toBeFocused();
  await expect(list('To rank (1)').getByRole('button')).toHaveText(GROCERIES);

  await panel.getByRole('button', { name: 'Close' }).click();
  await expect(item).toBeFocused();

  await page.reload();
  const wants = page.getByRole('tab', { name: 'Wants' });
  // `count()` does not wait, and the boards show only after the plan loads again.
  await expect(wants.or(item)).toBeVisible();
  if ((await wants.count()) > 0) await wants.click();
  await expect(list('To rank (1)').getByRole('button')).toHaveText(GROCERIES);
});

// Review Focus 4 of the build plan.
test('a full board wraps at 320 px and the controls never cover the focused item', async ({
  page,
}) => {
  const ynab = await mockYnab(page);
  const ids = Array.from(
    { length: 40 },
    (_, i) => `00000000-0000-4000-8000-${String(9000 + i).padStart(12, '0')}`,
  );
  const longName = 'Household'.repeat(7).slice(0, 60);
  ids.forEach((id, i) => {
    ynab.addCategory(id, i === 20 ? longName : `Item ${String(i + 1)}`);
  });
  await seedSetup(
    page,
    10_000_000,
    Object.fromEntries(
      ids.map((id, i) => [
        id,
        { ...need, tier: ['S', 'A', 'B', 'C', 'D'][i % 5], locked: i % 7 === 0 },
      ]),
    ),
  );
  await page.setViewportSize({ width: 320, height: 640 });
  await connect(page);
  // With the keyboard, because the page scrolls an item clear only for keyboard focus.
  await page.getByRole('button', { name: 'Item 1', exact: true }).press('Enter');
  await expect(page.getByRole('heading', { name: 'Item 1', exact: true })).toBeFocused();

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  const tiers = page.getByRole('button', { name: /^(Tier [SABCD] for|Lock) Item 1$/ });
  await expect(tiers).toHaveCount(6);
  const tops = await tiers.evaluateAll((all) => all.map((b) => b.getBoundingClientRect().top));
  expect(new Set(tops).size).toBe(1);

  // The lane clips its content and the panel scrolls, so text that does not wrap never makes the
  // page wider. Measure the text itself.
  const past = await page.getByRole('button', { name: longName }).evaluate((item) => {
    const text = document.createRange();
    text.selectNodeContents(item);
    const lane = item.closest('.lane');
    if (lane === null) throw new Error('the item is not in a lane');
    return text.getBoundingClientRect().right - lane.getBoundingClientRect().right;
  });
  expect(past).toBeLessThanOrEqual(0);

  // Down through the board, then back up: each focused item is between the pinned summary and the
  // docked panel.
  const board = page.getByRole('tabpanel');
  const items = board.getByRole('button');
  await expect(items).toHaveCount(40);
  for (const direction of ['down', 'up'] as const) {
    const order = Array.from({ length: 40 }, (_, i) => (direction === 'down' ? i : 39 - i));
    for (const at of order) {
      await items.nth(at).focus();
      await nextFrame(page);
      const box = await page.evaluate(() => {
        const rect = (selector: string) =>
          document.querySelector(selector)?.getBoundingClientRect();
        const focused = document.activeElement?.getBoundingClientRect();
        return {
          top: (focused?.top ?? 0) - (rect('.summary')?.bottom ?? 0),
          bottom: (rect('.item-panel')?.top ?? 0) - (focused?.bottom ?? 0),
        };
      });
      expect(
        box.bottom,
        `item ${String(at)}, going ${direction}, above the panel`,
      ).toBeGreaterThanOrEqual(0);
      expect(
        box.top,
        `item ${String(at)}, going ${direction}, below the summary`,
      ).toBeGreaterThanOrEqual(0);
    }
  }

  // The panel stays in place, so focus inside it must not move the page behind it.
  await openItem(page, longName);
  const panelOverflow = await page
    .locator('.item-panel')
    .evaluate((panel) => panel.scrollWidth - panel.clientWidth);
  expect(panelOverflow).toBeLessThanOrEqual(0);
  const scrolled = await page.evaluate(() => {
    const before = window.scrollY;
    return [...document.querySelectorAll<HTMLElement>('.item-panel :is(button, input)')].map(
      (control) => {
        control.focus();
        return window.scrollY - before;
      },
    );
  });
  expect(scrolled.length).toBeGreaterThan(8);
  expect(new Set(scrolled)).toEqual(new Set([0]));
});

test('an item that the docked panel or the pinned summary covers in part takes a press', async ({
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
  await seedSetup(page, 10_000_000, Object.fromEntries(ids.map((id) => [id, need])));
  await page.setViewportSize({ width: 402, height: 874 });
  await connect(page);

  for (const [edge, name] of [
    ['.item-panel', 'Item 20'],
    ['.summary', 'Item 21'],
  ] as const) {
    await openItem(page, 'Item 1');
    // Scroll until only 8 px of the item shows, then press there. A locator would scroll first.
    const at = await page.getByRole('button', { name, exact: true }).evaluate((item, selector) => {
      const cover = document.querySelector(selector)?.getBoundingClientRect() ?? new DOMRect();
      const atBottom = selector === '.item-panel';
      const before = item.getBoundingClientRect();
      window.scrollBy(0, atBottom ? before.top - cover.top + 8 : before.bottom - cover.bottom - 8);
      const { left, top, bottom } = item.getBoundingClientRect();
      return { x: left + 20, y: atBottom ? top + 4 : bottom - 4 };
    }, edge);
    if (hasTouch) await page.touchscreen.tap(at.x, at.y);
    else await page.mouse.click(at.x, at.y);
    await expect(page.getByRole('heading', { name, exact: true })).toBeFocused();
  }
});

test('after the docked panel closes, focus still scrolls clear of the pinned summary', async ({
  page,
}) => {
  await mockYnab(page);
  await seedSetup(page, 10_000_000, { [GROCERIES_ID]: need });
  await page.setViewportSize({ width: 402, height: 874 });
  await connect(page);
  await openItem(page, GROCERIES);
  await page.keyboard.press('Tab');
  await page.getByRole('button', { name: 'Close' }).press('Enter');
  const item = page.getByRole('button', { name: GROCERIES, exact: true });
  await expect(item).toBeFocused();

  // Put half of the item under the summary, then give it the focus again.
  await item.evaluate((element) => {
    (element as HTMLElement).blur();
    const summary = document.querySelector('.summary')?.getBoundingClientRect() ?? new DOMRect();
    const { top, height } = element.getBoundingClientRect();
    window.scrollBy(0, top + height / 2 - summary.bottom);
  });
  await item.focus();
  await nextFrame(page);
  const gap = await item.evaluate(
    (element) =>
      element.getBoundingClientRect().top -
      (document.querySelector('.summary')?.getBoundingClientRect().bottom ?? 0),
  );
  expect(gap).toBeGreaterThanOrEqual(0);
});

test('the item panel is docked only below 1024 px and from 600 px high', async ({ page }) => {
  await mockYnab(page);
  await seedSetup(page, 10_000_000, { [GROCERIES_ID]: need });
  await connect(page);
  const panel = await openItem(page, GROCERIES);
  const dock = page.locator('.item-panel');
  for (const [width, height, position] of [
    [402, 600, 'sticky'],
    [402, 599, 'static'],
    [1023, 900, 'sticky'],
    [1024, 900, 'static'],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect(dock, `${String(width)} × ${String(height)}`).toHaveCSS('position', position);
  }

  // From 1024 px, the panel is in the side panel, between the summary and Changes.
  const box = async (name: string) => {
    const found = await page.getByRole('region', { name }).boundingBox();
    if (found === null) throw new Error(`${name} is not on the page`);
    return found;
  };
  const [summary, changes, item] = [
    await box('Summary'),
    await box('Changes'),
    await panel.boundingBox(),
  ];
  expect(item?.y).toBeGreaterThanOrEqual(summary.y + summary.height);
  expect((item?.y ?? 0) + (item?.height ?? 0)).toBeLessThanOrEqual(changes.y);
  expect(item?.x).toBeGreaterThanOrEqual(summary.x);
});

test('the summary is pinned only below 768 px and from 600 px high', async ({ page }) => {
  await openLongBoard(page);
  const summary = page.getByRole('region', { name: 'Summary' });
  // Each size changes the position. If not, a check could pass before the page reacts to the new size.
  for (const [width, height, position] of [
    [402, 874, 'sticky'],
    [402, 599, 'static'],
    [402, 600, 'sticky'],
    [768, 900, 'static'],
    [767, 900, 'sticky'],
  ] as const) {
    await page.setViewportSize({ width, height });
    const size = `${String(width)} × ${String(height)}`;
    await expect(summary, size).toHaveCSS('position', position);
    // The page keeps room for the summary at the top only while the summary is pinned there.
    const padding =
      position === 'static'
        ? 'auto'
        : await summary.evaluate((element: HTMLElement) => `${String(element.offsetHeight)}px`);
    await expect(page.locator('html'), size).toHaveCSS('scroll-padding-top', padding);
  }
});

// WCAG 2.2 SC 1.4.10 and SC 2.4.11: a window of 1280 × 1024 px at 400% zoom.
test('each item of a long board can be seen and pressed at 400% zoom', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 256 });
  await openLongBoard(page);
  const items = page.getByRole('tabpanel').getByRole('button');
  await expect(items).toHaveCount(40);
  // A trial click scrolls to the item, and fails if something else is on top of it.
  for (const item of await items.all()) await item.click({ trial: true, timeout: 5000 });
  await openItem(page, 'Item 40');

  // The same with the keyboard: the focused item is on the screen, with nothing on top of it.
  for (const item of await items.all()) {
    await item.focus();
    const shown = () =>
      item.evaluate((element) => {
        const { left, right, top, bottom } = element.getBoundingClientRect();
        return [top + 2, bottom - 2].every((y) =>
          element.contains(document.elementFromPoint((left + right) / 2, y)),
        );
      });
    await expect.poll(shown).toBe(true);
  }
});

test('the summary does not cover the focused item when the screen gets higher', async ({
  page,
}) => {
  await page.setViewportSize({ width: 402, height: 500 });
  await openLongBoard(page);
  const summary = page.getByRole('region', { name: 'Summary' });
  await expect(summary).toHaveCSS('position', 'static');
  // At the top of the screen, where the summary will be.
  const item = page.getByRole('button', { name: 'Item 20', exact: true });
  await item.focus();
  const start = await item.evaluate((element) => {
    window.scrollBy(0, element.getBoundingClientRect().top - 4);
    return {
      top: element.getBoundingClientRect().top,
      // How much more a screen of 874 px could scroll. Below 0, the higher screen would move the item.
      room: document.documentElement.scrollHeight - 874 - window.scrollY,
    };
  });
  expect(start.top).toBeCloseTo(4, 0);
  expect(start.room).toBeGreaterThanOrEqual(0);

  await page.setViewportSize({ width: 402, height: 874 });
  await expect(summary).toHaveCSS('position', 'sticky');
  await expect(item).toBeFocused();
  const gap = () =>
    item.evaluate(
      (element) =>
        element.getBoundingClientRect().top -
        (document.querySelector('.summary')?.getBoundingClientRect().bottom ?? Infinity),
    );
  await expect.poll(gap).toBeGreaterThanOrEqual(0);
});

test('Close saves a typed amount, and shows a refused one before it drops it', async ({
  page,
  hasTouch,
}) => {
  await mockYnab(page);
  await seedSetup(page, 10_000_000, { [GROCERIES_ID]: need });
  await connect(page);
  const panel = await openItem(page, GROCERIES);
  const minimum = panel.getByRole('textbox', { name: 'Minimum' });
  const close = panel.getByRole('button', { name: 'Close' });
  const press = () => (hasTouch ? close.tap() : close.click());
  const type = async (text: string) => {
    await minimum.press('ControlOrMeta+a');
    await minimum.pressSequentially(text);
  };

  // The field still has the focus, so the press also commits the text. The error can then push
  // "Close" away from the pointer, so only the error is sure to show, and not where the focus is.
  await type('1,5x');
  await press();
  await expect(panel.getByText('Enter an amount like 40 or 40.50.')).toBeVisible();

  // Another refused amount, in the field that already shows an error.
  await type('200000000');
  await press();
  await expect(panel.getByText('Enter $100,000,000 or less.')).toBeVisible();
  await press();
  await expect(panel).toBeHidden();

  // With the keyboard, the error shows before the focus comes to "Close".
  await openItem(page, GROCERIES);
  await type('1,5x');
  await close.focus();
  await expect(panel.getByText('Enter an amount like 40 or 40.50.')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(panel).toBeHidden();

  await openItem(page, GROCERIES);
  await expect(minimum).toHaveValue('0');
  await type('40');
  await press();
  await expect(panel).toBeHidden();
  await openItem(page, GROCERIES);
  await expect(minimum).toHaveValue('40');
});
