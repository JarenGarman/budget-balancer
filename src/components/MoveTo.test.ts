import { fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Tag } from '../lib/domain/types';
import MoveTo from './MoveTo.svelte';
import { isInert } from './test-fixtures';

afterEach(() => {
  vi.useRealTimers();
});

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

  // It opens where the button "Move to…" was.
  it('takes no input for a moment after it opens, and has the focus', async () => {
    vi.useFakeTimers();
    renderMove('need');
    const closed = () => screen.getAllByRole('button').map(isInert);
    expect(closed()).toEqual([true, true, true, true]);
    const group = screen.getByRole('group');
    expect(document.activeElement).toBe(group);
    // An inert element cannot take the focus in a browser. In jsdom it can.
    expect(isInert(group)).toBe(false);
    vi.advanceTimersByTime(200);
    await tick();
    expect(closed()).toEqual([false, false, false, false]);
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
