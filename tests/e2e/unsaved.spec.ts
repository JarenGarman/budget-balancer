/** The message about a change that the browser did not save stays in view (spec §5.10, ADR 0022). */
import type { Locator, Page } from '@playwright/test';
import {
  answerCard,
  connect,
  expect,
  finishLater,
  HOUSEHOLD_ID,
  mockYnab,
  openBoard,
  openItem,
  seedSetup,
  sortCard,
  test,
} from './fixtures';

const need = { tag: 'need', tier: 'B', locked: false, minimumPerPeriod: 0 } as const;
/** The flow shows a board only if it has an unranked item. */
const unranked = { ...need, unranked: true } as const;

const LONG_NAME = 'Household'.repeat(7).slice(0, 60);

/** Opens the main screen with 40 items on the Needs board. */
async function openLongBoard(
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

/**
 * Makes the browser's storage refuse each write from now on, as it does when it is full. Gives a
 * function that lets it write again.
 */
async function refuseWrites(page: Page): Promise<() => Promise<void>> {
  const refusal = await page.evaluateHandle(() => {
    const real = Object.getOwnPropertyDescriptor(Storage.prototype, 'setItem') ?? {};
    Storage.prototype.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
    return {
      stop: () => {
        Object.defineProperty(Storage.prototype, 'setItem', real);
      },
    };
  });
  return () =>
    refusal.evaluate(({ stop }) => {
      stop();
    });
}

/** Makes the saved preview of the plan unreadable. Call before `connect`. */
async function damagePreview(page: Page): Promise<void> {
  await page.evaluate((planId) => {
    localStorage.setItem(`bb:preview:${planId}`, '{not json');
  }, HOUSEHOLD_ID);
}

const paused = (page: Page): Locator =>
  page.getByRole('alert').filter({ hasText: 'Your preview changes are not saved.' });

const failed = (page: Page): Locator =>
  page.getByRole('alert').filter({ hasText: 'could not be saved on this device' });

/** Checks that all of the message is on the screen, with nothing on top of it. */
async function expectInView(message: Locator): Promise<void> {
  await expect(message).toBeInViewport({ ratio: 1 });
  const shown = await message.evaluate((element) => {
    const { left, right, top, bottom } = element.getBoundingClientRect();
    const middle = (left + right) / 2;
    return [top + 4, (top + bottom) / 2, bottom - 4].every((y) =>
      element.contains(document.elementFromPoint(middle, y)),
    );
  });
  expect(shown).toBe(true);
}

/** Checks {@link expectInView} at the top, in the middle and at the end of the page. */
async function expectInViewAtEachPosition(page: Page, message: Locator): Promise<void> {
  for (const part of [0, 0.5, 1]) {
    await page.evaluate((to) => {
      const { scrollHeight, clientHeight } = document.documentElement;
      window.scrollTo(0, to * (scrollHeight - clientHeight));
    }, part);
    await expectInView(message);
  }
}

/** How far the top of `target` is below `upper`, in pixels. Negative if `upper` covers it. */
async function roomBelow(upper: Locator, target: Locator): Promise<number> {
  const bottom = await upper.evaluate((element) => element.getBoundingClientRect().bottom);
  return (await target.evaluate((element) => element.getBoundingClientRect().top)) - bottom;
}

/** Checks that `upper` does not cover `target`. It waits, because the page can scroll in a later frame. */
async function expectBelow(target: Locator, upper: Locator, what?: string): Promise<void> {
  await expect.poll(() => roomBelow(upper, target), what).toBeGreaterThanOrEqual(0);
}

/** Puts half of a control under the message, then gives it the focus. */
async function expectClearWhenHalfCovered(page: Page, control: Locator): Promise<void> {
  const bottom = await failed(page).evaluate((e) => e.getBoundingClientRect().bottom);
  await control.evaluate((element, edge) => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    const { top, height } = element.getBoundingClientRect();
    window.scrollBy(0, top + height / 2 - edge);
  }, bottom);
  expect(await roomBelow(failed(page), control)).toBeLessThan(0);
  await control.focus();
  await expectBelow(control, failed(page));
}

test('a placement on a long board of the flow shows the message in view', async ({ page }) => {
  await openLongBoard(page, unranked);
  await openBoard(page);
  await refuseWrites(page);
  const step = page.getByRole('region', { name: 'Rank items' });
  await step.getByRole('button', { name: 'Item 40', exact: true }).click();
  await step.getByRole('button', { name: 'Tier D for Item 40' }).click();
  await expectInView(failed(page));
  // The user is still where they were, far below the top.
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(400);
  await expectInViewAtEachPosition(page, failed(page));
});

test('a placement on a long board of the main screen shows the message in view', async ({
  page,
  isMobile,
}) => {
  await openLongBoard(page);
  const allowWrites = await refuseWrites(page);
  await openItem(page, 'Item 40');
  await page.getByRole('button', { name: 'Tier D for Item 40' }).click();
  await expectInView(failed(page));
  await expectInViewAtEachPosition(page, failed(page));
  // On phones the message takes the place of the pinned summary, until a change is saved.
  const summary = page.getByRole('region', { name: 'Summary' });
  await expect(summary).toHaveCSS('position', 'static');
  await allowWrites();
  await page.getByRole('button', { name: 'Tier C for Item 40' }).click();
  await expect(failed(page)).toHaveCount(0);
  await expect(summary).toHaveCSS('position', isMobile ? 'sticky' : 'static');
});

/** Sets a new goal in the open item panel, which changes the preview. */
async function changeGoal(page: Page): Promise<void> {
  const goal = page.getByRole('textbox', { name: /^New goal/ });
  await goal.fill('1200');
  await goal.press('Enter');
}

test('a change that waits for "Replace saved data" shows the message in view', async ({ page }) => {
  await openLongBoard(page, need, damagePreview);
  await openItem(page, 'Item 40');
  // Nothing to lose yet.
  await expect(paused(page)).toHaveCount(0);
  await changeGoal(page);
  await expectInView(paused(page));
  await expectInViewAtEachPosition(page, paused(page));
  // The message at the top says why, and has the button.
  await page.getByRole('button', { name: 'Replace saved data' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('both messages at one time leave room for the focused item on a small screen', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 600 });
  await openLongBoard(page, unranked, damagePreview);
  await openItem(page, 'Item 1');
  await changeGoal(page);
  await openBoard(page);
  await refuseWrites(page);
  const step = page.locator('.flow').and(page.getByRole('region', { name: 'Rank items' }));
  const items = step.locator('.board').getByRole('button');
  await expect(step.locator('[inert]')).toHaveCount(0);
  await items.first().press('Enter');
  const tier = step.getByRole('button', { name: 'Tier A for Item 1' });
  await expect(tier).toBeEnabled();
  await tier.press('Enter');
  const both = failed(page).and(paused(page));
  await expectInView(both);
  await expect(step.locator('[inert]')).toHaveCount(0);

  // The controls are highest with a long name and with "Move to…" open.
  const longest = step.locator('.board').getByRole('button', { name: LONG_NAME });
  await longest.press('Enter');
  const move = step.getByRole('button', { name: 'Move to…' });
  await expect(move).toBeEnabled();
  await move.press('Enter');
  await expect(step.getByRole('group', { name: /^Move Household/ })).toBeVisible();
  await longest.focus();
  await expectBelow(longest, both, 'below the messages');
  const controls = step.locator('.controls');
  await expectBelow(controls, longest, 'above the controls');
});

test('both messages at one time leave room for the focused item above the docked panel', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 600 });
  await openLongBoard(page, need, damagePreview);
  // Not an exact name: it gets the new amount.
  const item = page.locator('.board').getByRole('button', { name: LONG_NAME });
  await item.press('Enter');
  await changeGoal(page);
  await refuseWrites(page);
  await page.getByRole('button', { name: /^Tier A for/ }).press('Enter');
  const both = failed(page).and(paused(page));
  await expectInView(both);

  // The panel is highest with a long name and with "Move to…" open.
  const panel = page.locator('.item-panel');
  await expect(panel).toHaveCSS('position', 'sticky');
  await panel.getByRole('button', { name: 'Move to…' }).press('Enter');
  await expect(panel.getByRole('group', { name: /^Move Household/ })).toBeVisible();
  await item.focus();
  await expectBelow(item, both, 'below the messages');
  await expectBelow(panel, item, 'above the panel');
  // The 8rem that the panel leaves for an item (ADR 0022). This item needs less.
  expect(await roomBelow(both, panel)).toBeGreaterThanOrEqual(128);
});

for (const place of ['flow', 'main screen'] as const) {
  test(`the message never covers the focused item on a small screen: ${place}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await openLongBoard(page, place === 'flow' ? unranked : need);
    if (place === 'flow') await openBoard(page);
    await refuseWrites(page);
    const board = page.locator('.board').filter({ visible: true });
    const items = board.getByRole('button');
    await expect(items).toHaveCount(40);
    await expect(page.locator('[inert]')).toHaveCount(0);
    // With the keyboard, because the page scrolls an item clear only for keyboard focus.
    await items.first().press('Enter');
    await expect(page.getByRole('heading', { name: 'Item 1', exact: true })).toBeFocused();
    // The controls ignore input for a moment, and a key press does not wait for that.
    const tier = page.getByRole('button', { name: 'Tier A for Item 1' });
    await expect(tier).toBeEnabled();
    await tier.press('Enter');
    await expectInView(failed(page));
    await expect(page.locator('[inert]')).toHaveCount(0);

    const dock = page.locator(place === 'flow' ? '.flow .controls' : '.item-panel');
    await expect(dock).toHaveCSS('position', 'sticky');
    for (const direction of ['down', 'up'] as const) {
      const order = Array.from({ length: 40 }, (_, i) => (direction === 'down' ? i : 39 - i));
      for (const at of order) {
        const item = items.nth(at);
        await item.focus();
        const where = `item ${String(at)}, going ${direction}`;
        await expectBelow(item, failed(page), `${where}, below the message`);
        await expectBelow(dock, item, `${where}, above the controls`);
      }
    }

    await expectClearWhenHalfCovered(page, items.nth(20));
  });
}

/** Puts the field at the top of the screen, where the message will be, and commits an amount in it. */
async function commitAtTop(page: Page, field: Locator, amount: string): Promise<void> {
  await field.focus();
  await field.selectText();
  const top = await field.evaluate((element) => {
    window.scrollBy(0, element.getBoundingClientRect().top - 4);
    return element.getBoundingClientRect().top;
  });
  expect(top).toBeCloseTo(4, 0);
  await page.keyboard.type(amount);
  await page.keyboard.press('Enter');
  await expectInView(failed(page));
  await expect(field).toBeFocused();
  await expectBelow(field, failed(page));
}

test('a field that has the focus when the message appears stays in view: income step', async ({
  page,
}) => {
  await mockYnab(page);
  await seedSetup(page, 0, { '00000000-0000-4000-8000-000000000301': unranked });
  await page.setViewportSize({ width: 402, height: 400 });
  await connect(page);
  await openBoard(page);
  await page.getByRole('button', { name: 'Next: Income' }).click();
  const step = page.locator('.flow').and(page.getByRole('region', { name: 'Income' }));
  await refuseWrites(page);
  await expect(page.locator('.flow [inert]')).toHaveCount(0);
  await commitAtTop(page, step.getByRole('textbox', { name: /^Net pay/ }), '4000');
});

test('a field that has the focus when the message appears stays in view: item panel', async ({
  page,
}) => {
  // Here the summary is not pinned, and the panel is not docked: both scroll with the page.
  await page.setViewportSize({ width: 1100, height: 500 });
  await openLongBoard(page);
  await openItem(page, 'Item 40');
  await expect(page.locator('.item-panel')).toHaveCSS('position', 'static');
  await refuseWrites(page);
  // Not "New goal": the preview would make the summary higher and move the field down.
  await commitAtTop(page, page.getByRole('textbox', { name: /^Minimum/ }), '100');
});

test('the page does not move for a pressed button that the message covers', async ({ page }) => {
  // A scroll between the press and the release would move the button away from the pointer.
  await page.setViewportSize({ width: 1100, height: 500 });
  await openLongBoard(page);
  await openItem(page, 'Item 40');
  await refuseWrites(page);
  const tier = page.getByRole('button', { name: 'Tier D for Item 40' });
  const top = (): Promise<number> => tier.evaluate((e) => e.getBoundingClientRect().top);
  await tier.evaluate((element) => {
    window.scrollBy(0, element.getBoundingClientRect().top - 4);
  });
  const before = await top();
  await tier.click();
  await expectInView(failed(page));
  // The height of the message arrives in a later frame.
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
  expect(await top()).toBeCloseTo(before, 0);
});

test('the marks of the summary scroll under the message', async ({ page }) => {
  await openLongBoard(page);
  await refuseWrites(page);
  await openItem(page, 'Item 40');
  await page.getByRole('button', { name: 'Tier D for Item 40' }).click();
  await expectInView(failed(page));
  const middle = await failed(page).evaluate((element) => {
    const { top, bottom } = element.getBoundingClientRect();
    return (top + bottom) / 2;
  });
  const mark = page.getByRole('region', { name: 'Summary' }).locator('.target').first();
  await mark.evaluate((element, to) => {
    const { top, bottom } = element.getBoundingClientRect();
    window.scrollBy(0, (top + bottom) / 2 - to);
  }, middle);
  const onTop = await mark.evaluateHandle((element) => {
    const { left, right, top, bottom } = element.getBoundingClientRect();
    return document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
  });
  expect(await failed(page).evaluate((message, part) => message.contains(part), onTop)).toBe(true);
});

test('the summary does not cover the field that has the focus when a save works again', async ({
  page,
}) => {
  // Here the summary is pinned, and is higher than the message.
  await page.setViewportSize({ width: 402, height: 874 });
  await openLongBoard(page);
  await page.getByRole('button', { name: /^Income/ }).click();
  const pay = page.getByRole('textbox', { name: /^Net pay/ });
  const allowWrites = await refuseWrites(page);
  await pay.fill('4000');
  await pay.press('Enter');
  await expectInView(failed(page));

  // Put the field just below the message.
  const bottom = await failed(page).evaluate((e) => e.getBoundingClientRect().bottom);
  await pay.evaluate((field, edge) => {
    window.scrollBy(0, field.getBoundingClientRect().top - edge - 4);
  }, bottom);
  await allowWrites();
  await pay.selectText();
  await page.keyboard.type('5000');
  await page.keyboard.press('Enter');
  await expect(failed(page)).toHaveCount(0);
  await expect(pay).toBeFocused();
  const summary = page.getByRole('region', { name: 'Summary' });
  await expect(summary).toHaveCSS('position', 'sticky');
  await expectBelow(pay, summary);
});

test('a new step shows its position and "Back" below the message', async ({ page }) => {
  await mockYnab(page);
  await page.setViewportSize({ width: 402, height: 400 });
  await connect(page);
  await page.getByRole('button', { name: 'Household' }).click();
  await refuseWrites(page);
  for (const position of ['Item 2 of 13', 'Item 3 of 13']) {
    await expect(sortCard(page).getByRole('heading')).toBeFocused();
    await answerCard(page, 'Excluded');
    await expect(sortCard(page).getByText(position)).toBeVisible();
    await expectInView(failed(page));
    const back = sortCard(page).getByRole('button', { name: 'Back' });
    await expectBelow(back, failed(page));
  }

  await finishLater(page);
  const planName = page.getByRole('heading', { level: 2, name: 'Household' });
  await expect(planName).toBeFocused();
  await expectBelow(planName, failed(page));
});
