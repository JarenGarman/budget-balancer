import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import ConnectScreen from './ConnectScreen.svelte';

describe('ConnectScreen', () => {
  it('starts the YNAB login from the Connect button', async () => {
    const connect = vi.fn();
    render(ConnectScreen, { connect, error: null, expired: false });
    expect(screen.getByText(/read-only/i)).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Connect YNAB' }));
    expect(connect).toHaveBeenCalledOnce();
  });

  it('says why the last sign-in failed', () => {
    render(ConnectScreen, { connect: vi.fn(), error: 'access_denied', expired: false });
    expect(screen.getByRole('alert').textContent).toContain('YNAB access was not granted');
  });

  it('offers to reconnect when the connection expired', () => {
    render(ConnectScreen, { connect: vi.fn(), error: null, expired: true });
    expect(screen.getByText(/connection to YNAB has expired/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reconnect YNAB' })).toBeTruthy();
  });

  it('disables connecting when the build has no client ID', () => {
    render(ConnectScreen, { connect: null, error: null, expired: false });
    const button = screen.getByRole('button', { name: 'Connect YNAB' });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/VITE_YNAB_CLIENT_ID/)).toBeTruthy();
  });
});
