import { fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App.svelte';
import { storeRig, stubViewport } from './components/test-fixtures';
import { createAppStore, PENDING_SHARE_KEY } from './lib/state/app.svelte';
import { FakeStorage, FakeYnab } from './lib/state/test-fixtures';

beforeEach(() => {
  stubViewport(true);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function signedOutStore(
  beginLogin: (() => void) | null = vi.fn(),
  session: Storage = new FakeStorage(),
) {
  const ynab = new FakeYnab();
  return createAppStore({
    storage: new FakeStorage(),
    session,
    client: ynab.client,
    now: () => 0,
    beginLogin,
  });
}

/** Makes `storage` refuse each deletion. */
function refuseDeletions(storage: Storage): void {
  storage.removeItem = () => {
    throw new DOMException('blocked', 'SecurityError');
  };
}

/** Opens the delete question on the current screen and confirms it. */
async function deleteMyData(): Promise<void> {
  await fireEvent.click(screen.getByRole('button', { name: 'Delete my data on this device' }));
  await tick();
  await fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
  await tick();
}

describe('App', () => {
  it('renders the app heading', () => {
    render(App, { store: signedOutStore() });
    const heading = screen.getByRole('heading', { level: 1, name: 'Budget Balancer' });
    expect(heading.textContent).toBe('Budget Balancer');
  });

  it('starts the login from the connect screen when signed out', async () => {
    const begin = vi.fn();
    render(App, { store: signedOutStore(begin) });
    await fireEvent.click(screen.getByRole('button', { name: 'Connect YNAB' }));
    expect(begin).toHaveBeenCalledOnce();
  });

  it('disables Connect when the build has no client ID', () => {
    render(App, { store: signedOutStore(null) });
    expect(screen.getByRole('button', { name: 'Connect YNAB' })).toHaveProperty('disabled', true);
  });

  it('says a shared setup is waiting while signed out, until the link is forgotten', async () => {
    const session = new FakeStorage();
    session.setItem(PENDING_SHARE_KEY, '#setup=held');
    const store = signedOutStore(vi.fn(), session);
    await store.start('');
    render(App, { store });
    expect(screen.getByText(/A shared setup is waiting/)).toBeTruthy();

    store.forgetDevice();
    await tick();
    expect(screen.queryByText(/A shared setup is waiting/)).toBeNull();
  });

  it('says why a sign-in was rejected', async () => {
    const store = signedOutStore();
    await store.start('#error=access_denied&state=s');
    render(App, { store });
    expect(screen.getByRole('alert').textContent).toContain('That sign-in could not be verified');
  });

  it('shows a storage error with no Try again before a plan is open', () => {
    const store = signedOutStore(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    store.connect();
    render(App, { store });
    expect(screen.getByRole('alert').textContent).toContain('would not let Budget Balancer');
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('keeps an open plan on screen when it fails to load', async () => {
    const { store, ynab } = storeRig(['Household', 'Side job']);
    ynab.categories.set('p1', { ok: false, error: { kind: 'network' } });
    await store.start('');
    await store.choosePlan('p1');
    render(App, { store });
    expect(screen.getByRole('heading', { level: 2, name: 'Household' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Switch plan' })).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('Could not reach YNAB');
  });

  it('goes from the plan picker to the workspace', async () => {
    const { store } = storeRig(['Household', 'Side job']);
    await store.start('');
    render(App, { store });

    await fireEvent.click(screen.getByRole('button', { name: 'Side job' }));
    await vi.waitFor(() => {
      expect(screen.getByRole('heading', { level: 2, name: 'Side job' })).toBeTruthy();
    });
  });

  it('says it is connecting while the plans load', async () => {
    const { store } = storeRig();
    const started = store.start('');
    render(App, { store });
    expect(screen.getByRole('status').textContent).toContain('Connecting to YNAB');
    await started;
  });

  it('shows a YNAB error and tries again', async () => {
    const { store, ynab } = storeRig(['Household', 'Side job']);
    ynab.plans = { ok: false, error: { kind: 'network' } };
    await store.start('');
    render(App, { store });
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('Could not reach YNAB');
    // Only a failed deletion moves the focus to this message.
    expect(document.activeElement).not.toBe(alert);

    ynab.plans = { ok: true, value: [] };
    await fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await vi.waitFor(() => {
      expect(screen.getByText(/No plans found in your YNAB account/)).toBeTruthy();
    });
  });

  it('asks to reconnect when the connection expired before a plan was open', async () => {
    const { store, ynab } = storeRig();
    ynab.plans = { ok: false, error: { kind: 'unauthorized' } };
    await store.start('');
    render(App, { store });
    expect(screen.getByRole('button', { name: 'Reconnect YNAB' })).toBeTruthy();
  });

  it('says a shared setup is waiting on the Reconnect screen too', async () => {
    const { store, ynab, session } = storeRig();
    session.setItem(PENDING_SHARE_KEY, '#setup=held');
    ynab.plans = { ok: false, error: { kind: 'unauthorized' } };
    await store.start('');
    render(App, { store });
    expect(screen.getByRole('button', { name: 'Reconnect YNAB' })).toBeTruthy();
    expect(screen.getByText(/A shared setup is waiting/)).toBeTruthy();
  });

  it("deletes this device's data from Setup and returns to Connect with a notice", async () => {
    const rig = storeRig();
    rig.ynab.categories.set('p1', { ok: true, value: [] });
    await rig.store.start('');
    render(App, { store: rig.store });
    await fireEvent.click(screen.getByRole('button', { name: /^Setup/ }));
    await fireEvent.click(screen.getByRole('button', { name: 'Delete my data on this device' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await tick();

    expect(screen.getByRole('button', { name: 'Connect YNAB' })).toBeTruthy();
    const status = screen.getByText(/has been deleted/);
    expect(status.getAttribute('role')).toBe('status');
    expect(document.activeElement).toBe(status);
    expect(rig.storage.length).toBe(0);
    expect(rig.session.length).toBe(0);
  });

  it('deletes from the Connect screen and leaves no question open', async () => {
    const storage = new FakeStorage();
    storage.setItem('bb:setup:p1', '{}');
    const store = createAppStore({
      storage,
      session: new FakeStorage(),
      client: new FakeYnab().client,
      now: () => 0,
      beginLogin: vi.fn(),
    });
    await store.start('');
    render(App, { store });
    await fireEvent.click(screen.getByRole('button', { name: 'Delete my data on this device' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await tick();

    expect(storage.length).toBe(0);
    expect(screen.queryByRole('group')).toBeNull();
    expect(screen.getByText(/has been deleted/).getAttribute('role')).toBe('status');
  });

  it('says a deletion did not finish and offers to try again', async () => {
    const storage = new FakeStorage();
    storage.setItem('bb:setup:p1', '{}');
    const remove = storage.removeItem.bind(storage);
    let refuse = true;
    storage.removeItem = (key: string) => {
      if (refuse) throw new DOMException('blocked', 'SecurityError');
      remove(key);
    };
    const store = createAppStore({
      storage,
      session: new FakeStorage(),
      client: new FakeYnab().client,
      now: () => 0,
      beginLogin: vi.fn(),
    });
    await store.start('');
    render(App, { store });
    await fireEvent.click(screen.getByRole('button', { name: 'Delete my data on this device' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await tick();
    expect(screen.getByRole('alert').textContent).toContain('could not be deleted');

    refuse = false;
    await fireEvent.click(screen.getByRole('button', { name: 'Delete my data on this device' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await tick();
    expect(storage.length).toBe(0);
    expect(screen.getByText(/has been deleted/).getAttribute('role')).toBe('status');
  });

  it('moves the focus to the message after each failed deletion', async () => {
    const storage = new FakeStorage();
    storage.setItem('bb:setup:p1', '{}');
    refuseDeletions(storage);
    const store = createAppStore({
      storage,
      session: new FakeStorage(),
      client: new FakeYnab().client,
      now: () => 0,
      beginLogin: vi.fn(),
    });
    await store.start('');
    render(App, { store });

    await deleteMyData();
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('could not be deleted');
    expect(document.activeElement).toBe(alert);

    // The question moves the focus to Cancel, which is then removed with the question.
    await deleteMyData();
    expect(document.activeElement).toBe(screen.getByRole('alert'));
  });

  it('moves the focus to the message when a deletion from Setup fails', async () => {
    const rig = storeRig();
    rig.ynab.categories.set('p1', { ok: true, value: [] });
    await rig.store.start('');
    refuseDeletions(rig.storage);
    render(App, { store: rig.store });
    await fireEvent.click(screen.getByRole('button', { name: /^Setup/ }));

    await deleteMyData();
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('could not be deleted');
    expect(document.activeElement).toBe(alert);
  });

  it('moves the focus to the message when a deletion from another tab fails here', async () => {
    const rig = storeRig();
    rig.ynab.categories.set('p1', { ok: true, value: [] });
    await rig.store.start('');
    refuseDeletions(rig.storage);
    render(App, { store: rig.store });

    rig.store.forgetDevice('other-tab');
    await tick();
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('could not be deleted');
    expect(document.activeElement).toBe(alert);
  });
});
