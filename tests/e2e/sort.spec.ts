/** Sorting items one at a time on cards (spec §5.10). */
import type { Page } from '@playwright/test';
import {
  answerCard,
  connect,
  expect,
  finishLater,
  mockYnab,
  seedSetup,
  sortCard,
  test,
} from './fixtures';

const HOUSEHOLD_SETUP = 'bb:setup:11111111-1111-4111-8111-111111111111';
const RENT = 'Rent (monthly, NEED)';
const WATER = 'Water (every 2 months, NEED cadence 1 frequency 2)';
const PHONE = 'Phone (monthly, MF)';
const CAR_LOAN = 'Car loan (monthly, DEBT)';

/** The saved answers, by the last three digits of the item ID. */
async function savedTags(page: Page): Promise<Record<string, unknown>> {
  return page.evaluate((key) => {
    const { categories } = JSON.parse(localStorage.getItem(key) ?? '{}') as {
      categories: Record<string, { tag?: string }>;
    };
    return Object.fromEntries(Object.entries(categories).map(([id, c]) => [id.slice(-3), c.tag]));
  }, HOUSEHOLD_SETUP);
}

async function openCards(page: Page): Promise<void> {
  await mockYnab(page);
  await seedSetup(page, 10_000_000);
  await connect(page);
  await finishLater(page);
  await page.getByRole('button', { name: 'Sort 13 items' }).click();
  await expect(sortCard(page).getByRole('heading', { name: RENT })).toBeFocused();
}

test('sorts items one at a time, changes an answer after a step back, and keeps all of them', async ({
  page,
}) => {
  await openCards(page);
  const card = sortCard(page);
  const back = card.getByRole('button', { name: 'Back' });
  await expect(card.getByText('Item 1 of 13')).toBeVisible();
  await expect(card.getByText('Bills')).toBeVisible();
  await expect(back).toHaveCount(0);

  await answerCard(page, 'Need');
  await expect(card.getByRole('heading', { name: WATER })).toBeFocused();
  await answerCard(page, 'Want');
  await expect(card.getByRole('heading', { name: PHONE })).toBeFocused();
  await answerCard(page, 'Savings');
  await expect(card.getByRole('heading', { name: CAR_LOAN })).toBeFocused();

  await back.click();
  await back.click();
  await expect(card.getByRole('heading', { name: WATER })).toBeFocused();
  await expect(card.getByRole('button', { pressed: true })).toHaveText(/Want.*Your answer/);
  await answerCard(page, 'Excluded');
  // The next item keeps its answer.
  await expect(card.getByRole('heading', { name: PHONE })).toBeFocused();
  await expect(card.getByRole('button', { pressed: true })).toHaveText(/Savings.*Your answer/);

  await page.reload();
  await expect(page.getByRole('button', { name: 'Sort 10 items' })).toBeVisible();
  const rank = page.getByRole('list', { name: 'To rank (1)' });
  for (const [group, item] of [
    ['Needs', RENT],
    ['Savings', PHONE],
  ] as const) {
    const tab = page.getByRole('tab', { name: group });
    if ((await tab.count()) > 0) await tab.click();
    await expect(
      page.locator(`#panel-${group === 'Needs' ? 'need' : 'savings'}`).locator(rank),
    ).toContainText(item);
  }
  await expect(page.getByRole('region', { name: 'Excluded' }).getByRole('button')).toHaveText(
    WATER,
  );
});

// Review Focus 1 of the build plan.
test('a double tap answers one item', async ({ page, hasTouch }) => {
  await openCards(page);
  const savings = sortCard(page).getByRole('button', { name: /^Savings/ });
  await expect(savings).toHaveAttribute('aria-disabled', 'false');
  const box = await savings.boundingBox();
  if (box === null) throw new Error('the answer is not on the page');
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  if (hasTouch) {
    await page.touchscreen.tap(x, y);
    await page.touchscreen.tap(x, y);
  } else {
    await page.mouse.dblclick(x, y);
  }
  await expect(sortCard(page).getByRole('heading', { name: WATER })).toBeVisible();
  await expect(savings).toHaveAttribute('aria-disabled', 'false');
  await expect(sortCard(page).getByText('Item 2 of 13')).toBeVisible();
  expect(await savedTags(page)).toEqual({ '301': 'savings' });
  // The second tap was on an answer of the second card, so the card did ignore it.
  const under = await page.evaluate(
    ([left = 0, top = 0]) =>
      document.elementFromPoint(left, top)?.closest('button')?.hasAttribute('aria-pressed'),
    [x, y],
  );
  expect(under).toBe(true);
});

test('a double tap on the last answer presses nothing on the next step', async ({
  page,
  hasTouch,
}) => {
  await openCards(page);
  await finishLater(page);
  await page.getByRole('button', { name: /with no goal$/ }).click();
  const card = sortCard(page);
  await expect(card).toBeVisible();
  while ((await card.getByText(/^Item (\d+) of \1$/).count()) === 0) {
    const position = await card.getByText(/^Item \d+ of \d+$/).textContent();
    await answerCard(page, 'Excluded');
    await expect(card.getByText(position ?? '', { exact: true })).toHaveCount(0);
  }
  const answer = card.getByRole('button', { name: /^Savings/ });
  await expect(answer).toHaveAttribute('aria-disabled', 'false');
  const box = await answer.boundingBox();
  if (box === null) throw new Error('the answer is not on the page');
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.evaluate(() => {
    document.addEventListener('click', ({ target }) => {
      const button = target instanceof Element ? target.closest('button') : null;
      if (button !== null)
        document.body.dataset.presses = `${document.body.dataset.presses ?? ''}|`;
    });
  });
  if (hasTouch) {
    await page.touchscreen.tap(x, y);
    await page.touchscreen.tap(x, y);
  } else {
    await page.mouse.dblclick(x, y);
  }
  await expect(card).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Result' })).toBeVisible();
  await expect(page.locator('[inert]')).toHaveCount(0);
  // One press: the answer.
  await expect(page.locator('body')).toHaveAttribute('data-presses', '|');
});

test('a refused amount is still in Income after the cards close', async ({ page }) => {
  await mockYnab(page);
  await seedSetup(page, 10_000_000);
  await connect(page);
  await finishLater(page);
  await page.getByRole('button', { name: /^Income/ }).click();
  const pay = page.getByRole('textbox', { name: /^Net pay/ });
  await pay.fill('2,5x0');
  // The field has the focus until the press. If the error shows first, it moves the button, and the
  // cards open on the next press.
  const sort = page.getByRole('button', { name: 'Sort 13 items' });
  await sort.click();
  if ((await sortCard(page).count()) === 0) await sort.click();
  await sortCard(page).getByRole('button', { name: 'Finish later' }).click();
  await expect(pay).toHaveValue('2,5x0');
  await expect(pay).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByRole('region', { name: 'Income' })).toContainText(
    'Enter an amount like 40 or 40.50.',
  );
});

test('a key that is held down answers one item', async ({ page }) => {
  await openCards(page);
  const need = sortCard(page).getByRole('button', { name: /^Need/ });
  await expect(need).toHaveAttribute('aria-disabled', 'false');
  await need.focus();
  // Each `down` after the first is a repeat, until the key goes up. Longer than the 200 ms wait.
  for (let press = 0; press < 12; press += 1) {
    await page.keyboard.down('Enter');
    await page.waitForTimeout(33);
  }
  // Also if the focus comes back to an answer while the key is still down.
  await need.focus();
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await expect(sortCard(page).getByText('Item 2 of 13')).toBeVisible();
  expect(await savedTags(page)).toEqual({ '301': 'need' });
});

test('each card opens with its position and its item in view on a small screen', async ({
  page,
}) => {
  await openCards(page);
  await page.setViewportSize({ width: 320, height: 480 });
  const card = sortCard(page);
  const later = card.getByRole('button', { name: 'Decide later' });
  const scrolled = () => page.evaluate(() => window.scrollY);

  // The name is 40 px from the top of the screen. The next name is then in view, so the focus does not
  // scroll the page, but the position above the name is out of view.
  await expect(later).toHaveAttribute('aria-disabled', 'false');
  await card.getByRole('heading', { name: RENT }).evaluate((heading) => {
    window.scrollBy(0, heading.getBoundingClientRect().top - 40);
  });
  const before = await scrolled();
  await expect(card.getByText('Item 1 of 13')).not.toBeInViewport();
  await later.hover();
  // If the button was out of view, Playwright scrolled the page and this is not the case to test.
  expect(await scrolled()).toBe(before);
  await later.click();
  await expect(card.getByRole('heading', { name: WATER })).toBeInViewport({ ratio: 1 });
  await expect(card.getByText('Item 2 of 13')).toBeInViewport({ ratio: 1 });
  await expect(card.getByRole('button', { name: 'Back' })).toBeInViewport({ ratio: 1 });

  // The page is at its end, so the next name is out of view too.
  await expect(later).toHaveAttribute('aria-disabled', 'false');
  await page.evaluate(() => {
    window.scrollTo(0, document.body.scrollHeight);
  });
  await expect(card.getByRole('heading', { name: WATER })).not.toBeInViewport();
  await later.click();
  await expect(card.getByRole('heading', { name: PHONE })).toBeInViewport({ ratio: 1 });
  await expect(card.getByText('Item 3 of 13')).toBeInViewport({ ratio: 1 });
});

test('a card moves in only when motion is welcome', async ({ page }) => {
  await openCards(page);
  const card = sortCard(page).locator('.card');
  await expect(card).not.toHaveCSS('animation-name', 'none');
  await expect(card).toHaveCSS('animation-duration', '0.2s');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(card).toHaveCSS('animation-name', 'none');
});
