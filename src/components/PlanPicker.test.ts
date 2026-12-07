import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import { plan } from '../lib/state/test-fixtures';
import PlanPicker from './PlanPicker.svelte';

describe('PlanPicker', () => {
  it('opens the plan the user picks', async () => {
    const choose = vi.fn();
    render(PlanPicker, {
      plans: [plan('a', 'Household'), plan('b', 'Side job')],
      current: null,
      choose,
    });
    expect(screen.getByRole('heading', { name: 'Choose a plan' })).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Side job' }));
    expect(choose).toHaveBeenCalledWith('b');
  });

  it('marks the plan that is open', () => {
    render(PlanPicker, {
      plans: [plan('a', 'Household'), plan('b', 'Side job')],
      current: 'a',
      choose: vi.fn(),
    });
    expect(screen.getByRole('button', { name: 'Household' }).getAttribute('aria-current')).toBe(
      'true',
    );
    expect(screen.getByRole('button', { name: 'Side job' }).hasAttribute('aria-current')).toBe(
      false,
    );
  });

  it('says so when YNAB has no plans', () => {
    render(PlanPicker, { plans: [], current: null, choose: vi.fn() });
    expect(screen.getByText('No plans found in your YNAB account.')).toBeTruthy();
    expect(screen.queryAllByRole('button')).toEqual([]);
  });
});
