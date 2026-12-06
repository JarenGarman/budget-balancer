import { svelte } from '@sveltejs/vite-plugin-svelte';
import { svelteTesting } from '@testing-library/svelte/vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [svelte(), svelteTesting()],
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,svelte}'],
      // main.ts only mounts the app; the e2e smoke test covers it.
      exclude: ['src/main.ts', 'src/**/*.test.ts'],
      thresholds: { lines: 80 },
    },
  },
});
