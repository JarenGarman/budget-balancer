import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SHARES, DEFAULT_WEIGHTS, type TargetShares } from '../lib/domain/types';
import Settings from './Settings.svelte';
import { commitText } from './test-fixtures';

function settings(shares: TargetShares = { ...DEFAULT_SHARES }) {
  const onchange = vi.fn();
  const result = render(Settings, {
    props: { weights: { ...DEFAULT_WEIGHTS }, shares, roundingUnit: 1000, onchange },
  });
  return { onchange, ...result };
}

const share = (group: string) => screen.getByRole('textbox', { name: `${group} share (%)` });
const saveShares = () => fireEvent.click(screen.getByRole('button', { name: 'Save shares' }));

describe('Settings', () => {
  it('shows the weights, shares and rounding unit', () => {
    settings();
    expect(screen.getByRole('textbox', { name: 'Tier S weight' })).toHaveProperty('value', '1');
    expect(screen.getByRole('textbox', { name: 'Tier D weight' })).toHaveProperty('value', '16');
    expect(share('Needs')).toHaveProperty('value', '50');
    expect(share('Savings')).toHaveProperty('value', '20');
    expect(screen.getByRole('combobox', { name: 'Round goals to' })).toHaveProperty(
      'value',
      '1000',
    );
  });

  it('saves a tier weight when it is committed', async () => {
    const { onchange } = settings();
    await commitText(screen.getByRole('textbox', { name: 'Tier B weight' }), '6');
    expect(onchange).toHaveBeenCalledWith({ weights: { ...DEFAULT_WEIGHTS, B: 6 } });
  });

  it('saves shares that total 100', async () => {
    const { onchange } = settings();
    await fireEvent.input(share('Needs'), { target: { value: '55' } });
    await fireEvent.input(share('Wants'), { target: { value: '25' } });
    await saveShares();
    expect(onchange).toHaveBeenCalledWith({ shares: { need: 55, want: 25, savings: 20 } });
    expect(screen.queryByText(/must total 100%/)).toBeNull();
  });

  it('blocks saving shares that do not total 100, with an inline error', async () => {
    const { onchange } = settings();
    await fireEvent.input(share('Needs'), { target: { value: '60' } });
    await saveShares();
    expect(onchange).not.toHaveBeenCalled();
    const error = screen.getByText('The shares add up to 110%. They must total 100%.');
    expect(share('Needs').getAttribute('aria-invalid')).toBe('true');
    expect(share('Needs').getAttribute('aria-describedby')).toBe(error.id);
  });

  it('shows the running total while shares are typed', async () => {
    settings();
    await fireEvent.input(share('Wants'), { target: { value: '35' } });
    expect(screen.getByText('Total: 105%')).toBeTruthy();
  });

  it('shows no total while a share is not a whole number from 0 to 100', async () => {
    settings();
    await fireEvent.input(share('Wants'), { target: { value: '130' } });
    expect(screen.getByText('Total: –')).toBeTruthy();
  });

  it('shows shares that change from outside, such as an import', async () => {
    const { rerender } = settings();
    await rerender({ shares: { need: 60, want: 20, savings: 20 } });
    expect(share('Needs')).toHaveProperty('value', '60');
  });

  it('drops typed, unsaved shares and their error when the shares change from outside', async () => {
    const { rerender } = settings();
    await fireEvent.input(share('Needs'), { target: { value: '70' } });
    await saveShares();
    expect(share('Needs').getAttribute('aria-invalid')).toBe('true');

    await rerender({ shares: { need: 40, want: 40, savings: 20 } });
    expect(share('Needs')).toHaveProperty('value', '40');
    expect(share('Needs').getAttribute('aria-invalid')).toBe('false');
    expect(screen.getByText('Total: 100%')).toBeTruthy();
    expect(screen.queryByText(/must total 100%/)).toBeNull();
  });

  it('says that goals already in the preview keep their amounts', () => {
    settings();
    const select = screen.getByRole('combobox', { name: 'Round goals to' });
    const help = document.getElementById(select.getAttribute('aria-describedby') ?? '');
    expect(help?.textContent.replace(/\s+/g, ' ').trim()).toBe(
      'Suggestions and new edits use this unit. Goals already in the preview keep their amounts until you apply suggestions again; hand edits keep theirs until you reset the preview.',
    );
  });

  it('saves the rounding unit when one is chosen', async () => {
    const { onchange } = settings();
    const select = screen.getByRole('combobox', { name: 'Round goals to' });
    expect([...select.querySelectorAll('option')].map((o) => o.textContent.trim())).toEqual([
      '$0.01',
      '$1',
      '$5',
      '$10',
    ]);
    await fireEvent.change(select, { target: { value: '5000' } });
    expect(onchange).toHaveBeenCalledWith({ roundingUnit: 5000 });
  });
});
