import { render, screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import App from './App.svelte';

describe('App', () => {
  it('renders the app heading', () => {
    render(App);
    const heading = screen.getByRole('heading', { level: 1, name: 'Budget Balancer' });
    expect(heading.textContent).toBe('Budget Balancer');
  });
});
