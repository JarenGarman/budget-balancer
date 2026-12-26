import { existsSync } from 'node:fs';
import { render, screen } from '@testing-library/svelte';
import { expect, it } from 'vitest';
import TutorialNote from './TutorialNote.svelte';

const MAIN = 'https://github.com/JarenGarman/budget-balancer/blob/main/';

it('links to a tutorial file that is in the repo', () => {
  render(TutorialNote);
  const href = screen.getByRole('link', { name: 'step-by-step tutorial' }).getAttribute('href');
  expect(href?.startsWith(MAIN)).toBe(true);
  expect(existsSync(href?.slice(MAIN.length) ?? '')).toBe(true);
});
