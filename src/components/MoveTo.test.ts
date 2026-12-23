import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import type { Tag } from '../lib/domain/types';
import MoveTo from './MoveTo.svelte';

function renderMove(from: Tag) {
  const onmove = vi.fn();
  const oncancel = vi.fn();
  render(MoveTo, { name: 'Vacation', from, onmove, oncancel });
  return { onmove, oncancel };
}

const choices = () => screen.getAllByRole('button').map((b) => b.textContent.trim());

describe('MoveTo', () => {
  it.each<[Tag, string[]]>([
    ['need', ['Wants', 'Savings', 'Excluded', 'Cancel']],
    ['savings', ['Needs', 'Wants', 'Excluded', 'Cancel']],
    ['excluded', ['Needs', 'Wants', 'Savings', 'Cancel']],
  ])('from %s, offers the other places and never Untagged', (from, expected) => {
    renderMove(from);
    expect(choices()).toEqual(expected);
    expect(screen.getByRole('group', { name: 'Move Vacation to' })).toBeTruthy();
  });

  it('passes up the chosen place', async () => {
    const { onmove, oncancel } = renderMove('savings');
    await fireEvent.click(screen.getByRole('button', { name: 'Wants' }));
    expect(onmove.mock.calls).toEqual([['want']]);
    expect(oncancel).not.toHaveBeenCalled();
  });

  it('cancels without a move', async () => {
    const { onmove, oncancel } = renderMove('savings');
    await fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(oncancel).toHaveBeenCalledOnce();
    expect(onmove).not.toHaveBeenCalled();
  });
});
