import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import type { IncomeSource } from '../lib/domain/types';
import { MAX_MILLI, MAX_PAYCHECKS_PER_YEAR } from '../lib/setup/setup-schema';
import IncomeCalculator from './IncomeCalculator.svelte';

function source(overrides: Partial<IncomeSource> = {}): IncomeSource {
  return {
    id: 's1',
    name: 'Job A',
    netPerPaycheck: 2_400_000,
    paychecksPerYear: 26,
    smoothingSetAsidePerPaycheck: 0,
    retirementPerPaycheck: 0,
    ...overrides,
  };
}

/** Renders the calculator and feeds every reported change back in, as the store does. */
function calculator(initial: IncomeSource[] = []) {
  let sources = initial;
  const onchange = vi.fn((next: IncomeSource[]) => {
    sources = next;
    void rerender({ sources: next });
  });
  const { rerender } = render(IncomeCalculator, { sources, onchange });
  return { onchange, latest: () => sources };
}

async function type(name: string | RegExp, text: string): Promise<void> {
  const input = screen.getByRole('textbox', { name });
  await fireEvent.input(input, { target: { value: text } });
  await fireEvent.change(input);
}

function errorFor(name: string | RegExp): string {
  const input = screen.getByRole('textbox', { name });
  expect(input.getAttribute('aria-invalid')).toBe('true');
  return document.getElementById(input.getAttribute('aria-describedby') ?? '')?.textContent ?? '';
}

function monthly(): string {
  return screen.getByText('Monthly planning income').nextElementSibling?.textContent ?? '';
}

function retirement(): string {
  return screen.getByText('Retirement (pre-paycheck)').nextElementSibling?.textContent ?? '';
}

describe('IncomeCalculator', () => {
  it('starts with no sources and $0 of income', () => {
    calculator();
    expect(screen.getByText('No income sources yet.')).toBeTruthy();
    expect(monthly()).toBe('$0.00');
    expect(retirement()).toBe('$0.00');
  });

  it('adds a source with 26 paychecks a year and focuses its name', async () => {
    const { latest } = calculator();
    await fireEvent.click(screen.getByRole('button', { name: 'Add income source' }));
    expect(latest()).toEqual([
      {
        id: 's1',
        name: '',
        netPerPaycheck: 0,
        paychecksPerYear: 26,
        smoothingSetAsidePerPaycheck: 0,
        retirementPerPaycheck: 0,
      },
    ]);
    const name = screen.getByRole('textbox', { name: 'Name of income source 1' });
    expect(document.activeElement).toBe(name);
    expect(screen.getByRole('textbox', { name: /^Paychecks per year/ })).toHaveProperty(
      'value',
      '26',
    );
  });

  it('gives each new source an id no other source has', async () => {
    const { latest } = calculator([source({ id: 's2' })]);
    await fireEvent.click(screen.getByRole('button', { name: 'Add income source' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Add income source' }));
    expect(latest().map((s) => s.id)).toEqual(['s2', 's1', 's3']);
  });

  it('shows the Task 7 example as $8,283.33 a month', async () => {
    const { latest } = calculator();
    const add = screen.getByRole('button', { name: 'Add income source' });

    await fireEvent.click(add);
    await type('Name of income source 1', 'Job A');
    await type('Net pay for Job A (dollars per paycheck)', '2,400');

    await fireEvent.click(add);
    await type('Name of income source 2', 'Job B');
    await type('Net pay for Job B (dollars per paycheck)', '2000');
    await type('Paychecks per year for Job B', '20');
    await type('Summer set-aside for Job B (dollars per paycheck)', '300');
    await type('Retirement for Job B (dollars per paycheck)', '150');

    expect(monthly()).toBe('$8,283.33');
    expect(retirement()).toBe('$250.00');
    expect(latest()).toEqual([
      source({ name: 'Job A' }),
      source({
        id: 's2',
        name: 'Job B',
        netPerPaycheck: 2_000_000,
        paychecksPerYear: 20,
        smoothingSetAsidePerPaycheck: 300_000,
        retirementPerPaycheck: 150_000,
      }),
    ]);
  });

  it('names fields by their position until the source has a name', () => {
    calculator([source({ name: '  ' })]);
    expect(
      screen.getByRole('textbox', { name: 'Net pay for income source 1 (dollars per paycheck)' }),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remove income source 1' })).toBeTruthy();
  });

  it('flags a non-numeric or negative amount inline and does not save it', async () => {
    const { onchange } = calculator([source()]);
    await type(/^Net pay for Job A/, 'lots');
    expect(errorFor(/^Net pay for Job A/)).toContain('Enter an amount');
    await type(/^Retirement for Job A/, '-50');
    expect(errorFor(/^Retirement for Job A/)).toContain('Enter an amount');
    expect(onchange).not.toHaveBeenCalled();
    expect(monthly()).toBe('$5,200.00');
  });

  it.each([
    ['-2', 'Enter a whole number from 0 to 366.'],
    ['12.5', 'Enter a whole number from 0 to 366.'],
    ['ten', 'Enter a whole number from 0 to 366.'],
    ['', 'Enter a whole number from 0 to 366.'],
    [String(MAX_PAYCHECKS_PER_YEAR + 1), 'Enter a whole number from 0 to 366.'],
  ])('flags %j paychecks a year inline and does not save it', async (text, message) => {
    const { onchange } = calculator([source()]);
    await type(/^Paychecks per year/, text);
    expect(errorFor(/^Paychecks per year/)).toBe(message);
    expect(onchange).not.toHaveBeenCalled();

    await type(/^Paychecks per year/, ' 12 ');
    expect(onchange).toHaveBeenLastCalledWith([source({ paychecksPerYear: 12 })]);
    expect(
      screen.getByRole('textbox', { name: /^Paychecks per year/ }).getAttribute('aria-invalid'),
    ).toBe('false');
  });

  it('keeps the set-aside no larger than net pay, from either field', async () => {
    const { onchange } = calculator([source({ netPerPaycheck: 1_000_000 })]);
    await type(/^Summer set-aside/, '1000.01');
    expect(errorFor(/^Summer set-aside/)).toBe('The set-aside can’t be more than net pay.');

    await type(/^Summer set-aside/, '400');
    expect(onchange).toHaveBeenCalledTimes(1);
    await type(/^Net pay/, '399.99');
    expect(errorFor(/^Net pay/)).toBe('Net pay can’t be less than the set-aside ($400.00).');
    expect(onchange).toHaveBeenCalledTimes(1);
  });

  it('refuses a change that makes the total too large to add up', async () => {
    // Each source pays MAX_MILLI 366 times a year; 246 of them stay inside the safe integer range.
    const many = Array.from({ length: 246 }, (_, i) =>
      source({
        id: `s${String(i + 1)}`,
        name: `Job ${String(i + 1)}`,
        netPerPaycheck: MAX_MILLI,
        paychecksPerYear: MAX_PAYCHECKS_PER_YEAR,
      }),
    );
    many.push(source({ id: 'last', name: 'Last', netPerPaycheck: 0, paychecksPerYear: 366 }));
    const { onchange } = calculator(many);
    await type(/^Net pay for Last/, '100000000');
    expect(errorFor(/^Net pay for Last/)).toBe('That makes the total income too large to add up.');
    expect(onchange).not.toHaveBeenCalled();
    // With no paychecks the same net pay is fine; paying it 366 times is not.
    await type(/^Paychecks per year for Last/, '0');
    await type(/^Net pay for Last/, '100000000');
    expect(onchange).toHaveBeenCalledTimes(2);
    await type(/^Paychecks per year for Last/, '366');
    expect(errorFor(/^Paychecks per year for Last/)).toBe(
      'That makes the total income too large to add up.',
    );
    expect(onchange).toHaveBeenCalledTimes(2);
  });

  it('saves a renamed source', async () => {
    const { onchange } = calculator([source()]);
    await type('Name of income source 1', 'Teaching');
    expect(onchange).toHaveBeenCalledWith([source({ name: 'Teaching' })]);
  });

  it('removes a source, updates the total and keeps focus on the calculator', async () => {
    const { latest } = calculator([source(), source({ id: 's2', name: 'Job B' })]);
    expect(monthly()).toBe('$10,400.00');
    await fireEvent.click(screen.getByRole('button', { name: 'Remove Job A' }));
    expect(latest()).toEqual([source({ id: 's2', name: 'Job B' })]);
    expect(monthly()).toBe('$5,200.00');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add income source' }));
  });
});
