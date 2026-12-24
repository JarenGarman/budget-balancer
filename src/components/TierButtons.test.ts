import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import type { Lane } from '../lib/domain/categorize';
import TierButtons from './TierButtons.svelte';

function renderButtons(lane: Lane) {
  const onplace = vi.fn();
  render(TierButtons, { name: 'Groceries', lane, onplace });
  return onplace;
}

const button = (name: string) => screen.getByRole('button', { name });
const pressed = () =>
  screen
    .getAllByRole('button')
    .filter((b) => b.getAttribute('aria-pressed') === 'true')
    .map((b) => b.textContent.trim().replace(/\s+/g, ' '));

describe('TierButtons', () => {
  it('names a button for each tier, from S to D, and one for the lock', () => {
    renderButtons('A');
    const names = ['S', 'A', 'B', 'C', 'D'].map((tier) => `Tier ${tier} for Groceries`);
    expect(screen.getAllByRole('button')).toEqual([...names, 'Lock Groceries'].map(button));
  });

  it.each<[Lane, string[]]>([
    ['A', ['Tier A for Groceries']],
    ['locked', ['Lock Groceries']],
    ['unranked', []],
  ])('shows the lane %s as pressed', (lane, expected) => {
    renderButtons(lane);
    expect(pressed()).toEqual(expected);
    expect(button('Tier C for Groceries').getAttribute('aria-pressed')).toBe('false');
  });

  it('places in the tier that is clicked, one time', async () => {
    const onplace = renderButtons('unranked');
    await fireEvent.click(button('Tier A for Groceries'));
    expect(onplace.mock.calls).toEqual([['A']]);
  });

  it('locks', async () => {
    const onplace = renderButtons('B');
    await fireEvent.click(button('Lock Groceries'));
    expect(onplace.mock.calls).toEqual([['locked']]);
  });

  it('does nothing on an arrow key, which would place an item by accident', async () => {
    const onplace = renderButtons('B');
    await fireEvent.keyDown(button('Tier B for Groceries'), { key: 'ArrowRight' });
    expect(onplace).not.toHaveBeenCalled();
    expect(screen.getAllByRole('button').map((b) => b.tabIndex)).toEqual([0, 0, 0, 0, 0, 0]);
  });
});
