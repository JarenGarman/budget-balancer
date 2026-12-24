import { render, screen } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import MoneyField from './MoneyField.svelte';
import { commitText } from './test-fixtures';
import { milli } from '../lib/money';
import type { Milli } from '../lib/domain/types';

function field(value: Milli | null = milli(0), validate?: (value: number) => string | null) {
  const onchange = vi.fn();
  // `props:` because `context` is also a Svelte mount option.
  const { rerender } = render(MoneyField, {
    props: {
      id: 'm',
      label: 'Minimum',
      context: 'for Groceries',
      suffix: 'per week',
      value,
      onchange,
      validate,
    },
  });
  return { onchange, rerender, input: screen.getByRole('textbox', { name: /Minimum/ }) };
}

describe('MoneyField', () => {
  it('shows the amount and names it with its context and period', () => {
    const { input } = field(milli(40_500));
    expect(input).toHaveProperty('value', '40.50');
    expect(screen.getByRole('textbox', { name: 'Minimum for Groceries (dollars per week)' })).toBe(
      input,
    );
  });

  it('reports a valid amount in milliunits when the user commits it', async () => {
    const { input, onchange } = field();
    await commitText(input, '$1,200');
    expect(onchange).toHaveBeenCalledWith(1_200_000);
    expect(input.getAttribute('aria-invalid')).toBe('false');
  });

  it('is empty while there is no amount, so that 0 is a change that the browser reports', async () => {
    const { input, onchange } = field(null);
    expect(input).toHaveProperty('value', '');
    await commitText(input, '0');
    expect(onchange.mock.calls).toEqual([[0]]);
  });

  it('shows 0 for an amount of 0', () => {
    expect(field(milli(0)).input).toHaveProperty('value', '0');
  });

  it('takes empty text as no amount only while there is none', async () => {
    const { input, onchange, rerender } = field(null);
    await commitText(input, 'abc');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    await commitText(input, ' ');
    expect(input.getAttribute('aria-invalid')).toBe('false');

    await rerender({ value: milli(5_000) });
    await commitText(input, '');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(onchange).not.toHaveBeenCalled();
  });

  it('flags an invalid amount inline and reports nothing', async () => {
    const { input, onchange } = field();
    await commitText(input, '-5');
    expect(onchange).not.toHaveBeenCalled();
    expect(input.getAttribute('aria-invalid')).toBe('true');
    const error = document.getElementById(input.getAttribute('aria-describedby') ?? '');
    expect(error?.textContent).toContain('Enter an amount');

    await commitText(input, '5');
    expect(onchange).toHaveBeenCalledWith(5_000);
    expect(screen.queryByText(/Enter an amount/)).toBeNull();
  });

  it('rejects an amount above the setup limit and says what the limit is', async () => {
    const { input, onchange } = field();
    await commitText(input, '100000001');
    expect(onchange).not.toHaveBeenCalled();
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('Enter $100,000,000 or less.')).toBeTruthy();
  });

  it('announces the error from a live region that is there before the error', async () => {
    const { input } = field();
    const region = document.getElementById('m-error');
    expect(region?.getAttribute('aria-live')).toBe('assertive');
    expect(region?.textContent).toBe('');
    await commitText(input, 'abc');
    expect(document.getElementById('m-error')).toBe(region);
    expect(region?.textContent).toContain('Enter an amount');
  });

  it('clears the error when the amount changes from outside', async () => {
    const { input, rerender } = field(milli(1_000));
    await commitText(input, 'abc');
    await rerender({ value: milli(2_000) });
    expect(input).toHaveProperty('value', '2');
    expect(input.getAttribute('aria-invalid')).toBe('false');
    expect(screen.queryByText(/Enter an amount/)).toBeNull();
  });

  it('shows the caller’s own error for an amount it rejects, and reports nothing', async () => {
    const { input, onchange } = field(milli(0), (v) =>
      v > 10_000 ? 'Keep it to $10 or less.' : null,
    );
    await commitText(input, '11');
    expect(onchange).not.toHaveBeenCalled();
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById('m-error')?.textContent).toBe('Keep it to $10 or less.');

    await commitText(input, '10');
    expect(onchange).toHaveBeenCalledWith(10_000);
    expect(input.getAttribute('aria-invalid')).toBe('false');
  });

  it('keeps rejected text when re-rendered with the same amount', async () => {
    const { input, rerender } = field(milli(1_000));
    await commitText(input, 'abc');
    await rerender({ value: milli(1_000), label: 'Minimum' });
    expect(input).toHaveProperty('value', 'abc');
    expect(input.getAttribute('aria-invalid')).toBe('true');
  });
});
