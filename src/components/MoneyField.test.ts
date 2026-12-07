import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import MoneyField from './MoneyField.svelte';

function field(value = 0) {
  const onchange = vi.fn();
  // `props:` because `context` is also a Svelte mount option.
  render(MoneyField, {
    props: {
      id: 'm',
      label: 'Minimum',
      context: 'for Groceries',
      suffix: 'per week',
      value,
      onchange,
    },
  });
  return { onchange, input: screen.getByRole('textbox', { name: /Minimum/ }) };
}

async function type(input: HTMLElement, text: string): Promise<void> {
  await fireEvent.input(input, { target: { value: text } });
  await fireEvent.change(input);
}

describe('MoneyField', () => {
  it('shows the amount and names it with its context and period', () => {
    const { input } = field(40_500);
    expect(input).toHaveProperty('value', '40.50');
    expect(screen.getByRole('textbox', { name: 'Minimum for Groceries (dollars per week)' })).toBe(
      input,
    );
  });

  it('reports a valid amount in milliunits when the user commits it', async () => {
    const { input, onchange } = field();
    await type(input, '$1,200');
    expect(onchange).toHaveBeenCalledWith(1_200_000);
    expect(input.getAttribute('aria-invalid')).toBe('false');
  });

  it('flags an invalid amount inline and reports nothing', async () => {
    const { input, onchange } = field();
    await type(input, '-5');
    expect(onchange).not.toHaveBeenCalled();
    expect(input.getAttribute('aria-invalid')).toBe('true');
    const error = document.getElementById(input.getAttribute('aria-describedby') ?? '');
    expect(error?.textContent).toContain('Enter an amount');

    await type(input, '5');
    expect(onchange).toHaveBeenCalledWith(5_000);
    expect(screen.queryByText(/Enter an amount/)).toBeNull();
  });

  it('rejects an amount above the setup limit', async () => {
    const { input, onchange } = field();
    await type(input, '100000001');
    expect(onchange).not.toHaveBeenCalled();
  });
});
