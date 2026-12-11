import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import type { IncomeSource } from '../lib/domain/types';
import { MAX_MILLI, MAX_PAYCHECKS_PER_YEAR } from '../lib/setup/setup-schema';
import IncomeCalculator from './IncomeCalculator.svelte';
import { commitText } from './test-fixtures';
import { milli } from '../lib/money';

function source(overrides: Partial<IncomeSource> = {}): IncomeSource {
  return {
    id: 's1',
    name: 'Job A',
    netPerPaycheck: milli(2_400_000),
    paychecksPerYear: 26,
    smoothingSetAsidePerPaycheck: milli(0),
    retirementPerPaycheck: milli(0),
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
  await commitText(screen.getByRole('textbox', { name }), text);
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

  it('focuses the new source’s name when it is added after others', async () => {
    calculator([source()]);
    await fireEvent.click(screen.getByRole('button', { name: 'Add income source' }));
    expect(document.activeElement).toBe(
      screen.getByRole('textbox', { name: 'Name of income source 2' }),
    );
  });

  it('focuses the new source’s name once a parent that saves later shows it', async () => {
    const onchange = vi.fn((next: IncomeSource[]) => {
      setTimeout(() => void rerender({ sources: next }), 0);
    });
    const { rerender } = render(IncomeCalculator, { sources: [source()], onchange });
    await fireEvent.click(screen.getByRole('button', { name: 'Add income source' }));
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(
        screen.getByRole('textbox', { name: 'Name of income source 2' }),
      );
    });
  });

  it('leaves focus on Add when the parent does not add the source', async () => {
    render(IncomeCalculator, { sources: [source()], onchange: vi.fn() });
    const add = screen.getByRole('button', { name: 'Add income source' });
    add.focus();
    await fireEvent.click(add);
    expect(document.activeElement).toBe(add);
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
        netPerPaycheck: milli(2_000_000),
        paychecksPerYear: 20,
        smoothingSetAsidePerPaycheck: milli(300_000),
        retirementPerPaycheck: milli(150_000),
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

  it('adds the position to names that more than one source shares', () => {
    calculator([
      source({ name: 'Teaching' }),
      source({ id: 's2', name: 'Pension' }),
      source({ id: 's3', name: ' Teaching ' }),
    ]);
    expect(screen.getByRole('group', { name: 'Teaching (1)' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Teaching (3)' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remove Teaching (3)' })).toBeTruthy();
    expect(
      screen.getByRole('textbox', { name: 'Net pay for Teaching (1) (dollars per paycheck)' }),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remove Pension' })).toBeTruthy();
  });

  it('edits the right source after an earlier one is removed', async () => {
    const { latest } = calculator([
      source({ name: 'A' }),
      source({ id: 's2', name: 'B' }),
      source({ id: 's3', name: 'C' }),
    ]);
    await fireEvent.click(screen.getByRole('button', { name: 'Remove A' }));
    await type(/^Net pay for C/, '100');
    expect(latest()).toEqual([
      source({ id: 's2', name: 'B' }),
      source({ id: 's3', name: 'C', netPerPaycheck: milli(100_000) }),
    ]);
    await type(/^Net pay for C/, 'x');
    expect(errorFor(/^Net pay for C/)).toContain('Enter an amount');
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

  it.each(['-2', '12.5', 'ten', '', String(MAX_PAYCHECKS_PER_YEAR + 1)])(
    'flags %j paychecks a year inline and does not save it',
    async (text) => {
      const { onchange } = calculator([source()]);
      await type(/^Paychecks per year/, text);
      expect(errorFor(/^Paychecks per year/)).toBe('Enter a whole number from 0 to 366.');
      expect(onchange).not.toHaveBeenCalled();

      await type(/^Paychecks per year/, ' 12 ');
      expect(onchange).toHaveBeenLastCalledWith([source({ paychecksPerYear: 12 })]);
      expect(
        screen.getByRole('textbox', { name: /^Paychecks per year/ }).getAttribute('aria-invalid'),
      ).toBe('false');
    },
  );

  it('keeps the set-aside no larger than net pay, from either field', async () => {
    const { onchange } = calculator([source({ netPerPaycheck: milli(1_000_000) })]);
    await type(/^Summer set-aside/, '1000.01');
    expect(errorFor(/^Summer set-aside/)).toBe('The set-aside can’t be more than net pay.');

    await type(/^Summer set-aside/, '400');
    expect(onchange).toHaveBeenCalledTimes(1);
    await type(/^Net pay/, '399.99');
    expect(errorFor(/^Net pay/)).toBe('Net pay can’t be less than the set-aside ($400.00).');
    expect(onchange).toHaveBeenCalledTimes(1);
  });

  it('saves a rejected set-aside once raising net pay allows it', async () => {
    const { latest } = calculator([source({ netPerPaycheck: milli(1_000_000) })]);
    await type(/^Summer set-aside/, '1000.01');
    expect(errorFor(/^Summer set-aside/)).toBe('The set-aside can’t be more than net pay.');

    await type(/^Net pay/, '2000');
    const setAside = screen.getByRole('textbox', { name: /^Summer set-aside/ });
    expect(setAside.getAttribute('aria-invalid')).toBe('false');
    expect(setAside).toHaveProperty('value', '1000.01');
    expect(latest()).toEqual([
      source({ netPerPaycheck: milli(2_000_000), smoothingSetAsidePerPaycheck: milli(1_000_010) }),
    ]);
  });

  it('keeps rejected text when a sibling field is saved, and rechecks it', async () => {
    const { latest } = calculator([source({ smoothingSetAsidePerPaycheck: milli(500_000) })]);
    await type(/^Net pay/, '400');
    expect(errorFor(/^Net pay/)).toBe('Net pay can’t be less than the set-aside ($500.00).');

    // Still too low: the field keeps the text and the error names the new set-aside.
    await type(/^Summer set-aside/, '450');
    const net = screen.getByRole('textbox', { name: /^Net pay/ });
    expect(net).toHaveProperty('value', '400');
    expect(errorFor(/^Net pay/)).toBe('Net pay can’t be less than the set-aside ($450.00).');

    // Now allowed: it is saved.
    await type(/^Summer set-aside/, '100');
    expect(net).toHaveProperty('value', '400');
    expect(net.getAttribute('aria-invalid')).toBe('false');
    expect(latest()).toEqual([
      source({ netPerPaycheck: milli(400_000), smoothingSetAsidePerPaycheck: milli(100_000) }),
    ]);
  });

  it('keeps text that is not an amount, and its error, when a sibling field is saved', async () => {
    const { latest } = calculator([source()]);
    await type(/^Net pay/, 'lots');
    await type(/^Paychecks per year/, '12');
    expect(screen.getByRole('textbox', { name: /^Net pay/ })).toHaveProperty('value', 'lots');
    expect(errorFor(/^Net pay/)).toContain('Enter an amount');
    expect(latest()).toEqual([source({ paychecksPerYear: 12 })]);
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
    many.push(
      source({ id: 'last', name: 'Last', netPerPaycheck: milli(0), paychecksPerYear: 366 }),
    );
    const { onchange } = calculator(many);
    await type(/^Net pay for Last/, '100000000');
    expect(errorFor(/^Net pay for Last/)).toBe('That makes the total income too large to add up.');
    expect(onchange).not.toHaveBeenCalled();
    // With no paychecks the rejected net pay is allowed, so it is saved; paying it 366 times is
    // not.
    await type(/^Paychecks per year for Last/, '0');
    expect(onchange).toHaveBeenCalledTimes(2);
    expect(onchange.mock.lastCall?.[0].at(-1)).toMatchObject({
      netPerPaycheck: MAX_MILLI,
      paychecksPerYear: 0,
    });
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

  it('shows the empty state again when the last source is removed', async () => {
    const { latest } = calculator([source()]);
    await fireEvent.click(screen.getByRole('button', { name: 'Remove Job A' }));
    expect(latest()).toEqual([]);
    expect(screen.getByText('No income sources yet.')).toBeTruthy();
    expect(monthly()).toBe('$0.00');
  });
});
