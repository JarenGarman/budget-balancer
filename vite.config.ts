import { svelte } from '@sveltejs/vite-plugin-svelte';
import { svelteTesting } from '@testing-library/svelte/vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [svelte(), svelteTesting()],
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.ts'],
    setupFiles: ['src/test-setup.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,svelte}'],
      // main.ts only mounts the app; the e2e smoke test covers it. Test fixtures and setup are not app
      // code.
      exclude: ['src/main.ts', 'src/**/*.test.ts', 'src/**/test-fixtures.ts', 'src/test-setup.ts'],
      thresholds: { lines: 80 },
    },
  },
});
