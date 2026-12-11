import { svelte } from '@sveltejs/vite-plugin-svelte';
import { svelteTesting } from '@testing-library/svelte/vite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { previewHeaders } from './build/headers.ts';

export default defineConfig({
  plugins: [
    svelte(),
    svelteTesting(),
    // `vite preview` sends Cloudflare's headers, so e2e runs under the production CSP.
    previewHeaders(readFileSync(new URL('public/_headers', import.meta.url), 'utf8')),
  ],
  build: {
    // Vite inlines small assets as data: URLs, which the CSP's font-src (default-src 'self')
    // refuses. Keep font files as files (tests/e2e/style.spec.ts); other assets use the default limit.
    assetsInlineLimit: (filePath) => (/\.(?:woff2?|ttf|otf)$/.test(filePath) ? false : undefined),
    // The privacy policy is its own static page (ADR 0009); Vite bundles its stylesheets.
    rolldownOptions: {
      input: {
        main: fileURLToPath(new URL('index.html', import.meta.url)),
        privacy: fileURLToPath(new URL('privacy.html', import.meta.url)),
      },
    },
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.ts', 'build/**/*.test.ts'],
    setupFiles: ['src/test-setup.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,svelte}', 'build/**/*.ts'],
      // main.ts only mounts the app; the e2e smoke test covers it. Test fixtures and setup are not app
      // code.
      exclude: [
        'src/main.ts',
        'src/**/*.test.ts',
        'build/**/*.test.ts',
        'src/**/test-fixtures.ts',
        'src/lib/test-money.ts',
        'src/test-setup.ts',
      ],
      thresholds: { lines: 80 },
    },
  },
});
