import { render, screen } from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NOT_SAVED } from './committed-input.svelte';
import { catchUncaught, commitText } from './test-fixtures';
import WholeNumberField from './WholeNumberField.svelte';

afterEach(() => {
  vi.restoreAllMocks();
});

function field(
  value = 26,
  options: { validate?: (value: number) => string | null; onchange?: (value: number) => void } = {},
) {
  const onchange = vi.fn(options.onchange);
  const validate = options.validate === undefined ? undefined : vi.fn(options.validate);
  const { rerender } = render(WholeNumberField, {
    props: {
      id: 'n',
      label: 'Paychecks per year',
      context: 'for Job A',
      value,
      max: 366,
      onchange,
      validate,
    },
  });
  return {
    onchange,
    validate,
    rerender,
    input: screen.getByRole('textbox', { name: 'Paychecks per year for Job A' }),
  };
}

const errorText = () => document.getElementById('n-error')?.textContent;

describe('WholeNumberField', () => {
  it('shows the number and names it with its context', () => {
    const { input } = field(26);
    expect(input).toHaveProperty('value', '26');
  });

  it.each([
    ['0', 0],
    ['366', 366],
    [' 12 ', 12],
  ])('saves %j as %d', async (text, expected) => {
    const { input, onchange } = field();
    await commitText(input, text);
    expect(onchange).toHaveBeenCalledWith(expected);
    expect(input.getAttribute('aria-invalid')).toBe('false');
  });

  it.each(['367', '-1', '1.5', '', 'ten', '1e2'])('rejects %j and saves nothing', async (text) => {
    const { input, onchange } = field();
    await commitText(input, text);
    expect(onchange).not.toHaveBeenCalled();
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe('n-error');
    expect(errorText()).toBe('Enter a whole number from 0 to 366.');
  });

  it('announces the error from a live region that is there before the error', async () => {
    const { input } = field();
    const region = document.getElementById('n-error');
    expect(region?.getAttribute('aria-live')).toBe('assertive');
    expect(region?.textContent).toBe('');
    await commitText(input, 'x');
    expect(document.getElementById('n-error')).toBe(region);
    expect(region?.textContent).not.toBe('');
  });

  it('clears the error and shows the new number when the value changes from outside', async () => {
    const { input, rerender } = field(26);
    await commitText(input, 'x');
    await rerender({ value: 12 });
    expect(input).toHaveProperty('value', '12');
    expect(input.getAttribute('aria-invalid')).toBe('false');
    expect(errorText()).toBe('');
  });

  it('shows the caller’s rule only once its own checks pass', async () => {
    const { input, onchange, validate } = field(26, {
      validate: (v) => (v > 24 ? 'Too many.' : null),
    });
    await commitText(input, 'x');
    expect(validate).not.toHaveBeenCalled();
    await commitText(input, '25');
    expect(errorText()).toBe('Too many.');
    expect(onchange).not.toHaveBeenCalled();
  });

  it('keeps rejected text when re-rendered with the same value, and saves it once allowed', async () => {
    let limit = 24;
    const { input, onchange, rerender } = field(26, {
      validate: (v) => (v > limit ? 'Too many.' : null),
    });
    await commitText(input, '25');
    // The parent re-renders (a sibling field saved) with the same value and a looser rule.
    limit = 30;
    await rerender({ value: 26, validate: (v: number) => (v > limit ? 'Too many.' : null) });
    expect(input).toHaveProperty('value', '25');
    expect(onchange).toHaveBeenCalledWith(25);
    expect(input.getAttribute('aria-invalid')).toBe('false');
  });

  it('says so, and reports the error, when saving throws', async () => {
    const uncaught = catchUncaught();
    const { input } = field(26, {
      onchange: () => {
        throw new RangeError('schema rejected it');
      },
    });
    await commitText(input, '12');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(errorText()).toBe(NOT_SAVED);
    expect(uncaught()).toEqual([expect.any(RangeError)]);
  });
});
