/**
 * Helpers of the script that makes the images of the user guide (ADR 0024). It uses the e2e stand-in for
 * YNAB, with the sample household as the plan.
 */
import { fileURLToPath } from 'node:url';
import type { Locator, Page } from '@playwright/test';
import {
  categoriesLoaded,
  connect,
  expect,
  mockYnab,
  nextFrame,
  saveSetup,
  test as base,
  type YnabMock,
} from '../e2e/fixtures';
import samplePlan from '../../src/lib/sample/sample-plan.json' with { type: 'json' };
import { SAMPLE_PLANS, sampleSetup } from '../fixtures/sample-household';

export { expect };

/**
 * Where the images go. Browsers draw differently on each system, so only Linux makes the images that
 * the repo keeps. Any other system writes to a folder that git ignores.
 */
const IMAGES = fileURLToPath(
  new URL(
    process.platform === 'linux' ? '../../docs/guide/images/' : '../../test-results/guide-images/',
    import.meta.url,
  ),
);

/**
 * Before a screenshot in WebKit, Playwright adds a style sheet for a moment, to synchronize the animations.
 * The CSP of the app refuses it. No option of Playwright stops this.
 */
const PLAYWRIGHT_STYLE = 'CSP violation: style-src-elem inline';

/**
 * Saves the screen as `<name>.png`. The page first scrolls until `from` is at the top, below what is
 * pinned there. Without `from`, it scrolls to the start of the page.
 */
export type SaveImage = (name: string, from?: Locator) => Promise<void>;

/**
 * Playwright's `test` with the sample plan in YNAB. It fails a test in which the page contacts any other
 * host. The checks of the e2e `test` also apply.
 */
export const test = base.extend<{ ynab: YnabMock; saveImage: SaveImage }>({
  ynab: [
    async ({ page }, use) => {
      const ynab = await mockYnab(page, { plans: SAMPLE_PLANS, categories: samplePlan });
      await use(ynab);
      expect(ynab.otherHosts).toEqual([]);
    },
    { auto: true },
  ],
  saveImage: async ({ page, browserName, cspViolations }, use) => {
    await use(async (name, from = page.locator('body')) => {
      // The app measures what is pinned to the top when the browser draws a frame. The scroll needs that.
      await nextFrame(page);
      await from.evaluate((element) => {
        element.scrollIntoView({ block: 'start', behavior: 'instant' });
      });
      // A phone has no pointer: without this, the last button that the script pressed looks different.
      await page.mouse.move(0, 0);
      await nextFrame(page);
      // Only a violation from the screenshot itself is dropped below.
      expect(cspViolations).toEqual([]);
      await page.screenshot({ path: `${IMAGES}${name}.png`, animations: 'disabled' });
      await nextFrame(page);
      if (browserName === 'webkit' && cspViolations[0] === PLAYWRIGHT_STYLE) cspViolations.shift();
    });
  },
});

/** Opens the main screen of a device that has the finished setup of the household. */
export async function openMainScreen(page: Page): Promise<void> {
  await saveSetup(page, sampleSetup());
  await connect(page);
  await categoriesLoaded(page);
}

/** Opens the Setup section of the main screen. */
export async function openSetup(page: Page): Promise<void> {
  const setup = page.getByRole('region', { name: 'Setup', exact: true });
  await setup.getByRole('heading', { level: 3 }).getByRole('button').click();
  await expect(page.getByRole('button', { name: 'Send setup' })).toBeVisible();
}

/** The Changes section of the main screen. */
export function changesOf(page: Page): Locator {
  return page.getByRole('region', { name: 'Changes' });
}

/**
 * Checks the percent of each group in `within`: Needs, Wants and Savings. `preview` is for the percents
 * after the suggestions.
 */
export async function expectSplit(
  within: Locator,
  now: readonly [need: string, want: string, savings: string],
  preview?: readonly [need: string, want: string, savings: string],
): Promise<void> {
  for (const [i, name] of ['Needs', 'Wants', 'Savings'].entries()) {
    const group = within.getByRole('listitem', { name });
    await expect(group.getByText(now[i] ?? '', { exact: true })).toBeVisible();
    const after = group.getByText(/^Preview: /).filter({ visible: true });
    if (preview === undefined) await expect(after).toHaveCount(0);
    else await expect(after).toContainText(`Preview: ${preview[i] ?? ''}`);
  }
}
