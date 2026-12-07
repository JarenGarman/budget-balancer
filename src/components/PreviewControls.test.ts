import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import PreviewControls from './PreviewControls.svelte';

function renderControls(
  props: Partial<{ canSuggest: boolean; hasPreview: boolean; status: string }> = {},
) {
  const onapply = vi.fn();
  const onreset = vi.fn();
  render(PreviewControls, {
    canSuggest: true,
    hasPreview: false,
    status: '',
    messages: [],
    onapply,
    onreset,
    ...props,
  });
  return { onapply, onreset };
}

describe('PreviewControls', () => {
  it('applies suggestions', async () => {
    const { onapply } = renderControls();
    await fireEvent.click(screen.getByRole('button', { name: 'Apply suggestions' }));
    expect(onapply).toHaveBeenCalledOnce();
  });

  it('turns suggestions off, and says why, while there is no income (Review Focus 2)', () => {
    renderControls({ canSuggest: false });
    const apply = screen.getByRole('button', { name: 'Apply suggestions' });
    expect(apply).toHaveProperty('disabled', true);
    expect(apply.getAttribute('aria-describedby')).toBe('suggest-help');
    expect(document.getElementById('suggest-help')?.textContent).toBe(
      'Enter your income to get suggestions.',
    );
  });

  it('offers no reset while there is no preview', () => {
    renderControls();
    expect(screen.queryByRole('button', { name: 'Reset preview' })).toBeNull();
  });

  it('resets the preview', async () => {
    const { onreset } = renderControls({ hasPreview: true });
    await fireEvent.click(screen.getByRole('button', { name: 'Reset preview' }));
    expect(onreset).toHaveBeenCalledOnce();
  });

  it('shows shortfall messages and announces the status', () => {
    render(PreviewControls, {
      canSuggest: true,
      hasPreview: true,
      status: 'Suggestions applied.',
      messages: ['Savings is $180 short — add goals in YNAB to more savings categories.'],
      onapply: vi.fn(),
      onreset: vi.fn(),
    });
    const status = screen.getByRole('status');
    expect(status.textContent).toContain('Suggestions applied.');
    expect(status.textContent).toContain('Savings is $180 short');
  });
});
