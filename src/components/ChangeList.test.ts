import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import type { Change } from '../lib/domain/changes';
import ChangeList from './ChangeList.svelte';

function change(overrides: Partial<Change> = {}): Change {
  return {
    categoryId: 'g',
    name: 'Groceries',
    from: '$60/week',
    to: '$50/week',
    done: false,
    inYnab: false,
    ...overrides,
  };
}

describe('ChangeList', () => {
  it('says when there are no changes', () => {
    render(ChangeList, { changes: [], ontoggle: vi.fn() });
    expect(screen.getByText('No goal changes yet.')).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('lists each change in YNAB terms with a checkbox', () => {
    render(ChangeList, { changes: [change()], ontoggle: vi.fn() });
    const box = screen.getByRole('checkbox', { name: 'Groceries: $60/week → $50/week' });
    expect(box).toHaveProperty('checked', false);
  });

  it('ticks an item off and back', async () => {
    const ontoggle = vi.fn();
    const { rerender } = render(ChangeList, { changes: [change()], ontoggle });
    await fireEvent.click(screen.getByRole('checkbox'));
    expect(ontoggle).toHaveBeenLastCalledWith('g', true);
    await rerender({ changes: [change({ done: true })], ontoggle });
    expect(screen.getByRole('checkbox')).toHaveProperty('checked', true);
    await fireEvent.click(screen.getByRole('checkbox'));
    expect(ontoggle).toHaveBeenLastCalledWith('g', false);
  });

  it('shows an item already made in YNAB as done, in words, with no checkbox', () => {
    render(ChangeList, { changes: [change({ done: true, inYnab: true })], ontoggle: vi.fn() });
    expect(screen.queryByRole('checkbox')).toBeNull();
    const item = screen.getByRole('listitem');
    expect(item.textContent).toContain('Groceries: $60/week → $50/week');
    expect(item.textContent).toContain('Done in YNAB');
  });

  it('counts the items done', () => {
    render(ChangeList, {
      changes: [
        change(),
        change({ categoryId: 'r', name: 'Rent', done: true }),
        change({ categoryId: 'w', name: 'Water', done: true, inYnab: true }),
      ],
      ontoggle: vi.fn(),
    });
    expect(screen.getByText('2 of 3 done')).toBeTruthy();
  });
});
