/**
 * The visual design (ADR 0013) as it renders: Manrope loads from the app itself, controls answer
 * hover, motion stops when the user asks for less, groups wear their colours, forced colours keep
 * selections and focus visible, and nothing scrolls sideways.
 */
import type { Locator, Page } from '@playwright/test';
import {
  connect,
  expect,
  finishLater,
  mockYnab,
  openItem,
  seedSetup,
  sortCard,
  test,
} from './fixtures';

/** One computed style property of the element. */
async function styleOf(locator: Locator, property: string): Promise<string> {
  return locator.evaluate(
    (element, name) => getComputedStyle(element).getPropertyValue(name),
    property,
  );
}

/** Waits until no transition runs, so that a colour read next is not one between two colours. */
async function transitionsEnd(page: Page): Promise<void> {
  await page.waitForFunction(() =>
    document.getAnimations().every((animation) => animation.playState !== 'running'),
  );
}

/** The button that opens the Income or Setup section, inside the section's heading. */
function sectionToggle(page: Page, name: 'Income' | 'Setup'): Locator {
  return page.getByRole('region', { name }).getByRole('heading', { level: 3 }).getByRole('button');
}

test('uses Manrope, served by the app', async ({ page }) => {
  await mockYnab(page);
  await page.goto('/');
  // `fonts.load` answers the faces it loaded; `fonts.check` would also say true for a family that
  // is not registered at all.
  const loaded = await page.evaluate(async () =>
    (await document.fonts.load('16px "Manrope Variable"')).map((face) => [
      face.family,
      face.status,
    ]),
  );
  expect(loaded).toContainEqual(['Manrope Variable', 'loaded']);
  expect(await styleOf(page.locator('body'), 'font-family')).toMatch(/^"?Manrope Variable"?,/);
});

test('the smallest font subset loads under the CSP', async ({ page }) => {
  // Cyrillic Extended is Manrope's smallest subset, small enough for Vite to inline as a data:
  // URL, which the CSP's font-src refuses (vite.config.ts keeps fonts as files). The fixture fails
  // the test on a CSP violation.
  await mockYnab(page);
  await page.goto('/');
  const loaded = await page.evaluate(async () =>
    (await document.fonts.load('16px "Manrope Variable"', '\u0460')).map((face) => face.status),
  );
  expect(loaded).toContain('loaded');
});

test.describe('with a mouse', () => {
  test.skip(({ isMobile }) => isMobile, 'Touch screens have no hover');

  test('buttons respond to hover', async ({ page }) => {
    await mockYnab(page);
    await page.goto('/');
    const connect = page.getByRole('button', { name: 'Connect YNAB' });
    const before = await styleOf(connect, 'box-shadow');
    await connect.hover();
    await expect.poll(() => styleOf(connect, 'box-shadow')).not.toBe(before);
  });

  test('secondary buttons respond to hover', async ({ page }) => {
    await mockYnab(page);
    await seedSetup(page, 2_000_000);
    await connect(page);
    await finishLater(page);
    const button = page.getByRole('button', { name: 'Switch plan' });
    const before = await styleOf(button, 'background-color');
    const border = await styleOf(button, 'border-color');
    await button.hover();
    await expect.poll(() => styleOf(button, 'background-color')).not.toBe(before);
    await expect.poll(() => styleOf(button, 'border-color')).not.toBe(border);
  });

  test('a pressed tier or lock button keeps its colours on hover', async ({ page }) => {
    await mockYnab(page);
    await seedSetup(page, 2_000_000, { [RENT_ID]: { ...settings, tag: 'need' } });
    await connect(page);
    const panel = await openItem(page, RENT);
    for (const name of [`Tier A for ${RENT}`, `Lock ${RENT}`]) {
      const button = panel.getByRole('button', { name });
      // A click leaves the pointer on the button, so the hover style shows at once.
      await button.click();
      await expect(button).toHaveAttribute('aria-pressed', 'true');
      await transitionsEnd(page);
      expect(await styleOf(button, 'background-color')).toBe(await tokenColour(page, '--accent'));
      expect(await styleOf(button, 'color')).toBe(await tokenColour(page, '--on-accent'));
    }
  });

  test('unselected group tabs respond to hover', async ({ page }) => {
    await mockYnab(page);
    await seedSetup(page, 2_000_000);
    // Tabs show below 768 px, in a narrow desktop window too.
    await page.setViewportSize({ width: 600, height: 900 });
    await connect(page);
    await finishLater(page);
    const tab = page.getByRole('tab', { name: 'Wants' });
    await expect(tab).toHaveAttribute('aria-selected', 'false');
    const before = await styleOf(tab, 'background-color');
    await tab.hover();
    await expect.poll(() => styleOf(tab, 'background-color')).not.toBe(before);
  });

  test('the danger button responds to hover', async ({ page }) => {
    await mockYnab(page);
    await page.goto('/');
    const button = page.getByRole('button', { name: 'Delete my data on this device' });
    const before = await styleOf(button, 'box-shadow');
    await button.hover();
    await expect.poll(() => styleOf(button, 'box-shadow')).not.toBe(before);
  });

  test('a disabled button does not respond to hover', async ({ page }) => {
    await mockYnab(page);
    await page.goto('/');
    const connect = page.getByRole('button', { name: 'Connect YNAB' });
    await connect.evaluate((button) => {
      button.setAttribute('disabled', '');
    });
    const border = await styleOf(connect, 'border-color');
    await connect.hover({ force: true });
    // Longer than the 150 ms transition, so a wrongly applied hover style would have settled.
    await page.waitForTimeout(300);
    expect(await styleOf(connect, 'box-shadow')).toBe('none');
    expect(await styleOf(connect, 'border-color')).toBe(border);
  });

  test('an aria-disabled button does not respond to hover or press', async ({ page }) => {
    await mockYnab(page);
    await seedSetup(page, 2_000_000);
    await connect(page);
    await finishLater(page);
    const reset = page.getByRole('button', { name: 'Reset preview' });
    await expect(reset).toHaveAttribute('aria-disabled', 'true');
    const look = async (): Promise<string[]> =>
      Promise.all(
        ['background-color', 'border-color', 'transform'].map((name) => styleOf(reset, name)),
      );
    const before = await look();
    // `force`: Playwright does not act on an aria-disabled button by itself.
    await reset.hover({ force: true });
    await page.mouse.down();
    await transitionsEnd(page);
    expect(await look()).toEqual(before);
    await page.mouse.up();
  });

  test('an answer responds to hover also while its card ignores input', async ({ page }) => {
    await mockYnab(page);
    await seedSetup(page, 2_000_000);
    await connect(page);
    await finishLater(page);
    const sort = page.getByRole('button', { name: /^Sort \d+ items$/ });
    await expect(sort).toBeVisible();
    // The time of the page stops, so the card does not start to take input.
    await page.clock.install();
    await page.clock.pauseAt(Date.now() + 60_000);
    await sort.click();
    for (const name of [/^Need/, 'Decide later']) {
      const button = sortCard(page).getByRole('button', { name });
      const before = await styleOf(button, 'background-color');
      await expect(button).toHaveAttribute('aria-disabled', 'true');
      await button.hover({ force: true });
      await expect.poll(() => styleOf(button, 'background-color')).not.toBe(before);
      await expect(button).toHaveAttribute('aria-disabled', 'true');
    }
    await page.clock.resume();
  });

  test('the hover fill of a section heading leaves room around its text', async ({ page }) => {
    await mockYnab(page);
    await seedSetup(page, 2_000_000);
    await connect(page);
    await finishLater(page);
    for (const name of ['Income', 'Setup'] as const) {
      const button = sectionToggle(page, name);
      await expect(button).toBeVisible();
      const gaps = await button.evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        const [text, fill] = [range.getBoundingClientRect(), element.getBoundingClientRect()];
        const panel = element.closest('section')?.getBoundingClientRect() ?? new DOMRect();
        return {
          start: text.left - fill.left,
          end: fill.right - text.right,
          panelStart: fill.left - panel.left,
          panelEnd: panel.right - fill.right,
        };
      });
      expect(gaps.start).toBeGreaterThanOrEqual(8);
      expect(gaps.end).toBeGreaterThanOrEqual(8);
      // In the panel, and as near to its edge at the end as at the start.
      expect(gaps.panelStart).toBeGreaterThan(0);
      expect(gaps.panelEnd).toBeCloseTo(gaps.panelStart, 0);
    }
  });
});

test('the docked panel keeps its buttons above the home indicator', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Only Chromium can emulate a safe area');
  await mockYnab(page);
  await seedSetup(page, 2_000_000, { [RENT_ID]: { ...settings, tag: 'need' } });
  await page.setViewportSize({ width: 402, height: 874 });
  const devtools = await page.context().newCDPSession(page);
  await devtools.send('Emulation.setSafeAreaInsetsOverride', { insets: { bottom: 34 } });
  await connect(page);
  const panel = await openItem(page, RENT);
  const close = panel.getByRole('button', { name: 'Close' });
  await close.scrollIntoViewIfNeeded();
  const bottom = await close.evaluate((button) => button.getBoundingClientRect().bottom);
  expect(bottom).toBeLessThanOrEqual(874 - 34);
});

test('each lane label has the colours of its tier', async ({ page }) => {
  await mockYnab(page);
  await seedSetup(page, 2_000_000, { [RENT_ID]: { ...settings, tag: 'need' } });
  await connect(page);
  await expect(page.getByRole('list', { name: 'Tier S' })).toBeVisible();
  const labels = await page.locator('.lane').evaluateAll((lanes) =>
    lanes.map((lane) => {
      const label = getComputedStyle(lane.querySelector('.label') ?? lane);
      // The lane sets the two tokens, so read them there.
      const probe = document.createElement('span');
      probe.style.setProperty('background', 'var(--tier)');
      probe.style.setProperty('color', 'var(--on-tier)');
      lane.append(probe);
      const { backgroundColor, color } = getComputedStyle(probe);
      const tokens = [backgroundColor, color];
      probe.remove();
      return { label: [label.backgroundColor, label.color], tokens };
    }),
  );
  expect(labels).toHaveLength(6);
  for (const { label, tokens } of labels) expect(label).toEqual(tokens);
  // theme.test.ts checks the contrast of each pair. The six fills are different.
  expect(new Set(labels.map(({ tokens }) => tokens[0])).size).toBe(6);
});

test('on a desktop, the summary makes no gap in the column next to it', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'The summary is in a side panel only from 1024 px');
  await mockYnab(page);
  // Two boards of different heights: next to the summary only, and also next to the changes.
  for (const tag of ['excluded', 'need']) {
    await seedSetup(page, 2_000_000, { [RENT_ID]: { ...settings, tag } });
    await (tag === 'excluded' ? connect(page) : page.reload());
    const box = async (selector: string) => {
      const found = await page.locator(selector).boundingBox();
      if (found === null) throw new Error(`${selector} is not on the page`);
      return { top: found.y, bottom: found.y + found.height };
    };
    await expect(page.getByRole('button', { name: 'Sort 12 items' })).toBeVisible();
    const [setup, sort, groups] = [
      await box('.setup'),
      await box('.sort'),
      await box('div.groups'),
    ];
    const [summary, changes] = [await box('.summary'), await box('.changes')];
    // The gap of the grid, 1rem.
    expect(sort.top - setup.bottom).toBeCloseTo(16, 0);
    expect(groups.top - sort.bottom).toBeCloseTo(16, 0);
    expect(changes.top - summary.bottom).toBeCloseTo(16, 0);
  }
});

test('the pinned phone summary has a visible bottom edge', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'The summary is pinned on phones only');
  await mockYnab(page);
  await seedSetup(page, 2_000_000);
  await connect(page);
  await finishLater(page);
  const summary = page.getByRole('region', { name: 'Summary' });
  await expect(summary).toBeVisible();
  // theme.test.ts checks that --border is at least 3:1 on the panel and on the page.
  expect(await styleOf(summary, 'border-bottom-color')).toBe(await tokenColour(page, '--border'));
  expect(await styleOf(summary, 'border-bottom-width')).not.toBe('0px');
});

test('controls move only when motion is welcome', async ({ page }) => {
  await mockYnab(page);
  await page.goto('/');
  const connect = page.getByRole('button', { name: 'Connect YNAB' });
  expect(await styleOf(connect, 'transition-duration')).not.toMatch(/^0s(, 0s)*$/);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await styleOf(connect, 'transition-duration')).toMatch(/^0s(, 0s)*$/);
});

/** The colour a token resolves to, as `getComputedStyle` reports colours (`rgb(…)`). */
async function tokenColour(page: Page, token: string): Promise<string> {
  return page.evaluate((name) => {
    // An undefined token would leave the probe the inherited text colour, and a check against an
    // element that falls back the same way would pass.
    if (getComputedStyle(document.documentElement).getPropertyValue(name).trim() === '') {
      throw new Error(`No ${name} token`);
    }
    const probe = document.createElement('span');
    probe.style.setProperty('color', `var(${name})`);
    document.body.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  }, token);
}

const RENT_ID = '00000000-0000-4000-8000-000000000301';
const WATER_ID = '00000000-0000-4000-8000-000000000302';
const RENT = 'Rent (monthly, NEED)';
const CAR_LOAN_ID = '00000000-0000-4000-8000-000000000304';
const GROCERIES_ID = '00000000-0000-4000-8000-000000000401';
const settings = { tier: 'B', locked: false, minimumPerPeriod: 0 } as const;

/** The [r, g, b] of a screenshot's pixel `at` (0–1) of the way across, halfway down. */
async function pixelNearStart(page: Page, png: Buffer, at = 0.05): Promise<number[]> {
  return page.evaluate(
    async ({ base64, at }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${base64}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d');
      if (context === null) throw new Error('No 2D canvas');
      context.drawImage(image, 0, 0);
      const x = Math.round(image.width * at);
      const y = Math.floor(image.height / 2);
      return [...context.getImageData(x, y, 1, 1).data.slice(0, 3)];
    },
    { base64: png.toString('base64'), at },
  );
}

/** The WCAG contrast ratio of two [r, g, b] colours, from 1 to 21. */
function contrast(a: readonly number[], b: readonly number[]): number {
  const luminance = ([red = 0, green = 0, blue = 0]: readonly number[]): number => {
    const [r = 0, g = 0, bl = 0] = [red, green, blue]
      .map((v) => v / 255)
      .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [light = 0, dark = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

const GROUPS = [
  { name: 'Needs', token: '--need' },
  { name: 'Wants', token: '--want' },
  { name: 'Savings', token: '--savings' },
] as const;

test.describe('group colours', () => {
  // WebKit reports the <style> Playwright injects to take a screenshot as a CSP violation. The
  // app's own CSP compliance is checked by every other test; this one samples pixels.
  test.use({ bypassCSP: true });

  for (const scheme of ['light', 'dark'] as const) {
    test(`each group wears its own colour (${scheme})`, async ({ page, isMobile }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await mockYnab(page);
      // $2,000 a month, so each group's bar is long enough to sample: Rent $1,500 (Needs, 75%),
      // Groceries $650 (Wants, 32.5%), Car loan $350 (Savings, 17.5%).
      await seedSetup(page, 2_000_000, {
        [RENT_ID]: { ...settings, tag: 'need' },
        [GROCERIES_ID]: { ...settings, tag: 'want' },
        [CAR_LOAN_ID]: { ...settings, tag: 'savings' },
      });
      await connect(page);
      await expect(page.getByRole('heading', { level: 2, name: 'Household' })).toBeVisible();

      const summary = page.getByRole('region', { name: 'Summary' });
      for (const group of GROUPS) {
        const colour = await tokenColour(page, group.token);
        const label = summary.getByRole('listitem', { name: group.name }).locator('.name');
        expect(await styleOf(label, 'color')).toBe(colour);
        if (isMobile) {
          // The selected tab is filled with the accent, so its underline is the accent too. The
          // other two keep their group's colour. Each tab is selected once, so each group's
          // colour is checked while its tab is not selected.
          const accent = await tokenColour(page, '--accent');
          await page.getByRole('tab', { name: group.name }).click();
          for (const other of GROUPS) {
            const underline =
              other.name === group.name ? accent : await tokenColour(page, other.token);
            await expect(page.getByRole('tab', { name: other.name })).toHaveCSS(
              'border-bottom-color',
              underline,
            );
          }
        } else {
          const heading = page.getByRole('heading', { level: 3, name: group.name, exact: true });
          expect(await styleOf(heading, 'color')).toBe(colour);
        }
        // The bar's fill is drawn by a meter pseudo-element that getComputedStyle cannot read, so
        // sample the drawn pixels near its start.
        const meter = summary.getByRole('listitem', { name: group.name }).locator('meter');
        const fill = await pixelNearStart(page, await meter.screenshot({ caret: 'initial' }));
        const [r, g, b] = (colour.match(/\d+/g) ?? []).map(Number);
        for (const [drawn, wanted] of [
          [fill[0], r],
          [fill[1], g],
          [fill[2], b],
        ]) {
          expect(Math.abs((drawn ?? -99) - (wanted ?? 99))).toBeLessThanOrEqual(3);
        }
      }
    });
  }
});

test('nothing scrolls sideways at 320 px wide or at 200% text', async ({ page }) => {
  const ynab = await mockYnab(page);
  // The first two cards: a long group name with no space to break at.
  for (const id of [RENT_ID, WATER_ID]) {
    ynab.editCategory(id, { category_group_name: 'Subscriptions'.repeat(4) });
  }
  await seedSetup(page, 2_000_000, { [RENT_ID]: { ...settings, tag: 'need' } });
  await page.setViewportSize({ width: 320, height: 640 });
  await connect(page);
  await expect(page.getByRole('heading', { level: 2, name: 'Household' })).toBeVisible();
  for (const name of ['Income', 'Setup'] as const) {
    const toggle = sectionToggle(page, name);
    if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  }
  await expect(page.getByRole('button', { name: 'Add income source' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save shares' })).toBeVisible();
  await openItem(page, RENT);
  // Against the layout viewport (clientWidth): on a touch device the visual viewport can widen
  // to fit wide content, so innerWidth could hide an overflow.
  const overflow = (): Promise<number> =>
    page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
  expect(await overflow()).toBeLessThanOrEqual(0);

  // A card, while it moves in and after a step, which adds "Back" to the bar.
  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: /^Sort \d+ items$/ }).click();
  await expect(sortCard(page)).toBeVisible();
  expect(await overflow()).toBeLessThanOrEqual(0);
  await sortCard(page).getByRole('button', { name: 'Decide later' }).click();
  await expect(sortCard(page).getByRole('button', { name: 'Back' })).toBeVisible();
  await transitionsEnd(page);
  expect(await overflow()).toBeLessThanOrEqual(0);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
  // WCAG 1.4.10 asks for 320 px at the normal text size, and 1.4.4 for 200% text at a usual width.
  await page.setViewportSize({ width: 640, height: 800 });
  expect(await overflow()).toBeLessThanOrEqual(0);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '';
  });
  await sortCard(page).getByRole('button', { name: 'Finish later' }).click();

  await page.setViewportSize({ width: 1280, height: 800 });
  // The wide layout has group headings; wait for it before measuring.
  await expect(page.getByRole('heading', { level: 3, name: 'Needs', exact: true })).toBeVisible();
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
  expect(await overflow()).toBeLessThanOrEqual(0);
});

test('the danger button keeps its colour and contrast on hover', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Touch screens have no hover');
  await mockYnab(page);
  await page.goto('/');
  const button = page.getByRole('button', { name: 'Delete my data on this device' });
  await button.hover();
  await transitionsEnd(page);
  const danger = await tokenColour(page, '--danger');
  expect(await styleOf(button, 'border-color')).toBe(danger);
  expect(await styleOf(button, 'color')).toBe(danger);
  // An opaque background, so the ratio below compares the colours actually drawn.
  expect(await styleOf(button, 'background-color')).toMatch(/^rgb\(/);
  const ratio = await button.evaluate((element) => {
    const rgb = (value: string): number[] => (value.match(/\d+/g) ?? []).map(Number);
    const lum = ([r = 0, g = 0, b = 0]: number[]): number =>
      [r, g, b]
        .map((v) => v / 255)
        .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
        .reduce((sum, c, i) => sum + c * ([0.2126, 0.7152, 0.0722][i] ?? 0), 0);
    const style = getComputedStyle(element);
    const [a, b] = [lum(rgb(style.color)), lum(rgb(style.backgroundColor))].sort((x, y) => y - x);
    return ((a ?? 0) + 0.05) / ((b ?? 0) + 0.05);
  });
  expect(ratio).toBeGreaterThanOrEqual(4.5);
});

test.describe('forced colours', () => {
  test.skip(({ isMobile }) => isMobile, 'Forced colours are a desktop (Windows) setting');

  /** The colour a system colour keyword (e.g. `Highlight`) resolves to in forced colours. */
  async function systemColour(page: Page, keyword: string): Promise<string> {
    return page.evaluate((name) => {
      const probe = document.createElement('span');
      probe.style.setProperty('forced-color-adjust', 'none');
      probe.style.setProperty('color', name);
      document.body.append(probe);
      const colour = getComputedStyle(probe).color;
      probe.remove();
      return colour;
    }, keyword);
  }

  /** A focus ring is drawn: a solid outline of non-zero width, in a visible colour. */
  async function expectFocusRing(locator: Locator): Promise<void> {
    await expect(locator).toBeFocused();
    expect(await locator.evaluate((element) => element.matches(':focus-visible'))).toBe(true);
    expect(await styleOf(locator, 'outline-style')).toBe('solid');
    expect(await styleOf(locator, 'outline-width')).toBe('3px');
    expect(await styleOf(locator, 'outline-color')).not.toMatch(/rgba\(.*, 0\)|transparent/);
  }

  test('a selected tier uses the theme highlight and keeps its focus ring', async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    await mockYnab(page);
    await seedSetup(page, 2_000_000, { [RENT_ID]: { ...settings, tag: 'need' } });
    await connect(page);
    const panel = await openItem(page, RENT);
    const selected = panel.getByRole('button', { name: `Tier B for ${RENT}` });
    await expect(selected).toHaveAttribute('aria-pressed', 'true');
    await selected.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expectFocusRing(selected);
    await transitionsEnd(page);
    expect(await styleOf(selected, 'background-color')).toBe(await systemColour(page, 'Highlight'));
    expect(await styleOf(selected, 'color')).toBe(await systemColour(page, 'HighlightText'));
  });

  test('the selected item uses the theme highlight and keeps its focus ring', async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    await mockYnab(page);
    await seedSetup(page, 2_000_000, { [RENT_ID]: { ...settings, tag: 'need' } });
    await connect(page);
    await openItem(page, RENT);
    const item = page.getByRole('button', { name: RENT, exact: true });
    await expect(item).toHaveAttribute('aria-current', 'true');
    await item.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expectFocusRing(item);
    await transitionsEnd(page);
    expect(await styleOf(item, 'background-color')).toBe(await systemColour(page, 'Highlight'));
    expect(await styleOf(item, 'color')).toBe(await systemColour(page, 'HighlightText'));
  });

  test('a selected tab uses the theme highlight and keeps its focus ring', async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    await mockYnab(page);
    await seedSetup(page, 2_000_000);
    await page.setViewportSize({ width: 600, height: 900 });
    await connect(page);
    await finishLater(page);
    const tab = page.getByRole('tab', { name: 'Needs' });
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('tab', { name: 'Wants' }).focus();
    await page.keyboard.press('ArrowLeft');
    await expectFocusRing(tab);
    await transitionsEnd(page);
    expect(await styleOf(tab, 'background-color')).toBe(await systemColour(page, 'Highlight'));
  });

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`the fill of a summary bar is at least 3:1 on its track (${colorScheme})`, async ({
      page,
    }) => {
      await page.emulateMedia({ forcedColors: 'active', colorScheme });
      await mockYnab(page);
      await seedSetup(page, 2_000_000, { [RENT_ID]: { ...settings, tag: 'need' } });
      await connect(page);
      const meter = page
        .getByRole('region', { name: 'Summary' })
        .getByRole('listitem', { name: 'Needs' })
        .locator('meter');
      const png = await meter.screenshot({ caret: 'initial' });
      // Rent fills 75% of the bar.
      const fill = await pixelNearStart(page, png, 0.05);
      const track = await pixelNearStart(page, png, 0.95);
      expect(contrast(fill, track)).toBeGreaterThanOrEqual(3);
    });
  }
});
