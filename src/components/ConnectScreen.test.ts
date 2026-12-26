import { fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { describe, expect, it, vi } from 'vitest';
import ConnectScreen from './ConnectScreen.svelte';

const rest = {
  forgotten: false,
  linkWaiting: false,
  forget: () => undefined,
  trySample: () => undefined,
};

describe('ConnectScreen', () => {
  it('starts the YNAB login from the Connect button', async () => {
    const connect = vi.fn();
    render(ConnectScreen, { connect, error: null, expired: false, ...rest });
    expect(screen.getByText(/read-only/i)).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Connect YNAB' }));
    expect(connect).toHaveBeenCalledOnce();
  });

  it('says why the last sign-in failed', () => {
    render(ConnectScreen, { connect: vi.fn(), error: 'access_denied', expired: false, ...rest });
    expect(screen.getByRole('alert').textContent).toContain('YNAB access was not granted');
  });

  it('offers to reconnect when the connection expired', () => {
    render(ConnectScreen, { connect: vi.fn(), error: null, expired: true, ...rest });
    expect(screen.getByText(/connection to YNAB has expired/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reconnect YNAB' })).toBeTruthy();
  });

  it('says a shared setup is waiting when a link is held', () => {
    render(ConnectScreen, {
      connect: vi.fn(),
      error: null,
      expired: false,
      ...rest,
      linkWaiting: true,
    });
    const note = screen.getByText(
      'A shared setup is waiting. It will be shown after you connect and open a plan.',
    );
    expect(note.closest('[role="status"]')).not.toBeNull();
  });

  it('says nothing about a shared setup when no link is held', () => {
    render(ConnectScreen, { connect: vi.fn(), error: null, expired: false, ...rest });
    expect(screen.queryByText(/shared setup/)).toBeNull();
  });

  it('fills a status that is already on the page when a link arrives, so it is announced', async () => {
    const props = { connect: vi.fn(), error: null, expired: false, ...rest };
    const { rerender } = render(ConnectScreen, props);
    const status = screen.getByRole('status');
    expect(status.textContent.trim()).toBe('');
    await rerender({ ...props, linkWaiting: true });
    expect(screen.getByRole('status')).toBe(status);
    expect(status.textContent).toContain('A shared setup is waiting.');
  });

  it('disables connecting when the build has no client ID', () => {
    render(ConnectScreen, { connect: null, error: null, expired: false, ...rest });
    const button = screen.getByRole('button', { name: 'Connect YNAB' });
    expect(button).toHaveProperty('disabled', true);
    expect(screen.getByText(/VITE_YNAB_CLIENT_ID/)).toBeTruthy();
  });

  it("deletes this device's data after confirming", async () => {
    const forget = vi.fn();
    render(ConnectScreen, {
      connect: vi.fn(),
      error: null,
      expired: false,
      ...rest,
      forget,
    });
    await fireEvent.click(screen.getByRole('button', { name: 'Delete my data on this device' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(forget).toHaveBeenCalledOnce();
  });

  it('says the data was deleted and moves focus to that message', async () => {
    render(ConnectScreen, {
      ...rest,
      connect: vi.fn(),
      error: null,
      expired: false,
      forgotten: true,
    });
    await tick();
    const status = screen.getByText('Your data on this device has been deleted.');
    expect(status.getAttribute('role')).toBe('status');
    expect(document.activeElement).toBe(status);
  });

  it('links the privacy policy before the user connects', () => {
    render(ConnectScreen, { ...rest, connect: vi.fn(), error: null, expired: false });
    const link = screen.getByRole('link', { name: 'Privacy policy' });
    expect(link.getAttribute('href')).toBe('/privacy.html');
    const connect = screen.getByRole('button', { name: 'Connect YNAB' });
    expect(link.compareDocumentPosition(connect) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it.each([false, true])('links the tutorial and the repo when expired is %s', (expired) => {
    render(ConnectScreen, { ...rest, connect: vi.fn(), error: null, expired });
    const tutorial = screen.getByRole('link', { name: 'step-by-step tutorial' });
    expect(tutorial.closest('p')?.textContent.trim()).toBe(
      'New here? A step-by-step tutorial is available in the GitHub repo.',
    );
    expect(tutorial.getAttribute('href')).toBe(
      'https://github.com/JarenGarman/budget-balancer/blob/main/docs/guide/tutorial.md',
    );
    expect(screen.getByRole('link', { name: 'GitHub repo' }).getAttribute('href')).toBe(
      'https://github.com/JarenGarman/budget-balancer',
    );
  });

  it.each([
    ['the first connection', vi.fn(), false],
    ['a connection that expired', vi.fn(), true],
    ['a build with no client ID', null, false],
  ])('offers the sample plan below the Connect button: %s', async (_, connect, expired) => {
    const trySample = vi.fn();
    render(ConnectScreen, { ...rest, connect, error: null, expired, trySample });
    const button = screen.getByRole('button', { name: 'Try a sample plan' });
    const above = screen.getByRole('button', { name: /onnect YNAB$/ });
    expect(above.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await fireEvent.click(button);
    expect(trySample).toHaveBeenCalledOnce();
  });

  it('says before the click that the sample saves nothing', () => {
    render(ConnectScreen, { ...rest, connect: vi.fn(), error: null, expired: false });
    expect(screen.getByText(/saves nothing/)).toBeTruthy();
  });
});
