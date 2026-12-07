import { fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App.svelte';
import { storeRig, stubViewport } from './components/test-fixtures';
import { createAppStore } from './lib/state/app.svelte';
import { FakeStorage, FakeYnab } from './lib/state/test-fixtures';

beforeEach(() => {
  stubViewport(true);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function signedOutStore() {
  const ynab = new FakeYnab();
  return createAppStore({
    storage: new FakeStorage(),
    session: new FakeStorage(),
    client: ynab.client,
    now: () => 0,
  });
}

describe('App', () => {
  it('renders the app heading', () => {
    render(App, { store: signedOutStore(), connect: vi.fn() });
    const heading = screen.getByRole('heading', { level: 1, name: 'Budget Balancer' });
    expect(heading.textContent).toBe('Budget Balancer');
  });

  it('shows the connect screen when signed out', () => {
    render(App, { store: signedOutStore(), connect: vi.fn() });
    expect(screen.getByRole('button', { name: 'Connect YNAB' })).toBeTruthy();
  });

  it('goes from the plan picker to the workspace', async () => {
    const { store } = storeRig(['Household', 'Side job']);
    await store.start('');
    render(App, { store, connect: vi.fn() });

    await fireEvent.click(screen.getByRole('button', { name: 'Side job' }));
    await vi.waitFor(() => {
      expect(screen.getByRole('heading', { level: 2, name: 'Side job' })).toBeTruthy();
    });
  });

  it('says it is connecting while the plans load', async () => {
    const { store } = storeRig();
    const started = store.start('');
    render(App, { store, connect: vi.fn() });
    expect(screen.getByRole('status').textContent).toContain('Connecting to YNAB');
    await started;
  });

  it('shows a YNAB error and tries again', async () => {
    const { store, ynab } = storeRig(['Household', 'Side job']);
    ynab.plans = { ok: false, error: { kind: 'network' } };
    await store.start('');
    render(App, { store, connect: vi.fn() });
    expect(screen.getByRole('alert').textContent).toContain('Could not reach YNAB');

    ynab.plans = { ok: true, value: [] };
    await fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await vi.waitFor(() => {
      expect(screen.getByText('No plans found in your YNAB account.')).toBeTruthy();
    });
  });

  it('asks to reconnect when the connection expired before a plan was open', async () => {
    const { store, ynab } = storeRig();
    ynab.plans = { ok: false, error: { kind: 'unauthorized' } };
    await store.start('');
    render(App, { store, connect: vi.fn() });
    expect(screen.getByRole('button', { name: 'Reconnect YNAB' })).toBeTruthy();
  });
});
