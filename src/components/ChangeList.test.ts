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
    status: 'todo',
    ...overrides,
  };
}

describe('ChangeList', () => {
  it('says when there are no changes', () => {
    render(ChangeList, { changes: [], ontoggle: vi.fn(), onedit: vi.fn() });
    expect(screen.getByText('No goal changes yet.')).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('lists each change in YNAB terms with a checkbox', () => {
    render(ChangeList, { changes: [change()], ontoggle: vi.fn(), onedit: vi.fn() });
    const box = screen.getByRole('checkbox', { name: 'Groceries: $60/week → $50/week' });
    expect(box).toHaveProperty('checked', false);
  });

  it('ticks an item off and back', async () => {
    const ontoggle = vi.fn();
    const { rerender } = render(ChangeList, { changes: [change()], ontoggle, onedit: vi.fn() });
    await fireEvent.click(screen.getByRole('checkbox'));
    expect(ontoggle).toHaveBeenLastCalledWith('g', true);
    await rerender({ changes: [change({ status: 'ticked' })], ontoggle });
    expect(screen.getByRole('checkbox')).toHaveProperty('checked', true);
    await fireEvent.click(screen.getByRole('checkbox'));
    expect(ontoggle).toHaveBeenLastCalledWith('g', false);
  });

  it('shows an item already made in YNAB as done, in words, with no checkbox', () => {
    render(ChangeList, {
      changes: [change({ status: 'inYnab' })],
      ontoggle: vi.fn(),
      onedit: vi.fn(),
    });
    expect(screen.queryByRole('checkbox')).toBeNull();
    const item = screen.getByRole('listitem');
    expect(item.textContent).toContain('Groceries: $60/week → $50/week');
    expect(item.textContent).toContain('Done in YNAB');
  });

  it('edits an entry without ticking it off', async () => {
    const ontoggle = vi.fn();
    const onedit = vi.fn();
    render(ChangeList, { changes: [change()], ontoggle, onedit });
    await fireEvent.click(screen.getByRole('button', { name: 'Edit Groceries' }));
    expect(onedit.mock.calls).toEqual([['g']]);
    expect(ontoggle).not.toHaveBeenCalled();
  });

  it('offers Edit for a ticked entry, and not for one already made in YNAB', () => {
    render(ChangeList, {
      changes: [
        change({ status: 'ticked' }),
        change({ categoryId: 'w', name: 'Water', status: 'inYnab' }),
      ],
      ontoggle: vi.fn(),
      onedit: vi.fn(),
    });
    expect(screen.getAllByRole('button')).toEqual([
      screen.getByRole('button', { name: 'Edit Groceries' }),
    ]);
  });

  it('counts the items done', () => {
    render(ChangeList, {
      changes: [
        change(),
        change({ categoryId: 'r', name: 'Rent', status: 'ticked' }),
        change({ categoryId: 'w', name: 'Water', status: 'inYnab' }),
      ],
      ontoggle: vi.fn(),
      onedit: vi.fn(),
    });
    expect(screen.getByText('2 of 3 done')).toBeTruthy();
  });
});
