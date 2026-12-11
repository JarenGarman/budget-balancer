import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import type { PendingImport } from '../lib/state/app.svelte';
import { fullSetup } from '../lib/setup/test-fixtures';
import ImportPrompt from './ImportPrompt.svelte';

function prompt(pending: PendingImport) {
  const onconfirm = vi.fn();
  const ondismiss = vi.fn();
  render(ImportPrompt, { props: { pending, onconfirm, ondismiss } });
  return { onconfirm, ondismiss };
}

const ready = (overrides: Partial<Extract<PendingImport, { ok: true }>> = {}): PendingImport => ({
  source: 'link',
  ok: true,
  setup: fullSetup('p1'),
  dropped: 0,
  otherPlan: false,
  ...overrides,
});

describe('ImportPrompt', () => {
  it('summarizes the setup and asks before replacing this device’s setup', async () => {
    const { onconfirm, ondismiss } = prompt(ready());
    const region = screen.getByRole('region', { name: 'Setup from a link' });
    expect(region.textContent).toContain('Settings for 5 categories');
    expect(region.textContent).toContain('1 income source: $3,250.00 a month');
    expect(region.textContent).toContain('Target shares: 55/25/20');
    expect(region.textContent).toContain('Goals rounded to $5');
    expect(screen.getByText('Replace this device’s setup?')).toBeTruthy();
    expect(screen.queryByText(/no longer exist/)).toBeNull();
    expect(screen.queryByText(/different YNAB plan/)).toBeNull();

    await fireEvent.click(screen.getByRole('button', { name: 'Replace setup' }));
    expect(onconfirm).toHaveBeenCalledOnce();
    expect(ondismiss).not.toHaveBeenCalled();
  });

  it('counts one category in the singular, and a setup with no income sources', () => {
    const setup = fullSetup('p1');
    const [first] = Object.entries(setup.categories);
    if (first === undefined) throw new Error('fullSetup has no categories');
    prompt(
      ready({ setup: { ...setup, categories: Object.fromEntries([first]), incomeSources: [] } }),
    );
    const region = screen.getByRole('region', { name: 'Setup from a link' });
    expect(region.textContent).toContain('Settings for 1 category');
    expect(region.textContent).not.toContain('1 categories');
    expect(region.textContent).toContain('0 income sources: $0.00 a month');
  });

  it('moves focus to itself when it appears', () => {
    prompt(ready());
    expect(document.activeElement?.textContent).toBe('Setup from a link');
  });

  it('cancels without replacing', async () => {
    const { onconfirm, ondismiss } = prompt(ready({ source: 'file' }));
    expect(screen.getByRole('region', { name: 'Setup from a file' })).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(ondismiss).toHaveBeenCalledOnce();
    expect(onconfirm).not.toHaveBeenCalled();
  });

  it.each([
    [1, '1 category in this setup no longer exists in this plan, so its settings are skipped.'],
    [3, '3 categories in this setup no longer exist in this plan, so their settings are skipped.'],
  ])('says when %i categories no longer exist', (dropped, text) => {
    prompt(ready({ dropped }));
    expect(screen.getByText(text)).toBeTruthy();
  });

  it('says the proposed goal changes are kept, and what follows the new groups', () => {
    prompt(ready());
    expect(
      screen.getByText(
        'Your proposed goal changes are kept. The summary and change list follow the new setup’s groups.',
      ),
    ).toBeTruthy();
  });

  it('counts categories another plan’s setup has that this plan lacks', () => {
    prompt(ready({ otherPlan: true, dropped: 2 }));
    expect(
      screen.getByText(
        '2 categories in this setup are not in this plan, so their settings are skipped.',
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/no longer exist/)).toBeNull();
  });

  it('warns when the setup was made on another plan', () => {
    prompt(ready({ otherPlan: true }));
    expect(
      screen.getByText(
        'This setup was made for a different YNAB plan. Only categories this plan also has will keep their settings.',
      ),
    ).toBeTruthy();
  });

  it.each([
    ['corrupt', 'This setup link is damaged and could not be read.'],
    [
      'unsupported_version',
      'A newer version of Budget Balancer made this setup. Reload the page to update the app, then open the link again.',
    ],
    ['invalid', 'This setup link does not hold a valid setup, so nothing was imported.'],
  ] as const)('explains a link that is %s, and only offers to dismiss it', async (error, text) => {
    const { ondismiss } = prompt({ source: 'link', ok: false, error });
    expect(screen.getByText(text)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Replace setup' })).toBeNull();
    await fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(ondismiss).toHaveBeenCalledOnce();
  });

  it('names a file rather than a link in its errors', () => {
    prompt({ source: 'file', ok: false, error: 'corrupt' });
    expect(screen.getByText('This setup file is damaged and could not be read.')).toBeTruthy();
  });
});
