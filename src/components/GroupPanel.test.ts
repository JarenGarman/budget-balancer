import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import { commitText, goalRow } from './test-fixtures';
import GroupPanel from './GroupPanel.svelte';
import { milli } from '../lib/money';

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

  it('gives each row its proposal and passes typed figures up with the category ID', async () => {
    const onchange = vi.fn();
    render(GroupPanel, {
      label: 'Needs',
      rows: [goalRow({ id: 'a', name: 'Rent' }), goalRow({ id: 'b', name: 'Water' })],
      onupdate: vi.fn(),
      preview: {
        proposed: { a: { kind: 'repeating', amount: milli(50_000), unit: 'week', every: 1 } },
        unit: milli(1000),
        onchange,
      },
    });
    const rent = screen.getByRole('textbox', { name: 'New goal for Rent (dollars per week)' });
    expect(rent).toHaveProperty('value', '50');
    await commitText(
      screen.getByRole('textbox', { name: 'New goal for Water (dollars per week)' }),
      '40',
    );
    expect(onchange).toHaveBeenCalledWith('b', 40_000);
  });
});
