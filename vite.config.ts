import { svelte } from '@sveltejs/vite-plugin-svelte';
import { svelteTesting } from '@testing-library/svelte/vite';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';
import { previewHeaders } from './build/headers.ts';

export default defineConfig({
  plugins: [
    svelte(),
    svelteTesting(),
    // `vite preview` sends Cloudflare's headers, so e2e runs under the production CSP.
    previewHeaders(readFileSync(new URL('public/_headers', import.meta.url), 'utf8')),
  ],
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
        'src/test-setup.ts',
      ],
      thresholds: { lines: 80 },
    },
  },
});
