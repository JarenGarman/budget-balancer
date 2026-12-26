import { defineConfig } from '@playwright/test';
import e2e from './playwright.config';

/** Makes the images of the user guide: `pnpm guide:images` (ADR 0024). `pnpm e2e` does not run it. */
function project(name: string) {
  const found = e2e.projects?.find((p) => p.name === name);
  if (found === undefined) throw new Error(`playwright.config.ts has no project ${name}`);
  return found;
}

const phone = project('webkit-iphone-17');
const desktop = project('chromium-desktop');

export default defineConfig({
  ...e2e,
  testDir: 'tests/guide',
  projects: [
    { ...phone, testMatch: 'phone.spec.ts', use: { ...phone.use, colorScheme: 'light' } },
    {
      ...desktop,
      testMatch: 'desktop.spec.ts',
      // Two image pixels for each CSS pixel, so that the text is sharp on a high-density screen.
      use: { ...desktop.use, colorScheme: 'light', deviceScaleFactor: 2 },
    },
  ],
});
