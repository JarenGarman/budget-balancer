import { defineConfig, devices } from '@playwright/test';

const port = 4173;

export default defineConfig({
  testDir: 'tests/e2e',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${String(port)}`,
    trace: 'on-first-retry',
  },
  projects: [
    {
      // iPhone 17: 402×874 CSS px (Apple tech specs: 2622×1206 px at @3x; checked 2026-12-07).
      name: 'webkit-iphone-17',
      use: {
        ...devices['iPhone 15'],
        viewport: { width: 402, height: 874 },
        isMobile: true,
        hasTouch: true,
      },
    },
    {
      // iPhone 17 Pro Max: 440×956 CSS px (Apple's compare page: 2868×1320 px at @3x; checked
      // 2026-12-07).
      name: 'webkit-iphone-17-pro-max',
      use: {
        ...devices['iPhone 15 Pro Max'],
        viewport: { width: 440, height: 956 },
        isMobile: true,
        hasTouch: true,
      },
    },
    {
      name: 'chromium-desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
  ],
  webServer: {
    command: `pnpm build && pnpm preview --port ${String(port)} --strictPort`,
    url: `http://localhost:${String(port)}`,
    // Never reuse a server already on this port: it may not have been built with the fake client
    // ID below, and every connect test would then time out on a disabled button.
    reuseExistingServer: false,
    // A fake client ID so the Connect button is enabled; e2e routes YNAB's authorize page.
    env: { VITE_YNAB_CLIENT_ID: 'e2e-client-id' },
  },
});
