import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import { goalRow } from './test-fixtures';
import GroupPanel from './GroupPanel.svelte';

describe('GroupPanel', () => {
  it('lists its categories and passes their changes up with the category ID', async () => {
    const onupdate = vi.fn();
    render(GroupPanel, {
      label: 'Needs',
      rows: [goalRow({ id: 'a', name: 'Rent' }), goalRow({ id: 'b', name: 'Water' })],
      onupdate,
    });
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    await fireEvent.click(screen.getByRole('button', { name: 'Lock Water' }));
    expect(onupdate).toHaveBeenCalledWith('b', { locked: true });
  });

  it('says when it has no categories', () => {
    render(GroupPanel, { label: 'Wants', rows: [], onupdate: vi.fn() });
    expect(screen.getByText('No categories in Wants yet.')).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
  });
});
