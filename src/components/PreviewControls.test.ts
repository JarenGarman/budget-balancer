import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import PreviewControls from './PreviewControls.svelte';

type Blocked = 'no-income' | 'too-large' | null;

function renderControls(
  props: Partial<{
    blocked: Blocked;
    hasPreview: boolean;
    status: string;
    messages: string[];
  }> = {},
) {
  const onapply = vi.fn();
  const onreset = vi.fn();
  const result = render(PreviewControls, {
    blocked: null,
    hasPreview: false,
    status: '',
    messages: [],
    onapply,
    onreset,
    ...props,
  });
  return { onapply, onreset, ...result };
}

const apply = () => screen.getByRole('button', { name: 'Apply suggestions' });
const reset = () => screen.getByRole('button', { name: 'Reset preview' });

describe('PreviewControls', () => {
  it('applies suggestions', async () => {
    const { onapply } = renderControls();
    await fireEvent.click(apply());
    expect(onapply).toHaveBeenCalledOnce();
  });

  it.each([
    ['no-income' as const, 'Enter your income to get suggestions.'],
    ['too-large' as const, 'Suggestions are off: these goals are too large to add up.'],
  ])('turns suggestions off, and says why, when %s', (blocked, text) => {
    renderControls({ blocked });
    expect(apply()).toHaveProperty('disabled', true);
    expect(apply().getAttribute('aria-describedby')).toBe('suggest-help');
    expect(document.getElementById('suggest-help')?.textContent).toBe(text);
  });

  it('resets the preview', async () => {
    const { onreset } = renderControls({ hasPreview: true });
    await fireEvent.click(reset());
    expect(onreset).toHaveBeenCalledOnce();
  });

  it('keeps Reset in place, and focus on it, once there is nothing left to reset (WCAG 2.4.3)', async () => {
    const { onreset, rerender } = renderControls({ hasPreview: true });
    reset().focus();
    await rerender({ hasPreview: false });
    expect(document.activeElement).toBe(reset());
    expect(reset().getAttribute('aria-disabled')).toBe('true');
    await fireEvent.click(reset());
    expect(onreset).not.toHaveBeenCalled();
  });

  it('shows shortfall messages and announces the status', () => {
    renderControls({
      hasPreview: true,
      status: 'Suggestions applied.',
      messages: ['Savings is $180 short — add goals in YNAB to more savings categories.'],
    });
    const status = screen.getByRole('status');
    expect(status.textContent).toContain('Suggestions applied.');
    expect(status.textContent).toContain('Savings is $180 short');
  });

  it('shows the same message twice without failing', () => {
    renderControls({ messages: ['Same.', 'Same.'] });
    expect(screen.getAllByText('Same.')).toHaveLength(2);
  });
});
