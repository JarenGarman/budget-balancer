import { render, screen } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import { goalRow } from './test-fixtures';
import UntaggedList from './UntaggedList.svelte';
import { milli } from '../lib/money';

describe('UntaggedList', () => {
  it('lists untagged categories and marks the ones whose goal counts', () => {
    render(UntaggedList, {
      rows: [
        goalRow({ id: 'a', name: 'Rent' }),
        goalRow({ id: 'b', name: 'Coffee', goal: { kind: 'none' }, monthly: milli(0) }),
      ],
      onupdate: vi.fn(),
    });
    expect(screen.getByRole('region', { name: 'Untagged (2)' })).toBeTruthy();
    const [rent, coffee] = screen.getAllByRole('listitem');
    expect(rent?.textContent).toContain('Needs a tag');
    expect(coffee?.textContent).not.toContain('Needs a tag');
  });

  it('says when every category is tagged', () => {
    render(UntaggedList, { rows: [], onupdate: vi.fn() });
    expect(screen.getByRole('region', { name: 'Untagged (0)' }).textContent).toContain(
      'Every category is tagged.',
    );
  });
});
