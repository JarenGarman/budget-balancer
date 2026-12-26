/**
 * The message about a change that the browser did not save stays in view (spec §5.10, ADR 0022). The app
 * asks before it drops that change, and the links do not drop it (ADR 0023).
 */
import type { Locator, Page, Route } from '@playwright/test';
import {
  answerCard,
  categoriesLoaded,
  connect,
  expect,
  finishLater,
  HOUSEHOLD_ID,
  LONG_NAME,
  mockYnab,
  need,
  openBoard,
  openItem,
  openLongBoard,
  seedSetup,
  sortCard,
  test,
} from './fixtures';

/** The flow shows a board only if it has an unranked item. */
const unranked = { ...need, unranked: true } as const;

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

/** Makes the saved setup of the plan unreadable. Call before `connect`. */
async function damageSetup(page: Page): Promise<void> {
  await page.evaluate((planId) => {
    localStorage.setItem(`bb:setup:${planId}`, '{not json');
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

/** The question that the app asks before it drops changes. */
const question = (page: Page, name: string): Locator => page.getByRole('group', { name });

const SWITCH = 'Switch plan and lose your changes?';
const RECONNECT = 'Reconnect and lose your changes?';

/** Waits while the page ignores presses. Not a trial click, which can scroll the page. */
async function expectSettled(page: Page): Promise<void> {
  await expect(page.locator('.workspace')).toHaveCSS('pointer-events', 'auto');
  await expect(page.locator('.banners [aria-disabled="true"]')).toHaveCount(0);
}

/** Checks that the question is in view below the message, with the focus on "Stay". */
async function expectAsked(page: Page, name: string, message: Locator): Promise<void> {
  const asked = question(page, name);
  const stay = asked.getByRole('button', { name: 'Stay' });
  await expect(stay).toBeFocused();
  await expectSettled(page);
  await expectInView(asked);
  await expectBelow(asked, message);
}

test('"Switch plan" asks before it drops a change that could not be saved', async ({ page }) => {
  await openLongBoard(page);
  await refuseWrites(page);
  await openItem(page, 'Item 40');
  const tier = page.getByRole('button', { name: 'Tier D for Item 40' });
  await tier.click();
  await expect(tier).toHaveAttribute('aria-pressed', 'true');

  const switchPlan = page.getByRole('button', { name: 'Switch plan' });
  await switchPlan.click();
  await expectAsked(page, SWITCH, failed(page));
  await page.getByRole('button', { name: 'Stay' }).click();
  await expect(question(page, SWITCH)).toHaveCount(0);
  await expect(switchPlan).toBeFocused();
  await expect(tier).toHaveAttribute('aria-pressed', 'true');
  await expectInView(failed(page));

  await switchPlan.click();
  await page.getByRole('button', { name: 'Switch and lose changes' }).click();
  await page.getByRole('button', { name: 'Household' }).click();
  await expect(page.getByRole('button', { name: 'Item 40', exact: true })).toBeVisible();
  await expect(failed(page)).toHaveCount(0);
  await openItem(page, 'Item 40');
  await expect(page.getByRole('button', { name: 'Tier B for Item 40' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('"Switch plan" asks before it drops a change that waits for "Replace saved data"', async ({
  page,
}) => {
  await openLongBoard(page, need, damagePreview);
  await openItem(page, 'Item 40');
  await changeGoal(page);
  const switchPlan = page.getByRole('button', { name: 'Switch plan' });
  await switchPlan.click();
  await expectAsked(page, SWITCH, paused(page));
  await page.keyboard.press('Escape');
  await expect(switchPlan).toBeFocused();
  await expect(page.getByRole('textbox', { name: /^New goal/ })).toHaveValue('1200');

  // The question goes away when there is nothing to lose.
  await switchPlan.click();
  await expect(question(page, SWITCH)).toBeVisible();
  await page.getByRole('button', { name: 'Replace saved data' }).click();
  await expect(question(page, SWITCH)).toHaveCount(0);
  await switchPlan.click();
  await expect(page.getByRole('heading', { name: 'Choose a plan' })).toBeVisible();
});

test('the item panel does not cover the question on a low phone screen', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await openLongBoard(page);
  await refuseWrites(page);
  await openItem(page, 'Item 40');
  await page.getByRole('button', { name: 'Tier D for Item 40' }).click();
  await expect(page.locator('.item-panel')).toHaveCSS('position', 'sticky');
  await page.evaluate(() => {
    window.scrollTo(0, 0);
  });
  await page.getByRole('button', { name: 'Switch plan' }).click();
  await expectAsked(page, SWITCH, failed(page));
  await expectInView(page.getByRole('button', { name: 'Switch and lose changes' }));
});

test('"Stay" does not leave "Switch plan" under the message', async ({ page }) => {
  await mockYnab(page);
  await connect(page);
  await page.getByRole('button', { name: 'Household' }).click();
  await refuseWrites(page);
  await answerCard(page, 'Want');
  const switchPlan = page.getByRole('button', { name: 'Switch plan' });
  await switchPlan.click();
  await expectAsked(page, SWITCH, failed(page));

  // The user scrolls until "Switch plan" is above the screen. The page then gets shorter when the
  // question closes, and WebKit does not scroll far enough to the focused button.
  await switchPlan.evaluate((element) => {
    window.scrollBy(0, element.getBoundingClientRect().bottom + 30);
  });
  await expect(switchPlan).not.toBeInViewport();
  await page.getByRole('button', { name: 'Stay' }).click();
  await expect(switchPlan).toBeFocused();
  await expectBelow(switchPlan, failed(page));
});

/**
 * Presses "Stay", and then at once the place that `target` moves to. In a double tap, the second tap
 * can press that place: it depends on how the texts wrap.
 */
async function doubleTapStay(page: Page, target: Locator): Promise<() => Promise<void>> {
  const switchPlan = page.getByRole('button', { name: 'Switch plan' });
  const stay = page.getByRole('button', { name: 'Stay' });
  const middle = async (button: Locator): Promise<[number, number]> => {
    const box = await button.boundingBox();
    if (box === null) throw new Error('the button is not on the page');
    return [box.x + box.width / 2, box.y + box.height / 2];
  };
  // Where `target` is after the question closes. A click on "Stay" scrolls the page while it waits for
  // the button, so the button must be ready first.
  await switchPlan.click();
  await expectSettled(page);
  await stay.click();
  await expectSettled(page);
  const place = await middle(target);

  await switchPlan.click();
  await expect(stay).toBeFocused();
  await expectSettled(page);
  await page.mouse.click(...(await middle(stay)));
  await page.mouse.click(...place);
  await expect(question(page, SWITCH)).toHaveCount(0);
  await expectSettled(page);
  // To call after the check of the result: a press that acts can move `target` again.
  return async () => {
    expect(await middle(target)).toEqual(place);
  };
}

test('a double tap on "Stay" does not press "Replace saved data"', async ({ page }) => {
  await mockYnab(page);
  await seedSetup(page, 0);
  await damageSetup(page);
  await connect(page);
  await page.getByRole('button', { name: 'Add income source' }).click();
  const replace = page.getByRole('button', { name: 'Replace saved data' });
  const expectPressed = await doubleTapStay(page, replace);
  const saved = await page.evaluate(
    (planId) => localStorage.getItem(`bb:setup:${planId}`),
    HOUSEHOLD_ID,
  );
  expect(saved).toBe('{not json');
  await expectPressed();
});

test('a double tap on "Stay" does not answer the open card', async ({ page }) => {
  await mockYnab(page);
  await connect(page);
  await page.getByRole('button', { name: 'Household' }).click();
  await refuseWrites(page);
  await answerCard(page, 'Want');
  await expect(sortCard(page).getByText('Item 2 of 13')).toBeVisible();
  const need = sortCard(page).getByRole('button', { name: /^Need/ });
  const expectPressed = await doubleTapStay(page, need);
  await expect(sortCard(page).getByText('Item 2 of 13')).toBeVisible();
  await expectPressed();
});

test('"Switch plan" asks in the flow too, and the step stays', async ({ page }) => {
  await mockYnab(page);
  await connect(page);
  await page.getByRole('button', { name: 'Household' }).click();
  await refuseWrites(page);
  await answerCard(page, 'Need');
  await expect(sortCard(page).getByText('Item 2 of 13')).toBeVisible();
  await page.getByRole('button', { name: 'Switch plan' }).click();
  await expectAsked(page, SWITCH, failed(page));
  await page.getByRole('button', { name: 'Stay' }).click();
  await expect(sortCard(page).getByText('Item 2 of 13')).toBeVisible();
});

test('"Switch plan" does not ask when all changes are saved', async ({ page }) => {
  await openLongBoard(page);
  await openItem(page, 'Item 40');
  const tier = page.getByRole('button', { name: 'Tier D for Item 40' });
  await tier.click();
  await page.getByRole('button', { name: 'Switch plan' }).click();
  await expect(page.getByRole('heading', { name: 'Choose a plan' })).toBeVisible();
  await page.getByRole('button', { name: 'Household' }).click();
  await openItem(page, 'Item 40');
  await expect(tier).toHaveAttribute('aria-pressed', 'true');
});

test('"Reconnect YNAB" asks before it drops changes', async ({ page }) => {
  const ynab = await mockYnab(page);
  await seedSetup(page, 0);
  await damageSetup(page);
  ynab.setExpired(true);
  // The login works, but the categories do not load, so the plan opens with an expired connection.
  await connect(page);
  const reconnect = page.getByRole('button', { name: 'Reconnect YNAB' });
  await page.getByRole('button', { name: 'Add income source' }).click();
  const pay = page.getByRole('textbox', { name: /^Net pay/ });
  await pay.fill('4000');
  await pay.press('Enter');
  const message = page.getByRole('alert').filter({ hasText: 'Your setup changes are not saved.' });
  await expect(message).toBeVisible();

  // The question opens below the button, so the second tap of a double tap does not answer it.
  await reconnect.dblclick();
  await expectAsked(page, RECONNECT, message);
  await page.getByRole('button', { name: 'Stay' }).click();
  await expect(reconnect).toBeFocused();
  await expect(pay).toHaveValue('4000');
  const income = page.getByRole('button', { name: /^Income/ });
  await expect(income).not.toContainText('$0.00 a month');

  ynab.setExpired(false);
  await reconnect.click();
  await page.getByRole('button', { name: 'Reconnect and lose changes' }).click();
  await categoriesLoaded(page);
  await expect(reconnect).toHaveCount(0);
  await expect(income).toContainText('$0.00 a month');
});

/** Answers for YNAB's website and GitHub, in this tab and in new ones. `mockYnab` refuses these hosts. */
async function mockOtherSites(page: Page): Promise<void> {
  for (const [url, heading] of [
    ['https://www.ynab.com/**', 'YNAB website'],
    ['https://github.com/JarenGarman/budget-balancer', 'The repo'],
    ['https://github.com/JarenGarman/budget-balancer/blob/main/docs/guide/tutorial.md', 'Tutorial'],
  ] as const) {
    const answer = (route: Route): Promise<void> =>
      route.fulfill({ contentType: 'text/html', body: `<h1>${heading}</h1>` });
    await page.route(url, answer);
    await page.context().route(url, answer);
  }
}

const netPay = (page: Page): Locator => page.getByRole('textbox', { name: /^Net pay/ });

const addIncome = (page: Page): Promise<void> =>
  page.getByRole('button', { name: 'Add income source' }).click();

/** Opens or closes the section "Income" or "Setup". */
const pressSection = (page: Page, name: 'Income' | 'Setup'): Promise<void> =>
  page.getByRole('button', { name: new RegExp(`^${name}`) }).click();

/** Each link of the main screen, and the heading of the page that it opens. */
const links = [
  { name: 'Privacy policy', place: 'the footer', heading: 'Privacy policy' },
  { name: 'https://www.ynab.com', place: 'the footer', heading: 'YNAB website' },
  { name: 'Privacy policy', place: 'Setup', heading: 'Privacy policy' },
  { name: 'step-by-step tutorial', place: 'Setup', heading: 'Tutorial' },
  { name: 'GitHub repo', place: 'Setup', heading: 'The repo' },
] as const;

const linkOf = (page: Page, { name, place }: (typeof links)[number]): Locator =>
  (place === 'Setup'
    ? page.getByRole('region', { name: 'Setup' })
    : page.getByRole('contentinfo')
  ).getByRole('link', { name });

/**
 * Presses the link and checks that its page opens in a new tab, which gets no token and no access to
 * the first one. Gives the new tab.
 */
async function expectNewTab(
  page: Page,
  link: (typeof links)[number],
  how: 'click' | 'Enter' = 'click',
): Promise<Page> {
  const popup = page.waitForEvent('popup');
  await (how === 'click' ? linkOf(page, link).click() : linkOf(page, link).press('Enter'));
  const tab = await popup;
  await expect(tab.getByRole('heading', { level: 1, name: link.heading })).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.length)).toBeGreaterThan(0);
  expect(await tab.evaluate(() => sessionStorage.length)).toBe(0);
  expect(await tab.evaluate(() => window.opener === null)).toBe(true);
  return tab;
}

/** Opens the main screen with an income source that waits for "Replace saved data". */
async function openWithUnsavedIncome(page: Page): Promise<void> {
  await mockYnab(page);
  await mockOtherSites(page);
  await seedSetup(page, 0);
  await damageSetup(page);
  await connect(page);
  await addIncome(page);
  await pressSection(page, 'Setup');
}

test('the Enter key on a link keeps a change that is not saved', async ({ page }) => {
  await openWithUnsavedIncome(page);
  await expectNewTab(page, links[0], 'Enter');
  await expect(netPay(page)).toHaveCount(1);
});

for (const link of links) {
  test(`"${link.name}" in ${link.place} keeps a change that is not saved`, async ({ page }) => {
    await openWithUnsavedIncome(page);
    await expectNewTab(page, link);
    await expect(netPay(page)).toHaveCount(1);
  });

  test(`"${link.name}" in ${link.place} opens in the same tab when all changes are saved`, async ({
    page,
    context,
  }) => {
    await mockYnab(page);
    await mockOtherSites(page);
    // One item is sorted, so the main screen opens and not the flow.
    await seedSetup(page, 0, { '00000000-0000-4000-8000-000000000301': need });
    await connect(page);
    await pressSection(page, 'Income');
    await pressSection(page, 'Setup');

    // The link opens a new tab during a failure. That must not stay so.
    const allowWrites = await refuseWrites(page);
    await addIncome(page);
    await expect(failed(page)).toBeVisible();
    await (await expectNewTab(page, link)).close();
    await allowWrites();
    await addIncome(page);
    await expect(failed(page)).toHaveCount(0);

    await linkOf(page, link).click();
    await expect(page.getByRole('heading', { level: 1, name: link.heading })).toBeVisible();
    expect(context.pages()).toHaveLength(1);
    await page.goBack();
    await pressSection(page, 'Income');
    await expect(netPay(page)).toHaveCount(3);
  });
}
